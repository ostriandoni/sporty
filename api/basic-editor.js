const fs = require('fs');
const { IncomingForm } = require('formidable');
const { XMLParser, XMLBuilder } = require('fast-xml-parser');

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
        return res.status(400).json({ error: 'File GPX wajib diunggah.' });
      }

      const xml = fs.readFileSync(fileObj.filepath, 'utf8');

      // Parse options from fields
      const name = Array.isArray(fields.name) ? fields.name[0] : fields.name;
      const type = Array.isArray(fields.type) ? fields.type[0] : fields.type;
      const creator = Array.isArray(fields.creator) ? fields.creator[0] : fields.creator;
      const trimDistanceKm = Array.isArray(fields.trimDistanceKm) ? fields.trimDistanceKm[0] : fields.trimDistanceKm;

      const options = {};
      if (name !== undefined && name !== '') options.name = name;
      if (type !== undefined && type !== '') options.type = type;
      if (creator !== undefined && creator !== '') options.creator = creator;
      if (trimDistanceKm !== undefined && trimDistanceKm !== '') {
        const val = Number(trimDistanceKm);
        if (Number.isFinite(val) && val > 0) options.trimDistanceKm = val;
      }

      const result = editGPXFromXML(xml, options);

      return res.status(200).json({
        ok: true,
        xml: result.xml,
        summary: result.summary,
        filename: (fileObj.originalFilename || 'track.gpx').replace(/\.gpx$/i, '_edited.gpx')
      });
    } catch (e) {
      return res.status(400).json({ error: e.message || 'Gagal memproses GPX.' });
    }
  });
};