const fs = require('fs');
const path = require('path');
const { IncomingForm } = require('formidable');

let fitsdk = null;
async function getFitSDK() {
  if (!fitsdk) {
    fitsdk = await import('@garmin/fitsdk');
  }
  return fitsdk;
}

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
const semicirclesToDeg = (sc) => sc * (180 / 2147483648);

function sanitizeFilename(rawName, fallback = 'activity.gpx') {
  const base = path.basename(String(rawName || fallback));
  const cleaned = base.replace(/[\r\n\t\x00-\x1f\x7f"\\/;:*?<>|]+/g, '_').trim();
  return cleaned || fallback;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeSport(sportVal) {
  if (sportVal === undefined || sportVal === null) return 'running';
  if (typeof sportVal === 'number') {
    const map = { 0: 'other', 1: 'running', 2: 'cycling', 5: 'swimming', 11: 'walking', 17: 'hiking' };
    return map[sportVal] || 'running';
  }
  const s = String(sportVal).trim().toLowerCase();
  return s || 'running';
}

function toIsoTime(val) {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString();
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return null;
}

async function convertFitToGpx(fitBuffer, options = {}) {
  const { Stream, Decoder } = await getFitSDK();
  const stream = Stream.fromBuffer(fitBuffer);
  const decoder = new Decoder(stream);

  if (!decoder.isFIT()) {
    throw new Error('File is not a valid FIT binary.');
  }
  if (!decoder.checkIntegrity()) {
    throw new Error('FIT file integrity check failed (corrupted file).');
  }

  const { messages, errors } = decoder.read({
    applyScaleAndOffset: true,
    expandSubFields: true,
    expandComponents: true,
    convertTypesToStrings: true,
    convertDateTimesToDates: true,
    mergeHeartRates: true
  });

  if (errors && errors.length > 0 && (!messages || !messages.recordMesgs?.length)) {
    throw new Error(`FIT decode error: ${errors.map((e) => e.message || e).join('; ')}`);
  }

  const records = messages.recordMesgs || [];
  const sessions = messages.sessionMesgs || [];
  const sports = messages.sportMesgs || [];
  const fileIds = messages.fileIdMesgs || [];
  const deviceInfos = messages.deviceInfoMesgs || [];

  const validPoints = [];
  for (const r of records) {
    if (typeof r.positionLat !== 'number' || typeof r.positionLong !== 'number') continue;
    const lat = semicirclesToDeg(r.positionLat);
    const lon = semicirclesToDeg(r.positionLong);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

    const eleRaw = typeof r.enhancedAltitude === 'number'
      ? r.enhancedAltitude
      : typeof r.altitude === 'number'
        ? r.altitude
        : null;
    const speedRaw = typeof r.enhancedSpeed === 'number'
      ? r.enhancedSpeed
      : typeof r.speed === 'number'
        ? r.speed
        : null;
    const hr = typeof r.heartRate === 'number' && Number.isFinite(r.heartRate) ? Math.round(r.heartRate) : null;
    const cad = typeof r.cadence === 'number' && Number.isFinite(r.cadence)
      ? Math.round(r.cadence + (typeof r.fractionalCadence === 'number' ? r.fractionalCadence : 0))
      : null;

    validPoints.push({
      lat: lat.toFixed(7),
      lon: lon.toFixed(7),
      ele: eleRaw !== null && Number.isFinite(eleRaw) ? Number(eleRaw.toFixed(1)) : null,
      time: toIsoTime(r.timestamp),
      hr,
      cad,
      speed: speedRaw !== null && Number.isFinite(speedRaw) ? Number(speedRaw.toFixed(2)) : null
    });
  }

  if (validPoints.length === 0) {
    throw new Error('FIT file contains no valid GPS trackpoints.');
  }

  const detectedName =
    (typeof sports[0]?.name === 'string' && sports[0].name.trim()) ||
    (typeof sessions[0]?.sportProfileName === 'string' && sessions[0].sportProfileName.trim()) ||
    '';
  const activityName = (options.name && String(options.name).trim()) || detectedName || 'FIT Activity';
  const activityType = (options.type && String(options.type).trim()) || normalizeSport(sessions[0]?.sport ?? sports[0]?.sport);
  const detectedCreator =
    (typeof fileIds[0]?.productName === 'string' && fileIds[0].productName.trim()) ||
    (typeof deviceInfos[0]?.productName === 'string' && deviceInfos[0].productName.trim()) ||
    (typeof fileIds[0]?.manufacturer === 'string' && fileIds[0].manufacturer.trim()) ||
    'PowerGPX FIT Converter';
  const creator = (options.creator && String(options.creator).trim()) || detectedCreator;

  const firstTime = validPoints[0].time || toIsoTime(sessions[0]?.startTime) || toIsoTime(fileIds[0]?.timeCreated);
  const totalDistanceKm = typeof sessions[0]?.totalDistance === 'number' && Number.isFinite(sessions[0].totalDistance)
    ? Number((sessions[0].totalDistance / 1000).toFixed(2))
    : null;

  const lines = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<gpx version="1.1" creator="${escapeXml(creator)}" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ns3="http://www.garmin.com/xmlschemas/TrackPointExtension/v1" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">`
  ];

  if (firstTime) {
    lines.push(`\t<metadata>`, `\t\t<time>${firstTime}</time>`, `\t</metadata>`);
  }

  lines.push(
    `\t<trk>`,
    `\t\t<name>${escapeXml(activityName)}</name>`,
    `\t\t<type>${escapeXml(activityType)}</type>`,
    `\t\t<trkseg>`
  );

  for (const pt of validPoints) {
    lines.push(`\t\t\t<trkpt lat="${pt.lat}" lon="${pt.lon}">`);
    if (pt.ele !== null) lines.push(`\t\t\t\t<ele>${pt.ele}</ele>`);
    if (pt.time) lines.push(`\t\t\t\t<time>${pt.time}</time>`);
    if (pt.hr !== null || pt.cad !== null || pt.speed !== null) {
      lines.push(`\t\t\t\t<extensions>`, `\t\t\t\t\t<ns3:TrackPointExtension>`);
      if (pt.speed !== null) lines.push(`\t\t\t\t\t\t<ns3:speed>${pt.speed}</ns3:speed>`);
      if (pt.cad !== null) lines.push(`\t\t\t\t\t\t<ns3:cad>${pt.cad}</ns3:cad>`);
      if (pt.hr !== null) lines.push(`\t\t\t\t\t\t<ns3:hr>${pt.hr}</ns3:hr>`);
      lines.push(`\t\t\t\t\t</ns3:TrackPointExtension>`, `\t\t\t\t</extensions>`);
    }
    lines.push(`\t\t\t</trkpt>`);
  }

  lines.push(`\t\t</trkseg>`, `\t</trk>`, `</gpx>`);

  return {
    xml: lines.join('\n'),
    summary: {
      trackPoints: validPoints.length,
      activityName,
      activityType,
      creator,
      ...(totalDistanceKm !== null && { totalDistanceKm }),
      ...(firstTime && { startTime: firstTime })
    }
  };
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

    const fileObj = Array.isArray(files.fit) ? files.fit[0] : files.fit || (Array.isArray(files.gpx) ? files.gpx[0] : files.gpx);
    if (!fileObj || !fileObj.filepath) {
      return res.status(400).json({ error: 'File FIT wajib diunggah.' });
    }

    const originalFilename = sanitizeFilename(fileObj.originalFilename, 'activity.fit');
    const fileBuffer = fs.readFileSync(fileObj.filepath);
    if (fileBuffer.length > MAX_FILE_SIZE_BYTES) {
      return res.status(413).json({ error: 'Ukuran file terlalu besar. Maksimal 25 MB.' });
    }

    const getField = (key) => (Array.isArray(fields[key]) ? fields[key][0] : fields[key]);
    const result = await convertFitToGpx(fileBuffer, {
      name: getField('name'),
      type: getField('type'),
      creator: getField('creator')
    });

    const outputFilename = sanitizeFilename(
      originalFilename.replace(/\.fit$/i, '.gpx'),
      'activity.gpx'
    );

    return res.status(200).json({
      ok: true,
      xml: result.xml,
      summary: result.summary,
      filename: outputFilename
    });
  } catch (e) {
    if (e?.code === 1009 || /maxFileSize/i.test(e?.message || '')) {
      return res.status(413).json({ error: 'Ukuran file terlalu besar. Maksimal 25 MB.' });
    }
    return res.status(400).json({ error: e.message || 'Gagal mengonversi FIT ke GPX.' });
  }
};
