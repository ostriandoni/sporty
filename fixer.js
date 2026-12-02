const fs = require('fs');
const path = require('path');

// Default interval (1 second) if the actual interval is <= 0 or the jump is too large
const fallbackStepMs = 1000;
// Reasonable limit for the interval between GPX points (e.g., 60 seconds); anything greater is considered an anomaly or a jump
const maxNormalStepMs = 60 * 1000;
// Maximum single-step HR drop (bpm) before treating it as a sensor/stitch anomaly and holding previous HR
const maxNormalHrDrop = 15;
const timeRegex = /(<time\b[^>]*>)([\s\S]*?)(<\/time>)/gi;
const hrRegex = /(<((?:[a-z0-9_-]+:)?(?:hr|heartrate))\b[^>]*>)([\s\S]*?)(<\/\2>)/gi;

function extractValidHrs(xmlContent) {
  const hrs = [];
  hrRegex.lastIndex = 0;
  let match;
  while ((match = hrRegex.exec(xmlContent)) !== null) {
    const val = parseFloat(String(match[3] || '').trim());
    if (!Number.isNaN(val) && val > 25 && val < 245) {
      hrs.push(Math.round(val));
    }
  }
  return hrs;
}

function stitchHeartRates(xmlContent, options = {}) {
  let lastConsistentHr =
    typeof options.anchorHr === 'number' && Number.isFinite(options.anchorHr)
      ? Math.round(options.anchorHr)
      : null;
  const dropThreshold =
    typeof options.maxDrop === 'number' && Number.isFinite(options.maxDrop)
      ? options.maxDrop
      : maxNormalHrDrop;

  let hrFixedCount = 0;

  const updatedXml = xmlContent.replace(hrRegex, (match, openTag, _tagName, rawHr, closeTag) => {
    const parsed = parseFloat(String(rawHr || '').trim());
    if (Number.isNaN(parsed) || parsed <= 25 || parsed >= 245) {
      return match;
    }

    const currHr = Math.round(parsed);
    if (lastConsistentHr !== null && lastConsistentHr - currHr >= dropThreshold) {
      hrFixedCount += 1;
      return `${openTag}${lastConsistentHr}${closeTag}`;
    }

    lastConsistentHr = currHr;
    return match;
  });

  return {
    xml: updatedXml,
    hrFixedCount,
    lastHr: lastConsistentHr
  };
}

function extractValidTimesMs(xmlContent) {
  const times = [];
  timeRegex.lastIndex = 0;
  let match;
  while ((match = timeRegex.exec(xmlContent)) !== null) {
    const ms = Date.parse(String(match[2] || '').trim());
    if (!Number.isNaN(ms)) {
      times.push(ms);
    }
  }
  return times;
}

function stitchTimeTags(xmlContent, options = {}) {
  const anchorStartMs =
    typeof options.anchorStartMs === 'number' && Number.isFinite(options.anchorStartMs)
      ? options.anchorStartMs
      : null;

  let prevOrigMs = null;
  let prevCorrectedMs = null;
  let isFirstValid = true;
  let updatedCount = 0;
  let normalStepCount = 0;
  let fallbackStepCount = 0;

  const updatedXml = xmlContent.replace(timeRegex, (match, openTag, rawTime, closeTag) => {
    const trimmed = String(rawTime || '').trim();
    const parsedMs = Date.parse(trimmed);

    if (Number.isNaN(parsedMs)) {
      return match;
    }

    let nextCorrectedMs;

    if (isFirstValid) {
      nextCorrectedMs = anchorStartMs !== null ? anchorStartMs : parsedMs;
      isFirstValid = false;
    } else {
      const rawDeltaMs = prevOrigMs !== null ? parsedMs - prevOrigMs : fallbackStepMs;
      const isNormal = rawDeltaMs > 0 && rawDeltaMs <= maxNormalStepMs;
      const stepMs = isNormal ? rawDeltaMs : fallbackStepMs;

      if (isNormal) {
        normalStepCount += 1;
      } else {
        fallbackStepCount += 1;
      }

      nextCorrectedMs = prevCorrectedMs + stepMs;
    }

    prevOrigMs = parsedMs;
    prevCorrectedMs = nextCorrectedMs;
    updatedCount += 1;

    const formattedTime = new Date(nextCorrectedMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
    return `${openTag}${formattedTime}${closeTag}`;
  });

  return {
    xml: updatedXml,
    updatedCount,
    normalStepCount,
    fallbackStepCount,
    firstTimeMs: anchorStartMs !== null ? anchorStartMs : null,
    lastTimeMs: prevCorrectedMs
  };
}

function mergeTwoGPXFiles(file1Path, file2Path, outputPath) {
  const xml1 = fs.readFileSync(path.resolve(file1Path), 'utf8');
  const xml2 = fs.readFileSync(path.resolve(file2Path), 'utf8');

  const file1Times = extractValidTimesMs(xml1);
  if (file1Times.length === 0) {
    throw new Error('File GPX pertama tidak memiliki tag <time> yang valid.');
  }

  const file1EndMs = file1Times[file1Times.length - 1];
  const anchorStartMs = file1EndMs + fallbackStepMs;
  const file1Hrs = extractValidHrs(xml1);
  const file1LastHr = file1Hrs.length > 0 ? file1Hrs[file1Hrs.length - 1] : null;

  const stitchedTime = stitchTimeTags(xml2, { anchorStartMs });
  if (stitchedTime.updatedCount === 0) {
    throw new Error('File GPX kedua tidak memiliki tag <time> yang valid.');
  }
  const stitchedHr = stitchHeartRates(stitchedTime.xml, { anchorHr: file1LastHr });

  // Merge the contents of <trkseg> from file 2 to the end of the <trk> in file 1, if possible
  // or wrap both in a valid <gpx>
  const segMatches = [...xml2.matchAll(/<trkseg\b[^>]*>[\s\S]*?<\/trkseg>/gi)];
  let mergedXml;

  if (segMatches.length > 0 && /<\/trk\s*>/i.test(xml1)) {
    // Recalculate sequentially to ensure that the steps and HR between segments remain consistent
    let runningOrigMs = null;
    let runningCorrMs = null;
    let firstPt = true;
    let totalUpdated = 0;
    let runningHr = file1LastHr;
    let totalHrFixed = 0;

    const resequencedSegs = segMatches
      .map((m) => {
        const timeFixedSeg = m[0].replace(timeRegex, (match, openTag, rawTime, closeTag) => {
          const parsedMs = Date.parse(String(rawTime || '').trim());
          if (Number.isNaN(parsedMs)) return match;

          let nextMs;
          if (firstPt) {
            nextMs = anchorStartMs;
            firstPt = false;
          } else {
            const delta = runningOrigMs !== null ? parsedMs - runningOrigMs : fallbackStepMs;
            const step = delta > 0 && delta <= maxNormalStepMs ? delta : fallbackStepMs;
            nextMs = runningCorrMs + step;
          }

          runningOrigMs = parsedMs;
          runningCorrMs = nextMs;
          totalUpdated += 1;

          const iso = new Date(nextMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
          return `${openTag}${iso}${closeTag}`;
        });

        const hrRes = stitchHeartRates(timeFixedSeg, { anchorHr: runningHr });
        runningHr = hrRes.lastHr;
        totalHrFixed += hrRes.hrFixedCount;
        return hrRes.xml;
      })
      .join('\n');

    mergedXml = xml1.replace(/<\/trk\s*>/i, `\n${resequencedSegs}\n</trk>`);

    if (outputPath) {
      fs.writeFileSync(path.resolve(outputPath), mergedXml, 'utf8');
    }

    return {
      xml: mergedXml,
      file1EndIso: new Date(file1EndMs).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      file2NewStartIso: new Date(anchorStartMs).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      file2NewEndIso: runningCorrMs
        ? new Date(runningCorrMs).toISOString().replace(/\.\d{3}Z$/, 'Z')
        : null,
      updatedCount: totalUpdated,
      hrFixedCount: totalHrFixed
    };
  }

  // Fallback for non-standard XML structure: combine the content within <gpx>
  const inner2 = stitchedHr.xml
    .replace(/^[\s\S]*?<gpx\b[^>]*>/i, '')
    .replace(/<\/gpx\s*>[\s\S]*$/i, '');

  mergedXml = /<\/gpx\s*>/i.test(xml1)
    ? xml1.replace(/<\/gpx\s*>/i, `\n${inner2}\n</gpx>`)
    : `${xml1}\n${stitchedHr.xml}`;

  if (outputPath) {
    fs.writeFileSync(path.resolve(outputPath), mergedXml, 'utf8');
  }

  return {
    xml: mergedXml,
    file1EndIso: new Date(file1EndMs).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    file2NewStartIso: new Date(anchorStartMs).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    file2NewEndIso: stitchedTime.lastTimeMs
      ? new Date(stitchedTime.lastTimeMs).toISOString().replace(/\.\d{3}Z$/, 'Z')
      : null,
    updatedCount: stitchedTime.updatedCount,
    hrFixedCount: stitchedHr.hrFixedCount
  };
}

function runCLI() {
  if (process.argv[2] === '--merge') {
    const file1 = process.argv[3];
    const file2 = process.argv[4];
    const outFile = process.argv[5] || 'merged.gpx';

    if (!file1 || !file2) {
      console.error('Usage: node fixer.js --merge <file1.gpx> <file2.gpx> [output.gpx]');
      process.exit(1);
    }

    const res = mergeTwoGPXFiles(file1, file2, outFile);
    console.log(`Done! ${res.updatedCount} <time> tag merged & updated -> ${outFile}`);
    console.log(`GPX 1 End : ${res.file1EndIso}`);
    console.log(`GPX 2 Start: ${res.file2NewStartIso}`);
    return;
  }

  const inputFile = process.argv[2] || 'input.gpx';
  const outputFile = process.argv[3] || 'output.gpx';
  const xmlContent = fs.readFileSync(path.resolve(inputFile), 'utf8');
  const result = stitchTimeTags(xmlContent);

  fs.writeFileSync(path.resolve(outputFile), result.xml, 'utf8');
  console.log(`Done! ${result.updatedCount} <time> tag updated -> ${outputFile}`);
}

if (require.main === module) {
  runCLI();
}

module.exports = {
  stitchTimeTags,
  stitchHeartRates,
  mergeTwoGPXFiles,
  extractValidTimesMs,
  extractValidHrs
};
