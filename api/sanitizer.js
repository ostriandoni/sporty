const fs = require('fs');
const path = require('path');
const { IncomingForm } = require('formidable');
const { XMLParser, XMLBuilder } = require('fast-xml-parser');

let fitsdk = null;
async function getFitSDK() {
  if (!fitsdk) {
    fitsdk = await import('@garmin/fitsdk');
  }
  return fitsdk;
}

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
const semicirclesToDeg = (sc) => sc * (180 / 2147483648);

function sanitizeDownloadFilename(rawName, fallback = 'sanitized.gpx') {
  const base = path.basename(String(rawName || fallback));
  const cleaned = base.replace(/[\r\n\t\x00-\x1f\x7f"\\/;:*?<>|]+/g, '_').trim();
  return cleaned || fallback;
}

function formatContentDisposition(filename) {
  const safeAscii = filename.replace(/[^\x20-\x7e]/g, '_');
  const encoded = encodeURIComponent(filename);
  return `attachment; filename="${safeAscii}"; filename*=UTF-8''${encoded}`;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function calcFitCRC(bytes, len) {
  const CRC_TABLE = [
    0, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
    0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400
  ];
  let crc = 0;
  for (let i = 0; i < len; i++) {
    const byte = bytes[i];
    crc = (crc >>> 4) ^ CRC_TABLE[crc & 15] ^ CRC_TABLE[byte & 15];
    crc = (crc >>> 4) ^ CRC_TABLE[crc & 15] ^ CRC_TABLE[byte >>> 4];
  }
  return crc & 0xffff;
}

async function lookupDemElevations(points) {
  if (!points.length || typeof fetch !== 'function') return false;
  // Sample up to 100 evenly spaced points to keep API latency low, then interpolate
  const maxSamples = 100;
  const step = Math.max(1, Math.ceil(points.length / maxSamples));
  const sampleIndices = [];
  for (let i = 0; i < points.length; i += step) {
    sampleIndices.push(i);
  }
  if (sampleIndices[sampleIndices.length - 1] !== points.length - 1) {
    sampleIndices.push(points.length - 1);
  }

  const lats = sampleIndices.map((idx) => points[idx].lat.toFixed(6)).join(',');
  const lons = sampleIndices.map((idx) => points[idx].lon.toFixed(6)).join(',');
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return false;
    const data = await res.json();
    const elevations = Array.isArray(data?.elevation) ? data.elevation : null;
    if (!elevations || elevations.length !== sampleIndices.length) return false;

    for (let s = 0; s < sampleIndices.length; s++) {
      const idx = sampleIndices[s];
      const val = Number(elevations[s]);
      if (Number.isFinite(val)) {
        points[idx].ele = Number(val.toFixed(1));
      }
    }
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Shared anomaly scanner & fixer for both GPX and FIT normalized points.
 * Each point: { lat, lon, timeMs, ele, ref }
 */
async function analyzeAndFixPoints(rawPoints, options = {}) {
  const {
    maxSpeedKmh = 45,
    fixSpikes = true,
    fixTimestamps = true,
    fixElevation = true,
    demLookup = false
  } = options;

  const maxSpeedMps = Math.max(5, Number(maxSpeedKmh) || 45) / 3.6;
  const samples = [];
  const pushSample = (type, index, detail) => {
    if (samples.length < 15) {
      samples.push({ type, index, detail });
    }
  };

  // 1. Detect & remove GPS spikes/teleports
  let spikesRemoved = 0;
  const kept = [];
  let lastValid = null;

  for (let i = 0; i < rawPoints.length; i++) {
    const pt = { ...rawPoints[i] };
    if (lastValid && Number.isFinite(pt.lat) && Number.isFinite(pt.lon)) {
      const distM = haversineMeters(lastValid.lat, lastValid.lon, pt.lat, pt.lon);
      const dtSec =
        pt.timeMs !== null && lastValid.timeMs !== null
          ? (pt.timeMs - lastValid.timeMs) / 1000
          : null;

      const isTeleport = distM > 500 && (dtSec === null || dtSec <= 2);
      const impliedSpeed = dtSec !== null && dtSec > 0 ? distM / dtSec : 0;
      const isSpeedSpike = dtSec !== null && dtSec > 0 && impliedSpeed > maxSpeedMps && distM > 40;

      if (isTeleport || isSpeedSpike) {
        spikesRemoved++;
        pushSample(
          'gps_spike',
          i,
          `${distM.toFixed(0)}m jump${dtSec !== null ? ` (${(impliedSpeed * 3.6).toFixed(1)} km/h)` : ''}`
        );
        if (fixSpikes) {
          continue;
        }
      }
    }
    kept.push(pt);
    lastValid = pt;
  }

  // 2. Detect & fix duplicate / backward timestamps
  let duplicateTimestampsFixed = 0;
  let backwardTimestampsFixed = 0;
  let prevTimeMs = null;

  for (let i = 0; i < kept.length; i++) {
    const pt = kept[i];
    if (pt.timeMs === null || Number.isNaN(pt.timeMs)) continue;

    if (prevTimeMs !== null) {
      const nextTimeMs = i + 1 < kept.length ? kept[i + 1].timeMs : null;
      const stepMs = nextTimeMs !== null && nextTimeMs >= prevTimeMs + 1000 ? 500 : 1;

      if (pt.timeMs === prevTimeMs) {
        duplicateTimestampsFixed++;
        pushSample('duplicate_time', i, new Date(pt.timeMs).toISOString());
        if (fixTimestamps) {
          pt.timeMs = prevTimeMs + stepMs;
          pt.timeModified = true;
        }
      } else if (pt.timeMs < prevTimeMs) {
        backwardTimestampsFixed++;
        pushSample(
          'backward_time',
          i,
          `${new Date(pt.timeMs).toISOString()} < ${new Date(prevTimeMs).toISOString()}`
        );
        if (fixTimestamps) {
          pt.timeMs = prevTimeMs + stepMs;
          pt.timeModified = true;
        }
      }
    }
    prevTimeMs = pt.timeMs;
  }

  // 3. Detect & fix missing elevation (interpolation + optional DEM lookup)
  let missingElevationCount = 0;
  for (const pt of kept) {
    if (pt.ele === null || !Number.isFinite(pt.ele)) {
      missingElevationCount++;
    }
  }

  let demUsed = false;
  let elevationFilled = 0;
  if (fixElevation && missingElevationCount > 0) {
    if (demLookup) {
      demUsed = await lookupDemElevations(kept);
    }

    // Linear interpolation for remaining null elevations
    const validIndices = [];
    for (let i = 0; i < kept.length; i++) {
      if (kept[i].ele !== null && Number.isFinite(kept[i].ele)) {
        validIndices.push(i);
      }
    }

    if (validIndices.length > 0) {
      for (let i = 0; i < kept.length; i++) {
        if (kept[i].ele !== null && Number.isFinite(kept[i].ele)) continue;

        let prevIdx = null;
        let nextIdx = null;
        for (const v of validIndices) {
          if (v < i) prevIdx = v;
          else if (v > i) {
            nextIdx = v;
            break;
          }
        }

        if (prevIdx !== null && nextIdx !== null) {
          const ratio = (i - prevIdx) / (nextIdx - prevIdx);
          kept[i].ele = Number((kept[prevIdx].ele + (kept[nextIdx].ele - kept[prevIdx].ele) * ratio).toFixed(1));
        } else if (prevIdx !== null) {
          kept[i].ele = kept[prevIdx].ele;
        } else if (nextIdx !== null) {
          kept[i].ele = kept[nextIdx].ele;
        }
        kept[i].eleModified = true;
        elevationFilled++;
      }
    }
  }

  const report = {
    totalPoints: rawPoints.length,
    outputPoints: fixSpikes ? kept.length : rawPoints.length,
    spikesRemoved,
    duplicateTimestampsFixed,
    backwardTimestampsFixed,
    missingElevationCount,
    elevationFilled,
    demUsed,
    totalAnomalies: spikesRemoved + duplicateTimestampsFixed + backwardTimestampsFixed + missingElevationCount,
    samples
  };

  return { points: kept, report };
}

// ============================================================================
// GPX SANITIZER
// ============================================================================

async function sanitizeGPXFromXML(xml, options = {}) {
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    trimValues: false,
    cdataPropName: '__cdata'
  });

  const gpx = parser.parse(xml);
  const trkptRefs = [];

  function collectTrkpts(nodes, parentArray) {
    if (!Array.isArray(nodes)) return;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!node || typeof node !== 'object') continue;
      if (node.trkpt) {
        const attrs = node[':@'] || {};
        const lat = parseFloat(attrs['@_lat']);
        const lon = parseFloat(attrs['@_lon']);
        let timeMs = null;
        let ele = null;

        for (const child of node.trkpt) {
          if (!child || typeof child !== 'object') continue;
          if (child.time && Array.isArray(child.time)) {
            const raw = typeof child.time[0] === 'object' ? child.time[0]['#text'] : child.time[0];
            const parsed = new Date(raw).getTime();
            if (!Number.isNaN(parsed)) timeMs = parsed;
          }
          if (child.ele && Array.isArray(child.ele)) {
            const rawEle = typeof child.ele[0] === 'object' ? child.ele[0]['#text'] : child.ele[0];
            const parsedEle = parseFloat(rawEle);
            if (Number.isFinite(parsedEle)) ele = parsedEle;
          }
        }

        if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
          trkptRefs.push({ lat, lon, timeMs, ele, node, parentArray: nodes });
        }
      } else {
        for (const key of Object.keys(node)) {
          if (key !== ':@' && Array.isArray(node[key])) {
            collectTrkpts(node[key], nodes);
          }
        }
      }
    }
  }

  collectTrkpts(gpx, gpx);
  if (trkptRefs.length < 2) {
    throw new Error('GPX file must contain at least 2 valid trackpoints.');
  }

  const { points: fixedPoints, report } = await analyzeAndFixPoints(trkptRefs, options);
  if (options.inspectOnly) {
    return { report };
  }

  const keptNodes = new Set(fixedPoints.map((p) => p.node));
  const fixedByNode = new Map(fixedPoints.map((p) => [p.node, p]));

  function applyFixesToXml(nodes) {
    if (!Array.isArray(nodes)) return;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      if (!node || typeof node !== 'object') continue;
      if (node.trkpt) {
        if (!keptNodes.has(node)) {
          nodes.splice(i, 1);
          continue;
        }
        const fixed = fixedByNode.get(node);
        if (fixed?.timeModified) {
          const iso = new Date(fixed.timeMs).toISOString();
          for (const child of node.trkpt) {
            if (child && typeof child === 'object' && child.time) {
              child.time = [{ '#text': iso }];
            }
          }
        }
        if (fixed?.eleModified && fixed.ele !== null) {
          const hasEle = node.trkpt.some((c) => c && typeof c === 'object' && c.ele);
          if (hasEle) {
            for (const child of node.trkpt) {
              if (child && typeof child === 'object' && child.ele) {
                child.ele = [{ '#text': String(fixed.ele) }];
              }
            }
          } else {
            node.trkpt.unshift({ ele: [{ '#text': String(fixed.ele) }] });
          }
        }
      } else {
        for (const key of Object.keys(node)) {
          if (key !== ':@' && Array.isArray(node[key])) {
            applyFixesToXml(node[key]);
          }
        }
      }
    }
  }

  applyFixesToXml(gpx);

  const builder = new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    format: false,
    cdataPropName: '__cdata'
  });

  return {
    xml: builder.build(gpx),
    report
  };
}

// ============================================================================
// FIT SANITIZER
// ============================================================================

async function sanitizeFITBuffer(fitBuffer, options = {}) {
  const { Stream, Decoder, Encoder, Profile } = await getFitSDK();
  const stream = Stream.fromBuffer(fitBuffer);
  const decoder = new Decoder(stream);

  if (!decoder.isFIT()) throw new Error('Invalid FIT file');
  if (!decoder.checkIntegrity()) throw new Error('FIT file integrity check failed');

  const { messages, errors } = decoder.read({
    applyScaleAndOffset: true,
    expandSubFields: true,
    expandComponents: true,
    convertTypesToStrings: false,
    convertDateTimesToDates: true,
    mergeHeartRates: true
  });

  if (errors && errors.length > 0 && (!messages || !messages.recordMesgs?.length)) {
    throw new Error(`FIT decode errors: ${errors.map((e) => e.message || e).join('; ')}`);
  }

  const fileIds = messages.fileIdMesgs || [];
  const deviceInfos = messages.deviceInfoMesgs || [];
  const sports = messages.sportMesgs || [];
  const events = messages.eventMesgs || [];
  let records = messages.recordMesgs || [];
  const laps = messages.lapMesgs || [];
  const sessions = messages.sessionMesgs || [];
  const activities = messages.activityMesgs || [];

  const recPoints = [];
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const hasCoord = typeof r.positionLat === 'number' && typeof r.positionLong === 'number';
    if (!hasCoord) continue;
    const lat = semicirclesToDeg(r.positionLat);
    const lon = semicirclesToDeg(r.positionLong);
    const timeMs = r.timestamp instanceof Date ? r.timestamp.getTime() : null;
    const ele =
      typeof r.enhancedAltitude === 'number'
        ? r.enhancedAltitude
        : typeof r.altitude === 'number'
          ? r.altitude
          : null;
    recPoints.push({ lat, lon, timeMs, ele, rec: r });
  }

  if (recPoints.length < 2) {
    throw new Error('FIT file must contain at least 2 valid GPS records.');
  }

  const { points: fixedPoints, report } = await analyzeAndFixPoints(recPoints, options);
  if (options.inspectOnly) {
    return { report };
  }

  const keptRecs = new Set(fixedPoints.map((p) => p.rec));
  const fixedByRec = new Map(fixedPoints.map((p) => [p.rec, p]));

  records = records.filter((r) => {
    const hasCoord = typeof r.positionLat === 'number' && typeof r.positionLong === 'number';
    if (!hasCoord) return true;
    return keptRecs.has(r);
  });

  for (const r of records) {
    const fixed = fixedByRec.get(r);
    if (!fixed) continue;
    if (fixed.timeModified && fixed.timeMs !== null) {
      r.timestamp = new Date(fixed.timeMs);
    }
    if (fixed.eleModified && fixed.ele !== null) {
      r.altitude = fixed.ele;
      if ('enhancedAltitude' in r) r.enhancedAltitude = fixed.ele;
    }
  }

  const withMesgNum = (arr, mesgNum) => arr.map((m) => ({ mesgNum, ...m }));
  const encoder = new Encoder();
  const orderedMessages = [
    ...withMesgNum(fileIds, Profile.MesgNum.FILE_ID),
    ...withMesgNum(deviceInfos, Profile.MesgNum.DEVICE_INFO),
    ...withMesgNum(sports, Profile.MesgNum.SPORT),
    ...withMesgNum(events, Profile.MesgNum.EVENT),
    ...withMesgNum(records, Profile.MesgNum.RECORD),
    ...withMesgNum(laps, Profile.MesgNum.LAP),
    ...withMesgNum(sessions, Profile.MesgNum.SESSION),
    ...withMesgNum(activities, Profile.MesgNum.ACTIVITY)
  ];
  for (const msg of orderedMessages) {
    encoder.writeMesg(msg);
  }

  const buffer = Buffer.from(encoder.close());
  buffer[1] = 0x20;
  const headerCRC = calcFitCRC(buffer, 12);
  buffer[12] = headerCRC & 0xff;
  buffer[13] = (headerCRC >> 8) & 0xff;
  const dataEnd = 14 + buffer.readUInt32LE(4);
  const fileCRC = calcFitCRC(buffer, dataEnd);
  buffer[dataEnd] = fileCRC & 0xff;
  buffer[dataEnd + 1] = (fileCRC >> 8) & 0xff;

  return { buffer, report };
}

// ============================================================================
// HTTP HANDLER
// ============================================================================

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const form = new IncomingForm({ multiples: false, maxFileSize: MAX_FILE_SIZE_BYTES });
    const { fields, files } = await new Promise((resolve, reject) => {
      form.parse(req, (err, flds, fls) => {
        if (err) return reject(err);
        resolve({ fields: flds, files: fls });
      });
    });

    const fileObj = Array.isArray(files.gpx) ? files.gpx[0] : files.gpx || (Array.isArray(files.fit) ? files.fit[0] : files.fit);
    if (!fileObj || !fileObj.filepath) {
      return res.status(400).json({ error: 'File GPX/FIT wajib diunggah.' });
    }

    const originalFilename = sanitizeDownloadFilename(fileObj.originalFilename, 'track.gpx');
    const isFit = originalFilename.toLowerCase().endsWith('.fit');
    const fileBuffer = fs.readFileSync(fileObj.filepath);
    if (fileBuffer.length > MAX_FILE_SIZE_BYTES) {
      return res.status(413).json({ error: 'Ukuran file terlalu besar. Maksimal 25 MB.' });
    }

    const getField = (key) => (Array.isArray(fields[key]) ? fields[key][0] : fields[key]);
    const options = {
      inspectOnly: getField('inspectOnly') === 'true',
      maxSpeedKmh: Number(getField('maxSpeedKmh')) || 45,
      fixSpikes: getField('fixSpikes') !== 'false',
      fixTimestamps: getField('fixTimestamps') !== 'false',
      fixElevation: getField('fixElevation') !== 'false',
      demLookup: getField('demLookup') === 'true'
    };

    if (isFit) {
      const result = await sanitizeFITBuffer(fileBuffer, options);
      if (options.inspectOnly) {
        return res.status(200).json({ ok: true, isFit: true, filename: originalFilename, report: result.report });
      }
      const outputFilename = sanitizeDownloadFilename(
        originalFilename.replace(/\.fit$/i, '_sanitized.fit'),
        'track_sanitized.fit'
      );
      res.status(200);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', formatContentDisposition(outputFilename));
      res.setHeader('X-Sanitizer-Report', JSON.stringify(result.report));
      res.setHeader('Content-Length', result.buffer.length);
      return res.end(result.buffer);
    }

    const xml = fileBuffer.toString('utf8');
    const result = await sanitizeGPXFromXML(xml, options);
    if (options.inspectOnly) {
      return res.status(200).json({ ok: true, isFit: false, filename: originalFilename, report: result.report });
    }

    const outputFilename = sanitizeDownloadFilename(
      originalFilename.replace(/\.gpx$/i, '_sanitized.gpx'),
      'track_sanitized.gpx'
    );
    return res.status(200).json({
      ok: true,
      xml: result.xml,
      report: result.report,
      summary: result.report,
      filename: outputFilename
    });
  } catch (e) {
    if (e?.code === 1009 || /maxFileSize/i.test(e?.message || '')) {
      return res.status(413).json({ error: 'Ukuran file terlalu besar. Maksimal 25 MB.' });
    }
    return res.status(400).json({ error: e.message || 'Gagal memproses file.' });
  }
};
