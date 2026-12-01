const fs = require('fs');
const { IncomingForm } = require('formidable');
const { phdGPXFromXML } = require('../index');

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
      const gpxFile = Array.isArray(files.gpx) ? files.gpx[0] : files.gpx;
      if (!gpxFile || !gpxFile.filepath) {
        return res.status(400).json({ error: 'File GPX wajib diunggah.' });
      }

      let laps;
      const lapsJsonFile = Array.isArray(files.lapsFile) ? files.lapsFile[0] : files.lapsFile;
      if (lapsJsonFile && lapsJsonFile.filepath) {
        laps = JSON.parse(fs.readFileSync(lapsJsonFile.filepath, 'utf8'));
      } else {
        const rawLaps = Array.isArray(fields.laps) ? fields.laps[0] : fields.laps;
        laps = typeof rawLaps === 'string' ? JSON.parse(rawLaps) : rawLaps;
      }

      if (!Array.isArray(laps) || laps.length === 0) {
        return res.status(400).json({ error: 'Data laps PHD harus berupa array JSON yang valid.' });
      }

      const xml = fs.readFileSync(gpxFile.filepath, 'utf8');
      const result = phdGPXFromXML(xml, laps);

      return res.status(200).json({
        ok: true,
        xml: result.xml,
        summary: result.summary,
        filename: (gpxFile.originalFilename || 'track.gpx').replace(/\.gpx$/i, '_phd.gpx')
      });
    } catch (e) {
      return res.status(400).json({ error: e.message || 'Gagal menjalankan mode PHD.' });
    }
  });
};
