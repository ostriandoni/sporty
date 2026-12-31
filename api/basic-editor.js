const fs = require('fs');
const { IncomingForm } = require('formidable');
const { XMLParser, XMLBuilder } = require('fast-xml-parser');

// @garmin/fitsdk is ESM-only - use dynamic import
let fitsdk = null;
async function getFitSDK() {
  if (!fitsdk) {
    fitsdk = await import('@garmin/fitsdk');
  }
  return fitsdk;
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

function normalizeSportString(sportVal) {
  if (sportVal === undefined || sportVal === null) return '';
  if (typeof sportVal === 'number') {
    const numMap = {
      1: 'running',
      2: 'cycling',
      11: 'walking',
      17: 'hiking',
      5: 'swimming',
      0: 'other'
    };
    return numMap[sportVal] || 'other';
  }
  const s = String(sportVal).toLowerCase().trim();
  if (['running', 'cycling', 'walking', 'hiking', 'swimming', 'other'].includes(s)) {
    return s;
  }
  return 'other';
}

function semicirclesToDeg(sc) {
  return sc * (180 / 2147483648);
}

// ============================================================================
// GPX PARSER & EDITOR
// ============================================================================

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

function parseNewStartTimeMs(raw) {
  if (typeof raw !== 'string') return new Date(raw).getTime();
  const trimmed = raw.trim();
  // Treat naive datetime-local values (without Z or +/-HH:MM offset) as literal UTC
  // so inputting 10:00 writes 10:00:00.000Z regardless of server timezone.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)) {
    return new Date(`${trimmed.replace(' ', 'T')}Z`).getTime();
  }
  return new Date(trimmed).getTime();
}

function editGPXFromXML(xml, options) {
  const { gpx, points } = parseTrackPointsFromXML(xml);
  const totalDistance = points[points.length - 1].distance;
  const totalDistanceKm = totalDistance / 1000;

  // 1. Shift start timestamp if requested
  if (options.newStartTime) {
    const newStartMs = parseNewStartTimeMs(options.newStartTime);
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
        const trkKey = Object.keys(node).find((k) => k === 'trk' || k.endsWith(':trk'));
        if (trkKey && Array.isArray(node[trkKey])) {
          const children = node[trkKey];

          if (options.name !== undefined) {
            const nameItem = children.find(
              (c) => c && typeof c === 'object' && Object.prototype.hasOwnProperty.call(c, 'name')
            );
            if (nameItem) {
              nameItem.name = [{ '#text': String(options.name) }];
            } else {
              children.unshift(
                { name: [{ '#text': String(options.name) }] },
                { '#text': '\n\t\t' }
              );
            }
          }

          if (options.type !== undefined && String(options.type).trim() !== '') {
            const cleanType = String(options.type).trim();
            const typeItem = children.find(
              (c) => c && typeof c === 'object' && Object.prototype.hasOwnProperty.call(c, 'type')
            );
            if (typeItem) {
              typeItem.type = [{ '#text': cleanType }];
            } else {
              const nameIdx = children.findIndex(
                (c) => c && typeof c === 'object' && Object.prototype.hasOwnProperty.call(c, 'name')
              );
              const newTypeNode = { type: [{ '#text': cleanType }] };
              if (nameIdx >= 0) {
                children.splice(nameIdx + 1, 0, { '#text': '\n\t\t' }, newTypeNode);
              } else {
                children.unshift(newTypeNode, { '#text': '\n\t\t' });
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

  // 3. Edit creator attribute on root <gpx>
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
          const nonTrkpt = node.trkseg.filter((child) => {
            if (!child || typeof child !== 'object' || child.trkpt) return false;
            if ('#text' in child && String(child['#text']).trim() === '') return false;
            return true;
          });
          const formattedNodes = [];
          for (const p of points) {
            formattedNodes.push({ '#text': '\n\t\t\t' }, p.node);
          }
          formattedNodes.push({ '#text': '\n\t\t' });
          node.trkseg = [...nonTrkpt, ...formattedNodes];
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

  // 5. Remove elevation (<ele>) tags if requested
  if (options.removeEle) {
    function removeEleTags(nodes) {
      if (!Array.isArray(nodes)) return;
      for (let i = nodes.length - 1; i >= 0; i--) {
        const node = nodes[i];
        if (!node || typeof node !== 'object') continue;
        // Check if this node is an ele element (has 'ele' as a key)
        if (Object.prototype.hasOwnProperty.call(node, 'ele')) {
          // Remove this element from the array
          nodes.splice(i, 1);
          continue;
        }
        // Recurse into child arrays
        for (const key of Object.keys(node)) {
          if (key !== ':@' && Array.isArray(node[key])) {
            removeEleTags(node[key]);
          }
        }
      }
    }
    removeEleTags(gpx);
  }

  const builder = new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    format: false
  });

  const output = builder.build(gpx);

  return {
    xml: output,
    startTimeMs: points[0]?.originalTime ?? null,
    summary: {
      trackPoints: points.length,
      originalDistanceKm: Number(totalDistanceKm.toFixed(2)),
      newDistanceKm: options.trimDistanceKm
        ? Number(options.trimDistanceKm.toFixed(2))
        : Number(totalDistanceKm.toFixed(2)),
      ...(options.name !== undefined && { name: options.name }),
      ...(options.type !== undefined && { type: options.type }),
      ...(options.creator !== undefined && { creator: options.creator }),
      ...(options.removeEle && { removedElevation: true }),
      ...(options.creator !== undefined && { creator: options.creator }),
      ...(options.newStartTime && { newStartTime: options.newStartTime })
    }
  };
}

// ============================================================================
// FIT DECODER & EDITOR (Using @garmin/fitsdk Decoder for exact endianness & scale)
// ============================================================================

async function decodeFitWithSdk(fitBuffer) {
  const { Stream, Decoder } = await getFitSDK();
  const stream = Stream.fromBuffer(fitBuffer);
  const decoder = new Decoder(stream);

  if (!decoder.isFIT()) {
    throw new Error('File bukan format FIT yang valid.');
  }

  const { messages, errors } = decoder.read({
    convertDateTimesToDates: true,
    convertTypesToStrings: false,
    applyScaleAndOffset: true,
    expandSubFields: true,
    expandComponents: true,
    includeUnknownData: false,
    mergeHeartRates: true
  });

  if (errors && errors.length > 0 && (!messages || Object.keys(messages).length === 0)) {
    throw new Error(`FIT decode error: ${errors[0].message || errors[0]}`);
  }

  return messages;
}

async function inspectFITFile(fitBuffer) {
  const messages = await decodeFitWithSdk(fitBuffer);

  const records = messages.recordMesgs || [];
  const sessions = messages.sessionMesgs || [];
  const sports = messages.sportMesgs || [];
  const fileIds = messages.fileIdMesgs || [];
  const deviceInfos = messages.deviceInfoMesgs || [];

  let earliestDate = null;
  let maxRecordDistM = 0;

  for (const r of records) {
    if (r.timestamp instanceof Date && !isNaN(r.timestamp.getTime())) {
      if (!earliestDate || r.timestamp < earliestDate) {
        earliestDate = r.timestamp;
      }
    }
    if (typeof r.distance === 'number' && Number.isFinite(r.distance) && r.distance > maxRecordDistM) {
      maxRecordDistM = r.distance;
    }
  }

  const session = sessions[0] || {};
  if (!earliestDate && session.startTime instanceof Date && !isNaN(session.startTime.getTime())) {
    earliestDate = session.startTime;
  }

  const sessionDistM =
    typeof session.totalDistance === 'number' && Number.isFinite(session.totalDistance) && session.totalDistance > 0
      ? session.totalDistance
      : null;

  const totalDistanceM = sessionDistM !== null ? sessionDistM : maxRecordDistM;

  const sportMsg = sports[0] || {};
  const rawSport = sportMsg.sport !== undefined ? sportMsg.sport : session.sport;
  const detectedSport = normalizeSportString(rawSport);
  const sportName = typeof sportMsg.name === 'string' && sportMsg.name.trim() ? sportMsg.name.trim() : '';

  const creatorName =
    (fileIds[0]?.productName && String(fileIds[0].productName).trim()) ||
    (deviceInfos.find((d) => d.productName)?.productName &&
      String(deviceInfos.find((d) => d.productName).productName).trim()) ||
    '';

  return {
    earliestTimestamp: earliestDate ? earliestDate.toISOString() : null,
    earliestTimestampLocal: earliestDate ? earliestDate.toLocaleString() : null,
    totalDistanceKm: Number((totalDistanceM / 1000).toFixed(3)),
    name: sportName || (detectedSport ? detectedSport.replace(/^\w/, (c) => c.toUpperCase()) : ''),
    sport: detectedSport,
    creator: creatorName
  };
}

/**
 * Strip developer / undefined fields so @garmin/fitsdk Encoder writes cleanly
 */
function sanitizeMesgForEncoder(mesgNum, rawObj) {
  const clean = { mesgNum };
  for (const [key, val] of Object.entries(rawObj)) {
    if (key === 'developerFields' || key === 'mesgNum') continue;
    if (val === undefined || val === null) continue;
    if (Array.isArray(val)) continue;
    clean[key] = val;
  }
  return clean;
}

async function editFITFile(fitBuffer, options) {
  const messages = await decodeFitWithSdk(fitBuffer);

  const fileIds = (messages.fileIdMesgs || []).map((m) => sanitizeMesgForEncoder(0, m));
  const sports = (messages.sportMesgs || []).map((m) => sanitizeMesgForEncoder(12, m));
  const sessions = (messages.sessionMesgs || []).map((m) => sanitizeMesgForEncoder(18, m));
  let laps = (messages.lapMesgs || []).map((m) => sanitizeMesgForEncoder(19, m));
  let records = (messages.recordMesgs || []).map((m) => sanitizeMesgForEncoder(20, m));
  const events = (messages.eventMesgs || []).map((m) => sanitizeMesgForEncoder(21, m));
  const deviceInfos = (messages.deviceInfoMesgs || []).map((m) => sanitizeMesgForEncoder(23, m));
  const activities = (messages.activityMesgs || []).map((m) => sanitizeMesgForEncoder(34, m));

  // Find reference start time
  let referenceTimeMs = null;
  for (const r of records) {
    if (r.timestamp instanceof Date && !isNaN(r.timestamp.getTime())) {
      const ms = r.timestamp.getTime();
      if (referenceTimeMs === null || ms < referenceTimeMs) {
        referenceTimeMs = ms;
      }
    }
  }
  if (referenceTimeMs === null && sessions[0]?.startTime instanceof Date) {
    referenceTimeMs = sessions[0].startTime.getTime();
  }

  // 1. Shift timestamps if newStartTime is provided
  if (options.newStartTime) {
    const newStartMs = parseNewStartTimeMs(options.newStartTime);
    if (isNaN(newStartMs)) {
      throw new Error('Invalid new start time');
    }
    if (referenceTimeMs === null) {
      throw new Error('Could not find activity start time in FIT file');
    }
    const deltaMs = newStartMs - referenceTimeMs;

    const shiftDatesInList = (list) => {
      for (const item of list) {
        if (item.timestamp instanceof Date) {
          item.timestamp = new Date(item.timestamp.getTime() + deltaMs);
        }
        if (item.startTime instanceof Date) {
          item.startTime = new Date(item.startTime.getTime() + deltaMs);
        }
        if (item.timeCreated instanceof Date) {
          item.timeCreated = new Date(item.timeCreated.getTime() + deltaMs);
        }
        if (typeof item.localTimestamp === 'number' && item.localTimestamp > 0) {
          item.localTimestamp += Math.round(deltaMs / 1000);
        }
      }
    };

    shiftDatesInList(fileIds);
    shiftDatesInList(deviceInfos);
    shiftDatesInList(events);
    shiftDatesInList(records);
    shiftDatesInList(laps);
    shiftDatesInList(sessions);
    shiftDatesInList(activities);
  }

  // 2. Trim distance if requested
  if (options.trimDistanceKm !== undefined && options.trimDistanceKm > 0 && records.length >= 2) {
    const targetDistM = options.trimDistanceKm * 1000;

    // Ensure every record has cumulative distance in meters
    let prevLat = null;
    let prevLon = null;
    let runningDistM = 0;

    for (const rec of records) {
      const hasCoord =
        typeof rec.positionLat === 'number' && typeof rec.positionLong === 'number';
      if (typeof rec.distance === 'number' && Number.isFinite(rec.distance)) {
        runningDistM = rec.distance;
      } else if (hasCoord) {
        const lat = semicirclesToDeg(rec.positionLat);
        const lon = semicirclesToDeg(rec.positionLong);
        if (prevLat !== null) {
          runningDistM += haversine(prevLat, prevLon, lat, lon);
        }
        rec.distance = Number(runningDistM.toFixed(2));
      }
      if (hasCoord) {
        prevLat = semicirclesToDeg(rec.positionLat);
        prevLon = semicirclesToDeg(rec.positionLong);
      }
    }

    const totalDistM = records[records.length - 1].distance || 0;

    if (targetDistM < totalDistM) {
      let cutPos = records.length - 1;
      for (let i = 0; i < records.length; i++) {
        if ((records[i].distance || 0) >= targetDistM) {
          cutPos = i;
          break;
        }
      }

      if (cutPos > 0) {
        const prevRec = records[cutPos - 1];
        const currRec = records[cutPos];
        const prevD = prevRec.distance || 0;
        const currD = currRec.distance || 0;
        const segD = currD - prevD;
        const ratio = segD > 0 ? Math.max(0, Math.min(1, (targetDistM - prevD) / segD)) : 0;

        if (typeof prevRec.positionLat === 'number' && typeof currRec.positionLat === 'number') {
          currRec.positionLat = Math.round(
            prevRec.positionLat + (currRec.positionLat - prevRec.positionLat) * ratio
          );
          currRec.positionLong = Math.round(
            prevRec.positionLong + (currRec.positionLong - prevRec.positionLong) * ratio
          );
        }

        if (prevRec.timestamp instanceof Date && currRec.timestamp instanceof Date) {
          currRec.timestamp = new Date(
            Math.round(
              prevRec.timestamp.getTime() +
              (currRec.timestamp.getTime() - prevRec.timestamp.getTime()) * ratio
            )
          );
        }

        currRec.distance = Number(targetDistM.toFixed(2));
      }

      records = records.slice(0, cutPos + 1);

      const firstKept = records[0];
      const lastKept = records[records.length - 1];
      const newStartDate = firstKept.timestamp;
      const newEndDate = lastKept.timestamp;
      const newDurationSec =
        newStartDate instanceof Date && newEndDate instanceof Date
          ? Math.max(1, (newEndDate.getTime() - newStartDate.getTime()) / 1000)
          : 1;
      const avgSpeedMps = Number((targetDistM / newDurationSec).toFixed(3));

      let maxSpeedMps = 0;
      let hrSum = 0;
      let hrCount = 0;
      let maxHr = 0;
      let ascentM = 0;
      let descentM = 0;
      let prevAlt = null;

      for (const r of records) {
        const spd = r.enhancedSpeed || r.speed || 0;
        if (spd > maxSpeedMps) maxSpeedMps = spd;

        if (typeof r.heartRate === 'number' && r.heartRate > 0 && r.heartRate < 255) {
          hrSum += r.heartRate;
          hrCount++;
          if (r.heartRate > maxHr) maxHr = r.heartRate;
        }

        const alt =
          typeof r.enhancedAltitude === 'number'
            ? r.enhancedAltitude
            : typeof r.altitude === 'number'
              ? r.altitude
              : null;
        if (alt !== null) {
          if (prevAlt !== null) {
            const diff = alt - prevAlt;
            if (diff > 0) ascentM += diff;
            else descentM += Math.abs(diff);
          }
          prevAlt = alt;
        }
      }

      const avgHr = hrCount > 0 ? Math.round(hrSum / hrCount) : undefined;
      const targetDistRounded = Number(targetDistM.toFixed(2));

      // Update / consolidate LAP
      const baseLap = laps[0] || { mesgNum: 19 };
      baseLap.messageIndex = 0;
      if (newStartDate) baseLap.startTime = newStartDate;
      if (newEndDate) baseLap.timestamp = newEndDate;
      baseLap.totalDistance = targetDistRounded;
      baseLap.totalTimerTime = newDurationSec;
      baseLap.totalElapsedTime = newDurationSec;
      baseLap.avgSpeed = avgSpeedMps;
      if ('enhancedAvgSpeed' in baseLap) baseLap.enhancedAvgSpeed = avgSpeedMps;
      if (maxSpeedMps > 0) {
        baseLap.maxSpeed = maxSpeedMps;
        if ('enhancedMaxSpeed' in baseLap) baseLap.enhancedMaxSpeed = maxSpeedMps;
      }
      if (avgHr !== undefined) baseLap.avgHeartRate = avgHr;
      if (maxHr > 0) baseLap.maxHeartRate = maxHr;
      if (typeof firstKept.positionLat === 'number') baseLap.startPositionLat = firstKept.positionLat;
      if (typeof firstKept.positionLong === 'number') baseLap.startPositionLong = firstKept.positionLong;
      if (typeof lastKept.positionLat === 'number') baseLap.endPositionLat = lastKept.positionLat;
      if (typeof lastKept.positionLong === 'number') baseLap.endPositionLong = lastKept.positionLong;
      laps = [baseLap];

      // Update SESSION
      if (sessions[0]) {
        if (newStartDate) sessions[0].startTime = newStartDate;
        if (newEndDate) sessions[0].timestamp = newEndDate;
        sessions[0].totalDistance = targetDistRounded;
        sessions[0].totalTimerTime = newDurationSec;
        sessions[0].totalElapsedTime = newDurationSec;
        if ('totalActiveTime' in sessions[0]) sessions[0].totalActiveTime = newDurationSec;
        sessions[0].avgSpeed = avgSpeedMps;
        if ('enhancedAvgSpeed' in sessions[0]) sessions[0].enhancedAvgSpeed = avgSpeedMps;
        if (maxSpeedMps > 0) {
          sessions[0].maxSpeed = maxSpeedMps;
          if ('enhancedMaxSpeed' in sessions[0]) sessions[0].enhancedMaxSpeed = maxSpeedMps;
        }
        if (avgHr !== undefined) sessions[0].avgHeartRate = avgHr;
        if (maxHr > 0) sessions[0].maxHeartRate = maxHr;
        if (ascentM > 0) sessions[0].totalAscent = Math.round(ascentM);
        if (descentM > 0) sessions[0].totalDescent = Math.round(descentM);
        sessions[0].numLaps = 1;
      }

      // Update ACTIVITY
      if (activities[0]) {
        if (newEndDate) activities[0].timestamp = newEndDate;
        activities[0].totalTimerTime = newDurationSec;
      }
    }
  }

  // 3. Edit Sport Type & Activity Name
  const sportEnum = options.type !== undefined ? mapSportToFitEnum(options.type) : null;
  if (sportEnum !== null || options.name !== undefined) {
    if (sessions[0] && sportEnum !== null) {
      sessions[0].sport = sportEnum;
      sessions[0].subSport = 0;
    }
    for (const lap of laps) {
      if (sportEnum !== null) lap.sport = sportEnum;
    }
    if (sports[0]) {
      if (sportEnum !== null) sports[0].sport = sportEnum;
      if (options.name !== undefined) sports[0].name = options.name;
    } else {
      sports.push({
        mesgNum: 12,
        sport: sportEnum !== null ? sportEnum : sessions[0]?.sport ?? 1,
        subSport: 0,
        ...(options.name !== undefined && { name: options.name })
      });
    }
  }

  // 4. Edit Creator / Device Name
  if (options.creator !== undefined) {
    if (fileIds[0]) {
      fileIds[0].productName = options.creator;
    }
    if (deviceInfos.length > 0) {
      deviceInfos[0].productName = options.creator;
    } else {
      deviceInfos.push({
        mesgNum: 23,
        deviceIndex: 0,
        productName: options.creator,
        ...(records[0]?.timestamp && { timestamp: records[0].timestamp })
      });
    }
  }

  // Write all messages in valid FIT sequence
  const { Encoder } = await getFitSDK();
  const encoder = new Encoder();
  const orderedMessages = [
    ...fileIds,
    ...deviceInfos,
    ...sports,
    ...events,
    ...records,
    ...laps,
    ...sessions,
    ...activities
  ];

  for (const msg of orderedMessages) {
    encoder.writeMesg(msg);
  }

  const buffer = Buffer.from(encoder.close());
  buffer[1] = 0x20; // FIT Protocol 2.0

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

// ============================================================================
// HTTP HANDLER
// ============================================================================

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const form = new IncomingForm({ multiples: false });
    const { fields, files } = await new Promise((resolve, reject) => {
      form.parse(req, (err, flds, fls) => {
        if (err) return reject(err);
        resolve({ fields: flds, files: fls });
      });
    });

    // Pre-load FIT SDK if needed (helps with cold starts)
    if (req.headers['content-type']?.includes('fit')) {
      getFitSDK().catch(() => { });
    }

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
    const removeEle = getField('removeEle') === 'true';
    const customOutputFilename = getField('outputFilename');
    const tzOffsetMinRaw = Number(getField('tzOffsetMin'));
    const tzOffsetMin = Number.isFinite(tzOffsetMinRaw) ? tzOffsetMinRaw : -new Date().getTimezoneOffset();

    const formatStampFromMs = (ms) => {
      const d = new Date(ms + tzOffsetMin * 60000);
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
    };

    const resolveOutputFilename = (ext, activityStartMs = null) => {
      const cleanedCustom = String(customOutputFilename || '')
        .trim()
        .replace(/[\r\n\t\x00-\x1f\x7f"\\/;:*?<>|]+/g, '_');
      if (cleanedCustom) {
        const stem = cleanedCustom.replace(/\.(gpx|fit)$/i, '').trim() || 'edited';
        return `${stem}.${ext}`;
      }
      if (options.newStartTime) {
        const m = String(options.newStartTime).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
        if (m) {
          return `powergpx-${m[1]}${m[2]}${m[3]}-${m[4]}${m[5]}${m[6] || '00'}.${ext}`;
        }
      }
      if (activityStartMs !== null && Number.isFinite(activityStartMs)) {
        return `powergpx-${formatStampFromMs(activityStartMs)}.${ext}`;
      }
      return `powergpx-${formatStampFromMs(Date.now())}.${ext}`;
    };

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
    if (removeEle) {
      options.removeEle = true;
    }

    if (isFit) {
      // Trim distance not supported for FIT files - remove from options to avoid errors
      const fitOptions = { ...options };
      delete fitOptions.trimDistanceKm;

      const hasAnyEditOption = Object.keys(fitOptions).length > 0;

      if (inspectOnly || !hasAnyEditOption) {
        const fitInfo = await inspectFITFile(fileBuffer);
        return res.status(200).json({
          ok: true,
          isFit: true,
          fitInfo,
          filename: originalFilename
        });
      }

      const modifiedBuffer = await editFITFile(fileBuffer, fitOptions);
      let fitStartMs = null;
      if (!options.newStartTime) {
        try {
          const fitInfo = await inspectFITFile(modifiedBuffer);
          if (fitInfo?.earliestTimestamp) fitStartMs = new Date(fitInfo.earliestTimestamp).getTime();
        } catch { }
      }
      const outputFilename = resolveOutputFilename('fit', fitStartMs);

      res.status(200);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);
      res.setHeader('Content-Length', modifiedBuffer.length);
      return res.end(modifiedBuffer);
    } else {
      const xml = fileBuffer.toString('utf8');
      const result = editGPXFromXML(xml, options);
      const outputFilename = resolveOutputFilename('gpx', result.startTimeMs);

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
};
