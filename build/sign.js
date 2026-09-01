/**
 * Custom Windows code-signing hook for electron-builder.
 *
 * electron-builder's bundled osslsigncode binary is linked against an old
 * OpenSSL 1.1 that isn't available on modern distros. This hook shells out
 * to the system's own `osslsigncode` (linked against OpenSSL 3.x) instead.
 *
 * Wired up via package.json -> build.win.sign: "build/sign.js"
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

module.exports = async function sign(configuration) {
  const filePath = configuration.path;
  const certFile = process.env.CSC_LINK || path.join(__dirname, 'cert.pfx');
  const certPassword = process.env.CSC_KEY_PASSWORD || '';

  if (!fs.existsSync(certFile)) {
    console.log(`[sign.js] No certificate at ${certFile}, skipping signing.`);
    return;
  }

  const outPath = `${filePath}.signed.exe`;

  execFileSync('osslsigncode', [
    'sign',
    '-pkcs12', certFile,
    '-pass', certPassword,
    '-n', 'KBWX MetForge Studio',
    '-i', 'https://example.com',
    '-h', 'sha256',
    '-in', filePath,
    '-out', outPath,
  ], { stdio: 'inherit' });

  fs.renameSync(outPath, filePath);
  console.log(`[sign.js] Signed ${filePath}`);
};
