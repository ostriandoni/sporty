const fs = require('fs');
const { IncomingForm } = require('formidable');
const { XMLParser, XMLBuilder } = require('fast-xml-parser');
const { readFitMessages } = require('fit-file-parser');
const { Encoder } = require('@garmin/fitsdk');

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

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function mapSportToFitEnum(sportStr) {
  if (!sportStr) return null;
  const s = String(sportStr).toLowerCase().trim();
  const map = {
    running: 1,
    cycling: 2,
    walking: 11,
    hiking: 17,
    swimming: 5,
    other: 0
  };
  return s in map ? map[s] : 0;
}

function mapFitEnumToSport(enumVal) {
  const map = {
    1: 'running',
    2: 'cycling',
    11: 'walking',
    17: 'hiking',
    5: 'swimming',
    0: 'other'
  };
  return map[enumVal] || '';
}

function semicirclesToDeg(sc) {
  return sc * (180 / 2147483648);
}

function degToSemicircles(deg) {
  return Math.round(deg * (2147483648 / 180));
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
    current.distance =
      previous.distance + haversine(previous.lat, previous.lon, current.lat, current.lon);
  }

  return { gpx, points };
}

function editGPXFromXML(xml, options) {
  const { gpx, points } = parseTrackPointsFromXML(xml);
  const totalDistance = points[points.length - 1].distance;
  const totalDistanceKm = totalDistance / 1000;

  // 1. Shift start timestamp if requested
  if (options.newStartTime) {
    const newStartMs = new Date(options.newStartTime).getTime();
    if (isNaN(newStartMs)) {
      throw new Error('Invalid new start time');
    }
    const originalStartMs = points[0].originalTime;
    const deltaMs = newStartMs - originalStartMs;

    function shiftAllTimes(nodes) {
      if (!Array.isArray(nodes)) return;
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        if (node.time && Array.isArray(node.time)) {
          const raw =
            typeof node.time[0] === 'object' && node.time[0] !== null
              ? node.time[0]['#text']
              : node.time[0];
          const parsed = new Date(raw).getTime();
          if (!isNaN(parsed)) {
            const shiftedIso = new Date(parsed + deltaMs).toISOString();
            if (typeof node.time[0] === 'object' && node.time[0] !== null && '#text' in node.time[0]) {
              node.time[0]['#text'] = shiftedIso;
            } else {
              node.time[0] = shiftedIso;
            }
          }
        }
        for (const key of Object.keys(node)) {
          if (key !== ':@' && Array.isArray(node[key])) {
            shiftAllTimes(node[key]);
          }
        }
      }
    }
    shiftAllTimes(gpx);

    // Update cached times in points array for accurate trim interpolation
    for (const pt of points) {
      pt.originalTime += deltaMs;
    }
  }

  // 2. Edit name and type
  if (options.name !== undefined || options.type !== undefined) {
    function updateNameType(nodes) {
      if (!Array.isArray(nodes)) return;
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        if (node.trk) {
          const trkKey = Object.keys(node).find((k) => k === 'trk' || k.endsWith(':trk'));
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

  // 3. Edit creator attribute (only on root <gpx> element)
  if (options.creator !== undefined) {
    for (const node of gpx) {
      if (node && typeof node === 'object' && node.gpx) {
        if (!node[':@']) node[':@'] = {};
        node[':@']['@_creator'] = options.creator;
      }
    }
  }

  // 4. Trim distance
  if (
    options.trimDistanceKm !== undefined &&
    options.trimDistanceKm > 0 &&
    options.trimDistanceKm < totalDistanceKm
  ) {
    const targetDistance = options.trimDistanceKm * 1000;

    let cutIndex = points.length - 1;
    for (let i = 0; i < points.length; i++) {
      if (points[i].distance >= targetDistance) {
        cutIndex = i;
        break;
      }
    }

    if (cutIndex > 0 && cutIndex < points.length) {
      const prev = points[cutIndex - 1];
      const curr = points[cutIndex];
      const segDist = curr.distance - prev.distance;
      const ratio = segDist > 0 ? (targetDistance - prev.distance) / segDist : 0;

      const interpolatedLat = prev.lat + (curr.lat - prev.lat) * ratio;
      const interpolatedLon = prev.lon + (curr.lon - prev.lon) * ratio;
      const interpolatedTime = prev.originalTime + (curr.originalTime - prev.originalTime) * ratio;

      const clonedNode = JSON.parse(JSON.stringify(curr.node));
      const attributes = clonedNode[':@'] || {};
      attributes['@_lat'] = interpolatedLat.toFixed(7);
      attributes['@_lon'] = interpolatedLon.toFixed(7);
      clonedNode[':@'] = attributes;

      const timeNode = clonedNode.trkpt?.find((child) => child && child.time);
      if (timeNode) {
        const isoString = new Date(interpolatedTime).toISOString();
        if (
          typeof timeNode.time[0] === 'object' &&
          timeNode.time[0] !== null &&
          '#text' in timeNode.time[0]
        ) {
          timeNode.time[0]['#text'] = isoString;
        } else {
          timeNode.time[0] = isoString;
        }
      }

      points[cutIndex] = {
        ...curr,
        node: clonedNode,
        lat: interpolatedLat,
        lon: interpolatedLon,
        originalTime: interpolatedTime,
        distance: targetDistance
      };
      points.length = cutIndex + 1;
    } else {
      points.length = cutIndex + 1;
    }

    let replaced = false;
    function replaceTrackPointsInTrk(nodes) {
      if (!Array.isArray(nodes) || replaced) return;
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        if (node.trkseg && !replaced) {
          const nonTrkpt = node.trkseg.filter((child) => !child || !child.trkpt);
          const trimmedNodes = points.map((p) => p.node);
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
      newDistanceKm: options.trimDistanceKm
        ? Number(options.trimDistanceKm.toFixed(2))
        : Number(totalDistanceKm.toFixed(2)),
      ...(options.name !== undefined && { name: options.name }),
      ...(options.type !== undefined && { type: options.type }),
      ...(options.creator !== undefined && { creator: options.creator }),
      ...(options.newStartTime && { newStartTime: options.newStartTime })
    }
  };
}

/**
 * Decode raw FIT fields into a plain JS object mapped by FIT SDK field names
 */
function decodeFitMessageToObject(msg) {
  const mesgNum = msg.globalMessageNumber;
  const fields = msg.fields || [];
  const obj = { mesgNum };

  for (const field of fields) {
    const fieldNum = field.fieldNumber;
    if (!field.bytes) continue;

    const buf = Buffer.from(
      field.bytes.buffer,
      field.bytes.byteOffset,
      field.bytes.byteLength
    );
    let value = null;

    if (field.baseType === 134 || field.baseType === 140 || field.baseType === 6) {
      value = buf.readUInt32LE(0);
    } else if (field.baseType === 133) {
      value = buf.readInt32LE(0);
    } else if (field.baseType === 132 || field.baseType === 4) {
      value = buf.readUInt16LE(0);
    } else if (field.baseType === 131 || field.baseType === 3) {
      value = buf.readInt16LE(0);
    } else if (field.baseType === 136) {
      value = buf.readFloatLE(0);
    } else if (field.baseType === 7) {
      value = buf.toString('utf-8').replace(/\0+$/, '');
    } else if (field.baseType === 0 || field.baseType === 2) {
      value = buf[0];
    } else if (field.baseType === 1) {
      value = buf.readInt8(0);
    } else {
      value = buf;
    }

    const fieldName = getFitFieldName(mesgNum, fieldNum);
    if (fieldName && value !== null) {
      obj[fieldName] = value;
    }
  }

  return obj;
}

/**
 * Inspect FIT file metadata for Basic Editor UI
 */
function inspectFITFile(fitBuffer) {
  const fitResult = readFitMessages(fitBuffer);
  let earliestRecordTime = null;
  let maxRecordDistanceM = 0;
  let sessionDistanceM = null;
  let sportName = '';
  let sportEnum = null;
  let creatorName = '';

  for (const msg of fitResult.messages) {
    const decoded = decodeFitMessageToObject(msg);

    if (decoded.mesgNum === 20) {
      // RECORD
      if (decoded.timestamp && decoded.timestamp !== 0xffffffff) {
        const ms = fromFitTimestamp(decoded.timestamp).getTime();
        if (earliestRecordTime === null || ms < earliestRecordTime) {
          earliestRecordTime = ms;
        }
      }
      if (typeof decoded.distance === 'number' && decoded.distance !== 0xffffffff) {
        // FIT distance is scaled by 100 (cm -> m)
        const distM = decoded.distance / 100;
        if (distM > maxRecordDistanceM) {
          maxRecordDistanceM = distM;
        }
      }
    } else if (decoded.mesgNum === 18) {
      // SESSION
      if (
        earliestRecordTime === null &&
        decoded.startTime &&
        decoded.startTime !== 0xffffffff
      ) {
        earliestRecordTime = fromFitTimestamp(decoded.startTime).getTime();
      }
      if (typeof decoded.totalDistance === 'number' && decoded.totalDistance !== 0xffffffff) {
        sessionDistanceM = decoded.totalDistance / 100;
      }
      if (typeof decoded.sport === 'number') {
        sportEnum = decoded.sport;
      }
    } else if (decoded.mesgNum === 12) {
      // SPORT
      if (decoded.name) sportName = decoded.name;
      if (typeof decoded.sport === 'number' && sportEnum === null) {
        sportEnum = decoded.sport;
      }
    } else if (decoded.mesgNum === 0 || decoded.mesgNum === 23) {
      // FILE_ID or DEVICE_INFO
      if (decoded.productName && !creatorName) {
        creatorName = decoded.productName;
      }
    }
  }

  const totalDistanceM = sessionDistanceM !== null && sessionDistanceM > 0 ? sessionDistanceM : maxRecordDistanceM;

  return {
    earliestTimestamp: earliestRecordTime ? new Date(earliestRecordTime).toISOString() : null,
    earliestTimestampLocal: earliestRecordTime ? new Date(earliestRecordTime).toLocaleString() : null,
    totalDistanceKm: Number((totalDistanceM / 1000).toFixed(3)),
    name: sportName || (sportEnum !== null ? mapFitEnumToSport(sportEnum).replace(/^\w/, (c) => c.toUpperCase()) : ''),
    sport: sportEnum !== null ? mapFitEnumToSport(sportEnum) : '',
    creator: creatorName
  };
}

/**
 * Edit FIT file: shift timestamps, trim distance, update name, sport type, and creator
 */
function editFITFile(fitBuffer, options) {
  const result = readFitMessages(fitBuffer);
  const supportedMesgNums = new Set([0, 12, 18, 19, 20, 21, 23, 34]);

  const decodedMessages = [];
  for (const msg of result.messages) {
    if (supportedMesgNums.has(msg.globalMessageNumber)) {
      decodedMessages.push(decodeFitMessageToObject(msg));
    }
  }

  // Find reference start time (earliest RECORD timestamp or SESSION startTime)
  let referenceTimeMs = null;
  for (const m of decodedMessages) {
    if (m.mesgNum === 20 && m.timestamp && m.timestamp !== 0xffffffff) {
      const ms = fromFitTimestamp(m.timestamp).getTime();
      if (referenceTimeMs === null || ms < referenceTimeMs) {
        referenceTimeMs = ms;
      }
    }
  }
  if (referenceTimeMs === null) {
    const sess = decodedMessages.find((m) => m.mesgNum === 18 && m.startTime && m.startTime !== 0xffffffff);
    if (sess) {
      referenceTimeMs = fromFitTimestamp(sess.startTime).getTime();
    }
  }

  // 1. Compute timestamp shift delta (in seconds) if newStartTime is provided
  let deltaSec = 0;
  if (options.newStartTime) {
    const newStartMs =
      options.newStartTime instanceof Date
        ? options.newStartTime.getTime()
        : new Date(options.newStartTime).getTime();
    if (isNaN(newStartMs)) {
      throw new Error('Invalid new start time');
    }
    if (referenceTimeMs === null) {
      throw new Error('Could not find activity start time in FIT file');
    }
    deltaSec = Math.round((newStartMs - referenceTimeMs) / 1000);
  }

  if (deltaSec !== 0) {
    for (const m of decodedMessages) {
      if (typeof m.timestamp === 'number' && m.timestamp !== 0xffffffff && m.timestamp > 0) {
        m.timestamp += deltaSec;
      }
      if (typeof m.startTime === 'number' && m.startTime !== 0xffffffff && m.startTime > 0) {
        m.startTime += deltaSec;
      }
      if (typeof m.timeCreated === 'number' && m.timeCreated !== 0xffffffff && m.timeCreated > 0) {
        m.timeCreated += deltaSec;
      }
      if (typeof m.localTimestamp === 'number' && m.localTimestamp !== 0xffffffff && m.localTimestamp > 0) {
        m.localTimestamp += deltaSec;
      }
    }
  }

  // 2. Trim distance if requested
  if (options.trimDistanceKm !== undefined && options.trimDistanceKm > 0) {
    const targetDistM = options.trimDistanceKm * 1000;
    const targetDistRaw = Math.round(targetDistM * 100); // FIT distance unit = cm

    const recordIndices = [];
    decodedMessages.forEach((m, idx) => {
      if (m.mesgNum === 20) recordIndices.push(idx);
    });

    if (recordIndices.length >= 2) {
      // Ensure every record has a distance value (fallback to haversine if missing)
      let prevLat = null;
      let prevLon = null;
      let runningDistM = 0;

      for (const idx of recordIndices) {
        const rec = decodedMessages[idx];
        const hasCoord =
          typeof rec.positionLat === 'number' &&
          rec.positionLat !== 0x7fffffff &&
          typeof rec.positionLong === 'number' &&
          rec.positionLong !== 0x7fffffff;

        if (typeof rec.distance === 'number' && rec.distance !== 0xffffffff) {
          runningDistM = rec.distance / 100;
        } else if (hasCoord) {
          const lat = semicirclesToDeg(rec.positionLat);
          const lon = semicirclesToDeg(rec.positionLong);
          if (prevLat !== null) {
            runningDistM += haversine(prevLat, prevLon, lat, lon);
          }
          rec.distance = Math.round(runningDistM * 100);
        }

        if (hasCoord) {
          prevLat = semicirclesToDeg(rec.positionLat);
          prevLon = semicirclesToDeg(rec.positionLong);
        }
      }

      const lastRec = decodedMessages[recordIndices[recordIndices.length - 1]];
      const totalDistM = (lastRec.distance || 0) / 100;

      if (targetDistM < totalDistM) {
        let cutPos = recordIndices.length - 1;
        for (let i = 0; i < recordIndices.length; i++) {
          const dM = (decodedMessages[recordIndices[i]].distance || 0) / 100;
          if (dM >= targetDistM) {
            cutPos = i;
            break;
          }
        }

        // Interpolate final record point to match targetDistance
        if (cutPos > 0) {
          const prevRec = decodedMessages[recordIndices[cutPos - 1]];
          const currRec = decodedMessages[recordIndices[cutPos]];
          const prevD = (prevRec.distance || 0) / 100;
          const currD = (currRec.distance || 0) / 100;
          const segD = currD - prevD;
          const ratio = segD > 0 ? Math.max(0, Math.min(1, (targetDistM - prevD) / segD)) : 0;

          if (
            typeof prevRec.positionLat === 'number' &&
            typeof currRec.positionLat === 'number' &&
            prevRec.positionLat !== 0x7fffffff &&
            currRec.positionLat !== 0x7fffffff
          ) {
            currRec.positionLat = Math.round(
              prevRec.positionLat + (currRec.positionLat - prevRec.positionLat) * ratio
            );
            currRec.positionLong = Math.round(
              prevRec.positionLong + (currRec.positionLong - prevRec.positionLong) * ratio
            );
          }

          if (typeof prevRec.timestamp === 'number' && typeof currRec.timestamp === 'number') {
            currRec.timestamp = Math.round(
              prevRec.timestamp + (currRec.timestamp - prevRec.timestamp) * ratio
            );
          }

          currRec.distance = targetDistRaw;
        }

        const keepRecordIdxSet = new Set(recordIndices.slice(0, cutPos + 1));
        const keptRecords = recordIndices
          .slice(0, cutPos + 1)
          .map((idx) => decodedMessages[idx]);

        // Recalculate summary stats from keptRecords
        const firstKept = keptRecords[0];
        const lastKept = keptRecords[keptRecords.length - 1];
        const newEndTimestamp = lastKept.timestamp;
        const newDurationSec = Math.max(1, (lastKept.timestamp || 0) - (firstKept.timestamp || 0));
        const newDurationMs = newDurationSec * 1000;
        const avgSpeedRaw = Math.round((targetDistM / newDurationSec) * 1000); // mm/s

        let maxSpeedRaw = 0;
        let hrSum = 0;
        let hrCount = 0;
        let maxHr = 0;
        let ascentM = 0;
        let descentM = 0;
        let prevAlt = null;

        for (const r of keptRecords) {
          const spd = r.enhancedSpeed || r.speed || 0;
          if (spd !== 0xffffffff && spd !== 0xffff && spd > maxSpeedRaw) {
            maxSpeedRaw = spd;
          }
          if (typeof r.heartRate === 'number' && r.heartRate > 0 && r.heartRate < 255) {
            hrSum += r.heartRate;
            hrCount++;
            if (r.heartRate > maxHr) maxHr = r.heartRate;
          }
          const rawAlt =
            typeof r.enhancedAltitude === 'number' && r.enhancedAltitude !== 0xffffffff
              ? r.enhancedAltitude / 5 - 500
              : typeof r.altitude === 'number' && r.altitude !== 0xffff
                ? r.altitude / 5 - 500
                : null;
          if (rawAlt !== null) {
            if (prevAlt !== null) {
              const diff = rawAlt - prevAlt;
              if (diff > 0) ascentM += diff;
              else descentM += Math.abs(diff);
            }
            prevAlt = rawAlt;
          }
        }

        const avgHr = hrCount > 0 ? Math.round(hrSum / hrCount) : null;

        // Filter out trimmed records & update LAP / SESSION / ACTIVITY messages
        const filteredMessages = [];
        let lapReplaced = false;

        for (let i = 0; i < decodedMessages.length; i++) {
          const m = decodedMessages[i];
          if (m.mesgNum === 20) {
            if (keepRecordIdxSet.has(i)) {
              filteredMessages.push(m);
            }
            continue;
          }

          if (m.mesgNum === 19) {
            // Consolidate into a single updated LAP matching the trimmed track
            if (!lapReplaced) {
              m.messageIndex = 0;
              m.startTime = firstKept.timestamp;
              m.timestamp = newEndTimestamp;
              m.totalDistance = targetDistRaw;
              m.totalTimerTime = newDurationMs;
              m.totalElapsedTime = newDurationMs;
              m.avgSpeed = avgSpeedRaw;
              if (maxSpeedRaw > 0) m.maxSpeed = maxSpeedRaw;
              if (avgHr !== null) m.avgHeartRate = avgHr;
              if (maxHr > 0) m.maxHeartRate = maxHr;
              if (typeof firstKept.positionLat === 'number') m.startPositionLat = firstKept.positionLat;
              if (typeof firstKept.positionLong === 'number') m.startPositionLong = firstKept.positionLong;
              if (typeof lastKept.positionLat === 'number') m.endPositionLat = lastKept.positionLat;
              if (typeof lastKept.positionLong === 'number') m.endPositionLong = lastKept.positionLong;
              filteredMessages.push(m);
              lapReplaced = true;
            }
            continue;
          }

          if (m.mesgNum === 18) {
            // SESSION
            m.startTime = firstKept.timestamp;
            m.timestamp = newEndTimestamp;
            m.totalDistance = targetDistRaw;
            m.totalTimerTime = newDurationMs;
            m.totalElapsedTime = newDurationMs;
            if ('totalActiveTime' in m) m.totalActiveTime = newDurationMs;
            m.avgSpeed = avgSpeedRaw;
            if (maxSpeedRaw > 0) m.maxSpeed = maxSpeedRaw;
            if (avgHr !== null) m.avgHeartRate = avgHr;
            if (maxHr > 0) m.maxHeartRate = maxHr;
            if (ascentM > 0) m.totalAscent = Math.round(ascentM);
            if (descentM > 0) m.totalDescent = Math.round(descentM);
            m.numLaps = 1;
          }

          if (m.mesgNum === 34) {
            // ACTIVITY
            m.timestamp = newEndTimestamp;
            m.totalTimerTime = newDurationMs;
          }

          filteredMessages.push(m);
        }

        decodedMessages.length = 0;
        decodedMessages.push(...filteredMessages);
      }
    }
  }

  // 3. Edit Sport Type & Activity Name
  const sportEnum = options.type !== undefined ? mapSportToFitEnum(options.type) : null;
  if (sportEnum !== null || options.name !== undefined) {
    let hasSportMsg = false;

    for (const m of decodedMessages) {
      if (m.mesgNum === 18) {
        // SESSION
        if (sportEnum !== null) {
          m.sport = sportEnum;
          m.subSport = 0;
        }
      } else if (m.mesgNum === 19) {
        // LAP
        if (sportEnum !== null) {
          m.sport = sportEnum;
        }
      } else if (m.mesgNum === 12) {
        // SPORT
        hasSportMsg = true;
        if (sportEnum !== null) m.sport = sportEnum;
        if (options.name !== undefined) m.name = options.name;
      }
    }

    // If FIT file didn't have a SPORT message (12), insert one right after FILE_ID (0)
    if (!hasSportMsg) {
      const sessionMsg = decodedMessages.find((m) => m.mesgNum === 18);
      const sportMsg = {
        mesgNum: 12,
        sport: sportEnum !== null ? sportEnum : sessionMsg?.sport ?? 1,
        subSport: 0,
        ...(options.name !== undefined && { name: options.name })
      };
      const fileIdIdx = decodedMessages.findIndex((m) => m.mesgNum === 0);
      decodedMessages.splice(fileIdIdx >= 0 ? fileIdIdx + 1 : 0, 0, sportMsg);
    }
  }

  // 4. Edit Creator / Device Name
  if (options.creator !== undefined) {
    let hasDeviceInfo = false;
    for (const m of decodedMessages) {
      if (m.mesgNum === 0) {
        // FILE_ID
        m.productName = options.creator;
      } else if (m.mesgNum === 23) {
        // DEVICE_INFO
        hasDeviceInfo = true;
        m.productName = options.creator;
      }
    }

    if (!hasDeviceInfo) {
      const fileIdIdx = decodedMessages.findIndex((m) => m.mesgNum === 0);
      const firstRec = decodedMessages.find((m) => m.mesgNum === 20);
      const devMsg = {
        mesgNum: 23,
        deviceIndex: 0,
        productName: options.creator,
        ...(firstRec?.timestamp && { timestamp: firstRec.timestamp })
      };
      decodedMessages.splice(fileIdIdx >= 0 ? fileIdIdx + 1 : 0, 0, devMsg);
    }
  }

  // Encode modified FIT messages
  const encoder = new Encoder();
  for (const fieldObj of decodedMessages) {
    encoder.writeMesg(fieldObj);
  }

  const buffer = Buffer.from(encoder.close());
  // Fix protocol version: SDK writes 2, should be 32 (0x20 for FIT protocol 2.0)
  buffer[1] = 0x20;

  // Recalculate header & file CRC
  const CRC_TABLE = [
    0, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
    0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400
  ];
  function calcCRC(bytes, len) {
    let crc = 0;
    for (let i = 0; i < len; i++) {
      const byte = bytes[i];
      crc = (crc >>> 4) ^ CRC_TABLE[crc & 15] ^ CRC_TABLE[byte & 15];
      crc = (crc >>> 4) ^ CRC_TABLE[crc & 15] ^ CRC_TABLE[byte >>> 4];
    }
    return crc & 0xffff;
  }

  const headerCRC = calcCRC(buffer, 12);
  buffer[12] = headerCRC & 0xff;
  buffer[13] = (headerCRC >> 8) & 0xff;

  const dataEnd = 14 + buffer.readUInt32LE(4);
  const fileCRC = calcCRC(buffer, dataEnd);
  buffer[dataEnd] = fileCRC & 0xff;
  buffer[dataEnd + 1] = (fileCRC >> 8) & 0xff;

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
      20: 'totalDescent',
      22: 'avgTemperature',
      23: 'maxTemperature',
      25: 'numLaps',
      134: 'totalActiveTime',
      254: 'messageIndex'
    },
    // LAP (19)
    19: {
      254: 'messageIndex',
      253: 'timestamp',
      0: 'event',
      1: 'eventType',
      2: 'startTime',
      3: 'startPositionLat',
      4: 'startPositionLong',
      5: 'endPositionLat',
      6: 'endPositionLong',
      7: 'totalElapsedTime',
      8: 'totalTimerTime',
      9: 'totalDistance',
      13: 'avgSpeed',
      14: 'maxSpeed',
      15: 'avgHeartRate',
      16: 'maxHeartRate',
      24: 'lapTrigger',
      25: 'sport'
    },
    // RECORD (20)
    20: {
      253: 'timestamp',
      0: 'positionLat',
      1: 'positionLong',
      2: 'altitude',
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
      14: 'verticalSpeed',
      15: 'stanceTime',
      16: 'stanceTimeBalance',
      17: 'stepLength'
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

      const getField = (key) => (Array.isArray(fields[key]) ? fields[key][0] : fields[key]);

      const inspectOnly = getField('inspectOnly') === 'true';
      const name = getField('name');
      const type = getField('type');
      const creator = getField('creator');
      const trimDistanceKm = getField('trimDistanceKm');
      const newStartTime = getField('newStartTime') || getField('fitNewStartTime');

      const options = {};
      if (name !== undefined && name !== '') options.name = name;
      if (type !== undefined && type !== '') options.type = type;
      if (creator !== undefined && creator !== '') options.creator = creator;
      if (trimDistanceKm !== undefined && trimDistanceKm !== '') {
        const val = Number(trimDistanceKm);
        if (Number.isFinite(val) && val > 0) options.trimDistanceKm = val;
      }
      if (newStartTime !== undefined && newStartTime !== '') {
        options.newStartTime = newStartTime;
      }

      if (isFit) {
        const hasAnyEditOption = Object.keys(options).length > 0;

        // Inspect mode (when file is first selected in UI or no edit parameters passed)
        if (inspectOnly || !hasAnyEditOption) {
          const fitInfo = inspectFITFile(fileBuffer);
          return res.status(200).json({
            ok: true,
            isFit: true,
            fitInfo,
            filename: originalFilename
          });
        }

        // Apply all requested edits to FIT file
        const modifiedBuffer = editFITFile(fileBuffer, options);
        const outputFilename = originalFilename.replace(/\.fit$/i, '_edited.fit');

        res.status(200);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);
        res.setHeader('Content-Length', modifiedBuffer.length);
        return res.end(modifiedBuffer);
      } else {
        // Apply all requested edits to GPX file
        const xml = fileBuffer.toString('utf8');
        const result = editGPXFromXML(xml, options);
        const outputFilename = originalFilename.replace(/\.gpx$/i, '_edited.gpx');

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
