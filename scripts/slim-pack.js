// Trims unused Electron language packs and oversized Chromium license HTML from packaged builds.
const fs = require('fs');
const path = require('path');

exports.default = async function slimPack(context) {
  const dir = context.appOutDir;
  try {
    fs.rmSync(path.join(dir, 'LICENSES.chromium.html'), { force: true });
  } catch {}
  const localesDir = path.join(dir, 'locales');
  if (fs.existsSync(localesDir)) {
    for (const file of fs.readdirSync(localesDir)) {
      if (file.toLowerCase() !== 'en-us.pak') {
        try { fs.rmSync(path.join(localesDir, file), { force: true }); } catch {}
      }
    }
  }
};
