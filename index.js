const fs = require("fs");
const { XMLParser, XMLBuilder } = require("fast-xml-parser");

const DEFAULT_INPUT_FILE = "input.gpx";
const OUTPUT_ADJUST_SUFFIX = "_adjusted.gpx";
const OUTPUT_PHD_SUFFIX = "_phd.gpx";
const ARGS_START_INDEX = 2;

/* -------------------------------------------------------------------------- */
/* XML Namespace Helpers (Works with ns3:, gpxtpx:, or un-namespaced tags)    */
/* -------------------------------------------------------------------------- */

function findChildByLocalName(children, localName) {
  if (!Array.isArray(children)) return null;
  return children.find((child) => {
    if (!child || typeof child !== "object") return false;
    const keys = Object.keys(child);
    return keys.some((k) => k === localName || k.endsWith(":" + localName));
  });
}

function getChildKey(childObj, localName) {
  if (!childObj || typeof childObj !== "object") return null;
  return Object.keys(childObj).find((k) => k === localName || k.endsWith(":" + localName));
}

function getHRFromNode(node) {
  if (!node || !node.trkpt) return null;
  const extensionsNode = findChildByLocalName(node.trkpt, "extensions");
  if (!extensionsNode) return null;

  const extKey = getChildKey(extensionsNode, "extensions");
  const extensionsArr = extensionsNode[extKey];
  if (!Array.isArray(extensionsArr)) return null;

  const tpeNode = findChildByLocalName(extensionsArr, "TrackPointExtension");
  if (!tpeNode) return null;

  const tpeKey = getChildKey(tpeNode, "TrackPointExtension");
  const tpeArr = tpeNode[tpeKey];
  if (!Array.isArray(tpeArr)) return null;

  const hrNode = findChildByLocalName(tpeArr, "hr");
  if (!hrNode) return null;

  const hrKey = getChildKey(hrNode, "hr");
  const hrVal = hrNode[hrKey]?.[0];

  const rawVal = typeof hrVal === "object" && hrVal !== null ? hrVal["#text"] : hrVal;
  return rawVal !== undefined && rawVal !== null ? Number(rawVal) : null;
}

function setHRInNode(node, newHR, preferredPrefix = "gpxtpx") {
  if (!node || !node.trkpt) return;
  const pfx = preferredPrefix ? `${preferredPrefix}:` : "";
  let extensionsNode = findChildByLocalName(node.trkpt, "extensions");
  if (!extensionsNode) {
    extensionsNode = {
      extensions: [
        {
          [`${pfx}TrackPointExtension`]: [
            { [`${pfx}hr`]: [{ "#text": String(newHR) }] }
          ]
        }
      ]
    };
    node.trkpt.push(extensionsNode);
    return;
  }

  const extKey = getChildKey(extensionsNode, "extensions");
  if (!Array.isArray(extensionsNode[extKey])) extensionsNode[extKey] = [];
  const extensionsArr = extensionsNode[extKey];

  let tpeNode = findChildByLocalName(extensionsArr, "TrackPointExtension");
  if (!tpeNode) {
    tpeNode = {
      [`${pfx}TrackPointExtension`]: [
        { [`${pfx}hr`]: [{ "#text": String(newHR) }] }
      ]
    };
    extensionsArr.push(tpeNode);
    return;
  }

  const tpeKey = getChildKey(tpeNode, "TrackPointExtension");
  if (!Array.isArray(tpeNode[tpeKey])) tpeNode[tpeKey] = [];
  const tpeArr = tpeNode[tpeKey];

  let hrNode = findChildByLocalName(tpeArr, "hr");
  if (!hrNode) {
    const tpePfx = tpeKey.includes(":") ? `${tpeKey.split(":")[0]}:` : pfx;
    tpeArr.push({ [`${tpePfx}hr`]: [{ "#text": String(newHR) }] });
    return;
  }

  const hrKey = getChildKey(hrNode, "hr");
  if (typeof hrNode[hrKey][0] === "object" && hrNode[hrKey][0] !== null) {
    hrNode[hrKey][0]["#text"] = String(newHR);
  } else {
    hrNode[hrKey][0] = String(newHR);
  }
}

function ensureGpxTpxNamespace(gpx, rawXml = "") {
  if (!Array.isArray(gpx)) return "gpxtpx";
  for (const node of gpx) {
    if (node && typeof node === "object" && node.gpx) {
      if (!node[":@"]) node[":@"] = {};
      const attrs = node[":@"];
      if (rawXml.includes("gpxtpx:") && !attrs["@_xmlns:gpxtpx"]) {
        attrs["@_xmlns:gpxtpx"] = "http://www.garmin.com/xmlschemas/TrackPointExtension/v1";
      }
      const existingKey = Object.keys(attrs).find(
        (k) => k.startsWith("@_xmlns:") && String(attrs[k]).includes("TrackPointExtension")
      );
      if (existingKey) {
        return existingKey.slice("@_xmlns:".length);
      }
      attrs["@_xmlns:gpxtpx"] = "http://www.garmin.com/xmlschemas/TrackPointExtension/v1";
      return "gpxtpx";
    }
  }
  return "gpxtpx";
}

function updateTimeNode(timeNode, timeMs) {
  const isoString = toSafeISOString(timeMs);
  if (!isoString || !timeNode || !timeNode.time) return;

  if (
    typeof timeNode.time[0] === "object" &&
    timeNode.time[0] !== null &&
    "#text" in timeNode.time[0]
  ) {
    timeNode.time[0]["#text"] = isoString;
  } else {
    timeNode.time[0] = isoString;
  }
}

function toSafeISOString(val) {
  if (!val) return null;
  const d = new Date(val);
  return !isNaN(d.getTime()) ? d.toISOString() : null;
}

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
    Math.cos(toRadians(lat2)) *
    Math.sin(dLon / 2) ** 2;

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

function formatDuration(seconds) {
  const rounded = Math.round(seconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;

  if (hours > 0) {
    return (
      `${hours}h ` +
      `${String(minutes).padStart(2, "0")}m ` +
      `${String(secs).padStart(2, "0")}s`
    );
  }

  return `${minutes}m ${String(secs).padStart(2, "0")}s`;
}

function generateLapHR(targetHR, originalHRs) {
  if (!originalHRs.length) {
    return [];
  }

  const originalAvg =
    originalHRs.reduce((sum, hr) => sum + hr, 0) /
    originalHRs.length;

  const values = originalHRs.map((hr) => targetHR + (hr - originalAvg));
  const rounded = values.map(Math.round);

  let difference =
    Math.round(targetHR * rounded.length) -
    rounded.reduce((sum, hr) => sum + hr, 0);

  let index = 0;
  while (difference !== 0) {
    if (difference > 0) {
      rounded[index]++;
      difference--;
    } else {
      rounded[index]--;
      difference++;
    }

    index++;
    if (index >= rounded.length) {
      index = 0;
    }
  }

  return rounded;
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
      if (!node || typeof node !== "object") continue;

      if (node.trkpt) {
        trackPoints.push(node);
      }

      for (const key of Object.keys(node)) {
        if (key !== ":@" && Array.isArray(node[key])) {
          findTrackPoints(node[key]);
        }
      }
    }
  }

  findTrackPoints(gpx);

  if (trackPoints.length < 2) {
    throw new Error("No sufficient <trkpt> elements found.");
  }

  const points = trackPoints.map((node) => {
    const attributes = node[":@"] || {};
    const lat = Number(attributes["@_lat"]);
    const lon = Number(attributes["@_lon"]);

    const timeNode = node.trkpt?.find((child) => child && child.time);
    if (!timeNode) {
      throw new Error("A track point is missing <time>.");
    }

    const rawTime =
      typeof timeNode.time[0] === "object" && timeNode.time[0] !== null
        ? timeNode.time[0]["#text"]
        : timeNode.time[0];

    const time = new Date(rawTime).getTime();
    if (isNaN(time)) {
      throw new Error(`Invalid date value found: ${rawTime}`);
    }

    return {
      node,
      lat,
      lon,
      originalTime: time,
      originalHR: getHRFromNode(node)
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

function adjustGPXFromXML(xml, adjustmentSeconds) {
  const { gpx, points } = parseTrackPointsFromXML(xml);
  const tpxPrefix = ensureGpxTpxNamespace(gpx, xml);
  const totalDistance = points[points.length - 1].distance;
  const totalDistanceKm = totalDistance / 1000;
  const startTime = points[0].originalTime;

  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    const distanceKm = point.distance / 1000;
    const adjustmentMs = adjustmentSeconds * distanceKm * 1000;
    const newTime = point.originalTime + adjustmentMs;

    if (i > 0) {
      const previous = points[i - 1];
      point._newTime = Math.max(newTime, previous._newTime + 1);
    } else {
      point._newTime = startTime;
    }

    const timeNode = point.node.trkpt.find((child) => child && child.time);
    updateTimeNode(timeNode, point._newTime);
  }

  const builder = new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    format: false
  });

  const output = builder.build(gpx);
  const totalAdjustmentSeconds = adjustmentSeconds * totalDistanceKm;
  const originalDurationSeconds = (points[points.length - 1].originalTime - points[0].originalTime) / 1000;
  const newDurationSeconds = (points[points.length - 1]._newTime - points[0]._newTime) / 1000;

  return {
    xml: output,
    summary: {
      trackPoints: points.length,
      distanceKm: Number(totalDistanceKm.toFixed(2)),
      originalDuration: formatDuration(originalDurationSeconds),
      newDuration: formatDuration(newDurationSeconds),
      timeDifference: `${formatDuration(Math.abs(totalAdjustmentSeconds))} ${totalAdjustmentSeconds < 0 ? "faster" : "slower"
        }`
    }
  };
}

function phdGPXFromXML(xml, laps) {
  if (!Array.isArray(laps) || laps.length === 0) {
    throw new Error("Invalid PHD lap data.");
  }

  const normalizedLaps = laps.map((lap, idx) => {
    if (!lap || typeof lap.p !== "string" || !/^\d{1,3}:\d{2}$/.test(lap.p.trim())) {
      throw new Error(`Invalid pace format on lap ${idx + 1}: ${lap?.p}`);
    }
    const [mins, secs] = lap.p.trim().split(":").map(Number);
    const paceSeconds = mins * 60 + secs;
    const dist = Number(lap.d);
    const hr = Number(lap.h);

    if (!Number.isFinite(paceSeconds) || paceSeconds <= 0) {
      throw new Error(`Invalid pace value on lap ${idx + 1}`);
    }
    if (!Number.isFinite(dist) || dist <= 0) {
      throw new Error(`Invalid distance on lap ${idx + 1}`);
    }
    if (!Number.isFinite(hr) || hr <= 0) {
      throw new Error(`Invalid HR on lap ${idx + 1}`);
    }

    return {
      p: lap.p.trim(),
      h: hr,
      d: dist,
      _paceSeconds: paceSeconds
    };
  });

  const { gpx, points } = parseTrackPointsFromXML(xml);
  const tpxPrefix = ensureGpxTpxNamespace(gpx, xml);
  const gpxTotalDistanceKm = points[points.length - 1].distance / 1000;
  let cumulativeTargetDistance = 0;

  for (let i = 0; i < normalizedLaps.length; i++) {
    const lap = normalizedLaps[i];
    lap._startDistance = cumulativeTargetDistance;

    if (i === normalizedLaps.length - 1) {
      const remainingGpxDist = Math.max(Number(lap.d), gpxTotalDistanceKm - cumulativeTargetDistance);
      lap._actualDistance = remainingGpxDist;
      cumulativeTargetDistance += remainingGpxDist;
    } else {
      lap._actualDistance = Number(lap.d);
      cumulativeTargetDistance += Number(lap.d);
    }

    lap._endDistance = cumulativeTargetDistance;
  }

  const lapPointGroups = normalizedLaps.map(() => []);
  for (const point of points) {
    const distanceKm = point.distance / 1000;
    for (let i = 0; i < normalizedLaps.length; i++) {
      if (
        distanceKm >= normalizedLaps[i]._startDistance &&
        (i === normalizedLaps.length - 1 || distanceKm < normalizedLaps[i]._endDistance)
      ) {
        lapPointGroups[i].push(point);
        break;
      }
    }
  }

  // Pass 1: Compute and update new timestamps per lap
  let currentTargetTimeMs = points[0].originalTime;

  for (let lapIndex = 0; lapIndex < normalizedLaps.length; lapIndex++) {
    const lap = normalizedLaps[lapIndex];
    const group = lapPointGroups[lapIndex];
    if (!group || group.length === 0) continue;

    const targetLapDurationMs = lap._actualDistance * lap._paceSeconds * 1000;
    const firstPointOrigTime = group[0].originalTime;
    const lastPointOrigTime = group[group.length - 1].originalTime;
    const origLapDurationMs = lastPointOrigTime - firstPointOrigTime;
    const scaleRatio = origLapDurationMs > 0 ? targetLapDurationMs / origLapDurationMs : 1;

    for (let ptIdx = 0; ptIdx < group.length; ptIdx++) {
      const point = group[ptIdx];
      const origElapsedInLap = point.originalTime - firstPointOrigTime;
      point._newTime = currentTargetTimeMs + origElapsedInLap * scaleRatio;

      const timeNode = point.node.trkpt.find((child) => child && child.time);
      updateTimeNode(timeNode, point._newTime);
    }

    currentTargetTimeMs += targetLapDurationMs;
  }

  // Pass 2: Generate & set HR per lap (pace-correlated when source GPX has no HR)
  let prevLapEndHr = null;
  for (let lapIndex = 0; lapIndex < normalizedLaps.length; lapIndex++) {
    const lap = normalizedLaps[lapIndex];
    const group = lapPointGroups[lapIndex];
    if (!group || group.length === 0) continue;

    const targetHr = Number(lap.h);
    const originalHRs = group
      .map((point) => point.originalHR)
      .filter((hr) => Number.isFinite(hr) && hr > 0);

    let lapHrs;
    if (originalHRs.length > 0) {
      lapHrs = generateLapHR(targetHr, originalHRs);
    } else {
      // Compute smoothed speed (m/s) per point in this lap
      const winRadius = 8;
      const speeds = group.map((_, i) => {
        const a = Math.max(0, i - winRadius);
        const b = Math.min(group.length - 1, i + winRadius);
        const dDist = group[b].distance - group[a].distance;
        const dTimeSec = (group[b]._newTime - group[a]._newTime) / 1000;
        return dTimeSec > 0 && dDist >= 0 ? dDist / dTimeSec : 0;
      });
      const validSpeeds = speeds.filter((s) => s > 0.5 && s < 9);
      const lapAvgSpeed = validSpeeds.length > 0
        ? validSpeeds.reduce((sum, s) => sum + s, 0) / validSpeeds.length
        : 2.5;

      // Map faster speed -> higher HR, slower speed -> lower HR, with smooth cardiac lag (EMA)
      let emaHr = prevLapEndHr !== null ? prevLapEndHr : targetHr;
      const emaSeries = speeds.map((spd) => {
        const speedPct = (spd - lapAvgSpeed) / Math.max(0.2, lapAvgSpeed);
        const deltaHr = Math.max(-10, Math.min(12, speedPct * 45));
        const instTarget = Math.max(40, Math.min(220, targetHr + deltaHr));
        emaHr = emaHr * 0.85 + instTarget * 0.15;
        return emaHr;
      });

      lapHrs = generateLapHR(targetHr, emaSeries);
    }

    for (let ptIdx = 0; ptIdx < group.length; ptIdx++) {
      const generatedHR = lapHrs[ptIdx];
      if (generatedHR !== undefined) {
        setHRInNode(group[ptIdx].node, generatedHR, tpxPrefix);
      }
    }

    if (lapHrs.length > 0) {
      prevLapEndHr = lapHrs[lapHrs.length - 1];
    }
  }

  const builder = new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    format: false
  });

  const output = builder.build(gpx);
  const newDurationSeconds = (points[points.length - 1]._newTime - points[0]._newTime) / 1000;

  return {
    xml: output,
    summary: {
      trackPoints: points.length,
      distanceKm: Number(gpxTotalDistanceKm.toFixed(2)),
      lapsCount: normalizedLaps.length,
      newDuration: formatDuration(newDurationSeconds)
    }
  };
}

function generateNaturalLapHR(targetHR, points, lapIdx, prevLapEndHr) {
  const validHRs = points
    .map((p) => p.originalHR)
    .filter((hr) => Number.isFinite(hr) && hr > 25 && hr < 245);

  if (validHRs.length === 0) {
    return null;
  }

  const origAvg = validHRs.reduce((sum, hr) => sum + hr, 0) / validHRs.length;
  const totalPts = points.length;
  const origSeries = points.map((p) =>
    Number.isFinite(p.originalHR) && p.originalHR > 25 && p.originalHR < 245
      ? p.originalHR
      : origAvg
  );

  let rawValues;
  if (lapIdx === 0 || prevLapEndHr === null) {
    // Lap 1: preserve the original lap's natural warmup & fluctuations shifted to targetHR
    rawValues = origSeries.map((hr) => Math.max(40, Math.min(220, targetHR + (hr - origAvg))));
  } else {
    // Lap 2+: runner is already warmed up. Extract local fluctuations (detrended from cold warmup)
    // and smoothly transition from prevLapEndHr to targetHR without any cliff or flat shelf.
    const winRadius = Math.max(5, Math.floor(totalPts * 0.06));
    const localFluct = origSeries.map((hr, i) => {
      const a = Math.max(0, i - winRadius);
      const b = Math.min(totalPts - 1, i + winRadius);
      let sum = 0;
      for (let k = a; k <= b; k++) sum += origSeries[k];
      return Math.max(-8, Math.min(8, hr - sum / (b - a + 1)));
    });

    const decayLen = Math.max(1, totalPts * 0.14);
    const unshifted = origSeries.map((_, i) => {
      const ease = Math.exp(-i / decayLen);
      const macroWave = Math.sin((i / Math.max(1, totalPts - 1)) * Math.PI * 2 + lapIdx * 1.3) * 2.0;
      return targetHR + (prevLapEndHr - targetHR) * ease + (localFluct[i] + macroWave) * (1 - ease * 0.85);
    });

    // Shift interior points (after boundary) so the lap's exact mean equals targetHR
    const anchorCount = Math.min(12, Math.floor(totalPts * 0.04));
    const currentSum = unshifted.reduce((s, v) => s + v, 0);
    const interiorCount = Math.max(1, totalPts - anchorCount);
    const meanShift = (targetHR * totalPts - currentSum) / interiorCount;

    rawValues = unshifted.map((v, i) => {
      const ramp = i < anchorCount ? i / Math.max(1, anchorCount) : 1;
      return Math.max(40, Math.min(220, v + meanShift * ramp));
    });
  }

  const rounded = rawValues.map(Math.round);
  const startAdjustIdx = lapIdx > 0 ? Math.min(12, Math.floor(totalPts * 0.04)) : 0;
  let difference = Math.round(targetHR * rounded.length) - rounded.reduce((s, h) => s + h, 0);
  let idx = startAdjustIdx;
  let guard = 0;
  while (difference !== 0 && guard < rounded.length * 5) {
    if (difference > 0 && rounded[idx] < 220) {
      rounded[idx]++;
      difference--;
    } else if (difference < 0 && rounded[idx] > 40) {
      rounded[idx]--;
      difference++;
    }
    idx++;
    if (idx >= rounded.length) idx = startAdjustIdx;
    guard++;
  }

  return rounded;
}

function replicateLapGPXFromXML(xml, laps) {
  if (!Array.isArray(laps) || laps.length === 0) {
    throw new Error("Invalid replicate lap data.");
  }

  const normalizedLaps = laps.map((lap, idx) => {
    if (!lap || typeof lap.p !== "string" || !/^\d{1,3}:\d{2}$/.test(lap.p.trim())) {
      throw new Error(`Invalid pace format on lap ${idx + 1}: ${lap?.p}`);
    }
    const [mins, secs] = lap.p.trim().split(":").map(Number);
    const paceSeconds = mins * 60 + secs;
    const hr = Number(lap.h);

    if (!Number.isFinite(paceSeconds) || paceSeconds <= 0) {
      throw new Error(`Invalid pace value on lap ${idx + 1}`);
    }
    if (!Number.isFinite(hr) || hr <= 25 || hr >= 245) {
      throw new Error(`Invalid HR on lap ${idx + 1} (must be 26-244 bpm)`);
    }

    return {
      p: lap.p.trim(),
      h: Math.round(hr),
      _paceSeconds: paceSeconds
    };
  });

  const { gpx, points } = parseTrackPointsFromXML(xml);
  const tpxPrefix = ensureGpxTpxNamespace(gpx, xml);
  const lapDistanceMeters = points[points.length - 1].distance;
  const lapDistanceKm = lapDistanceMeters / 1000;
  if (lapDistanceKm <= 0) {
    throw new Error("Uploaded GPX lap has zero distance.");
  }

  // Compute clamped original segment durations & distances to preserve natural terrain/pace fluctuations
  const rawDeltas = [];
  const segDists = [];
  for (let i = 1; i < points.length; i++) {
    rawDeltas.push(points[i].originalTime - points[i - 1].originalTime);
    segDists.push(Math.max(0.1, points[i].distance - points[i - 1].distance));
  }
  const validDeltas = rawDeltas.filter((d) => d > 0 && d <= 30000);
  const fallbackDelta = validDeltas.length > 0
    ? validDeltas.reduce((s, d) => s + d, 0) / validDeltas.length
    : 1000;

  const baseDeltas = rawDeltas.map((d) => {
    if (!Number.isFinite(d) || d <= 0 || d > 30000) return fallbackDelta;
    return Math.min(Math.max(d, 200), fallbackDelta * 3);
  });

  // Precompute smoothed & detrended local pace factors (immune to 1s GPS jitter)
  const segCount = baseDeltas.length;
  const smoothWin = 3;
  const smoothedSegPaces = baseDeltas.map((_, i) => {
    const a = Math.max(0, i - smoothWin);
    const b = Math.min(segCount - 1, i + smoothWin);
    let tSum = 0;
    let dSum = 0;
    for (let k = a; k <= b; k++) {
      tSum += baseDeltas[k];
      dSum += segDists[k];
    }
    return dSum > 0.5 ? tSum / dSum : fallbackDelta / 2.5;
  });

  const paceWinRadius = Math.max(10, Math.floor(segCount * 0.08));
  const localPaceFactors = smoothedSegPaces.map((p, i) => {
    const a = Math.max(0, i - paceWinRadius);
    const b = Math.min(segCount - 1, i + paceWinRadius);
    let sum = 0;
    for (let k = a; k <= b; k++) sum += smoothedSegPaces[k];
    const trend = sum / (b - a + 1);
    const ratio = trend > 0 ? p / trend : 1;
    return Math.max(0.9, Math.min(1.1, ratio));
  });

  const replicatedNodes = [];
  let cursorTimeMs = points[0].originalTime;
  let prevLapEndHr = null;
  let prevLapEndPaceMsPerM = null;

  for (let lapIdx = 0; lapIdx < normalizedLaps.length; lapIdx++) {
    const lap = normalizedLaps[lapIdx];
    const targetLapDurationMs = lapDistanceKm * lap._paceSeconds * 1000;
    const targetPaceMsPerM = targetLapDurationMs / lapDistanceMeters;
    const hrSeries = generateNaturalLapHR(lap.h, points, lapIdx, prevLapEndHr);

    if (lapIdx > 0) {
      const avgStepMs = Math.min(2000, Math.max(500, Math.round(targetLapDurationMs / Math.max(1, points.length - 1))));
      cursorTimeMs += avgStepMs;
    }

    let rawSegDurations;
    if (lapIdx === 0 || prevLapEndPaceMsPerM === null) {
      rawSegDurations = baseDeltas.map((d, i) => {
        const mod = 1 + 0.015 * Math.sin(((i + 1) / points.length) * Math.PI * 2 + lapIdx * 1.1);
        return d * mod;
      });
    } else {
      const decayLen = Math.max(1, segCount * 0.14);
      rawSegDurations = segDists.map((dist, i) => {
        const ease = Math.exp(-i / decayLen);
        const macroWave = 1 + 0.02 * Math.sin((i / Math.max(1, segCount - 1)) * Math.PI * 2 + lapIdx * 1.1);
        const blendedPace = targetPaceMsPerM + (prevLapEndPaceMsPerM - targetPaceMsPerM) * ease;
        const factor = 1 + (localPaceFactors[i] - 1) * (1 - ease * 0.7);
        return Math.max(1, dist * blendedPace * factor * macroWave);
      });
    }

    const rawSum = rawSegDurations.reduce((s, d) => s + d, 0);
    const scale = rawSum > 0 ? targetLapDurationMs / rawSum : 1;
    const finalSegDurations = rawSegDurations.map((d) => Math.max(1, d * scale));

    let lapTimeMs = cursorTimeMs;
    for (let ptIdx = 0; ptIdx < points.length; ptIdx++) {
      if (ptIdx > 0) {
        lapTimeMs += finalSegDurations[ptIdx - 1];
      }

      const clonedNode = JSON.parse(JSON.stringify(points[ptIdx].node));
      if (lapIdx > 0 && clonedNode[":@"]) {
        const t = ptIdx / Math.max(1, points.length - 1);
        const taper = Math.sin(t * Math.PI);
        const driftLatM = taper * (
          Math.sin(t * Math.PI * 4 + lapIdx * 1.73) * 1.2 +
          Math.cos(t * Math.PI * 10 + lapIdx * 2.91) * 0.65 +
          Math.sin(lapIdx * 2.3) * 0.5
        );
        const driftLonM = taper * (
          Math.cos(t * Math.PI * 6 + lapIdx * 2.17) * 1.2 +
          Math.sin(t * Math.PI * 12 + lapIdx * 1.37) * 0.65 +
          Math.cos(lapIdx * 1.9) * 0.5
        );
        const baseLat = points[ptIdx].lat;
        const baseLon = points[ptIdx].lon;
        const newLat = baseLat + driftLatM / 111320;
        const cosLat = Math.max(0.1, Math.cos((baseLat * Math.PI) / 180));
        const newLon = baseLon + driftLonM / (111320 * cosLat);
        clonedNode[":@"]["@_lat"] = newLat.toFixed(7);
        clonedNode[":@"]["@_lon"] = newLon.toFixed(7);
      }

      const timeNode = clonedNode.trkpt.find((child) => child && child.time);
      updateTimeNode(timeNode, lapTimeMs);

      if (hrSeries && hrSeries[ptIdx] !== undefined) {
        setHRInNode(clonedNode, hrSeries[ptIdx], tpxPrefix);
      }

      replicatedNodes.push(clonedNode);
    }

    cursorTimeMs = lapTimeMs;
    if (hrSeries && hrSeries.length > 0) {
      prevLapEndHr = hrSeries[hrSeries.length - 1];
    }
    const tailCount = Math.min(80, Math.max(15, Math.floor(segCount * 0.05)));
    let tailTime = 0;
    let tailDist = 0;
    for (let k = segCount - tailCount; k < segCount; k++) {
      tailTime += finalSegDurations[k];
      tailDist += segDists[k];
    }
    if (tailDist > 0) {
      const rawTailPace = tailTime / tailDist;
      prevLapEndPaceMsPerM = Math.max(
        targetPaceMsPerM * 0.85,
        Math.min(targetPaceMsPerM * 1.15, rawTailPace)
      );
    }
  }

  // Replace trkseg contents in <trk> with replicated trackpoints
  let replaced = false;
  function replaceTrackPointsInTrk(nodes) {
    if (!Array.isArray(nodes) || replaced) return;
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      if (node.trkseg && !replaced) {
        const nonTrkpt = node.trkseg.filter((child) => {
          if (!child || typeof child !== "object" || child.trkpt) return false;
          if ("#text" in child && String(child["#text"]).trim() === "") return false;
          return true;
        });
        const formattedNodes = [];
        for (const ptNode of replicatedNodes) {
          formattedNodes.push({ "#text": "\n\t\t\t" }, ptNode);
        }
        formattedNodes.push({ "#text": "\n\t\t" });
        node.trkseg = [...nonTrkpt, ...formattedNodes];
        replaced = true;
        return;
      }
      for (const key of Object.keys(node)) {
        if (key !== ":@" && Array.isArray(node[key])) {
          replaceTrackPointsInTrk(node[key]);
        }
      }
    }
  }
  replaceTrackPointsInTrk(gpx);

  if (!replaced) {
    throw new Error("Could not find <trkseg> in GPX file.");
  }

  const builder = new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    format: false
  });

  const output = builder.build(gpx);
  const totalDurationSeconds = (cursorTimeMs - points[0].originalTime) / 1000;
  const totalDistanceKm = lapDistanceKm * normalizedLaps.length;

  return {
    xml: output,
    summary: {
      originalLapPoints: points.length,
      replicatedTrackPoints: replicatedNodes.length,
      lapDistanceKm: Number(lapDistanceKm.toFixed(2)),
      totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
      lapsCount: normalizedLaps.length,
      newDuration: formatDuration(totalDurationSeconds)
    }
  };
}

function adjustGPX(adjustmentSeconds, inputFile = DEFAULT_INPUT_FILE, customOutputFile = null) {
  if (!fs.existsSync(inputFile)) {
    console.error(`File not found: ${inputFile}`);
    process.exit(1);
  }

  const outputFile = customOutputFile || inputFile.replace(/\.gpx$/i, OUTPUT_ADJUST_SUFFIX);
  const xml = fs.readFileSync(inputFile, "utf8");
  const result = adjustGPXFromXML(xml, adjustmentSeconds);

  fs.writeFileSync(outputFile, result.xml, "utf8");

  console.log("");
  console.log(`Input file  : ${inputFile}`);
  console.log(`Adjustment  : ${adjustmentSeconds} sec/km`);
  console.log(`Output file : ${outputFile}`);
  console.log(`Track points: ${result.summary.trackPoints}`);
  console.log(`Distance    : ${result.summary.distanceKm.toFixed(2)} km`);
  console.log("");
  console.log("Completed successfully.");
  console.log(`Original duration : ${result.summary.originalDuration}`);
  console.log(`New duration      : ${result.summary.newDuration}`);
  console.log(`Time difference   : ${result.summary.timeDifference}`);
  console.log("");
  console.log(`Created: ${outputFile}`);
  console.log("");
}

function phdGPX(laps, inputFile = DEFAULT_INPUT_FILE, customOutputFile = null) {
  if (!Array.isArray(laps) || laps.length === 0) {
    throw new Error("Invalid PHD lap data.");
  }
  if (!fs.existsSync(inputFile)) {
    throw new Error(`File not found: ${inputFile}`);
  }

  console.log("");
  console.log("PHD target:");
  laps.forEach((lap, index) => {
    console.log(`Lap ${index + 1}: ${lap.d} km @ ${lap.p}/km, HR ${lap.h}`);
  });
  console.log("");

  const xml = fs.readFileSync(inputFile, "utf8");
  const result = phdGPXFromXML(xml, laps);
  const outputFile = customOutputFile || inputFile.replace(/\.gpx$/i, OUTPUT_PHD_SUFFIX);

  fs.writeFileSync(outputFile, result.xml, "utf8");
  console.log("");
  console.log("PHD completed successfully.");
  console.log(`Created: ${outputFile}`);
  console.log("");
}

function main() {
  const rawArgs = process.argv.slice(ARGS_START_INDEX);
  let inputFile = DEFAULT_INPUT_FILE;
  let outputFile = null;
  const cmdArgs = [];

  for (const arg of rawArgs) {
    if (arg.startsWith("--in=")) {
      inputFile = arg.substring("--in=".length);
    } else if (arg.startsWith("--out=")) {
      outputFile = arg.substring("--out=".length);
    } else {
      cmdArgs.push(arg);
    }
  }

  if (cmdArgs.length < 1) {
    console.log(`
Usage:

    node index.js adjust:<seconds> [--in=file.gpx] [--out=out.gpx]
    node index.js phd:<json_or_file> [--in=file.gpx] [--out=out.gpx]

Examples:

    node index.js adjust:-30
    node index.js phd:laps.json
    node index.js phd:[{"p":"6:12","h":130,"d":1.00}]
    `);
    process.exit(1);
  }

  const input = cmdArgs.join(" ");

  if (input.startsWith("adjust:")) {
    const adjustmentSeconds = Number(input.substring("adjust:".length));
    if (!Number.isFinite(adjustmentSeconds)) {
      console.error("Adjustment must be a number, e.g. -30 or +30");
      process.exit(1);
    }
    adjustGPX(adjustmentSeconds, inputFile, outputFile);
  } else if (input.startsWith("phd:")) {
    const rawArg = input.substring("phd:".length).trim();
    let laps;

    const looksLikePath = rawArg.length > 0 && rawArg.length < 260 && !rawArg.trim().startsWith("[");
    if (looksLikePath && fs.existsSync(rawArg)) {
      try {
        laps = JSON.parse(fs.readFileSync(rawArg, "utf8"));
      } catch (err) {
        console.error(`Failed to read or parse JSON file: ${rawArg}`);
        process.exit(1);
      }
    } else {
      try {
        laps = JSON.parse(rawArg);
      } catch (err) {
        console.error("Failed to parse JSON string. Consider using a JSON file instead (e.g. node index.js phd:laps.json)");
        process.exit(1);
      }
    }

    phdGPX(laps, inputFile, outputFile);
  } else {
    console.error("Unknown command.");
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  adjustGPXFromXML,
  phdGPXFromXML,
  replicateLapGPXFromXML
};
