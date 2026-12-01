const fs = require('fs');
const path = require('path');

const inputFile = process.argv[2] || 'input.gpx';
const outputFile = process.argv[3] || 'output.gpx';

// Selisih default (1 detik) jika selisih asli <= 0 atau lompat terlalu jauh
const fallbackStepMs = 1000;
// Batas wajar selisih antar titik GPX (misal 60 detik); jika lebih besar dianggap anomali/loncatan
const maxNormalStepMs = 60 * 1000;

const xmlContent = fs.readFileSync(path.resolve(inputFile), 'utf8');
const timeRegex = /(<time\b[^>]*>)([\s\S]*?)(<\/time>)/gi;

let prevOrigMs = null;
let prevCorrectedMs = null;
let updatedCount = 0;

const updatedXml = xmlContent.replace(timeRegex, (match, openTag, rawTime, closeTag) => {
  const trimmed = rawTime.trim();
  const parsedMs = Date.parse(trimmed);

  // Jika bukan tanggal valid, biarkan apa adanya dan jangan jadikan acuan
  if (Number.isNaN(parsedMs)) {
    return match;
  }

  let nextCorrectedMs;

  if (prevCorrectedMs === null) {
    // Titik waktu valid pertama dipakai sebagai awal
    nextCorrectedMs = parsedMs;
  } else {
    const rawDeltaMs = prevOrigMs !== null ? parsedMs - prevOrigMs : fallbackStepMs;

    // Pakai selisih asli hanya jika > 0 dan masih dalam batas wajar (<= maxNormalStepMs)
    const stepMs =
      rawDeltaMs > 0 && rawDeltaMs <= maxNormalStepMs
        ? rawDeltaMs
        : fallbackStepMs;

    nextCorrectedMs = prevCorrectedMs + stepMs;
  }

  prevOrigMs = parsedMs;
  prevCorrectedMs = nextCorrectedMs;
  updatedCount += 1;

  const formattedTime = new Date(nextCorrectedMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return `${openTag}${formattedTime}${closeTag}`;
});

fs.writeFileSync(path.resolve(outputFile), updatedXml, 'utf8');
console.log(`Selesai! ${updatedCount} tag <time> diperbarui -> ${outputFile}`);
