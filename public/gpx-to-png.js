/**
 * GPX to PNG Transparent - Client-side GPX route renderer
 * Converts GPX tracks to transparent PNG images using Canvas API
 */

(() => {
  'use strict';

  const THICKNESS_PRESETS = {
    thin: { label: 'Thin', width: 6 },
    medium: { label: 'Medium', width: 12 },
    thick: { label: 'Thick', width: 18 },
    'extra-thick': { label: 'Extra Thick', width: 26 }
  };

  // 28 preset colors (7x4 grid)
  const COLOR_PALETTE = [
    // Row 1: Monochrome
    '#000000', '#4a4a4a', '#6e6e6e', '#949494', '#b8b8b8', '#dcdcdc', '#ffffff',
    // Row 2: Warm / Pink / Purple
    '#ff2d20', '#ff4d4d', '#ff4da6', '#e89bf5', '#c85ce6', '#8a4fff', '#4b00e0',
    // Row 3: Cyan / Blue
    '#008aa8', '#00b4d8', '#4be1ec', '#33a8ff', '#4b6cff', '#004aad', '#0b0080',
    // Row 4: Green / Yellow / Orange
    '#00c853', '#7ed957', '#c1ff72', '#ffe047', '#ffbd59', '#ff914d', '#ff6600'
  ];

  // =========================================================================
  // GPX PARSING
  // =========================================================================

  function parseGPXForRendering(gpxXml) {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(gpxXml, 'application/xml');

    const parseError = xmlDoc.querySelector('parsererror');
    if (parseError) {
      throw new Error('Invalid GPX file');
    }

    const tracks = [];

    // Find all trk elements
    const trkElements = xmlDoc.querySelectorAll('trk');
    for (const trk of trkElements) {
      const track = {
        name: trk.querySelector('name')?.textContent?.trim() || 'Track',
        type: trk.querySelector('type')?.textContent?.trim() || '',
        segments: []
      };

      // Find all trkseg within this trk
      const segElements = trk.querySelectorAll('trkseg');
      for (const seg of segElements) {
        const points = [];
        const ptElements = seg.querySelectorAll('trkpt');
        for (const pt of ptElements) {
          const lat = parseFloat(pt.getAttribute('lat'));
          const lon = parseFloat(pt.getAttribute('lon'));
          if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
            const point = { lat, lon };
            // Optional: elevation
            const ele = pt.querySelector('ele');
            if (ele) {
              point.ele = parseFloat(ele.textContent.trim());
            }
            // Optional: time
            const time = pt.querySelector('time');
            if (time) {
              point.time = time.textContent.trim();
            }
            points.push(point);
          }
        }
        if (points.length > 0) {
          track.segments.push(points);
        }
      }

      if (track.segments.length > 0) {
        tracks.push(track);
      }
    }

    // Also check for routes (rte) as fallback
    if (tracks.length === 0) {
      const rteElements = xmlDoc.querySelectorAll('rte');
      for (const rte of rteElements) {
        const track = {
          name: rte.querySelector('name')?.textContent?.trim() || 'Route',
          type: '',
          segments: []
        };
        const points = [];
        const rteptElements = rte.querySelectorAll('rtept');
        for (const pt of rteptElements) {
          const lat = parseFloat(pt.getAttribute('lat'));
          const lon = parseFloat(pt.getAttribute('lon'));
          if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
            points.push({ lat, lon });
          }
        }
        if (points.length > 0) {
          track.segments.push(points);
          tracks.push(track);
        }
      }
    }

    if (tracks.length === 0) {
      throw new Error('No valid tracks found in GPX');
    }

    return tracks;
  }

  // =========================================================================
  // COORDINATE PROJECTION (Web Mercator)
  // =========================================================================

  function projectPoint(lat, lon, mapWidth, mapHeight, bounds, padding = 0.1) {
    // Web Mercator projection
    const mercatorX = (lon + 180) / 360;
    const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const mercatorY = (1 - Math.log(Math.tan(clampedLat * Math.PI / 180) + 1 / Math.cos(clampedLat * Math.PI / 180)) / Math.PI) / 2;

    const spanX = Math.max(1e-9, bounds.maxX - bounds.minX);
    const spanY = Math.max(1e-9, bounds.maxY - bounds.minY);

    // Normalize to bounds
    const normX = (mercatorX - bounds.minX) / spanX;
    const normY = (mercatorY - bounds.minY) / spanY;

    // Apply to canvas with padding
    // Fit route maintaining aspect ratio (letterbox)
    const padX = mapWidth * padding;
    const padY = mapHeight * padding;
    const drawWidth = mapWidth - 2 * padX;
    const drawHeight = mapHeight - 2 * padY;

    // Calculate route aspect ratio in mercator space
    const routeAspect = spanX / spanY;
    const canvasAspect = drawWidth / drawHeight;

    let finalDrawWidth = drawWidth;
    let finalDrawHeight = drawHeight;
    let offsetX = 0;
    let offsetY = 0;

    if (routeAspect > canvasAspect) {
      // Route is wider - fit to width, center vertically
      finalDrawHeight = drawWidth / routeAspect;
      offsetY = (drawHeight - finalDrawHeight) / 2;
    } else {
      // Route is taller - fit to height, center horizontally
      finalDrawWidth = drawHeight * routeAspect;
      offsetX = (drawWidth - finalDrawWidth) / 2;
    }

    return {
      x: padX + offsetX + normX * finalDrawWidth,
      y: padY + offsetY + normY * finalDrawHeight // Y increases downward in canvas, mercatorY=0 is north
    };
  }

  function calculateBounds(tracks) {
    let minLat = Infinity, maxLat = -Infinity;
    let minLon = Infinity, maxLon = -Infinity;

    for (const track of tracks) {
      for (const segment of track.segments) {
        for (const pt of segment) {
          minLat = Math.min(minLat, pt.lat);
          maxLat = Math.max(maxLat, pt.lat);
          minLon = Math.min(minLon, pt.lon);
          maxLon = Math.max(maxLon, pt.lon);
        }
      }
    }

    // Convert to Web Mercator
    const toMercatorX = (lon) => (lon + 180) / 360;
    const toMercatorY = (lat) => (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2;

    return {
      minLat, maxLat, minLon, maxLon,
      minX: toMercatorX(minLon),
      maxX: toMercatorX(maxLon),
      minY: toMercatorY(maxLat), // Note: maxLat -> minY (inverted)
      maxY: toMercatorY(minLat)  // minLat -> maxY
    };
  }

  // =========================================================================
  // CANVAS RENDERING
  // =========================================================================

  function drawBackgroundImageCover(ctx, img, width, height) {
    const imgW = img.naturalWidth || img.width;
    const imgH = img.naturalHeight || img.height;
    if (!imgW || !imgH) return;

    const imgAspect = imgW / imgH;
    const canvasAspect = width / height;
    let drawW, drawH, drawX, drawY;

    if (imgAspect > canvasAspect) {
      drawH = height;
      drawW = height * imgAspect;
      drawX = (width - drawW) / 2;
      drawY = 0;
    } else {
      drawW = width;
      drawH = width / imgAspect;
      drawX = 0;
      drawY = (height - drawH) / 2;
    }

    ctx.drawImage(img, drawX, drawY, drawW, drawH);
  }

  function resolveLineWidth(thickness, lineWidth, canvasWidth, canvasHeight) {
    const baseWidth = (thickness && THICKNESS_PRESETS[thickness])
      ? THICKNESS_PRESETS[thickness].width
      : (typeof lineWidth === 'number' ? lineWidth : THICKNESS_PRESETS.thick.width);
    const scaleFactor = Math.min(canvasWidth, canvasHeight) / 1080;
    return Math.max(1.5, baseWidth * scaleFactor);
  }

  function traceSegmentPath(ctx, segment, width, height, bounds, padding) {
    ctx.beginPath();
    for (let i = 0; i < segment.length; i++) {
      const pt = projectPoint(segment[i].lat, segment[i].lon, width, height, bounds, padding);
      if (i === 0) {
        ctx.moveTo(pt.x, pt.y);
      } else {
        ctx.lineTo(pt.x, pt.y);
      }
    }
  }

  function renderGPXToCanvas(tracks, options = {}) {
    const {
      width = 1080,
      height = 1080,
      lineColor = '#000000',
      thickness = 'thick',
      lineWidth = null,
      whiteOutline = true,
      outlineColor = '#ffffff',
      lineCap = 'round',
      lineJoin = 'round',
      backgroundColor = 'transparent',
      backgroundImage = null,
      padding = 0.1,
      routeOffsetX = 0, // normalized fraction of canvas width (-0.5..0.5)
      routeOffsetY = 0, // normalized fraction of canvas height (-0.5..0.5)
      routeScale = 1,
      showMarkers = false,
      showDirectionArrows = false,
      markerSize = 8,
      startMarkerColor = '#22c55e',
      endMarkerColor = '#ef4444',
      arrowColor = '#0ea5e9',
      arrowSize = 12,
      arrowSpacing = 100000,
      targetCanvas = null
    } = options;

    const canvas = targetCanvas || document.createElement('canvas');
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d');

    // Clear / fill background
    ctx.clearRect(0, 0, width, height);
    if (backgroundColor && backgroundColor !== 'transparent') {
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, width, height);
    }
    if (backgroundImage) {
      drawBackgroundImageCover(ctx, backgroundImage, width, height);
    }

    const bounds = calculateBounds(tracks);
    const resolvedWidth = resolveLineWidth(thickness, lineWidth, width, height);
    const safeScale = Math.max(0.2, Math.min(4, Number(routeScale) || 1));

    // Collect drawable segments
    const segments = [];
    for (const track of tracks) {
      for (const segment of track.segments) {
        if (segment.length >= 2) segments.push(segment);
      }
    }

    ctx.save();
    // Apply route position & scale around canvas center
    ctx.translate(width / 2 + routeOffsetX * width, height / 2 + routeOffsetY * height);
    ctx.scale(safeScale, safeScale);
    ctx.translate(-width / 2, -height / 2);

    // Keep stroke thickness visually consistent when scaling the route
    const strokeWidth = resolvedWidth / safeScale;

    // Pass 1: Optional white outline
    if (whiteOutline) {
      const outlineExtra = Math.max(3, strokeWidth * 0.48);
      ctx.strokeStyle = outlineColor;
      ctx.lineWidth = strokeWidth + outlineExtra;
      ctx.lineCap = lineCap;
      ctx.lineJoin = lineJoin;
      for (const segment of segments) {
        traceSegmentPath(ctx, segment, width, height, bounds, padding);
        ctx.stroke();
      }
    }

    // Pass 2: Main route stroke
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = lineCap;
    ctx.lineJoin = lineJoin;
    for (const segment of segments) {
      traceSegmentPath(ctx, segment, width, height, bounds, padding);
      ctx.stroke();

      if (showDirectionArrows && segment.length > 10) {
        drawDirectionArrows(ctx, segment, bounds, width, height, padding, {
          color: arrowColor,
          size: arrowSize / safeScale,
          spacing: arrowSpacing
        });
      }

      if (showMarkers && segment.length > 0) {
        const startPt = projectPoint(segment[0].lat, segment[0].lon, width, height, bounds, padding);
        const endPt = projectPoint(segment[segment.length - 1].lat, segment[segment.length - 1].lon, width, height, bounds, padding);
        drawMarker(ctx, startPt.x, startPt.y, markerSize / safeScale, startMarkerColor, 'start');
        drawMarker(ctx, endPt.x, endPt.y, markerSize / safeScale, endMarkerColor, 'end');
      }
    }

    ctx.restore();
    return canvas;
  }

  function drawMarker(ctx, x, y, size, color, type) {
    // Outer ring
    ctx.beginPath();
    ctx.arc(x, y, size + 2, 0, 2 * Math.PI);
    ctx.fillStyle = 'white';
    ctx.fill();

    // Inner circle
    ctx.beginPath();
    ctx.arc(x, y, size, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();

    // Type indicator
    ctx.fillStyle = 'white';
    ctx.font = `bold ${size * 0.7}px Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(type === 'start' ? 'S' : 'F', x, y + 1);
  }

  function drawDirectionArrows(ctx, segment, bounds, width, height, padding, options) {
    const { color, size, spacing } = options;

    // Calculate cumulative distances
    const distances = [0];
    for (let i = 1; i < segment.length; i++) {
      const d = haversineMeters(
        segment[i - 1].lat, segment[i - 1].lon,
        segment[i].lat, segment[i].lon
      );
      distances.push(distances[i - 1] + d);
    }

    const totalDistance = distances[distances.length - 1];
    if (totalDistance < spacing) return;

    const numArrows = Math.floor(totalDistance / spacing);

    for (let a = 1; a <= numArrows; a++) {
      const targetDist = a * spacing;

      // Find segment containing this distance
      let segIdx = distances.findIndex(d => d >= targetDist);
      if (segIdx <= 0) continue;
      if (segIdx >= segment.length) continue;

      // Interpolate position
      const prevDist = distances[segIdx - 1];
      const nextDist = distances[segIdx];
      const ratio = (targetDist - prevDist) / (nextDist - prevDist);

      const lat = segment[segIdx - 1].lat + (segment[segIdx].lat - segment[segIdx - 1].lat) * ratio;
      const lon = segment[segIdx - 1].lon + (segment[segIdx].lon - segment[segIdx - 1].lon) * ratio;

      // Calculate bearing to next point
      const bearing = calculateBearing(
        segment[segIdx - 1].lat, segment[segIdx - 1].lon,
        segment[segIdx].lat, segment[segIdx].lon
      );

      const pt = projectPoint(lat, lon, width, height, bounds, padding);
      drawArrow(ctx, pt.x, pt.y, bearing, size, color);
    }
  }

  function drawArrow(ctx, x, y, angle, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    ctx.beginPath();
    ctx.moveTo(0, -size / 2);
    ctx.lineTo(size / 2, size / 2);
    ctx.lineTo(-size / 2, size / 2);
    ctx.closePath();

    ctx.fillStyle = color;
    ctx.fill();

    ctx.restore();
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (d) => d * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function calculateBearing(lat1, lon1, lat2, lon2) {
    const toRad = (d) => d * Math.PI / 180;
    const dLon = toRad(lon2 - lon1);
    lat1 = toRad(lat1);
    lat2 = toRad(lat2);

    const y = Math.sin(dLon) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
    return Math.atan2(y, x);
  }

  // =========================================================================
  // PUBLIC API
  // =========================================================================

  window.GPXToPNG = {
    THICKNESS_PRESETS,
    COLOR_PALETTE,
    parseGPXForRendering,
    renderGPXToCanvas,
    calculateBounds,

    /**
     * Convert GPX XML string to PNG blob
     * @param {string} gpxXml - GPX content
     * @param {Object} options - Rendering options
     * @returns {Promise<Blob>} PNG blob
     */
    async convert(gpxXml, options = {}) {
      const tracks = parseGPXForRendering(gpxXml);
      const canvas = renderGPXToCanvas(tracks, options);

      return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Failed to generate PNG'));
        }, 'image/png');
      });
    },

    /**
     * Convert GPX XML string to data URL
     * @param {string} gpxXml - GPX content
     * @param {Object} options - Rendering options
     * @returns {Promise<string>} Data URL
     */
    async convertToDataURL(gpxXml, options = {}) {
      const tracks = parseGPXForRendering(gpxXml);
      const canvas = renderGPXToCanvas(tracks, options);
      return canvas.toDataURL('image/png');
    },

    /**
     * Get preview canvas for live preview
     * @param {string} gpxXml - GPX content
     * @param {Object} options - Rendering options
     * @returns {HTMLCanvasElement}
     */
    getPreviewCanvas(gpxXml, options = {}) {
      const tracks = parseGPXForRendering(gpxXml);
      const previewOptions = {
        width: 540,
        height: 540,
        ...options
      };
      return renderGPXToCanvas(tracks, previewOptions);
    }
  };
})();