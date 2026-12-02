const fs = require('fs');
const { IncomingForm } = require('formidable');
const { mergeTwoGPXFiles } = require('../fixer');

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const form = new IncomingForm({ multiples: true });
  form.parse(req, (err, _fields, files) => {
    if (err) {
      return res.status(400).json({ error: 'Gagal memproses file GPX.' });
    }

    try {
      const f1 = Array.isArray(files.gpx1) ? files.gpx1[0] : files.gpx1;
      const f2 = Array.isArray(files.gpx2) ? files.gpx2[0] : files.gpx2;

      if (!f1?.filepath || !f2?.filepath) {
        return res.status(400).json({ error: 'Harap unggah kedua file GPX (GPX 1 dan GPX 2).' });
      }

      const result = mergeTwoGPXFiles(f1.filepath, f2.filepath, null);

      return res.status(200).json({
        ok: true,
        xml: result.xml,
        summary: {
          updatedCount: result.updatedCount,
          hrFixedCount: result.hrFixedCount,
          file1EndIso: result.file1EndIso,
          file2NewStartIso: result.file2NewStartIso,
          file2NewEndIso: result.file2NewEndIso
        },
        filename: (f1.originalFilename || 'merged').replace(/\.gpx$/i, '') + '_merged.gpx'
      });
    } catch (e) {
      return res.status(400).json({ error: e.message || 'Gagal menggabungkan file GPX.' });
    }
  });
};
