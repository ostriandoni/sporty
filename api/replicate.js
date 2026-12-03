const fs = require('fs');
const { IncomingForm } = require('formidable');
const { replicateLapGPXFromXML } = require('../index');

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const form = new IncomingForm({ multiples: false });
  form.parse(req, (err, fields, files) => {
    if (err) {
      return res.status(400).json({ error: 'Failed to process uploaded GPX file.' });
    }

    try {
      const gpxFile = Array.isArray(files.gpx) ? files.gpx[0] : files.gpx;
      if (!gpxFile || !gpxFile.filepath) {
        return res.status(400).json({ error: 'GPX file is required.' });
      }

      const rawLaps = Array.isArray(fields.laps) ? fields.laps[0] : fields.laps;
      const laps = typeof rawLaps === 'string' ? JSON.parse(rawLaps) : rawLaps;

      if (!Array.isArray(laps) || laps.length === 0) {
        return res.status(400).json({ error: 'Laps must be a non-empty JSON array.' });
      }

      const xml = fs.readFileSync(gpxFile.filepath, 'utf8');
      const result = replicateLapGPXFromXML(xml, laps);

      return res.status(200).json({
        ok: true,
        xml: result.xml,
        summary: result.summary,
        filename: (gpxFile.originalFilename || 'lap.gpx').replace(/\.gpx$/i, '_replicated.gpx')
      });
    } catch (e) {
      return res.status(400).json({ error: e.message || 'Failed to replicate GPX lap.' });
    }
  });
};
