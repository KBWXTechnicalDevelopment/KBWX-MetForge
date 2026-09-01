const { app, BrowserWindow, ipcMain, safeStorage, Tray, Menu, nativeImage, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const githubUpdater = require('./server/githubUpdater');
const { createGraphicsServer } = require('./server/graphicsServer');
const { ObsClient } = require('./server/obsClient');
const weather = require('./server/weather');
const networkAuth = require('./server/networkAuth');
const { NetworkClient } = require('./server/networkClient');

const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');
const LAYOUT_PATH = path.join(app.getPath('userData'), 'layout.json');
const UPDATE_CHECK_INTERVAL_MS = 2 * 60 * 60 * 1000; // 2 hours
const LIVE_WATCH_POLL_MS = 30 * 1000;

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
  } catch {
    return {
      obsHost: 'localhost',
      obsPort: 4455,
      graphicsPort: 5590,
      lastLocation: '',
      workerUrl: '',
      networkSkipped: false,
      encryptedToken: null,
      profile: null,
      updateOwner: 'KBWXTechnicalDevelopment',
      updateRepo: 'KBWX-MetForge',
      updateBranch: 'main',
      encryptedGithubToken: null,
      lastSeenSha: null,
    };
  }
}
function saveConfig(cfg) {
  try { fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2)); }
  catch (err) { console.error('Failed to save config', err); }
}

function loadSavedLayout() {
  try { return JSON.parse(fs.readFileSync(LAYOUT_PATH, 'utf-8')); }
  catch { return null; }
}
function saveLayout(layout) {
  try { fs.writeFileSync(LAYOUT_PATH, JSON.stringify(layout, null, 2)); }
  catch (err) { console.error('Failed to save layout', err); }
}

function storeToken(token) {
  if (!token) { config.encryptedToken = null; return; }
  if (safeStorage.isEncryptionAvailable()) {
    config.encryptedToken = safeStorage.encryptString(token).toString('base64');
  } else {
    config.encryptedToken = Buffer.from(token, 'utf-8').toString('base64');
  }
}
function readToken() {
  if (!config.encryptedToken) return null;
  const buf = Buffer.from(config.encryptedToken, 'base64');
  if (safeStorage.isEncryptionAvailable()) {
    try { return safeStorage.decryptString(buf); } catch { return null; }
  }
  return buf.toString('utf-8');
}

function storeGithubToken(token) {
  if (!token) { config.encryptedGithubToken = null; return; }
  if (safeStorage.isEncryptionAvailable()) {
    config.encryptedGithubToken = safeStorage.encryptString(token).toString('base64');
  } else {
    config.encryptedGithubToken = Buffer.from(token, 'utf-8').toString('base64');
  }
}
function readGithubToken() {
  if (!config.encryptedGithubToken) return null;
  const buf = Buffer.from(config.encryptedGithubToken, 'base64');
  if (safeStorage.isEncryptionAvailable()) {
    try { return safeStorage.decryptString(buf); } catch { return null; }
  }
  return buf.toString('utf-8');
}

const APP_DIR = app.isPackaged ? path.join(process.resourcesPath, 'app') : __dirname;

let config = loadConfig();
let mainWindow = null;
let loginWindow = null;
let splashWindow = null;
let tray = null;
let graphics = null;
let isQuitting = false;
let deferredUpdate = false;
let liveWatchTimer = null;
let pendingChangelog = null;

const obs = new ObsClient();
const network = new NetworkClient();
const corunGrants = new Set();
const corunGranted = new Set();
const pendingRequests = new Map();

function sendToController(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

// ---------- Windows ----------

function createSplashWindow() {
  splashWindow = new BrowserWindow({
    width: 1000, height: 620, resizable: false, frame: false,
    backgroundColor: '#000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  splashWindow.setMenuBarVisibility(false);
  splashWindow.loadFile(path.join(__dirname, 'controller', 'splash.html'));
}

function createLoginWindow() {
  loginWindow = new BrowserWindow({
    width: 480, height: 640, resizable: false,
    backgroundColor: '#0A0E14',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  loginWindow.setMenuBarVisibility(false);
  loginWindow.loadFile(path.join(__dirname, 'controller', 'login.html'));
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280, height: 860, minWidth: 1020, minHeight: 700,
    backgroundColor: '#0A0E14',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'controller', 'index.html'));

  // Closing the window minimizes to tray instead of quitting, so update
  // checks and deferred "wait until my live is over" installs can keep
  // running in the background.
  mainWindow.on('close', (e) => {
    if (isQuitting) return;
    e.preventDefault();
    mainWindow.hide();
    if (deferredUpdate) {
      deferredUpdate = false;
      stopLiveWatch();
      applyUpdateSilently();
    }
  });

  obs.onStatus = (status, message) => sendToController('obs:status', { status, message });
  wireNetworkEvents();
}

function goToController() {
  if (loginWindow && !loginWindow.isDestroyed()) loginWindow.close();
  if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
  else { mainWindow.show(); mainWindow.focus(); }
}

function routeAfterSplash() {
  if (config.profile && config.profile.email && readToken()) {
    createMainWindow();
    connectNetwork(readToken());
  } else if (config.networkSkipped) {
    createMainWindow();
  } else {
    createLoginWindow();
  }
}

// ---------- Tray ----------

function createTray() {
  const iconPath = path.join(__dirname, 'build', 'tray-icon.png');
  const icon = nativeImage.createFromPath(iconPath);
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('KBWX MetForge Studio');
  const menu = Menu.buildFromTemplate([
    { label: 'Open KBWX MetForge Studio', click: () => { if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus(); } } },
    { label: 'Check for Updates Now', click: () => pollForUpdate().catch((err) => console.error(err)) },
    { type: 'separator' },
    { label: 'Quit', click: () => { isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isVisible()) mainWindow.hide();
    else { mainWindow.show(); mainWindow.focus(); }
  });
}

// ---------- Update lifecycle ----------

async function checkIsLive() {
  if (!obs.connected) return false;
  try {
    const status = await obs.request('GetStreamStatus');
    return !!status.outputActive;
  } catch {
    return false;
  }
}

function startLiveWatch() {
  stopLiveWatch();
  liveWatchTimer = setInterval(async () => {
    const live = await checkIsLive();
    if (!live && deferredUpdate) {
      deferredUpdate = false;
      stopLiveWatch();
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
        runUpdateSequence();
      } else {
        applyUpdateSilently();
      }
    }
  }, LIVE_WATCH_POLL_MS);
}
function stopLiveWatch() {
  if (liveWatchTimer) { clearInterval(liveWatchTimer); liveWatchTimer = null; }
}

function showUpdateDesktopNotification() {
  if (!Notification.isSupported()) return;
  const n = new Notification({
    title: 'Software Update for MetForge!',
    body: 'Click here to Jump to the App to Download It!',
    icon: path.join(__dirname, 'build', 'tray-icon.png'),
  });
  n.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus(); }
  });
  n.show();
}

function updateSourceConfig() {
  return {
    owner: config.updateOwner,
    repo: config.updateRepo,
    branch: config.updateBranch || 'main',
    token: readGithubToken(),
  };
}

async function pollForUpdate() {
  if (!config.updateOwner || !config.updateRepo) return;
  try {
    const result = await githubUpdater.checkForUpdate({ ...updateSourceConfig(), lastSeenSha: config.lastSeenSha });
    const isFirstCheck = !config.lastSeenSha;
    config.lastSeenSha = result.sha;
    saveConfig(config);
    if (isFirstCheck || !result.hasUpdate) return;

    pendingChangelog = result.changelog;
    const isLive = await checkIsLive();
    const windowVisible = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible();
    if (windowVisible) {
      sendToController('update:available', { changelog: result.changelog, isLive });
    } else {
      showUpdateDesktopNotification();
    }
  } catch (err) {
    console.error('Update check failed', err);
  }
}

async function runUpdateSequence() {
  sendToController('update:phase', { phase: 'connecting' });
  try {
    await githubUpdater.applyUpdate({ ...updateSourceConfig(), appDir: APP_DIR });
    sendToController('update:phase', { phase: 'updating' });
    setTimeout(() => sendToController('update:phase', { phase: 'done', seconds: 5 }), 2200);
  } catch (err) {
    console.error('Update failed', err);
    sendToController('update:phase', { phase: 'error', message: err.message });
  }
}

async function applyUpdateSilently() {
  try {
    await githubUpdater.applyUpdate({ ...updateSourceConfig(), appDir: APP_DIR });
    app.relaunch();
    app.exit(0);
  } catch (err) {
    console.error('Background update failed', err);
  }
}

function startUpdatePolling() {
  setTimeout(() => pollForUpdate(), 15000);
  setInterval(() => pollForUpdate(), UPDATE_CHECK_INTERVAL_MS);
}

// ---------- Network wiring ----------

function connectNetwork(token) {
  if (!config.workerUrl || !token) return;
  network.connect(config.workerUrl, token);
}

function wireNetworkEvents() {
  network.on('open', () => sendToController('network:event', { type: 'status', connected: true }));
  network.on('close', () => sendToController('network:event', { type: 'status', connected: false }));
  network.on('error', (data) => sendToController('network:event', { type: 'error', message: data.message }));

  network.on('chat', (msg) => sendToController('network:event', { type: 'chat', from: msg.from, body: msg.body, ts: msg.ts }));
  network.on('chat-ack', (msg) => sendToController('network:event', { type: 'chat-ack', to: msg.to, ts: msg.ts }));
  network.on('chat-queued', (msg) => sendToController('network:event', { type: 'chat-queued', to: msg.to, ts: msg.ts }));

  network.on('corun-request', (msg) => {
    pendingRequests.set(msg.from, true);
    sendToController('network:event', { type: 'corun-request', from: msg.from });
  });
  network.on('corun-response', (msg) => {
    if (msg.accepted) corunGranted.add(msg.from);
    sendToController('network:event', { type: 'corun-response', from: msg.from, accepted: msg.accepted });
  });
  network.on('corun-command', (msg) => {
    if (!corunGrants.has(msg.from)) return;
    applyRemoteCommand(msg.command);
    sendToController('network:event', { type: 'corun-command-applied', from: msg.from, command: msg.command });
  });
  network.on('corun-end', (msg) => {
    corunGrants.delete(msg.from);
    corunGranted.delete(msg.from);
    sendToController('network:event', { type: 'corun-end', from: msg.from });
  });
  network.on('presence', (msg) => sendToController('network:event', { type: 'presence', address: msg.address, online: msg.online }));
}

async function applyRemoteCommand(command) {
  if (!graphics || !command) return;
  try {
    if (command.type === 'onair-update') graphics.broadcastState(command.patch || {});
    else if (command.type === 'trigger-breaking') graphics.pulse('breaking-flash', {});
    else if (command.type === 'layout-update') graphics.updateLayout(command.patch || {});
    else if (command.type === 'obs-set-scene' && obs.connected) await obs.setCurrentProgramScene(command.sceneName);
  } catch (err) {
    console.error('Failed to apply remote co-run command', err);
  }
}

// ---------- App lifecycle ----------

app.whenReady().then(async () => {
  graphics = await createGraphicsServer(config.graphicsPort || 5590, {
    initialLayout: loadSavedLayout(),
    onLayoutChange: saveLayout,
  });
  createTray();
  startUpdatePolling();
  createSplashWindow();
});

app.on('before-quit', () => { isQuitting = true; });

app.on('window-all-closed', () => {
  // Keep running in the tray if the main controller window still exists (even hidden).
  if (mainWindow && !mainWindow.isDestroyed()) return;
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('splash:done', () => {
  if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
  routeAfterSplash();
});

// ---------- IPC: update flow ----------

ipcMain.handle('update:respond', (_e, choice) => {
  if (choice === 'later') {
    // Just close the modal; next real change to the repo will prompt again.
  } else if (choice === 'wait-for-live') {
    deferredUpdate = true;
    startLiveWatch();
  } else if (choice === 'now') {
    runUpdateSequence();
  }
});
ipcMain.handle('update:proceedInstall', () => { app.relaunch(); app.exit(0); });
ipcMain.handle('update:checkNow', () => pollForUpdate());

// ---------- IPC: update source config ----------

ipcMain.handle('update:getSourceConfig', () => ({
  owner: config.updateOwner,
  repo: config.updateRepo,
  branch: config.updateBranch,
  hasToken: !!config.encryptedGithubToken,
}));
ipcMain.handle('update:setSourceConfig', (_e, { owner, repo, branch, token }) => {
  config.updateOwner = owner || '';
  config.updateRepo = repo || '';
  config.updateBranch = branch || 'main';
  if (token) storeGithubToken(token);
  config.lastSeenSha = null; // re-baseline against the new source
  saveConfig(config);
  return true;
});

// ---------- IPC: auth ----------

ipcMain.handle('auth:register', async (_e, { email, password }) => {
  if (!config.workerUrl) throw new Error('Set the Cloudflare Worker URL in Network Setup first.');
  const result = await networkAuth.register(config.workerUrl, email, password);
  storeToken(result.token);
  config.profile = { email: result.email };
  config.networkSkipped = false;
  saveConfig(config);
  goToController();
  connectNetwork(result.token);
  return config.profile;
});

ipcMain.handle('auth:login', async (_e, { email, password }) => {
  if (!config.workerUrl) throw new Error('Set the Cloudflare Worker URL in Network Setup first.');
  const result = await networkAuth.login(config.workerUrl, email, password);
  storeToken(result.token);
  config.profile = { email: result.email };
  config.networkSkipped = false;
  saveConfig(config);
  goToController();
  connectNetwork(result.token);
  return config.profile;
});

ipcMain.handle('auth:skip', () => {
  config.networkSkipped = true;
  saveConfig(config);
  goToController();
});

ipcMain.handle('auth:logout', () => {
  network.disconnect();
  corunGrants.clear();
  corunGranted.clear();
  config.encryptedToken = null;
  config.profile = null;
  config.networkSkipped = false;
  saveConfig(config);
  if (mainWindow && !mainWindow.isDestroyed()) { isQuitting = true; mainWindow.close(); isQuitting = false; }
  mainWindow = null;
  createLoginWindow();
});

ipcMain.handle('auth:getProfile', () => config.profile);

// ---------- IPC: network config ----------

ipcMain.handle('network:getSetupConfig', () => ({ workerUrl: config.workerUrl }));
ipcMain.handle('network:setSetupConfig', (_e, { workerUrl }) => {
  config.workerUrl = workerUrl || '';
  saveConfig(config);
  return true;
});

// ---------- IPC: network actions ----------

ipcMain.handle('network:sendChat', (_e, { to, body }) => network.sendChat(to.toLowerCase(), body));
ipcMain.handle('network:corunRequest', (_e, to) => network.sendCorunRequest(to.toLowerCase()));
ipcMain.handle('network:corunRespond', (_e, { to, accepted }) => {
  network.sendCorunResponse(to.toLowerCase(), accepted);
  if (accepted) corunGrants.add(to.toLowerCase());
  pendingRequests.delete(to.toLowerCase());
});
ipcMain.handle('network:corunCommand', (_e, { to, command }) => network.sendCorunCommand(to.toLowerCase(), command));
ipcMain.handle('network:corunEnd', (_e, to) => {
  network.sendCorunEnd(to.toLowerCase());
  corunGrants.delete(to.toLowerCase());
  corunGranted.delete(to.toLowerCase());
});
ipcMain.handle('network:corunPeers', () => Array.from(corunGranted));
ipcMain.handle('network:isConnected', () => network.connected);

// ---------- IPC: config / graphics server info ----------

ipcMain.handle('config:get', () => config);
ipcMain.handle('config:set', (_e, patch) => {
  config = { ...config, ...patch };
  saveConfig(config);
  return config;
});
ipcMain.handle('graphics:info', () => ({ port: graphics.port, url: `http://localhost:${graphics.port}/onair` }));

// ---------- IPC: weather ----------

ipcMain.handle('weather:lookup', async (_e, { query, lat, lon }) => {
  const bundle = await weather.getFullBundle({ query, lat, lon });
  graphics.broadcastState({ weather: bundle });
  config.lastLocation = bundle.location.label;
  saveConfig(config);
  return bundle;
});

// ---------- IPC: on-air state + layout (local broadcast) ----------

ipcMain.handle('onair:update', (_e, patch) => graphics.broadcastState(patch));
ipcMain.handle('onair:getState', () => graphics.getState());
ipcMain.handle('onair:triggerBreaking', () => { graphics.pulse('breaking-flash', {}); return true; });
ipcMain.handle('layout:update', (_e, patch) => graphics.updateLayout(patch));
ipcMain.handle('layout:reset', () => graphics.resetLayout());
ipcMain.handle('layout:get', () => graphics.getState().layout);

// ---------- IPC: OBS (local) ----------

ipcMain.handle('obs:connect', async (_e, { host, port, password }) => {
  await obs.connect(host, port, password);
  config = { ...config, obsHost: host, obsPort: port };
  saveConfig(config);
  return { connected: true };
});
ipcMain.handle('obs:disconnect', () => { obs.disconnect(); return { connected: false }; });
ipcMain.handle('obs:scenes', () => obs.getSceneList());
ipcMain.handle('obs:setScene', (_e, sceneName) => obs.setCurrentProgramScene(sceneName));
ipcMain.handle('obs:ensureSource', async (_e, { sceneName, sourceName }) => {
  const url = `http://localhost:${graphics.port}/onair`;
  return obs.ensureBrowserSource(sceneName, sourceName || 'Weather Graphic', url, 1920, 1080);
});
ipcMain.handle('obs:setSourceVisible', (_e, { sceneName, sourceName, enabled }) =>
  obs.setSceneItemEnabled(sceneName, sourceName, enabled)
);
ipcMain.handle('obs:refreshSource', (_e, sourceName) => obs.refreshBrowserSource(sourceName));
