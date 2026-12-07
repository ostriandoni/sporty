const fs = require('fs');
const { IncomingForm } = require('formidable');
const { XMLParser, XMLBuilder } = require('fast-xml-parser');
const { readFitMessages } = require('fit-file-parser');
const { Encoder, Profile } = require('@garmin/fitsdk');

const FIT_EPOCH_MS = Date.UTC(1989, 11, 31, 0, 0, 0);
function toFitTimestamp(date) {
  if (!(date instanceof Date) || isNaN(date.getTime())) {
    throw new TypeError('FIT timestamp requires a valid Date');
  }
  return Math.floor((date.getTime() - FIT_EPOCH_MS) / 1000);
}
function fromFitTimestamp(fitTime) {
  return new Date(fitTime * 1000 + FIT_EPOCH_MS);
}

function findChildByLocalName(children, localName) {
  if (!Array.isArray(children)) return null;
  return children.find((child) => {
    if (!child || typeof child !== 'object') return false;
    const keys = Object.keys(child);
    return keys.some((k) => k === localName || k.endsWith(':' + localName));
  });
}

function getChildKey(childObj, localName) {
  if (!childObj || typeof childObj !== 'object') return null;
  return Object.keys(childObj).find((k) => k === localName || k.endsWith(':' + localName));
}

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function parseTrackPointsFromXML(xml) {
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    trimValues: false
  });

  const gpx = parser.parse(xml);
  const trackPoints = [];

  function findTrackPoints(nodes) {
    if (!Array.isArray(nodes)) return;

    for (const node of nodes) {
      if (!node || typeof node !== 'object') continue;

      if (node.trkpt) {
        trackPoints.push(node);
      }

      for (const key of Object.keys(node)) {
        if (key !== ':@' && Array.isArray(node[key])) {
          findTrackPoints(node[key]);
        }
      }
    }
  }

  findTrackPoints(gpx);

  if (trackPoints.length < 2) {
    throw new Error('No sufficient <trkpt> elements found.');
  }

  const points = trackPoints.map((node) => {
    const attributes = node[':@'] || {};
    const lat = Number(attributes['@_lat']);
    const lon = Number(attributes['@_lon']);

    const timeNode = node.trkpt?.find((child) => child && child.time);
    if (!timeNode) {
      throw new Error('A track point is missing <time>.');
    }

    const rawTime =
      typeof timeNode.time[0] === 'object' && timeNode.time[0] !== null
        ? timeNode.time[0]['#text']
        : timeNode.time[0];

    const time = new Date(rawTime).getTime();
    if (isNaN(time)) {
      throw new Error(`Invalid date value found: ${rawTime}`);
    }

    return {
      node,
      lat,
      lon,
      originalTime: time
    };
  });

  points[0].distance = 0;
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1];
    const current = points[i];
    current.distance = previous.distance + haversine(previous.lat, previous.lon, current.lat, current.lon);
  }

  return { gpx, points };
}

function editGPXFromXML(xml, options) {
  const { gpx, points } = parseTrackPointsFromXML(xml);
  const totalDistance = points[points.length - 1].distance;
  const totalDistanceKm = totalDistance / 1000;

  // 1. Edit name and type
  if (options.name !== undefined || options.type !== undefined) {
    function updateNameType(nodes) {
      if (!Array.isArray(nodes)) return;
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        if (node.trk) {
          const trkKey = Object.keys(node).find(k => k === 'trk' || k.endsWith(':trk'));
          if (trkKey && Array.isArray(node[trkKey])) {
            for (const trk of node[trkKey]) {
              if (options.name !== undefined) {
                if (!trk.name) trk.name = [];
                if (typeof trk.name[0] === 'object' && trk.name[0] !== null) {
                  trk.name[0]['#text'] = options.name;
                } else {
                  trk.name[0] = options.name;
                }
              }
              if (options.type !== undefined) {
                if (!trk.type) trk.type = [];
                if (typeof trk.type[0] === 'object' && trk.type[0] !== null) {
                  trk.type[0]['#text'] = options.type;
                } else {
                  trk.type[0] = options.type;
                }
              }
            }
          }
        }
        for (const key of Object.keys(node)) {
          if (key !== ':@' && Array.isArray(node[key])) {
            updateNameType(node[key]);
          }
        }
      }
    }
    updateNameType(gpx);
  }

  // 2. Edit creator attribute
  if (options.creator !== undefined) {
    function updateCreator(nodes) {
      if (!Array.isArray(nodes)) return;
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        if (node[':@']) {
          node[':@']['@_creator'] = options.creator;
        }
        for (const key of Object.keys(node)) {
          if (key !== ':@' && Array.isArray(node[key])) {
            updateCreator(node[key]);
          }
        }
      }
    }
    updateCreator(gpx);
  }

  // 3. Trim distance
  if (options.trimDistanceKm !== undefined && options.trimDistanceKm > 0 && options.trimDistanceKm < totalDistanceKm) {
    const targetDistance = options.trimDistanceKm * 1000;

    // Find the index where we should cut
    let cutIndex = points.length - 1;
    for (let i = 0; i < points.length; i++) {
      if (points[i].distance >= targetDistance) {
        cutIndex = i;
        break;
      }
    }

    // Interpolate the last point to exact target distance if needed
    if (cutIndex > 0 && cutIndex < points.length - 1) {
      const prev = points[cutIndex - 1];
      const curr = points[cutIndex];
      const ratio = (targetDistance - prev.distance) / (curr.distance - prev.distance);

      // Create interpolated point
      const interpolatedLat = prev.lat + (curr.lat - prev.lat) * ratio;
      const interpolatedLon = prev.lon + (curr.lon - prev.lon) * ratio;
      const interpolatedTime = prev.originalTime + (curr.originalTime - prev.originalTime) * ratio;

      // Clone the current point's node and modify it
      const clonedNode = JSON.parse(JSON.stringify(curr.node));
      const attributes = clonedNode[':@'] || {};
      attributes['@_lat'] = interpolatedLat.toFixed(7);
      attributes['@_lon'] = interpolatedLon.toFixed(7);
      clonedNode[':@'] = attributes;

      // Update time
      const timeNode = clonedNode.trkpt?.find((child) => child && child.time);
      if (timeNode) {
        const isoString = new Date(interpolatedTime).toISOString();
        if (typeof timeNode.time[0] === 'object' && timeNode.time[0] !== null && '#text' in timeNode.time[0]) {
          timeNode.time[0]['#text'] = isoString;
        } else {
          timeNode.time[0] = isoString;
        }
      }

      points[cutIndex] = { ...curr, node: clonedNode, lat: interpolatedLat, lon: interpolatedLon, originalTime: interpolatedTime, distance: targetDistance };
      points.length = cutIndex + 1;
    } else {
      points.length = cutIndex + 1;
    }

    // Replace trkseg contents in <trk> with trimmed trackpoints
    let replaced = false;
    function replaceTrackPointsInTrk(nodes) {
      if (!Array.isArray(nodes) || replaced) return;
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        if (node.trkseg && !replaced) {
          const nonTrkpt = node.trkseg.filter((child) => !child || !child.trkpt);
          const trimmedNodes = points.map(p => p.node);
          node.trkseg = [...nonTrkpt, ...trimmedNodes];
          replaced = true;
          return;
        }
        for (const key of Object.keys(node)) {
          if (key !== ':@' && Array.isArray(node[key])) {
            replaceTrackPointsInTrk(node[key]);
          }
        }
      }
    }
    replaceTrackPointsInTrk(gpx);
  }

  const builder = new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    format: false
  });

  const output = builder.build(gpx);

  return {
    xml: output,
    summary: {
      trackPoints: points.length,
      originalDistanceKm: Number(totalDistanceKm.toFixed(2)),
      newDistanceKm: options.trimDistanceKm ? Number(options.trimDistanceKm.toFixed(2)) : Number(totalDistanceKm.toFixed(2)),
      name: options.name,
      type: options.type,
      creator: options.creator
    }
  };
}

/**
 * Edit FIT file timestamps - shift all timestamps by a delta
 * @param {Buffer} fitBuffer - Original FIT file buffer
 * @param {Object} options - { newStartTime: Date, originalStartTime: Date }
 * @returns {Buffer} - Modified FIT file buffer
 */
function editFITTimestamps(fitBuffer, options) {
  const { newStartTime, originalStartTime } = options;

  if (!newStartTime || !originalStartTime) {
    throw new Error('Both newStartTime and originalStartTime are required');
  }

  const originalStartMs = originalStartTime instanceof Date ? originalStartTime.getTime() : new Date(originalStartTime).getTime();
  const newStartMs = newStartTime instanceof Date ? newStartTime.getTime() : new Date(newStartTime).getTime();

  if (isNaN(originalStartMs) || isNaN(newStartMs)) {
    throw new Error('Invalid date values');
  }

  const deltaMs = newStartMs - originalStartMs;

  // Parse FIT messages
  const result = readFitMessages(fitBuffer);

  // Find the earliest timestamp in RECORD messages (activity start)
  let earliestRecordTime = null;
  for (const msg of result.messages) {
    if (msg.globalMessageNumber === 20 && msg.fields) { // RECORD message
      for (const field of msg.fields) {
        if (field.fieldNumber === 253 && field.bytes) { // timestamp field
          const buf = Buffer.from(field.bytes.buffer, field.bytes.byteOffset, field.bytes.byteLength);
          const fitTime = buf.readUInt32LE(0);
          if (fitTime !== 0xFFFFFFFF) {
            const recordMs = fromFitTimestamp(fitTime).getTime();
            if (earliestRecordTime === null || recordMs < earliestRecordTime) {
              earliestRecordTime = recordMs;
            }
          }
        }
      }
    }
  }

  // If no RECORD timestamps found, use session start time
  let referenceTime = earliestRecordTime;
  if (referenceTime === null) {
    for (const msg of result.messages) {
      if (msg.globalMessageNumber === 18 && msg.fields) { // SESSION
        for (const field of msg.fields) {
          if ((field.fieldNumber === 2 || field.fieldNumber === 253) && field.bytes) { // start_time or timestamp
            const buf = Buffer.from(field.bytes.buffer, field.bytes.byteOffset, field.bytes.byteLength);
            const fitTime = buf.readUInt32LE(0);
            if (fitTime !== 0xFFFFFFFF) {
              referenceTime = fromFitTimestamp(fitTime).getTime();
              break;
            }
          }
        }
        if (referenceTime) break;
      }
    }
  }

  if (referenceTime === null) {
    referenceTime = originalStartMs;
  }

  const actualDeltaMs = newStartMs - referenceTime;
  const actualDeltaSec = Math.round(actualDeltaMs / 1000);

  // Now encode new FIT file with shifted timestamps
  const encoder = new Encoder();

  // Standard FIT message types we support
  const supportedMesgNums = new Set([0, 12, 18, 19, 20, 21, 23, 34]);

  for (const msg of result.messages) {
    const mesgNum = msg.globalMessageNumber;
    const fields = msg.fields || [];

    // Skip unsupported message types (developer data, etc.)
    if (!supportedMesgNums.has(mesgNum)) {
      continue;
    }

    // Build field object for encoder
    const fieldObj = { mesgNum };

    for (const field of fields) {
      const fieldNum = field.fieldNumber;
      let value = null;

      if (field.bytes) {
        const buf = Buffer.from(field.bytes.buffer, field.bytes.byteOffset, field.bytes.byteLength);

        // Check if this is a timestamp field that needs shifting
        const isTimestampField = (
          fieldNum === 253 || // timestamp
          fieldNum === 2 ||   // start_time
          fieldNum === 3 ||   // timestamp (session)
          fieldNum === 254 || // message_index (sometimes used as time)
          (fieldNum >= 0 && fieldNum <= 10 && field.baseType === 134) // likely timestamp fields
        );

        if (field.baseType === 134 || field.baseType === 140 || field.baseType === 6) { // UINT32, UINT32Z, or timestamp type
          const fitTime = buf.readUInt32LE(0);
          if (fitTime !== 0xFFFFFFFF && fitTime !== 0 && isTimestampField) {
            // Shift timestamp
            const newFitTime = fitTime + actualDeltaSec;
            value = newFitTime;
          } else {
            value = fitTime;
          }
        } else if (field.baseType === 133) { // SINT32
          value = buf.readInt32LE(0);
        } else if (field.baseType === 132 || field.baseType === 4) { // UINT16
          value = buf.readUInt16LE(0);
        } else if (field.baseType === 131 || field.baseType === 3) { // SINT16
          value = buf.readInt16LE(0);
        } else if (field.baseType === 136) { // FLOAT32
          value = buf.readFloatLE(0);
        } else if (field.baseType === 7) { // STRING
          value = buf.toString('utf-8').replace(/\0+$/, '');
        } else if (field.baseType === 0 || field.baseType === 2) { // ENUM or UINT8
          value = buf[0];
        } else {
          // For other types, pass raw bytes
          value = buf;
        }
      }

      if (value !== null) {
        // Map field numbers to FIT SDK field names
        const fieldName = getFitFieldName(mesgNum, fieldNum);
        if (fieldName) {
          fieldObj[fieldName] = value;
        }
      }
    }

    encoder.writeMesg(fieldObj);
  }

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

  return buffer;
}

/**
 * Map FIT message number and field number to FIT SDK field names
 */
function getFitFieldName(mesgNum, fieldNum) {
  const fieldMap = {
    // FILE_ID (0)
    0: {
      0: 'type',
      1: 'manufacturer',
      2: 'product',
      3: 'serialNumber',
      4: 'timeCreated',
      8: 'productName'
    },
    // DEVICE_INFO (23)
    23: {
      0: 'deviceIndex',
      2: 'manufacturer',
      4: 'product',
      27: 'productName',
      253: 'timestamp'
    },
    // SPORT (12)
    12: {
      0: 'sport',
      1: 'subSport',
      3: 'name'
    },
    // EVENT (21)
    21: {
      0: 'event',
      1: 'eventType',
      2: 'eventGroup',
      253: 'timestamp'
    },
    // SESSION (18)
    18: {
      253: 'timestamp',
      2: 'startTime',
      // 3: 'timestamp', // Duplicate - field 3 in SESSION is non-standard
      4: 'messageIndex',
      5: 'sport',
      6: 'subSport',
      7: 'totalElapsedTime',
      8: 'totalTimerTime',
      9: 'totalDistance',
      10: 'totalCycles',
      11: 'totalCalories',
      13: 'avgSpeed',
      14: 'maxSpeed',
      15: 'avgHeartRate',
      16: 'maxHeartRate',
      17: 'avgCadence',
      18: 'maxCadence',
      19: 'totalAscent',
      24: 'totalDescent',
      22: 'avgTemperature',
      23: 'maxTemperature',
      134: 'totalActiveTime',
      64: 'event',
      65: 'eventType',
      254: 'messageIndex'
    },
    // LAP (19)
    19: {
      254: 'messageIndex',
      0: 'lapTrigger',
      1: 'eventType',
      24: 'event',
      2: 'timestamp',
      3: 'startTime',
      7: 'totalDistance',
      8: 'totalTimerTime',
      9: 'totalElapsedTime',
      13: 'avgSpeed',
      15: 'avgHeartRate',
      3: 'startPositionLat',
      4: 'startPositionLong',
      5: 'endPositionLat',
      6: 'endPositionLong'
    },
    // RECORD (20)
    20: {
      253: 'timestamp',
      0: 'positionLat',
      1: 'positionLong',
      3: 'distance',
      4: 'heartRate',
      5: 'cadence',
      6: 'speed',
      7: 'enhancedSpeed',
      8: 'power',
      9: 'enhancedAltitude',
      10: 'temperature',
      11: 'leftRightBalance',
      12: 'gpsAccuracy',
      13: 'enhancedSpeed',
      14: 'verticalSpeed',
      15: 'stanceTime',
      16: 'stanceTimeBalance',
      17: 'stepLength',
      85: 'altitude'
    },
    // ACTIVITY (34)
    34: {
      253: 'timestamp',
      0: 'totalTimerTime',
      1: 'numSessions',
      2: 'type',
      3: 'event',
      4: 'eventType',
      5: 'localTimestamp'
    }
  };

  return fieldMap[mesgNum]?.[fieldNum];
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const form = new IncomingForm({ multiples: false });
  form.parse(req, (err, fields, files) => {
    if (err) {
      return res.status(400).json({ error: 'Gagal memproses upload file.' });
    }

    try {
      const fileObj = Array.isArray(files.gpx) ? files.gpx[0] : files.gpx;
      if (!fileObj || !fileObj.filepath) {
        return res.status(400).json({ error: 'File GPX/FIT wajib diunggah.' });
      }

      const originalFilename = fileObj.originalFilename || 'track.gpx';
      const isFit = originalFilename.toLowerCase().endsWith('.fit');
      const fileBuffer = fs.readFileSync(fileObj.filepath);

      // Parse options from fields
      const name = Array.isArray(fields.name) ? fields.name[0] : fields.name;
      const type = Array.isArray(fields.type) ? fields.type[0] : fields.type;
      const creator = Array.isArray(fields.creator) ? fields.creator[0] : fields.creator;
      const trimDistanceKm = Array.isArray(fields.trimDistanceKm) ? fields.trimDistanceKm[0] : fields.trimDistanceKm;
      // FIT timestamp editing options
      const fitNewStartTime = Array.isArray(fields.fitNewStartTime) ? fields.fitNewStartTime[0] : fields.fitNewStartTime;

      let result;
      let outputFilename;

      if (isFit) {
        // Handle FIT file
        if (!fitNewStartTime) {
          // Just return info about the FIT file - find earliest timestamp
          const fitResult = readFitMessages(fileBuffer);
          let earliestRecordTime = null;
          for (const msg of fitResult.messages) {
            if (msg.globalMessageNumber === 20 && msg.fields) {
              for (const field of msg.fields) {
                if (field.fieldNumber === 253 && field.bytes) {
                  const buf = Buffer.from(field.bytes.buffer, field.bytes.byteOffset, field.bytes.byteLength);
                  const fitTime = buf.readUInt32LE(0);
                  if (fitTime !== 0xFFFFFFFF) {
                    const recordMs = fromFitTimestamp(fitTime).getTime();
                    if (earliestRecordTime === null || recordMs < earliestRecordTime) {
                      earliestRecordTime = recordMs;
                    }
                  }
                }
              }
            }
          }

          return res.status(200).json({
            ok: true,
            isFit: true,
            fitInfo: {
              earliestTimestamp: earliestRecordTime ? new Date(earliestRecordTime).toISOString() : null,
              earliestTimestampLocal: earliestRecordTime ? new Date(earliestRecordTime).toLocaleString() : null
            },
            filename: originalFilename
          });
        }

        // Edit timestamps
        const newStartDate = new Date(fitNewStartTime);
        if (isNaN(newStartDate.getTime())) {
          throw new Error('Invalid new start time');
        }

        // Get original start time from FIT
        const fitResult = readFitMessages(fileBuffer);
        let earliestRecordTime = null;
        for (const msg of fitResult.messages) {
          if (msg.globalMessageNumber === 20 && msg.fields) {
            for (const field of msg.fields) {
              if (field.fieldNumber === 253 && field.bytes) {
                const buf = Buffer.from(field.bytes.buffer, field.bytes.byteOffset, field.bytes.byteLength);
                const fitTime = buf.readUInt32LE(0);
                if (fitTime !== 0xFFFFFFFF) {
                  const recordMs = fromFitTimestamp(fitTime).getTime();
                  if (earliestRecordTime === null || recordMs < earliestRecordTime) {
                    earliestRecordTime = recordMs;
                  }
                }
              }
            }
          }
        }

        if (earliestRecordTime === null) {
          throw new Error('Could not find activity start time in FIT file');
        }

        const originalStartDate = new Date(earliestRecordTime);
        const modifiedBuffer = editFITTimestamps(fileBuffer, {
          newStartTime: newStartDate,
          originalStartTime: originalStartDate
        });

        outputFilename = originalFilename.replace(/\.fit$/i, '_edited.fit');

        res.status(200);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);
        res.setHeader('Content-Length', modifiedBuffer.length);
        return res.end(modifiedBuffer);
      } else {
        // Handle GPX file (existing logic)
        const xml = fileBuffer.toString('utf8');

        const options = {};
        if (name !== undefined && name !== '') options.name = name;
        if (type !== undefined && type !== '') options.type = type;
        if (creator !== undefined && creator !== '') options.creator = creator;
        if (trimDistanceKm !== undefined && trimDistanceKm !== '') {
          const val = Number(trimDistanceKm);
          if (Number.isFinite(val) && val > 0) options.trimDistanceKm = val;
        }

        result = editGPXFromXML(xml, options);

        outputFilename = originalFilename.replace(/\.gpx$/i, '_edited.gpx');

        return res.status(200).json({
          ok: true,
          xml: result.xml,
          summary: result.summary,
          filename: outputFilename
        });
      }
    } catch (e) {
      return res.status(400).json({ error: e.message || 'Gagal memproses file.' });
    }
  });
};