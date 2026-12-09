(() => {
  const state = {
    activities: [],
    activeIndex: 0,
    useMovingTime: true,
    splitStepMeters: 1000,
    highlightedSplitIdx: null,
    mapColorMode: 'pace',
    seriesVisibility: {
      pace: true,
      hr: true,
      ele: true
    },
    mapTransform: null,
    hoverPointIndex: null,
    chartHoverIdx: null,
    chartSamples: []
  };

  function showToast(message, type = 'info') {
    if (window.PowerGPX?.showToast) {
      window.PowerGPX.showToast(message, type);
      return;
    }
    console.log(`[${type}] ${message}`);
  }

  function copyToClipboard(text, successMsg, errorMsg) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast(successMsg, 'success'),
        () => fallbackCopy(text, successMsg, errorMsg)
      );
      return;
    }
    fallbackCopy(text, successMsg, errorMsg);
  }

  function fallbackCopy(text, successMsg, errorMsg) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
      showToast(successMsg, 'success');
    } catch {
      showToast(errorMsg, 'error');
    }
    textarea.remove();
  }

  // =========================================================================
  // GEOSPATIAL ENGINE & GPX XML PARSER
  // =========================================================================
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

  function extractHeartRate(trkpt) {
    const selectors = ['hr', 'ns3\\:hr', 'gpxtpx\\:hr', 'heartrate'];
    for (const sel of selectors) {
      const el = trkpt.querySelector(sel);
      if (el && el.textContent) {
        const val = parseFloat(el.textContent.trim());
        if (!Number.isNaN(val) && val > 25 && val < 245) return val;
      }
    }
    const descendants = trkpt.getElementsByTagName('*');
    for (let i = 0; i < descendants.length; i++) {
      const localName = (descendants[i].localName || descendants[i].nodeName).toLowerCase();
      if (localName === 'hr' || localName.endsWith(':hr') || localName === 'heartrate') {
        const val = parseFloat(descendants[i].textContent.trim());
        if (!Number.isNaN(val) && val > 25 && val < 245) return val;
      }
    }
    return null;
  }

  function parseGPX(xmlString, fileName = 'Activity.gpx') {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlString, 'application/xml');

    if (xmlDoc.querySelector('parsererror')) {
      throw new Error('Invalid or corrupted GPX XML file.');
    }

    const nameEl = xmlDoc.querySelector('trk > name') || xmlDoc.querySelector('metadata > name');
    const activityName = nameEl && nameEl.textContent.trim()
      ? nameEl.textContent.trim()
      : fileName.replace(/\.gpx$/i, '');

    // Extract activity type and creator
    const typeEl = xmlDoc.querySelector('trk > type');
    const activityType = typeEl && typeEl.textContent.trim() ? typeEl.textContent.trim() : 'running';

    const gpxEl = xmlDoc.querySelector('gpx');
    const creator = gpxEl && gpxEl.getAttribute('creator') ? gpxEl.getAttribute('creator') : '';

    const trkpts = Array.from(xmlDoc.querySelectorAll('trkpt'));
    if (trkpts.length < 2) {
      const rtepts = Array.from(xmlDoc.querySelectorAll('rtept'));
      if (rtepts.length < 2) {
        throw new Error('GPX file does not contain enough GPS trackpoints (<trkpt>).');
      }
      trkpts.push(...rtepts);
    }

    const rawPoints = [];
    for (let i = 0; i < trkpts.length; i++) {
      const pt = trkpts[i];
      const lat = parseFloat(pt.getAttribute('lat'));
      const lon = parseFloat(pt.getAttribute('lon'));
      if (Number.isNaN(lat) || Number.isNaN(lon)) continue;

      const eleEl = pt.querySelector('ele');
      const ele = eleEl ? parseFloat(eleEl.textContent) : null;

      const timeEl = pt.querySelector('time');
      const timeMs = timeEl ? Date.parse(timeEl.textContent.trim()) : null;

      rawPoints.push({
        lat,
        lon,
        ele: ele !== null && !Number.isNaN(ele) ? ele : null,
        timeMs: timeMs !== null && !Number.isNaN(timeMs) ? timeMs : null,
        hr: extractHeartRate(pt)
      });
    }

    if (rawPoints.length < 2) {
      throw new Error('Fewer than 2 valid GPS coordinates found.');
    }

    return buildActivityFromRawPoints(rawPoints, {
      activityName,
      fileName,
      activityType,
      creator
    });
  }

  function buildActivityFromRawPoints(rawPoints, meta = {}) {
    const {
      activityName = 'Activity',
      fileName = 'Activity.gpx',
      activityType = 'running',
      creator = ''
    } = meta;

    // 3-point moving average smoothing to suppress GPS altitude noise
    const smoothedEle = rawPoints.map((p, idx, arr) => {
      if (p.ele === null) return null;
      let sum = p.ele;
      let count = 1;
      if (idx > 0 && arr[idx - 1].ele !== null) { sum += arr[idx - 1].ele; count++; }
      if (idx < arr.length - 1 && arr[idx + 1].ele !== null) { sum += arr[idx + 1].ele; count++; }
      return sum / count;
    });

    const points = [];
    let cumDist2D = 0;
    let cumDist3D = 0;
    let cumMovingSec = 0;
    let cumElapsedSec = 0;
    let eleGain = 0;
    let eleLoss = 0;
    let hrSum = 0;
    let hrCount = 0;
    let hrMax = 0;

    const MIN_MOVING_SPEED_MPS = 0.8;
    const MAX_CONTINUOUS_GAP_SEC = 10;
    const ELE_DEADBAND_M = 0.6;
    let lastSignificantEle = smoothedEle[0];

    for (let i = 0; i < rawPoints.length; i++) {
      const curr = rawPoints[i];
      const ele = smoothedEle[i];
      let segDist2D = 0;
      let segDist3D = 0;
      let segElapsedSec = 0;
      let segMovingSec = 0;
      let instSpeedMps = 0;

      if (i > 0) {
        const prev = rawPoints[i - 1];
        segDist2D = haversineMeters(prev.lat, prev.lon, curr.lat, curr.lon);

        const prevEle = smoothedEle[i - 1];
        const dEle = (ele !== null && prevEle !== null) ? (ele - prevEle) : 0;
        segDist3D = Math.sqrt(segDist2D * segDist2D + dEle * dEle);

        if (curr.timeMs !== null && prev.timeMs !== null && curr.timeMs >= prev.timeMs) {
          segElapsedSec = (curr.timeMs - prev.timeMs) / 1000;
        }

        if (segElapsedSec > 0) {
          instSpeedMps = segDist2D / segElapsedSec;
          if (instSpeedMps >= MIN_MOVING_SPEED_MPS && segElapsedSec <= MAX_CONTINUOUS_GAP_SEC * 3) {
            segMovingSec = segElapsedSec;
          } else if (segElapsedSec > MAX_CONTINUOUS_GAP_SEC && instSpeedMps >= 1.2) {
            segMovingSec = segElapsedSec;
          }
        }

        if (ele !== null && lastSignificantEle !== null) {
          const diff = ele - lastSignificantEle;
          if (diff >= ELE_DEADBAND_M) {
            eleGain += diff;
            lastSignificantEle = ele;
          } else if (diff <= -ELE_DEADBAND_M) {
            eleLoss += Math.abs(diff);
            lastSignificantEle = ele;
          }
        }
      }

      cumDist2D += segDist2D;
      cumDist3D += segDist3D;
      cumElapsedSec += segElapsedSec;
      cumMovingSec += segMovingSec;

      if (curr.hr !== null) {
        hrSum += curr.hr;
        hrCount++;
        if (curr.hr > hrMax) hrMax = curr.hr;
      }

      points.push({
        index: i,
        lat: curr.lat,
        lon: curr.lon,
        ele,
        timeMs: curr.timeMs,
        hr: curr.hr,
        cumDist: cumDist2D,
        cumDist3D,
        cumMovingSec,
        cumElapsedSec,
        segDist: segDist2D,
        segMovingSec,
        segElapsedSec,
        speedMps: instSpeedMps
      });
    }

    const hasTimestamps = points.some((p) => p.timeMs !== null) && cumElapsedSec > 0;
    const hasElevation = points.some((p) => p.ele !== null);
    const hasHeartRate = hrCount > 0;

    if (cumMovingSec === 0 && cumElapsedSec > 0) {
      cumMovingSec = cumElapsedSec;
    }

    // Find the last valid timestamp for finish time
    let endTimeMs = null;
    for (let i = points.length - 1; i >= 0; i--) {
      if (points[i].timeMs !== null) {
        endTimeMs = points[i].timeMs;
        break;
      }
    }

    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: activityName,
      fileName,
      startTimeMs: points[0].timeMs,
      endTimeMs,
      type: activityType,
      creator,
      points,
      totalDist2D: cumDist2D,
      totalDist3D: cumDist3D,
      totalMovingSec: cumMovingSec,
      totalElapsedSec: cumElapsedSec,
      eleGain,
      eleLoss,
      avgHr: hasHeartRate ? Math.round(hrSum / hrCount) : null,
      maxHr: hasHeartRate ? Math.round(hrMax) : null,
      hasTimestamps,
      hasElevation,
      hasHeartRate
    };
  }

  // =========================================================================
  // CLIENT-SIDE BINARY FIT PARSER
  // =========================================================================
  function parseFIT(arrayBuffer, fileName = 'Activity.fit') {
    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.byteLength < 14) {
      throw new Error('Invalid FIT file: file is too small.');
    }

    const view = new DataView(arrayBuffer);
    const headerSize = bytes[0];
    if (headerSize < 12 || headerSize > bytes.byteLength) {
      throw new Error('Invalid FIT file header size.');
    }

    const sig = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (sig !== '.FIT') {
      throw new Error('Invalid FIT file signature.');
    }

    const dataSize = view.getUint32(4, true);
    const dataEnd = dataSize > 0
      ? Math.min(bytes.byteLength, headerSize + dataSize)
      : Math.max(headerSize, bytes.byteLength - 2);

    const FIT_EPOCH_MS = Date.UTC(1989, 11, 31, 0, 0, 0);
    const SEMICIRCLE_TO_DEG = 180 / 2147483648;
    const SPORT_NAMES = {
      0: 'generic',
      1: 'running',
      2: 'cycling',
      5: 'swimming',
      11: 'walking',
      17: 'hiking'
    };

    const definitions = {};
    let offset = headerSize;
    let lastTimestamp = 0;

    let activityName = fileName.replace(/\.fit$/i, '');
    let activityType = 'running';
    let creator = '';
    const rawPoints = [];

    function readFieldValue(off, size, baseType, littleEndian) {
      const typeNum = baseType & 0x1f;
      if (off + size > dataEnd) return null;

      if (typeNum === 7) {
        let str = '';
        for (let i = 0; i < size; i++) {
          const c = bytes[off + i];
          if (c === 0) break;
          str += String.fromCharCode(c);
        }
        return str.trim() || null;
      }

      if (size === 1) {
        if (typeNum === 1) {
          const v = view.getInt8(off);
          return v === 0x7f ? null : v;
        }
        const v = view.getUint8(off);
        if (typeNum === 10) return v === 0 ? null : v;
        return v === 0xff ? null : v;
      }
      if (size === 2) {
        if (typeNum === 3) {
          const v = view.getInt16(off, littleEndian);
          return v === 0x7fff ? null : v;
        }
        const v = view.getUint16(off, littleEndian);
        if (typeNum === 11) return v === 0 ? null : v;
        return v === 0xffff ? null : v;
      }
      if (size === 4) {
        if (typeNum === 5) {
          const v = view.getInt32(off, littleEndian);
          return v === 0x7fffffff ? null : v;
        }
        if (typeNum === 8) {
          const v = view.getFloat32(off, littleEndian);
          return Number.isFinite(v) ? v : null;
        }
        const v = view.getUint32(off, littleEndian);
        if (typeNum === 12) return v === 0 ? null : v;
        return v === 0xffffffff ? null : v;
      }
      if (size === 8 && typeNum === 9) {
        const v = view.getFloat64(off, littleEndian);
        return Number.isFinite(v) ? v : null;
      }
      return null;
    }

    while (offset < dataEnd) {
      const recordHeader = bytes[offset++];
      const isCompressedTs = (recordHeader & 0x80) !== 0;

      if (isCompressedTs) {
        const localMesgNum = (recordHeader >> 5) & 0x03;
        const timeOffset = recordHeader & 0x1f;
        lastTimestamp += (timeOffset - (lastTimestamp & 0x1f)) & 0x1f;
        const def = definitions[localMesgNum];
        if (!def) break;

        const fieldsMap = {};
        for (const f of def.fields) {
          const val = readFieldValue(offset, f.size, f.baseType, def.littleEndian);
          if (val !== null) fieldsMap[f.num] = val;
          offset += f.size;
        }
        offset += def.devBytes;
        processRecord(def.globalMesgNum, fieldsMap, lastTimestamp);
        continue;
      }

      const isDefinition = (recordHeader & 0x40) !== 0;
      const hasDevData = (recordHeader & 0x20) !== 0;
      const localMesgNum = recordHeader & 0x0f;

      if (isDefinition) {
        if (offset + 5 > dataEnd) break;
        const arch = bytes[offset + 1];
        const littleEndian = arch === 0;
        const globalMesgNum = view.getUint16(offset + 2, littleEndian);
        const numFields = bytes[offset + 4];
        offset += 5;

        const fields = [];
        for (let i = 0; i < numFields && offset + 3 <= dataEnd; i++) {
          fields.push({
            num: bytes[offset],
            size: bytes[offset + 1],
            baseType: bytes[offset + 2]
          });
          offset += 3;
        }

        let devBytes = 0;
        if (hasDevData && offset < dataEnd) {
          const numDevFields = bytes[offset++];
          for (let i = 0; i < numDevFields && offset + 3 <= dataEnd; i++) {
            devBytes += bytes[offset + 1];
            offset += 3;
          }
        }

        definitions[localMesgNum] = { globalMesgNum, littleEndian, fields, devBytes };
      } else {
        const def = definitions[localMesgNum];
        if (!def) break;

        const fieldsMap = {};
        for (const f of def.fields) {
          const val = readFieldValue(offset, f.size, f.baseType, def.littleEndian);
          if (val !== null) fieldsMap[f.num] = val;
          offset += f.size;
        }
        offset += def.devBytes;

        if (fieldsMap[253] !== undefined) {
          lastTimestamp = fieldsMap[253];
        }
        processRecord(def.globalMesgNum, fieldsMap, fieldsMap[253] ?? lastTimestamp);
      }
    }

    function processRecord(globalMesgNum, f, ts) {
      if (globalMesgNum === 0) {
        // FILE_ID
        if (typeof f[8] === 'string' && !creator) creator = f[8];
      } else if (globalMesgNum === 23) {
        // DEVICE_INFO
        if (typeof f[27] === 'string' && !creator) creator = f[27];
      } else if (globalMesgNum === 12) {
        // SPORT
        if (typeof f[3] === 'string') activityName = f[3];
        if (typeof f[0] === 'number' && SPORT_NAMES[f[0]]) {
          activityType = SPORT_NAMES[f[0]];
        }
      } else if (globalMesgNum === 20) {
        // RECORD
        const rawLat = f[0];
        const rawLon = f[1];
        if (typeof rawLat !== 'number' || typeof rawLon !== 'number') return;

        const lat = rawLat * SEMICIRCLE_TO_DEG;
        const lon = rawLon * SEMICIRCLE_TO_DEG;
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          return;
        }

        const rawEle = f[78] !== undefined ? f[78] : f[2];
        const ele = typeof rawEle === 'number' ? rawEle / 5 - 500 : null;
        const timeMs = typeof ts === 'number' && ts > 0 ? FIT_EPOCH_MS + ts * 1000 : null;
        const hr = typeof f[3] === 'number' && f[3] > 25 && f[3] < 245 ? f[3] : null;

        rawPoints.push({ lat, lon, ele, timeMs, hr });
      }
    }

    if (rawPoints.length < 2) {
      throw new Error('FIT file does not contain enough valid GPS record points.');
    }

    return buildActivityFromRawPoints(rawPoints, {
      activityName,
      fileName,
      activityType,
      creator
    });
  }

  // =========================================================================
  // LINEAR-INTERPOLATED SPLIT CALCULATOR
  // =========================================================================
  function calculateSplits(activity, stepMeters = 1000, useMovingTime = true) {
    const isDark = document.documentElement.classList.contains('dark');
    const pts = activity.points;
    if (!pts || pts.length < 2) return [];

    const splits = [];
    let nextTargetDist = stepMeters;
    let splitStartDist = 0;
    let splitStartTime = 0;
    let splitStartEle = pts[0].ele;
    let splitStartPtIdx = 0;

    function computeSplitMetrics(startIdx, endIdx, startEleInterp, endEleInterp) {
      let hrWeightedSum = 0;
      let hrWeightTotal = 0;
      let gain = 0;
      let loss = 0;

      let prevEle = startEleInterp;
      for (let k = startIdx; k <= endIdx; k++) {
        const p = pts[k];
        if (p.hr !== null) {
          const w = p.segDist > 0 ? p.segDist : 1;
          hrWeightedSum += p.hr * w;
          hrWeightTotal += w;
        }
        if (k > startIdx && p.ele !== null && prevEle !== null) {
          const d = p.ele - prevEle;
          if (d > 0) gain += d;
          else loss += Math.abs(d);
          prevEle = p.ele;
        }
      }
      if (endEleInterp !== null && prevEle !== null) {
        const d = endEleInterp - prevEle;
        if (d > 0) gain += d;
        else loss += Math.abs(d);
      }

      return {
        avgHr: hrWeightTotal > 0 ? Math.round(hrWeightedSum / hrWeightTotal) : null,
        eleGain: Math.round(gain),
        eleLoss: Math.round(loss)
      };
    }

    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];

      while (curr.cumDist >= nextTargetDist && nextTargetDist <= activity.totalDist2D + 0.01) {
        const segLen = curr.cumDist - prev.cumDist;
        const ratio = segLen > 0 ? (nextTargetDist - prev.cumDist) / segLen : 0;

        const prevTime = useMovingTime ? prev.cumMovingSec : prev.cumElapsedSec;
        const currTime = useMovingTime ? curr.cumMovingSec : curr.cumElapsedSec;
        const interpTime = prevTime + ratio * (currTime - prevTime);

        const interpEle = (prev.ele !== null && curr.ele !== null)
          ? prev.ele + ratio * (curr.ele - prev.ele)
          : (curr.ele ?? prev.ele);

        const splitDist = nextTargetDist - splitStartDist;
        const splitDurationSec = Math.max(0, interpTime - splitStartTime);
        const paceSecPerKm = splitDist > 0 ? (splitDurationSec / (splitDist / 1000)) : 0;

        const metrics = computeSplitMetrics(splitStartPtIdx, i - 1, splitStartEle, interpEle);

        splits.push({
          number: splits.length + 1,
          isPartial: false,
          startDist: splitStartDist,
          endDist: nextTargetDist,
          distanceM: splitDist,
          durationSec: splitDurationSec,
          cumulativeSec: interpTime,
          paceSecPerKm,
          eleGain: metrics.eleGain,
          eleLoss: metrics.eleLoss,
          avgHr: metrics.avgHr,
          startPtIdx: splitStartPtIdx,
          endPtIdx: i
        });

        splitStartDist = nextTargetDist;
        splitStartTime = interpTime;
        splitStartEle = interpEle;
        splitStartPtIdx = i;
        nextTargetDist += stepMeters;
      }
    }

    const lastPt = pts[pts.length - 1];
    const remainingDist = lastPt.cumDist - splitStartDist;
    if (remainingDist >= 5) {
      const finalTime = useMovingTime ? lastPt.cumMovingSec : lastPt.cumElapsedSec;
      const splitDurationSec = Math.max(0, finalTime - splitStartTime);
      const paceSecPerKm = remainingDist > 0 ? (splitDurationSec / (remainingDist / 1000)) : 0;
      const metrics = computeSplitMetrics(splitStartPtIdx, pts.length - 1, splitStartEle, lastPt.ele);

      splits.push({
        number: splits.length + 1,
        isPartial: true,
        startDist: splitStartDist,
        endDist: lastPt.cumDist,
        distanceM: remainingDist,
        durationSec: splitDurationSec,
        cumulativeSec: finalTime,
        paceSecPerKm,
        eleGain: metrics.eleGain,
        eleLoss: metrics.eleLoss,
        avgHr: metrics.avgHr,
        startPtIdx: splitStartPtIdx,
        endPtIdx: pts.length - 1
      });
    }

    return splits;
  }

  // =========================================================================
  // FORMATTING UTILITIES
  // =========================================================================
  function formatPace(secPerKm) {
    if (!secPerKm || !Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return '--:--';
    const totalSec = Math.round(secPerKm);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }

  function formatDuration(totalSeconds) {
    if (!totalSeconds || !Number.isFinite(totalSeconds) || totalSeconds < 0) return '00:00';
    const s = Math.round(totalSeconds);
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }

  function formatDateEN(ms) {
    if (!ms) return 'Timestamp unavailable';
    try {
      return new Intl.DateTimeFormat('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }).format(new Date(ms));
    } catch {
      return new Date(ms).toUTCString();
    }
  }

  function formatTimeOfDay(ms) {
    if (!ms) return '--:--';
    try {
      return new Intl.DateTimeFormat('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(new Date(ms));
    } catch {
      const d = new Date(ms);
      return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
    }
  }

  // =========================================================================
  // HR & PACE ZONE CALCULATIONS
  // =========================================================================
  // Standard 5-zone HR model (% of Max HR)
  const HR_ZONES = [
    { id: 1, name: 'Z1 Recovery', minPct: 50, maxPct: 60, color: '#38bdf8', label: 'Recovery' },
    { id: 2, name: 'Z2 Aerobic', minPct: 60, maxPct: 70, color: '#22c55e', label: 'Aerobic' },
    { id: 3, name: 'Z3 Tempo', minPct: 70, maxPct: 80, color: '#eab308', label: 'Tempo' },
    { id: 4, name: 'Z4 Threshold', minPct: 80, maxPct: 90, color: '#f97316', label: 'Threshold' },
    { id: 5, name: 'Z5 Maximum', minPct: 90, maxPct: 100, color: '#ef4444', label: 'Maximum' }
  ];

  // Pace zones based on avg pace (for running)
  function getPaceZones(avgPaceSecPerKm) {
    if (!avgPaceSecPerKm || avgPaceSecPerKm <= 0) return [];
    const base = avgPaceSecPerKm;
    return [
      { id: 1, name: 'Easy', min: base * 1.25, max: base * 1.15, color: '#22c55e', label: 'Easy' },       // >115% avg
      { id: 2, name: 'Aerobic', min: base * 1.15, max: base * 1.05, color: '#38bdf8', label: 'Aerobic' }, // 105-115%
      { id: 3, name: 'Tempo', min: base * 1.05, max: base * 0.95, color: '#eab308', label: 'Tempo' },     // 95-105%
      { id: 4, name: 'Threshold', min: base * 0.95, max: base * 0.85, color: '#f97316', label: 'Threshold' }, // 85-95%
      { id: 5, name: 'VO2max', min: base * 0.85, max: 0, color: '#ef4444', label: 'VO₂max' }             // <85%
    ];
  }

  function calculateHRZoneDistribution(activity, maxHr) {
    const pts = activity.points;
    if (!pts || pts.length < 2 || !activity.hasHeartRate) return null;

    let totalMovingSec = 0;
    const zoneSecs = HR_ZONES.map(() => 0);

    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];

      if (curr.hr === null) continue;

      const segMovingSec = curr.segMovingSec || 0;
      if (segMovingSec <= 0) continue;

      totalMovingSec += segMovingSec;
      const pct = (curr.hr / maxHr) * 100;

      for (let z = 0; z < HR_ZONES.length; z++) {
        const zone = HR_ZONES[z];
        if (pct >= zone.minPct && pct <= zone.maxPct) {
          zoneSecs[z] += segMovingSec;
          break;
        }
        if (z === HR_ZONES.length - 1 && pct > zone.maxPct) {
          zoneSecs[z] += segMovingSec; // Z5 catches all >90%
        }
      }
    }

    if (totalMovingSec === 0) return null;

    return {
      totalMovingSec,
      zones: HR_ZONES.map((zone, idx) => ({
        ...zone,
        seconds: zoneSecs[idx],
        pct: totalMovingSec > 0 ? ((zoneSecs[idx] / totalMovingSec) * 100).toFixed(1) : '0.0'
      }))
    };
  }

  function calculatePaceZoneDistribution(activity, avgPaceSecPerKm) {
    const pts = activity.points;
    if (!pts || pts.length < 2 || !activity.hasTimestamps) return null;

    const paceZones = getPaceZones(avgPaceSecPerKm);
    if (paceZones.length === 0) return null;

    let totalMovingSec = 0;
    const zoneSecs = paceZones.map(() => 0);

    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];

      const segMovingSec = curr.segMovingSec || 0;
      if (segMovingSec <= 0) continue;

      if (curr.speedMps <= 0.8) continue; // Only moving segments

      totalMovingSec += segMovingSec;
      const paceSec = curr.speedMps > 0 ? (1000 / curr.speedMps) : 0;
      if (paceSec <= 0) continue;

      for (let z = 0; z < paceZones.length; z++) {
        const zone = paceZones[z];
        const minPace = zone.max || Infinity;
        const maxPace = zone.min;
        if (paceSec >= minPace && paceSec <= maxPace) {
          zoneSecs[z] += segMovingSec;
          break;
        }
        if (z === paceZones.length - 1 && paceSec < minPace) {
          zoneSecs[z] += segMovingSec; // VO2max catches all faster
        }
      }
    }

    if (totalMovingSec === 0) return null;

    return {
      totalMovingSec,
      zones: paceZones.map((zone, idx) => ({
        ...zone,
        seconds: zoneSecs[idx],
        pct: totalMovingSec > 0 ? ((zoneSecs[idx] / totalMovingSec) * 100).toFixed(1) : '0.0',
        paceRange: zone.max > 0
          ? `${formatPace(zone.min)} – ${formatPace(zone.max)}/km`
          : `${formatPace(zone.min)}+/km`
      }))
    };
  }

  function renderZonesPanel(activity) {
    const zonesPanel = document.getElementById('an-zones-panel');
    if (!zonesPanel) return;

    if (!activity.hasHeartRate && !activity.hasTimestamps) {
      zonesPanel.classList.add('hidden');
      return;
    }

    zonesPanel.classList.remove('hidden');

    // Get Max HR from input (or activity maxHr)
    const maxHrInput = document.getElementById('an-max-hr-input');
    const maxHr = maxHrInput ? Math.max(120, Math.min(220, parseInt(maxHrInput.value) || 190)) : 190;

    const activeDuration = state.useMovingTime ? activity.totalMovingSec : activity.totalElapsedSec;
    const distKm = activity.totalDist2D / 1000;
    const avgPaceSec = (activity.hasTimestamps && distKm > 0) ? (activeDuration / distKm) : 0;

    // HR Zones
    const hrContainer = document.getElementById('an-hr-zones');
    if (hrContainer && activity.hasHeartRate) {
      const hrDist = calculateHRZoneDistribution(activity, maxHr);
      if (hrDist) {
        hrContainer.innerHTML = hrDist.zones.map((z) => `
          <div class="bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-ptborder rounded-xl p-3 space-y-1.5">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-slate-700 dark:text-slate-300">${z.label}</span>
              <span class="text-[10px] font-mono text-slate-500 dark:text-slate-400">${z.pct}%</span>
            </div>
            <div class="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div class="h-full rounded-full transition-all duration-700" style="width: ${z.pct}%; background: ${z.color}"></div>
            </div>
            <div class="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
              ${formatDuration(z.seconds)} / ${hrDist.totalMovingSec ? formatDuration(hrDist.totalMovingSec) : '--:--'}
            </div>
            <div class="text-[10px] text-slate-400 dark:text-slate-500">${Math.round((z.minPct * maxHr) / 100)}–${Math.round((z.maxPct * maxHr) / 100)} bpm</div>
          </div>
        `).join('');
      } else {
        hrContainer.innerHTML = '<div class="col-span-5 text-center text-xs text-slate-400 py-4">No HR data available</div>';
      }
    } else if (hrContainer) {
      hrContainer.innerHTML = '<div class="col-span-5 text-center text-xs text-slate-400 py-4">No HR telemetry in this GPX</div>';
    }

    // Pace Zones
    const paceContainer = document.getElementById('an-pace-zones');
    if (paceContainer && activity.hasTimestamps) {
      const paceDist = calculatePaceZoneDistribution(activity, avgPaceSec);
      if (paceDist) {
        paceContainer.innerHTML = paceDist.zones.map((z) => `
          <div class="bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-ptborder rounded-xl p-3 space-y-1.5">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-slate-700 dark:text-slate-300">${z.label}</span>
              <span class="text-[10px] font-mono text-slate-500 dark:text-slate-400">${z.pct}%</span>
            </div>
            <div class="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div class="h-full rounded-full transition-all duration-700" style="width: ${z.pct}%; background: ${z.color}"></div>
            </div>
            <div class="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
              ${formatDuration(z.seconds)} / ${paceDist.totalMovingSec ? formatDuration(paceDist.totalMovingSec) : '--:--'}
            </div>
            <div class="text-[10px] text-slate-400 dark:text-slate-500">${z.paceRange}</div>
          </div>
        `).join('');
      } else {
        paceContainer.innerHTML = '<div class="col-span-5 text-center text-xs text-slate-400 py-4">No pace data available</div>';
      }
    } else if (paceContainer) {
      paceContainer.innerHTML = '<div class="col-span-5 text-center text-xs text-slate-400 py-4">No timing data in this GPX</div>';
    }
  }

  // =========================================================================
  // DASHBOARD RENDERING
  // =========================================================================
  function renderDashboard() {
    const activity = state.activities[state.activeIndex];
    if (!activity) return;

    document.getElementById('an-empty-state')?.classList.add('hidden');
    document.getElementById('an-dashboard')?.classList.remove('hidden');

    const uploadLabel = document.getElementById('an-upload-btn-label');
    if (uploadLabel) uploadLabel.textContent = 'Upload New GPX';

    const selector = document.getElementById('an-activity-selector');
    if (selector) {
      if (state.activities.length > 1) {
        selector.classList.remove('hidden');
        selector.innerHTML = state.activities
          .map((act, idx) => `<option value="${idx}" ${idx === state.activeIndex ? 'selected' : ''}>${act.name} (${(act.totalDist2D / 1000).toFixed(2)} km)</option>`)
          .join('');
      } else {
        selector.classList.add('hidden');
      }
    }

    document.getElementById('an-activity-title').textContent = activity.name;
    document.getElementById('an-meta-date').textContent = formatDateEN(activity.startTimeMs);
    document.getElementById('an-meta-points').textContent = `• ${activity.points.length.toLocaleString()} trackpoints`;

    // Activity type badge
    const typeEl = document.getElementById('an-meta-type');
    if (typeEl) {
      const typeLabel = activity.type ? activity.type.charAt(0).toUpperCase() + activity.type.slice(1) : 'Running';
      typeEl.textContent = typeLabel;
      typeEl.classList.remove('hidden');
    }

    // Creator badge
    const creatorEl = document.getElementById('an-meta-creator');
    if (creatorEl) {
      if (activity.creator) {
        creatorEl.textContent = activity.creator;
        creatorEl.classList.remove('hidden');
      } else {
        creatorEl.textContent = '';
        creatorEl.classList.add('hidden');
      }
    }

    const splits = calculateSplits(activity, state.splitStepMeters, state.useMovingTime);
    const kmSplits = state.splitStepMeters === 1000
      ? splits
      : calculateSplits(activity, 1000, state.useMovingTime);

    const distKm = activity.totalDist2D / 1000;
    const dist3DKm = activity.totalDist3D / 1000;
    const activeDuration = state.useMovingTime ? activity.totalMovingSec : activity.totalElapsedSec;
    const avgPaceSec = (activity.hasTimestamps && distKm > 0) ? (activeDuration / distKm) : 0;
    const avgSpeedKmh = (activity.hasTimestamps && activeDuration > 0) ? (distKm / (activeDuration / 3600)) : 0;

    document.getElementById('an-kpi-distance').innerHTML = `${distKm.toFixed(2)} <span class="text-sm font-semibold text-slate-400">km</span>`;
    document.getElementById('an-kpi-distance-sub').textContent = `3D Distance: ${dist3DKm.toFixed(2)} km`;

    document.getElementById('an-kpi-time-label').textContent = state.useMovingTime ? 'Moving Time' : 'Elapsed Time';
    document.getElementById('an-kpi-time').textContent = activity.hasTimestamps ? formatDuration(activeDuration) : '--:--';
    document.getElementById('an-kpi-time-sub').textContent = state.useMovingTime
      ? `Elapsed: ${formatDuration(activity.totalElapsedSec)}`
      : `Moving: ${formatDuration(activity.totalMovingSec)}`;

    // Finish time
    const finishEl = document.getElementById('an-kpi-time-finish');
    if (finishEl) {
      if (activity.hasTimestamps && activity.endTimeMs) {
        finishEl.innerHTML = `<svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg><span>Finish: ${formatTimeOfDay(activity.endTimeMs)}</span>`;
        finishEl.classList.remove('hidden');
      } else {
        finishEl.innerHTML = `<svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg><span>Finish: --:--</span>`;
      }
    }

    document.getElementById('an-kpi-pace').innerHTML = `${formatPace(avgPaceSec)} <span class="text-sm font-semibold text-slate-400">/km</span>`;
    document.getElementById('an-kpi-speed').textContent = `${avgSpeedKmh.toFixed(1)} km/h`;

    document.getElementById('an-kpi-hr').innerHTML = activity.avgHr
      ? `${activity.avgHr} <span class="text-sm font-semibold text-slate-400">bpm</span>`
      : `-- <span class="text-sm font-semibold text-slate-400">bpm</span>`;
    document.getElementById('an-kpi-hr-max').textContent = activity.maxHr ? `Max HR: ${activity.maxHr} bpm` : 'No HR telemetry';

    document.getElementById('an-kpi-ele-gain').innerHTML = activity.hasElevation
      ? `+${Math.round(activity.eleGain)} <span class="text-sm font-semibold text-slate-400">m</span>`
      : `-- <span class="text-sm font-semibold text-slate-400">m</span>`;
    document.getElementById('an-kpi-ele-loss').textContent = activity.hasElevation
      ? `Loss: -${Math.round(activity.eleLoss)} m`
      : 'No elevation data';

    const eligibleKmSplits = kmSplits.filter((s) => s.paceSecPerKm > 0 && (!s.isPartial || kmSplits.length === 1));
    if (eligibleKmSplits.length > 0) {
      const bestKm = eligibleKmSplits.reduce((min, s) => (s.paceSecPerKm < min.paceSecPerKm ? s : min), eligibleKmSplits[0]);
      document.getElementById('an-kpi-best-split').innerHTML = `${formatPace(bestKm.paceSecPerKm)} <span class="text-sm font-semibold text-slate-400">/km</span>`;
      document.getElementById('an-kpi-best-split-num').textContent = `KM #${bestKm.number} (${(bestKm.distanceM / 1000).toFixed(2)} km)`;
    } else {
      document.getElementById('an-kpi-best-split').innerHTML = `--:-- <span class="text-sm font-semibold text-slate-400">/km</span>`;
      document.getElementById('an-kpi-best-split-num').textContent = 'No splits';
    }

    renderSplitsTable(splits, activity);
    drawTelemetryChart(activity);
    drawRouteCanvas(activity, splits);
    renderZonesPanel(activity);
  }

  function renderSplitsTable(splits, activity) {
    const tbody = document.getElementById('an-splits-body');
    const badge = document.getElementById('an-splits-count-badge');
    if (badge) badge.textContent = `${splits.length} splits`;

    if (splits.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-slate-400">No split data available for this file.</td></tr>`;
      return;
    }

    const fullSplits = splits.filter((s) => s.paceSecPerKm > 0 && !s.isPartial);
    const referenceSplits = fullSplits.length > 0 ? fullSplits : splits.filter((s) => s.paceSecPerKm > 0);
    const validPaces = referenceSplits.map((s) => s.paceSecPerKm);
    const fastestPace = validPaces.length ? Math.min(...validPaces) : 0;
    const slowestPace = validPaces.length ? Math.max(...validPaces) : 0;

    tbody.innerHTML = splits.map((s, idx) => {
      const isFastest = validPaces.length > 1 && s.paceSecPerKm === fastestPace && (!s.isPartial || fullSplits.length === 0);
      const isSlowest = validPaces.length > 1 && s.paceSecPerKm === slowestPace && (!s.isPartial || fullSplits.length === 0);
      const isSelected = state.highlightedSplitIdx === idx;

      let barPct = 65;
      if (s.paceSecPerKm > 0 && slowestPace > fastestPace) {
        const normalized = (slowestPace - s.paceSecPerKm) / (slowestPace - fastestPace);
        barPct = Math.round(Math.max(20, Math.min(100, 35 + normalized * 65)));
      }

      let barColor = 'bg-sky-500';
      let badgeHtml = '';
      if (isFastest) {
        barColor = 'bg-emerald-500';
        badgeHtml = `<span class="ml-1.5 px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">FASTEST</span>`;
      } else if (isSlowest) {
        barColor = 'bg-rose-500';
        badgeHtml = `<span class="ml-1.5 px-1.5 py-0.5 text-[10px] font-bold rounded bg-rose-500/15 text-rose-600 dark:text-rose-400">SLOWEST</span>`;
      }

      const eleText = activity.hasElevation
        ? `<span class="text-emerald-600 dark:text-emerald-400">+${s.eleGain}m</span> <span class="text-slate-400">/</span> <span class="text-rose-600 dark:text-rose-400">-${s.eleLoss}m</span>`
        : `<span class="text-slate-400">--</span>`;

      const hrText = s.avgHr
        ? `<span class="font-semibold text-rose-600 dark:text-rose-400">${s.avgHr}</span> <span class="text-[11px] text-slate-400">bpm</span>`
        : `<span class="text-slate-400">--</span>`;

      return `
        <tr data-split-idx="${idx}" class="an-split-row cursor-pointer transition-colors ${isSelected ? 'bg-sky-500/15' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}">
          <td class="py-3 px-4 whitespace-nowrap">
            <span class="font-bold text-slate-900 dark:text-white">#${s.number}</span>
            <span class="text-xs font-mono text-slate-500 dark:text-slate-400 ml-1">(${(s.distanceM / 1000).toFixed(2)} km)</span>
            ${s.isPartial ? '<span class="ml-1 px-1.5 py-0.5 text-[10px] rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700">Partial</span>' : ''}
          </td>
          <td class="py-3 px-4 font-mono text-xs sm:text-sm text-slate-700 dark:text-slate-200 whitespace-nowrap">
            ${activity.hasTimestamps ? formatDuration(s.durationSec) : '--:--'}
          </td>
          <td class="py-3 px-4 font-mono font-bold text-sky-600 dark:text-sky-300 whitespace-nowrap">
            ${formatPace(s.paceSecPerKm)} ${badgeHtml}
          </td>
          <td class="py-3 px-4">
            <div class="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div class="h-full ${barColor} rounded-full transition-all duration-500" style="width: ${s.paceSecPerKm > 0 ? barPct : 0}%"></div>
            </div>
          </td>
          <td class="py-3 px-4 text-right font-mono text-xs whitespace-nowrap">
            ${eleText}
          </td>
          <td class="py-3 px-4 text-right font-mono text-xs sm:text-sm whitespace-nowrap">
            ${hrText}
          </td>
          <td class="py-3 px-4 text-right font-mono text-xs sm:text-sm text-slate-500 dark:text-slate-400 whitespace-nowrap">
            ${activity.hasTimestamps ? formatDuration(s.cumulativeSec) : '--:--'}
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('.an-split-row').forEach((row) => {
      row.addEventListener('click', () => {
        const idx = parseInt(row.getAttribute('data-split-idx'), 10);
        toggleSplitHighlight(idx);
      });
    });
  }

  function toggleSplitHighlight(idx) {
    const activity = state.activities[state.activeIndex];
    if (!activity) return;
    state.highlightedSplitIdx = state.highlightedSplitIdx === idx ? null : idx;
    const resetBtn = document.getElementById('an-map-clear');
    if (resetBtn) {
      resetBtn.classList.toggle('hidden', state.highlightedSplitIdx === null);
    }
    const splits = calculateSplits(activity, state.splitStepMeters, state.useMovingTime);
    renderSplitsTable(splits, activity);
    drawRouteCanvas(activity, splits);
  }

  // =========================================================================
  // TELEMETRY CHART (WITH SYNCED ROUTE HOVER)
  // =========================================================================
  function buildChartSamples(activity) {
    const isDark = document.documentElement.classList.contains('dark');
    const pts = activity.points;
    const maxSamples = Math.min(200, pts.length);
    const step = Math.max(1, Math.floor(pts.length / maxSamples));
    const windowRadius = Math.max(2, Math.floor(step * 1.5));
    const samples = [];

    for (let i = 0; i < pts.length; i += step) {
      const p = pts[i];
      const startIdx = Math.max(0, i - windowRadius);
      const endIdx = Math.min(pts.length - 1, i + windowRadius);
      const dDist = pts[endIdx].cumDist - pts[startIdx].cumDist;
      const dTime = state.useMovingTime
        ? (pts[endIdx].cumMovingSec - pts[startIdx].cumMovingSec)
        : (pts[endIdx].cumElapsedSec - pts[startIdx].cumElapsedSec);

      let paceSec = null;
      if (activity.hasTimestamps && dDist > 5 && dTime > 0) {
        const secPerKm = dTime / (dDist / 1000);
        if (secPerKm >= 120 && secPerKm <= 900) {
          paceSec = secPerKm;
        }
      }

      samples.push({
        ptIndex: i,
        distKm: p.cumDist / 1000,
        paceSec,
        hr: p.hr,
        ele: p.ele
      });
    }
    return samples;
  }

  function updateChartTooltip(sample) {
    const tooltip = document.getElementById('an-chart-tooltip');
    if (!tooltip) return;
    if (!sample) {
      tooltip.classList.add('hidden');
      return;
    }

    const rows = [`<div class="font-bold text-sky-400">Distance: ${sample.distKm.toFixed(2)} km</div>`];
    if (state.seriesVisibility.pace && sample.paceSec !== null) {
      rows.push(`<div class="text-sky-300">Pace: ${formatPace(sample.paceSec)} /km</div>`);
    }
    if (state.seriesVisibility.hr && sample.hr !== null) {
      rows.push(`<div class="text-rose-400">Heart Rate: ${Math.round(sample.hr)} bpm</div>`);
    }
    if (state.seriesVisibility.ele && sample.ele !== null) {
      rows.push(`<div class="text-emerald-400">Elevation: ${Math.round(sample.ele)} m</div>`);
    }

    tooltip.innerHTML = rows.join('');
    tooltip.classList.remove('hidden');
  }

  function updateMapHoverReadout(pt) {
    const readout = document.getElementById('an-map-hover');
    if (!readout) return;
    if (!pt) {
      readout.classList.add('hidden');
      return;
    }
    const paceSec = pt.speedMps > 0.8 ? (1000 / pt.speedMps) : 0;
    const hrPart = pt.hr ? ` • ${Math.round(pt.hr)} bpm` : '';
    const elePart = pt.ele !== null ? ` • ${Math.round(pt.ele)}m` : '';
    readout.textContent = `${(pt.cumDist / 1000).toFixed(2)} km • ${formatPace(paceSec)}/km${hrPart}${elePart}`;
    readout.classList.remove('hidden');
  }

  function drawTelemetryChart(activity) {
    const canvas = document.getElementById('an-chart-canvas');
    if (!canvas || !activity) return;

    const parent = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const style = getComputedStyle(parent);
    const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const width = Math.max(280, Math.floor(parent.clientWidth - padX));
    const height = Math.max(260, Math.floor(parent.clientHeight - padY));

    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const isDark = document.documentElement.classList.contains('dark');
    const samples = buildChartSamples(activity);
    state.chartSamples = samples;
    if (samples.length < 2) return;

    const padLeft = 48;
    const padRight = 44;
    const padTop = 20;
    const padBottom = 30;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const maxDist = Math.max(0.01, samples[samples.length - 1].distKm);
    const xForDist = (d) => padLeft + (d / maxDist) * plotW;

    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
    ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';

    const gridRows = 4;
    for (let r = 0; r <= gridRows; r++) {
      const y = padTop + (r / gridRows) * plotH;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
    }

    const xTicks = 5;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let t = 0; t <= xTicks; t++) {
      const d = (t / xTicks) * maxDist;
      const x = xForDist(d);
      ctx.fillText(`${d.toFixed(1)}k`, x, padTop + plotH + 8);
    }

    // 1. Elevation Area Overlay (Emerald)
    const validEles = samples.map((s) => s.ele).filter((v) => v !== null);
    if (state.seriesVisibility.ele && validEles.length > 1) {
      const minEle = Math.min(...validEles);
      const maxEle = Math.max(...validEles);
      const eleSpan = Math.max(5, maxEle - minEle);
      const yForEle = (e) => padTop + plotH - ((e - minEle) / eleSpan) * (plotH * 0.82);

      ctx.beginPath();
      let started = false;
      let lastX = padLeft;
      samples.forEach((s) => {
        if (s.ele === null) return;
        const x = xForDist(s.distKm);
        const y = yForEle(s.ele);
        if (!started) {
          ctx.moveTo(x, padTop + plotH);
          ctx.lineTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
        lastX = x;
      });
      if (started) {
        ctx.lineTo(lastX, padTop + plotH);
        ctx.closePath();
        ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
        ctx.fill();

        ctx.beginPath();
        let strokeStarted = false;
        samples.forEach((s) => {
          if (s.ele === null) return;
          const x = xForDist(s.distKm);
          const y = yForEle(s.ele);
          if (!strokeStarted) { ctx.moveTo(x, y); strokeStarted = true; }
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }

    // 2. Pace Line Overlay (Sky Blue - Inverted so faster pace is higher)
    const validPaces = samples.map((s) => s.paceSec).filter((v) => v !== null);
    if (state.seriesVisibility.pace && validPaces.length > 1) {
      const minPace = Math.min(...validPaces);
      const maxPace = Math.max(...validPaces);
      const pacePad = Math.max(15, (maxPace - minPace) * 0.15);
      const topPace = Math.max(60, minPace - pacePad);
      const botPace = maxPace + pacePad;
      const yForPace = (p) => padTop + ((p - topPace) / (botPace - topPace)) * plotH;

      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let r = 0; r <= gridRows; r++) {
        const pVal = topPace + (r / gridRows) * (botPace - topPace);
        const y = padTop + (r / gridRows) * plotH;
        ctx.fillText(formatPace(pVal), padLeft - 6, y);
      }

      ctx.beginPath();
      let started = false;
      samples.forEach((s) => {
        if (s.paceSec === null) return;
        const x = xForDist(s.distKm);
        const y = yForPace(s.paceSec);
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // 3. Heart Rate Line Overlay (Rose Red)
    const validHrs = samples.map((s) => s.hr).filter((v) => v !== null);
    if (state.seriesVisibility.hr && validHrs.length > 1) {
      const minHr = Math.max(40, Math.min(...validHrs) - 8);
      const maxHr = Math.min(230, Math.max(...validHrs) + 8);
      const hrSpan = Math.max(10, maxHr - minHr);
      const yForHr = (h) => padTop + plotH - ((h - minHr) / hrSpan) * plotH;

      ctx.fillStyle = '#f43f5e';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (let r = 0; r <= gridRows; r++) {
        const hVal = Math.round(maxHr - (r / gridRows) * hrSpan);
        const y = padTop + (r / gridRows) * plotH;
        ctx.fillText(`${hVal}`, padLeft + plotW + 6, y);
      }

      ctx.beginPath();
      let started = false;
      samples.forEach((s) => {
        if (s.hr === null) return;
        const x = xForDist(s.distKm);
        const y = yForHr(s.hr);
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // 4. Vertical Crosshair when Hovering
    if (state.chartHoverIdx !== null && samples[state.chartHoverIdx]) {
      const hs = samples[state.chartHoverIdx];
      const hx = xForDist(hs.distKm);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + plotH);
      ctx.strokeStyle = isDark ? 'rgba(248, 250, 252, 0.45)' : 'rgba(15, 23, 42, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // =========================================================================
  // INTERACTIVE 2D GPS ROUTE MAP
  // =========================================================================
  function interpolateColor(ratio, mode) {
    const t = Math.max(0, Math.min(1, ratio));
    if (mode === 'elevation') {
      const r = Math.round(16 + t * (244 - 16));
      const g = Math.round(185 + t * (63 - 185));
      const b = Math.round(129 + t * (94 - 129));
      return `rgb(${r}, ${g}, ${b})`;
    }
    const r = Math.round(16 + t * (244 - 16));
    const g = Math.round(185 - t * 120);
    const b = Math.round(129 - t * 40);
    return `rgb(${r}, ${g}, ${b})`;
  }

  function drawRouteCanvas(activity, splits) {
    const canvas = document.getElementById('an-route-canvas');
    if (!canvas || !activity) return;

    const parent = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const style = getComputedStyle(parent);
    const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const width = Math.max(260, Math.floor(parent.clientWidth - padX));
    const height = Math.max(300, Math.floor(parent.clientHeight - padY));

    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const isDark = document.documentElement.classList.contains('dark');
    const pts = activity.points;

    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    let minEle = Infinity, maxEle = -Infinity;
    for (const p of pts) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
      if (p.ele !== null) {
        if (p.ele < minEle) minEle = p.ele;
        if (p.ele > maxEle) maxEle = p.ele;
      }
    }

    const midLatRad = ((minLat + maxLat) / 2) * (Math.PI / 180);
    const lonScale = Math.cos(midLatRad);

    const spanX = Math.max(1e-6, (maxLon - minLon) * lonScale);
    const spanY = Math.max(1e-6, maxLat - minLat);

    const pad = 38;
    const drawW = width - pad * 2;
    const drawH = height - pad * 2 - 24;
    const scale = Math.min(drawW / spanX, drawH / spanY);

    const offsetX = pad + (drawW - spanX * scale) / 2;
    const offsetY = pad + (drawH - spanY * scale) / 2;

    const project = (lat, lon) => ({
      x: offsetX + (lon - minLon) * lonScale * scale,
      y: offsetY + (maxLat - lat) * scale
    });

    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.06)';
    ctx.lineWidth = 1;
    for (let gx = 36; gx < width; gx += 48) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, height); ctx.stroke();
    }
    for (let gy = 36; gy < height; gy += 48) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(width, gy); ctx.stroke();
    }

    const validSpeeds = pts.map((p) => p.speedMps).filter((v) => v > 0.8 && v < 9);
    const minSpd = validSpeeds.length ? Math.min(...validSpeeds) : 1.5;
    const maxSpd = validSpeeds.length ? Math.max(...validSpeeds) : 4.5;
    const spdSpan = Math.max(0.2, maxSpd - minSpd);
    const eleSpan = Math.max(2, maxEle - minEle);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (state.highlightedSplitIdx !== null) {
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const { x, y } = project(p.lat, p.lon);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.stroke();

      const sp = splits[state.highlightedSplitIdx];
      if (sp) {
        ctx.beginPath();
        for (let i = sp.startPtIdx; i <= sp.endPtIdx; i++) {
          const { x, y } = project(pts[i].lat, pts[i].lon);
          if (i === sp.startPtIdx) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineWidth = 6.5;
        ctx.strokeStyle = '#38bdf8';
        ctx.stroke();
      }
    } else {
      ctx.lineWidth = 4.5;
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const curr = pts[i];
        const c1 = project(prev.lat, prev.lon);
        const c2 = project(curr.lat, curr.lon);

        let ratio = 0.5;
        if (state.mapColorMode === 'elevation' && curr.ele !== null && Number.isFinite(minEle)) {
          ratio = (curr.ele - minEle) / eleSpan;
        } else if (curr.speedMps > 0.8) {
          ratio = 1 - ((curr.speedMps - minSpd) / spdSpan);
        }

        ctx.beginPath();
        ctx.moveTo(c1.x, c1.y);
        ctx.lineTo(c2.x, c2.y);
        ctx.strokeStyle = interpolateColor(ratio, state.mapColorMode);
        ctx.stroke();
      }
    }

    // Clickable KM Milestone Markers
    const milestonePins = [];
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    splits.forEach((sp, splitIdx) => {
      if (sp.isPartial) return;
      const markerPt = pts[sp.endPtIdx];
      if (!markerPt) return;
      const { x, y } = project(markerPt.lat, markerPt.lon);
      milestonePins.push({ x, y, splitIdx, number: sp.number });

      const isSelected = state.highlightedSplitIdx === splitIdx;
      ctx.beginPath();
      ctx.arc(x, y, isSelected ? 10 : 8.5, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? '#38bdf8' : (isDark ? '#0f172a' : '#ffffff');
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = isSelected ? '#ffffff' : '#0ea5e9';
      ctx.stroke();

      ctx.fillStyle = isSelected ? '#0f172a' : (isDark ? '#f8fafc' : '#0f172a');
      ctx.fillText(String(sp.number), x, y + 0.5);
    });

    state.mapTransform = { project, pts, milestonePins };

    // Start (Emerald) & Finish (Rose) Markers
    const startCoord = project(pts[0].lat, pts[0].lon);
    const endCoord = project(pts[pts.length - 1].lat, pts[pts.length - 1].lon);

    ctx.beginPath();
    ctx.arc(endCoord.x, endCoord.y, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = '#f43f5e';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(startCoord.x, startCoord.y, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = '#10b981';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Hover Inspection Pin (synced with Telemetry Profile or Map hover)
    if (state.hoverPointIndex !== null && pts[state.hoverPointIndex]) {
      const hp = pts[state.hoverPointIndex];
      const { x, y } = project(hp.lat, hp.lon);
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  }

  // =========================================================================
  // COPY / EXPORT UTILITIES (MARKDOWN, JSON LAPS, CSV)
  // =========================================================================
  function copySplitsMarkdown() {
    const activity = state.activities[state.activeIndex];
    if (!activity) return;
    const splits = calculateSplits(activity, state.splitStepMeters, state.useMovingTime);

    const lines = [
      `### ${activity.name} (${(activity.totalDist2D / 1000).toFixed(2)} km)`,
      `| Split | Distance | Split Time | Pace (min/km) | Elev Gain/Loss | Avg HR | Cumulative Time |`,
      `| :--- | :--- | :--- | :--- | :--- | :--- | :--- |`
    ];

    splits.forEach((s) => {
      const ele = activity.hasElevation ? `+${s.eleGain}m / -${s.eleLoss}m` : '-';
      const hr = s.avgHr ? `${s.avgHr} bpm` : '-';
      lines.push(`| #${s.number} | ${(s.distanceM / 1000).toFixed(2)} km | ${formatDuration(s.durationSec)} | ${formatPace(s.paceSecPerKm)} | ${ele} | ${hr} | ${formatDuration(s.cumulativeSec)} |`);
    });

    copyToClipboard(
      lines.join('\n'),
      'Markdown splits table copied to clipboard!',
      'Failed to copy Markdown table to clipboard.'
    );
  }

  // Format matches laps.json.example:
  // [
  //   { "p": "6:12", "h": 130, "d": 1.00 },
  //   ...
  // ]
  function copySplitsJSON() {
    const activity = state.activities[state.activeIndex];
    if (!activity) return;
    const splits = calculateSplits(activity, state.splitStepMeters, state.useMovingTime);

    const jsonLines = splits.map((s, idx) => {
      const paceFormatted = formatPace(s.paceSecPerKm);
      const p = paceFormatted === '--:--' ? '0:00' : paceFormatted;
      const h = s.avgHr ?? activity.avgHr ?? 0;
      const d = (s.distanceM / 1000).toFixed(2);
      const comma = idx < splits.length - 1 ? ',' : '';
      return `  { "p": "${p}", "h": ${h}, "d": ${d} }${comma}`;
    });

    const jsonText = `[\n${jsonLines.join('\n')}\n]`;
    copyToClipboard(
      jsonText,
      'Laps JSON copied to clipboard!',
      'Failed to copy Laps JSON to clipboard.'
    );
  }

  function copySplitsCSV() {
    const activity = state.activities[state.activeIndex];
    if (!activity) return;
    const splits = calculateSplits(activity, state.splitStepMeters, state.useMovingTime);

    const headers = [
      'Split',
      'Distance_km',
      'Split_Time',
      'Pace_min_km',
      'Elevation_Gain_m',
      'Elevation_Loss_m',
      'Avg_HR_bpm',
      'Cumulative_Time'
    ];
    const rows = splits.map((s) => [
      s.number,
      (s.distanceM / 1000).toFixed(2),
      formatDuration(s.durationSec),
      formatPace(s.paceSecPerKm),
      s.eleGain,
      s.eleLoss,
      s.avgHr ?? '',
      formatDuration(s.cumulativeSec)
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    copyToClipboard(
      csvContent,
      'CSV splits copied to clipboard!',
      'Failed to copy CSV splits to clipboard.'
    );
  }

  // =========================================================================
  // REALISTIC SAMPLE GPX GENERATOR ("Morning Tempo Run - 6.42 km")
  // =========================================================================
  function generateSampleGPX() {
    const startLat = 37.7694;
    const startLon = -122.4862;
    const totalPoints = 320;
    const startTime = Date.now() - 3600 * 1000;
    let currentTime = startTime;
    let trkptsXml = '';

    for (let i = 0; i <= totalPoints; i++) {
      const t = i / totalPoints;
      const angle = t * Math.PI * 2;

      const radiusLat = 0.0086;
      const radiusLon = 0.0114;
      const wobble = Math.sin(angle * 5) * 0.00045;
      const lat = startLat + Math.sin(angle) * (radiusLat + wobble);
      const lon = startLon + Math.cos(angle) * (radiusLon + wobble);

      const ele = (62 + Math.sin(angle * 2) * 14 + Math.cos(angle * 4) * 5).toFixed(1);
      const stepSec = Math.round(10.7 - t * 1.4 + Math.sin(angle * 3) * 0.6);
      if (i > 0) currentTime += stepSec * 1000;

      const hr = Math.round(134 + t * 32 + Math.sin(angle * 2) * 5);
      const isoTime = new Date(currentTime).toISOString();

      trkptsXml += `
      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}">
        <ele>${ele}</ele>
        <time>${isoTime}</time>
        <extensions>
          <ns3:TrackPointExtension>
            <ns3:hr>${hr}</ns3:hr>
          </ns3:TrackPointExtension>
        </extensions>
      </trkpt>`;
    }

    return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="GPX Run Analyzer Sample" xmlns="http://www.topografix.com/GPX/1/1" xmlns:ns3="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <trk>
    <name>Morning Tempo Run - 6.42 km</name>
    <trkseg>${trkptsXml}
    </trkseg>
  </trk>
</gpx>`;
  }

  // =========================================================================
  // INTERACTIONS & EVENT BINDINGS
  // =========================================================================
  async function handleFiles(fileList) {
    if (!fileList || fileList.length === 0) return;

    let loadedCount = 0;
    for (const file of fileList) {
      try {
        const isFit = file.name.toLowerCase().endsWith('.fit');
        const parsed = isFit
          ? parseFIT(await file.arrayBuffer(), file.name)
          : parseGPX(await file.text(), file.name);
        state.activities.push(parsed);
        state.activeIndex = state.activities.length - 1;
        loadedCount++;
      } catch (err) {
        showToast(`Error (${file.name}): ${err.message}`, 'error');
      }
    }

    if (loadedCount > 0) {
      state.highlightedSplitIdx = null;
      state.hoverPointIndex = null;
      state.chartHoverIdx = null;
      document.getElementById('an-map-clear')?.classList.add('hidden');
      renderDashboard();
      showToast(
        loadedCount === 1
          ? `Loaded "${state.activities[state.activeIndex].name}"`
          : `Loaded ${loadedCount} GPX files successfully!`,
        'success'
      );
    }
  }

  function findNearestChartSampleIdx(ptIndex) {
    const samples = state.chartSamples;
    if (!samples || samples.length === 0) return null;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const diff = Math.abs(samples[i].ptIndex - ptIndex);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function setupTelemetryChartInteraction() {
    const canvas = document.getElementById('an-chart-canvas');
    if (!canvas) return;

    function inspectAt(clientX) {
      const samples = state.chartSamples;
      const activity = state.activities[state.activeIndex];
      if (!samples || samples.length < 2 || !activity) return;

      const rect = canvas.getBoundingClientRect();
      const padLeft = 48;
      const padRight = 44;
      const plotW = Math.max(10, rect.width - padLeft - padRight);
      const relX = Math.max(0, Math.min(plotW, clientX - rect.left - padLeft));
      const ratio = relX / plotW;
      const idx = Math.min(samples.length - 1, Math.max(0, Math.round(ratio * (samples.length - 1))));

      state.chartHoverIdx = idx;
      const s = samples[idx];
      updateChartTooltip(s);

      // Sync with Route Map position marker & readout
      state.hoverPointIndex = s.ptIndex;
      updateMapHoverReadout(activity.points[s.ptIndex]);

      drawTelemetryChart(activity);
      const splits = calculateSplits(activity, state.splitStepMeters, state.useMovingTime);
      drawRouteCanvas(activity, splits);
    }

    function clearHover() {
      state.chartHoverIdx = null;
      state.hoverPointIndex = null;
      updateChartTooltip(null);
      updateMapHoverReadout(null);
      const activity = state.activities[state.activeIndex];
      if (activity) {
        drawTelemetryChart(activity);
        const splits = calculateSplits(activity, state.splitStepMeters, state.useMovingTime);
        drawRouteCanvas(activity, splits);
      }
    }

    canvas.addEventListener('mousemove', (e) => inspectAt(e.clientX));
    canvas.addEventListener('touchmove', (e) => {
      if (e.touches.length > 0) inspectAt(e.touches[0].clientX);
    }, { passive: true });
    canvas.addEventListener('mouseleave', clearHover);
  }

  function setupMapInteraction() {
    const canvas = document.getElementById('an-route-canvas');
    if (!canvas) return;

    function handlePointerMove(clientX, clientY) {
      const activity = state.activities[state.activeIndex];
      if (!state.mapTransform || !activity) return;

      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;

      const { project, pts, milestonePins } = state.mapTransform;
      const overPin = milestonePins.some((pin) => (pin.x - mx) ** 2 + (pin.y - my) ** 2 <= 14 * 14);
      canvas.style.cursor = overPin ? 'pointer' : 'crosshair';

      let closestIdx = -1;
      let minDistSq = 28 * 28;

      for (let i = 0; i < pts.length; i++) {
        const { x, y } = project(pts[i].lat, pts[i].lon);
        const dSq = (x - mx) ** 2 + (y - my) ** 2;
        if (dSq < minDistSq) {
          minDistSq = dSq;
          closestIdx = i;
        }
      }

      if (closestIdx !== -1) {
        state.hoverPointIndex = closestIdx;
        updateMapHoverReadout(pts[closestIdx]);

        // Sync with Telemetry Profile crosshair & tooltip
        const chartIdx = findNearestChartSampleIdx(closestIdx);
        if (chartIdx !== null) {
          state.chartHoverIdx = chartIdx;
          updateChartTooltip(state.chartSamples[chartIdx]);
          drawTelemetryChart(activity);
        }

        const splits = calculateSplits(activity, state.splitStepMeters, state.useMovingTime);
        drawRouteCanvas(activity, splits);
      }
    }

    function clearHover() {
      state.hoverPointIndex = null;
      state.chartHoverIdx = null;
      updateMapHoverReadout(null);
      updateChartTooltip(null);
      const activity = state.activities[state.activeIndex];
      if (activity) {
        const splits = calculateSplits(activity, state.splitStepMeters, state.useMovingTime);
        drawRouteCanvas(activity, splits);
        drawTelemetryChart(activity);
      }
    }

    canvas.addEventListener('click', (e) => {
      if (!state.mapTransform) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const { milestonePins } = state.mapTransform;

      for (const pin of milestonePins) {
        if ((pin.x - mx) ** 2 + (pin.y - my) ** 2 <= 15 * 15) {
          toggleSplitHighlight(pin.splitIdx);
          const targetRow = document.querySelector(`.an-split-row[data-split-idx="${pin.splitIdx}"]`);
          if (targetRow) {
            targetRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
          break;
        }
      }
    });

    canvas.addEventListener('mousemove', (e) => handlePointerMove(e.clientX, e.clientY));
    canvas.addEventListener('touchmove', (e) => {
      if (e.touches.length > 0) handlePointerMove(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    canvas.addEventListener('mouseleave', clearHover);
  }

  function updateTimeModeButtons() {
    const btnMoving = document.getElementById('an-btn-time-moving');
    const btnElapsed = document.getElementById('an-btn-time-elapsed');
    if (!btnMoving || !btnElapsed) return;

    const activeCls = 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 text-white shadow-sm transition cursor-pointer';
    const inactiveCls = 'px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition cursor-pointer';

    if (state.useMovingTime) {
      btnMoving.className = activeCls;
      btnElapsed.className = inactiveCls;
    } else {
      btnElapsed.className = activeCls;
      btnMoving.className = inactiveCls;
    }
  }

  function setupSeriesToggle(btnId, key, activeClasses) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.addEventListener('click', () => {
      state.seriesVisibility[key] = !state.seriesVisibility[key];
      if (state.seriesVisibility[key]) {
        btn.className = `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${activeClasses}`;
      } else {
        btn.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-900 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 opacity-60 transition cursor-pointer';
      }
      const activity = state.activities[state.activeIndex];
      if (activity) drawTelemetryChart(activity);
    });
  }

  function bindAnalyzerEvents() {
    const panel = document.getElementById('panel-analyzer');
    if (!panel) return;

    document.getElementById('an-file-input')?.addEventListener('change', (e) => {
      handleFiles(e.target.files);
      e.target.value = '';
    });

    const dropZone = document.getElementById('an-drop-zone');
    if (dropZone) {
      ['dragenter', 'dragover'].forEach((evtName) => {
        panel.addEventListener(evtName, (e) => {
          e.preventDefault();
          dropZone.classList.add('border-sky-500', 'bg-sky-500/5');
        });
      });

      ['dragleave', 'drop'].forEach((evtName) => {
        panel.addEventListener(evtName, (e) => {
          e.preventDefault();
          dropZone.classList.remove('border-sky-500', 'bg-sky-500/5');
        });
      });

      panel.addEventListener('drop', (e) => {
        if (e.dataTransfer && e.dataTransfer.files.length > 0) {
          handleFiles(e.dataTransfer.files);
        }
      });
    }

    document.getElementById('an-btn-sample')?.addEventListener('click', () => {
      try {
        const sampleXml = generateSampleGPX();
        const parsed = parseGPX(sampleXml, 'Morning_Tempo_Run.gpx');
        state.activities.push(parsed);
        state.activeIndex = state.activities.length - 1;
        state.highlightedSplitIdx = null;
        state.hoverPointIndex = null;
        state.chartHoverIdx = null;
        renderDashboard();
        showToast('Loaded sample run (6.42 km)!', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('an-activity-selector')?.addEventListener('change', (e) => {
      state.activeIndex = parseInt(e.target.value, 10);
      state.highlightedSplitIdx = null;
      state.hoverPointIndex = null;
      state.chartHoverIdx = null;
      document.getElementById('an-map-clear')?.classList.add('hidden');
      renderDashboard();
    });

    document.getElementById('an-btn-time-moving')?.addEventListener('click', () => {
      if (!state.useMovingTime) {
        state.useMovingTime = true;
        updateTimeModeButtons();
        renderDashboard();
      }
    });

    document.getElementById('an-btn-time-elapsed')?.addEventListener('click', () => {
      if (state.useMovingTime) {
        state.useMovingTime = false;
        updateTimeModeButtons();
        renderDashboard();
      }
    });

    document.getElementById('an-split-select')?.addEventListener('change', (e) => {
      state.splitStepMeters = parseFloat(e.target.value);
      state.highlightedSplitIdx = null;
      document.getElementById('an-map-clear')?.classList.add('hidden');
      renderDashboard();
    });

    // Max HR input - re-render zones when changed
    document.getElementById('an-max-hr-input')?.addEventListener('input', (e) => {
      const val = parseInt(e.target.value);
      if (val >= 120 && val <= 220) {
        renderZonesPanel(state.activities[state.activeIndex]);
      }
    });

    document.getElementById('an-map-color')?.addEventListener('click', (e) => {
      state.mapColorMode = state.mapColorMode === 'pace' ? 'elevation' : 'pace';
      e.target.textContent = state.mapColorMode === 'pace' ? 'Color: Pace' : 'Color: Elevation';
      const activity = state.activities[state.activeIndex];
      if (activity) {
        const splits = calculateSplits(activity, state.splitStepMeters, state.useMovingTime);
        drawRouteCanvas(activity, splits);
      }
    });

    document.getElementById('an-map-clear')?.addEventListener('click', () => {
      state.highlightedSplitIdx = null;
      document.getElementById('an-map-clear')?.classList.add('hidden');
      renderDashboard();
    });

    setupSeriesToggle('an-tog-pace', 'pace', 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30');
    setupSeriesToggle('an-tog-hr', 'hr', 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30');
    setupSeriesToggle('an-tog-ele', 'ele', 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30');

    document.getElementById('an-copy-md')?.addEventListener('click', copySplitsMarkdown);
    document.getElementById('an-copy-json')?.addEventListener('click', copySplitsJSON);
    document.getElementById('an-copy-csv')?.addEventListener('click', copySplitsCSV);

    setupTelemetryChartInteraction();
    setupMapInteraction();

    window.addEventListener('powergpx:tool-opened', (e) => {
      if (e.detail?.toolName === 'analyzer' && state.activities.length > 0) {
        requestAnimationFrame(() => renderDashboard());
      }
    });

    window.addEventListener('powergpx:load-gpx-xml', (e) => {
      const { xml, filename } = e.detail || {};
      if (!xml) return;
      try {
        const parsed = parseGPX(xml, filename || 'Result.gpx');
        state.activities.push(parsed);
        state.activeIndex = state.activities.length - 1;
        state.highlightedSplitIdx = null;
        state.hoverPointIndex = null;
        state.chartHoverIdx = null;
        document.getElementById('an-map-clear')?.classList.add('hidden');
        renderDashboard();
        showToast(`Loaded "${parsed.name}" in Run Analyzer`, 'success');
      } catch (err) {
        showToast(err.message || 'Failed to load GPX into Run Analyzer.', 'error');
      }
    });

    window.addEventListener('powergpx:load-fit-blob', async (e) => {
      const { blob, filename } = e.detail || {};
      if (!blob) return;
      try {
        const buf = await blob.arrayBuffer();
        const parsed = parseFIT(buf, filename || 'Result.fit');
        state.activities.push(parsed);
        state.activeIndex = state.activities.length - 1;
        state.highlightedSplitIdx = null;
        state.hoverPointIndex = null;
        state.chartHoverIdx = null;
        document.getElementById('an-map-clear')?.classList.add('hidden');
        renderDashboard();
        showToast(`Loaded "${parsed.name}" (.fit) in Run Analyzer`, 'success');
      } catch (err) {
        showToast(err.message || 'Failed to load FIT into Run Analyzer.', 'error');
      }
    });

    window.addEventListener('powergpx:theme-changed', () => {
      const activity = state.activities[state.activeIndex];
      if (activity && !panel.classList.contains('hidden')) {
        const splits = calculateSplits(activity, state.splitStepMeters, state.useMovingTime);
        drawRouteCanvas(activity, splits);
        drawTelemetryChart(activity);
      }
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const activity = state.activities[state.activeIndex];
        if (activity && !panel.classList.contains('hidden')) {
          const splits = calculateSplits(activity, state.splitStepMeters, state.useMovingTime);
          drawRouteCanvas(activity, splits);
          drawTelemetryChart(activity);
        }
      }, 120);
    });
  }

  bindAnalyzerEvents();
})();
