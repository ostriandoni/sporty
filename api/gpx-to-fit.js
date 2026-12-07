const { IncomingForm } = require('formidable');
const fs = require('fs');
const path = require('path');
const { XMLParser } = require('fast-xml-parser');
const { Encoder, Profile } = require('@garmin/fitsdk');

const FIT_EPOCH_MS = Date.UTC(1989, 11, 31, 0, 0, 0);
const toFitTimestamp = (isoString) => Math.floor((new Date(isoString).getTime() - FIT_EPOCH_MS) / 1000);
const degToSemicircles = (deg) => Math.round(deg * (2147483648 / 180));

function haversineDistance(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function convertGpxToFit(gpxXmlString) {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: true,
  });

  const parsed = parser.parse(gpxXmlString);
  const trk = parsed?.gpx?.trk;
  if (!trk || !trk.trkseg) {
    throw new Error('Invalid GPX file: Missing <trk> or <trkseg>');
  }

  const segments = Array.isArray(trk.trkseg) ? trk.trkseg : [trk.trkseg];
  const rawPoints = segments.flatMap((seg) =>
    Array.isArray(seg.trkpt) ? seg.trkpt : seg.trkpt ? [seg.trkpt] : []
  );

  if (rawPoints.length === 0) {
    throw new Error('GPX file contains no trackpoints');
  }

  const encoder = new Encoder();
  const startFitTime = toFitTimestamp(rawPoints[0].time);

  // 1. File ID (Amazfit Bip 5 / Zepp structure)
  encoder.writeMesg({
    mesgNum: Profile.MesgNum.FILE_ID,
    type: 'activity',
    manufacturer: 'development',
    product: 0,
    serialNumber: 12345678,
    timeCreated: startFitTime,
    productName: 'Amazfit Bip 5',
  });

  // 2. Device Info
  encoder.writeMesg({
    mesgNum: Profile.MesgNum.DEVICE_INFO,
    timestamp: startFitTime,
    deviceIndex: 'creator',
    manufacturer: 'development',
    productName: 'Amazfit Bip 5',
  });

  // 3. Sport
  const sportType = (trk.type || 'running').toLowerCase();
  encoder.writeMesg({
    mesgNum: Profile.MesgNum.SPORT,
    name: trk.name || 'Morning Run',
    sport: sportType === 'running' ? 'running' : 'generic',
    subSport: 'generic',
  });

  // 4. Start Timer
  encoder.writeMesg({
    mesgNum: Profile.MesgNum.EVENT,
    timestamp: startFitTime,
    event: 'timer',
    eventType: 'start',
  });

  let cumulativeDistance = 0;
  let lapStartTime = startFitTime;
  let lapStartDist = 0;
  let lapStartLat = parseFloat(rawPoints[0]['@_lat']);
  let lapStartLon = parseFloat(rawPoints[0]['@_lon']);
  let lapIndex = 0;

  let lapHrSum = 0, lapHrCount = 0, lapMaxHr = 0;
  let lapCadSum = 0, lapCadCount = 0, lapMaxCad = 0;
  let lapMaxSpeed = 0;

  let totalHrSum = 0, totalHrCount = 0, totalMaxHr = 0;
  let totalCadSum = 0, totalCadCount = 0, totalMaxCad = 0;
  let totalMaxSpeed = 0;

  const writeLap = (endTime, endLat, endLon) => {
    const lapDist = cumulativeDistance - lapStartDist;
    const lapElapsed = Math.max(1, endTime - lapStartTime);
    encoder.writeMesg({
      mesgNum: Profile.MesgNum.LAP,
      messageIndex: lapIndex++,
      timestamp: endTime,
      startTime: lapStartTime,
      startPositionLat: degToSemicircles(lapStartLat),
      startPositionLong: degToSemicircles(lapStartLon),
      endPositionLat: degToSemicircles(endLat),
      endPositionLong: degToSemicircles(endLon),
      totalElapsedTime: lapElapsed,
      totalTimerTime: lapElapsed,
      totalDistance: Number(lapDist.toFixed(2)),
      avgSpeed: Number((lapDist / lapElapsed).toFixed(3)),
      maxSpeed: lapMaxSpeed,
      avgHeartRate: lapHrCount ? Math.round(lapHrSum / lapHrCount) : undefined,
      maxHeartRate: lapMaxHr || undefined,
      avgCadence: lapCadCount ? Math.round(lapCadSum / lapCadCount) : undefined,
      maxCadence: lapMaxCad || undefined,
      event: 'lap',
      eventType: 'stop',
      sport: sportType === 'running' ? 'running' : 'generic',
    });
  };

  // 5. Records
  rawPoints.forEach((pt, idx) => {
    const lat = parseFloat(pt['@_lat']);
    const lon = parseFloat(pt['@_lon']);
    const timestamp = toFitTimestamp(pt.time);
    const ext = pt.extensions?.TrackPointExtension || {};

    const speed = ext.speed !== undefined ? parseFloat(ext.speed) : undefined;
    const hr = ext.hr !== undefined ? parseInt(ext.hr, 10) : undefined;
    const cad = ext.cad !== undefined ? Math.round(parseFloat(ext.cad)) : undefined;

    if (idx > 0) {
      const prevLat = parseFloat(rawPoints[idx - 1]['@_lat']);
      const prevLon = parseFloat(rawPoints[idx - 1]['@_lon']);
      cumulativeDistance += haversineDistance(prevLat, prevLon, lat, lon);
    }

    if (speed !== undefined) {
      lapMaxSpeed = Math.max(lapMaxSpeed, speed);
      totalMaxSpeed = Math.max(totalMaxSpeed, speed);
    }
    if (hr !== undefined) {
      lapHrSum += hr; lapHrCount++; lapMaxHr = Math.max(lapMaxHr, hr);
      totalHrSum += hr; totalHrCount++; totalMaxHr = Math.max(totalMaxHr, hr);
    }
    if (cad !== undefined) {
      lapCadSum += cad; lapCadCount++; lapMaxCad = Math.max(lapMaxCad, cad);
      totalCadSum += cad; totalCadCount++; totalMaxCad = Math.max(totalMaxCad, cad);
    }

    encoder.writeMesg({
      mesgNum: Profile.MesgNum.RECORD,
      timestamp,
      positionLat: degToSemicircles(lat),
      positionLong: degToSemicircles(lon),
      distance: Number(cumulativeDistance.toFixed(2)),
      enhancedSpeed: speed,
      heartRate: hr,
      cadence: cad,
    });

    if (cumulativeDistance - lapStartDist >= 1000 && idx < rawPoints.length - 1) {
      writeLap(timestamp, lat, lon);
      lapStartTime = timestamp;
      lapStartDist = cumulativeDistance;
      lapStartLat = lat;
      lapStartLon = lon;
      lapHrSum = 0; lapHrCount = 0; lapMaxHr = 0;
      lapCadSum = 0; lapCadCount = 0; lapMaxCad = 0;
      lapMaxSpeed = 0;
    }
  });

  const lastPt = rawPoints[rawPoints.length - 1];
  const endFitTime = toFitTimestamp(lastPt.time);
  const endLat = parseFloat(lastPt['@_lat']);
  const endLon = parseFloat(lastPt['@_lon']);
  const totalElapsed = Math.max(1, endFitTime - startFitTime);

  writeLap(endFitTime, endLat, endLon);

  // 6. Stop Timer
  encoder.writeMesg({
    mesgNum: Profile.MesgNum.EVENT,
    timestamp: endFitTime,
    event: 'timer',
    eventType: 'stopAll',
  });

  // 7. Session Summary
  encoder.writeMesg({
    mesgNum: Profile.MesgNum.SESSION,
    messageIndex: 0,
    timestamp: endFitTime,
    startTime: startFitTime,
    startPositionLat: degToSemicircles(parseFloat(rawPoints[0]['@_lat'])),
    startPositionLong: degToSemicircles(parseFloat(rawPoints[0]['@_lon'])),
    totalElapsedTime: totalElapsed,
    totalTimerTime: totalElapsed,
    totalDistance: Number(cumulativeDistance.toFixed(2)),
    avgSpeed: Number((cumulativeDistance / totalElapsed).toFixed(3)),
    maxSpeed: totalMaxSpeed,
    avgHeartRate: totalHrCount ? Math.round(totalHrSum / totalHrCount) : undefined,
    maxHeartRate: totalMaxHr || undefined,
    avgCadence: totalCadCount ? Math.round(totalCadSum / totalCadCount) : undefined,
    maxCadence: totalMaxCad || undefined,
    sport: sportType === 'running' ? 'running' : 'generic',
    subSport: 'generic',
    firstLapIndex: 0,
    numLaps: lapIndex,
  });

  // 8. Activity Footer
  encoder.writeMesg({
    mesgNum: Profile.MesgNum.ACTIVITY,
    timestamp: endFitTime,
    totalTimerTime: totalElapsed,
    numSessions: 1,
    type: 'manual',
    event: 'activity',
    eventType: 'stop',
  });

  const buffer = Buffer.from(encoder.close());
  // Fix protocol version: SDK writes 2, should be 32 (0x20 for FIT protocol 2.0)
  buffer[1] = 0x20;
  // Recalculate header CRC
  const CRC_TABLE = [
    0, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401,
    0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400,
  ];
  function calcCRC(bytes, len) {
    let crc = 0;
    for (let i = 0; i < len; i++) {
      const byte = bytes[i];
      crc = (crc >>> 4) ^ CRC_TABLE[crc & 15] ^ CRC_TABLE[byte & 15];
      crc = (crc >>> 4) ^ CRC_TABLE[crc & 15] ^ CRC_TABLE[byte >>> 4];
    }
    return crc & 0xFFFF;
  }
  const headerCRC = calcCRC(buffer, 12);
  buffer[12] = headerCRC & 0xFF;
  buffer[13] = (headerCRC >> 8) & 0xFF;
  // Recalculate file CRC
  const dataEnd = 14 + buffer.readUInt32LE(4);
  const fileCRC = calcCRC(buffer, dataEnd);
  buffer[dataEnd] = fileCRC & 0xFF;
  buffer[dataEnd + 1] = (fileCRC >> 8) & 0xFF;

  return { buffer };
}

// --- API Handler ---
module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const form = new IncomingForm({ multiples: false });
  form.parse(req, async (err, fields, files) => {
    if (err) {
      return res.status(400).json({ error: 'Gagal memproses upload file.' });
    }

    try {
      const fileObj = Array.isArray(files.gpx) ? files.gpx[0] : files.gpx;
      if (!fileObj || !fileObj.filepath) {
        return res.status(400).json({ error: 'File GPX wajib diunggah.' });
      }

      const xml = fs.readFileSync(fileObj.filepath, 'utf8');
      const { buffer } = convertGpxToFit(xml);

      const originalName = fileObj.originalFilename || 'track.gpx';
      const fitName = originalName.replace(/\.gpx$/i, '.fit');

      res.status(200);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${fitName}"`);
      res.setHeader('Content-Length', buffer.length);
      return res.end(buffer);
    } catch (e) {
      return res.status(400).json({ error: e.message || 'Gagal mengkonversi GPX ke FIT.' });
    }
  });
};

// --- CLI Execution (for direct node gpx-to-fit.js input.gpx output.fit) ---
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
    console.log('Usage: node gpx-to-fit.js <input.gpx> [output.fit]');
    process.exit(0);
  }

  const inputPath = path.resolve(args[0]);
  const outputPath = args[1]
    ? path.resolve(args[1])
    : inputPath.replace(/\.gpx$/i, '') + '.fit';

  try {
    const gpxXml = fs.readFileSync(inputPath, 'utf-8');
    const { buffer } = convertGpxToFit(gpxXml);
    fs.writeFileSync(outputPath, buffer);
    console.log(`Converted: ${path.basename(inputPath)} -> ${path.basename(outputPath)}`);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}