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
const degToSemicircles = (deg) => Math.round(deg * (2147483648 / 180));

function sanitizeDownloadFilename(rawName, fallback = 'privacy.gpx') {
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

/**
 * Compute cumulative track distance and apply crop or blur on start/end zones.
 * points: [{ lat, lon, ref }]
 */
function applyPrivacyZone(points, options = {}) {
  const {
    mode = 'crop', // 'crop' | 'blur'
    basis = 'radius', // 'radius' | 'distance'
    startMeters = 200,
    endMeters = 200
  } = options;

  const startM = Math.max(0, Number(startMeters) || 0);
  const endM = Math.max(0, Number(endMeters) || 0);

  const cumDist = [0];
  for (let i = 1; i < points.length; i++) {
    cumDist.push(
      cumDist[i - 1] + haversineMeters(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon)
    );
  }
  const totalDistM = cumDist[cumDist.length - 1] || 0;
  const firstPt = points[0];
  const lastPt = points[points.length - 1];

  const inStart = new Array(points.length).fill(false);
  const inEnd = new Array(points.length).fill(false);

  if (basis === 'distance') {
    for (let i = 0; i < points.length; i++) {
      if (startM > 0 && cumDist[i] < startM) inStart[i] = true;
      if (endM > 0 && totalDistM - cumDist[i] < endM) inEnd[i] = true;
    }
  } else {
    // 'radius': contiguous zone from start until leaving startM radius, and from end backwards until leaving endM radius
    if (startM > 0) {
      for (let i = 0; i < points.length; i++) {
        if (haversineMeters(firstPt.lat, firstPt.lon, points[i].lat, points[i].lon) <= startM) {
          inStart[i] = true;
        } else {
          break;
        }
      }
    }
    if (endM > 0) {
      for (let i = points.length - 1; i >= 0; i--) {
        if (haversineMeters(lastPt.lat, lastPt.lon, points[i].lat, points[i].lon) <= endM) {
          inEnd[i] = true;
        } else {
          break;
        }
      }
    }
  }

  let startAffected = 0;
  let endAffected = 0;
  const kept = [];
  const blurred = [];

  // Shared zone offset so blurred start/end segments remain smooth without inflating distance
  const makeZoneOffset = (pt, radiusM, seedAngleDeg) => {
    const shiftM = Math.max(50, radiusM * 0.75);
    const angle = seedAngleDeg * (Math.PI / 180);
    const dLat = (shiftM * Math.cos(angle)) / 111320;
    const cosLat = Math.max(0.1, Math.cos((pt.lat * Math.PI) / 180));
    const dLon = (shiftM * Math.sin(angle)) / (111320 * cosLat);
    return { dLat, dLon };
  };
  const startOffset = makeZoneOffset(firstPt, startM, (Math.abs(firstPt.lat * 1000) % 360) + 37);
  const endOffset = makeZoneOffset(lastPt, endM, (Math.abs(lastPt.lon * 1000) % 360) + 193);

  for (let i = 0; i < points.length; i++) {
    const affected = inStart[i] || inEnd[i];
    if (inStart[i]) startAffected++;
    if (inEnd[i]) endAffected++;

    if (mode === 'blur') {
      if (affected) {
        const off = inStart[i] ? startOffset : endOffset;
        blurred.push({
          ...points[i],
          lat: Number((points[i].lat + off.dLat).toFixed(7)),
          lon: Number((points[i].lon + off.dLon).toFixed(7)),
          modified: true
        });
      } else {
        blurred.push(points[i]);
      }
    } else if (!affected) {
      kept.push(points[i]);
    }
  }

  if (mode === 'crop' && kept.length < 2) {
    throw new Error('Privacy crop radius/distance is too large — fewer than 2 trackpoints remain.');
  }

  const outputPoints = mode === 'blur' ? blurred : kept;
  let outputDistM = 0;
  for (let i = 1; i < outputPoints.length; i++) {
    outputDistM += haversineMeters(
      outputPoints[i - 1].lat,
      outputPoints[i - 1].lon,
      outputPoints[i].lat,
      outputPoints[i].lon
    );
  }

  return {
    outputPoints,
    report: {
      mode,
      basis,
      startMeters: startM,
      endMeters: endM,
      totalPoints: points.length,
      outputPoints: outputPoints.length,
      startAffected,
      endAffected,
      originalDistanceKm: Number((totalDistM / 1000).toFixed(2)),
      outputDistanceKm: Number((outputDistM / 1000).toFixed(2))
    }
  };
}

function processGPXPrivacy(xml, options) {
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    trimValues: false,
    cdataPropName: '__cdata'
  });

  const gpx = parser.parse(xml);
  const trkpts = [];

  function collect(nodes) {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (!node || typeof node !== 'object') continue;
      if (node.trkpt) {
        const attrs = node[':@'] || {};
        const lat = parseFloat(attrs['@_lat']);
        const lon = parseFloat(attrs['@_lon']);
        if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
          trkpts.push({ lat, lon, node });
        }
      } else {
        for (const key of Object.keys(node)) {
          if (key !== ':@' && Array.isArray(node[key])) collect(node[key]);
        }
      }
    }
  }

  collect(gpx);
  if (trkpts.length < 2) {
    throw new Error('GPX file must contain at least 2 valid trackpoints.');
  }

  const { outputPoints, report } = applyPrivacyZone(trkpts, options);
  if (options.inspectOnly) {
    return { report };
  }

  const keptSet = new Set(outputPoints.map((p) => p.node));
  const mapByNode = new Map(outputPoints.map((p) => [p.node, p]));

  function applyToXml(nodes) {
    if (!Array.isArray(nodes)) return;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      if (!node || typeof node !== 'object') continue;
      if (node.trkpt) {
        if (!keptSet.has(node)) {
          nodes.splice(i, 1);
          continue;
        }
        const updated = mapByNode.get(node);
        if (updated?.modified && node[':@']) {
          node[':@']['@_lat'] = String(updated.lat);
          node[':@']['@_lon'] = String(updated.lon);
        }
      } else {
        for (const key of Object.keys(node)) {
          if (key !== ':@' && Array.isArray(node[key])) applyToXml(node[key]);
        }
      }
    }
  }

  applyToXml(gpx);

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

async function processFITPrivacy(fitBuffer, options) {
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
  for (const r of records) {
    if (typeof r.positionLat === 'number' && typeof r.positionLong === 'number') {
      recPoints.push({
        lat: semicirclesToDeg(r.positionLat),
        lon: semicirclesToDeg(r.positionLong),
        rec: r
      });
    }
  }

  if (recPoints.length < 2) {
    throw new Error('FIT file must contain at least 2 valid GPS records.');
  }

  const { outputPoints, report } = applyPrivacyZone(recPoints, options);
  if (options.inspectOnly) {
    return { report };
  }

  const keptSet = new Set(outputPoints.map((p) => p.rec));
  const mapByRec = new Map(outputPoints.map((p) => [p.rec, p]));

  records = records.filter((r) => {
    const hasCoord = typeof r.positionLat === 'number' && typeof r.positionLong === 'number';
    if (!hasCoord) return true;
    return keptSet.has(r);
  });

  for (const r of records) {
    const updated = mapByRec.get(r);
    if (updated?.modified) {
      r.positionLat = degToSemicircles(updated.lat);
      r.positionLong = degToSemicircles(updated.lon);
    }
  }

  const firstKept = outputPoints[0].rec;
  const lastKept = outputPoints[outputPoints.length - 1].rec;
  if (laps[0]) {
    if (typeof firstKept.positionLat === 'number') laps[0].startPositionLat = firstKept.positionLat;
    if (typeof firstKept.positionLong === 'number') laps[0].startPositionLong = firstKept.positionLong;
    if (typeof lastKept.positionLat === 'number') laps[0].endPositionLat = lastKept.positionLat;
    if (typeof lastKept.positionLong === 'number') laps[0].endPositionLong = lastKept.positionLong;
  }
  if (sessions[0] && report.mode === 'crop') {
    sessions[0].totalDistance = Math.round(report.outputDistanceKm * 1000);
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
      mode: getField('mode') === 'blur' ? 'blur' : 'crop',
      basis: getField('basis') === 'distance' ? 'distance' : 'radius',
      startMeters: Number(getField('startMeters') ?? 200),
      endMeters: Number(getField('endMeters') ?? 200)
    };

    if (isFit) {
      const result = await processFITPrivacy(fileBuffer, options);
      if (options.inspectOnly) {
        return res.status(200).json({ ok: true, isFit: true, filename: originalFilename, report: result.report });
      }
      const outputFilename = sanitizeDownloadFilename(
        originalFilename.replace(/\.fit$/i, '_privacy.fit'),
        'track_privacy.fit'
      );
      res.status(200);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', formatContentDisposition(outputFilename));
      res.setHeader('X-Privacy-Report', JSON.stringify(result.report));
      res.setHeader('Content-Length', result.buffer.length);
      return res.end(result.buffer);
    }

    const xml = fileBuffer.toString('utf8');
    const result = processGPXPrivacy(xml, options);
    if (options.inspectOnly) {
      return res.status(200).json({ ok: true, isFit: false, filename: originalFilename, report: result.report });
    }

    const outputFilename = sanitizeDownloadFilename(
      originalFilename.replace(/\.gpx$/i, '_privacy.gpx'),
      'track_privacy.gpx'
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
    return res.status(400).json({ error: e.message || 'Gagal memproses privacy zone.' });
  }
};
