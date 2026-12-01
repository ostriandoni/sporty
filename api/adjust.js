const fs = require('fs');
const { IncomingForm } = require('formidable');
const { adjustGPXFromXML } = require('../index');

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

      const rawAdjust = Array.isArray(fields.adjustment) ? fields.adjustment[0] : fields.adjustment;
      const adjustmentSeconds = Number(rawAdjust);
      if (!Number.isFinite(adjustmentSeconds)) {
        return res.status(400).json({ error: 'Nilai adjustment (detik/km) tidak valid.' });
      }

      const xml = fs.readFileSync(fileObj.filepath, 'utf8');
      const result = adjustGPXFromXML(xml, adjustmentSeconds);

      return res.status(200).json({
        ok: true,
        xml: result.xml,
        summary: result.summary,
        filename: (fileObj.originalFilename || 'track.gpx').replace(/\.gpx$/i, '_adjusted.gpx')
      });
    } catch (e) {
      return res.status(400).json({ error: e.message || 'Gagal memproses GPX.' });
    }
  });
};
