/**
 * A deliberately simple updater: rather than using GitHub Releases (which
 * needs a write-scoped token to publish), this just watches the repo's
 * default branch itself.
 *
 *   - "Did anything change?" -> compare the branch's latest commit SHA
 *     against the last one we saw.
 *   - "What changed?" -> the current contents of updates.txt at the repo
 *     root, shown verbatim as the changelog text.
 *
 * Applying an update downloads the repo as a zip (works with a read-only
 * token, or no token at all for a public repo), then replaces only the
 * app's own source folders on disk — never node_modules, build assets, or
 * anything else — with what's in the zip.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const extract = require('extract-zip');

const API_BASE = 'https://api.github.com';

// Only these paths are ever touched by an update. Anything else in the app
// folder (node_modules, build/, dist/, etc.) is left completely alone.
const SYNC_PATHS = ['main.js', 'preload.js', 'package.json', 'controller', 'graphics', 'server', 'worker'];

function authHeaders(token) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'KBWXMetForgeStudio-Updater' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function getLatestCommitSha({ owner, repo, branch, token }) {
  const res = await fetch(`${API_BASE}/repos/${owner}/${repo}/commits/${branch}`, { headers: authHeaders(token) });
  if (!res.ok) throw new Error(`Couldn't check the repo for updates (HTTP ${res.status})`);
  const data = await res.json();
  return data.sha;
}

async function getUpdatesTxt({ owner, repo, branch, token }) {
  try {
    const res = await fetch(`${API_BASE}/repos/${owner}/${repo}/contents/updates.txt?ref=${branch}`, { headers: authHeaders(token) });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.encoding !== 'base64' || !data.content) return null;
    return Buffer.from(data.content, 'base64').toString('utf-8').trim();
  } catch {
    return null;
  }
}

/**
 * @returns {Promise<{sha: string, hasUpdate: boolean, changelog: string}>}
 */
async function checkForUpdate({ owner, repo, branch = 'main', token, lastSeenSha }) {
  const sha = await getLatestCommitSha({ owner, repo, branch, token });
  const changelog = (await getUpdatesTxt({ owner, repo, branch, token })) || 'No changelog was provided in updates.txt.';
  const hasUpdate = !!lastSeenSha && lastSeenSha !== sha;
  return { sha, hasUpdate, changelog };
}

async function downloadZip({ owner, repo, branch, token }) {
  const res = await fetch(`${API_BASE}/repos/${owner}/${repo}/zipball/${branch}`, {
    headers: authHeaders(token),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`Failed to download the update (HTTP ${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  const tmpZip = path.join(os.tmpdir(), `metforge-update-${Date.now()}.zip`);
  await fsp.writeFile(tmpZip, buf);
  return tmpZip;
}

async function extractZip(zipPath) {
  const dest = path.join(os.tmpdir(), `metforge-update-extract-${Date.now()}`);
  await fsp.mkdir(dest, { recursive: true });
  await extract(zipPath, { dir: dest });
  const entries = await fsp.readdir(dest);
  const topLevel = entries.find((e) => fs.statSync(path.join(dest, e)).isDirectory());
  if (!topLevel) throw new Error('Downloaded update archive had an unexpected structure');
  return { extractedRoot: path.join(dest, topLevel), stagingDir: dest };
}

async function removeDir(p) {
  await fsp.rm(p, { recursive: true, force: true }).catch(() => {});
}

async function copyDir(src, dest) {
  await fsp.mkdir(dest, { recursive: true });
  const entries = await fsp.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) await copyDir(s, d);
    else await fsp.copyFile(s, d);
  }
}

/**
 * Downloads the current branch content and replaces the app's own source
 * files with it (main.js, preload.js, controller/, graphics/, server/,
 * worker/, package.json). node_modules and build/ are never touched.
 */
async function applyUpdate({ owner, repo, branch, token, appDir, onProgress }) {
  onProgress && onProgress('downloading');
  const zipPath = await downloadZip({ owner, repo, branch, token });

  onProgress && onProgress('extracting');
  const { extractedRoot, stagingDir } = await extractZip(zipPath);

  onProgress && onProgress('applying');
  for (const rel of SYNC_PATHS) {
    const src = path.join(extractedRoot, rel);
    const dest = path.join(appDir, rel);
    if (!fs.existsSync(src)) continue;
    const stat = await fsp.stat(src);
    if (stat.isDirectory()) {
      await removeDir(dest);
      await copyDir(src, dest);
    } else {
      await fsp.copyFile(src, dest);
    }
  }

  await fsp.unlink(zipPath).catch(() => {});
  await removeDir(stagingDir);
  onProgress && onProgress('done');
}

module.exports = { checkForUpdate, applyUpdate, SYNC_PATHS };
