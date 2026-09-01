const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('relay', {
  // splash
  splashDone: () => ipcRenderer.invoke('splash:done'),

  // software update
  respondToUpdate: (choice) => ipcRenderer.invoke('update:respond', choice),
  proceedInstall: () => ipcRenderer.invoke('update:proceedInstall'),
  checkForUpdatesNow: () => ipcRenderer.invoke('update:checkNow'),
  onUpdateAvailable: (cb) => ipcRenderer.on('update:available', (_e, data) => cb(data)),
  onUpdateProgress: (cb) => ipcRenderer.on('update:progress', (_e, data) => cb(data)),
  onUpdatePhase: (cb) => ipcRenderer.on('update:phase', (_e, data) => cb(data)),
  getUpdateSourceConfig: () => ipcRenderer.invoke('update:getSourceConfig'),
  setUpdateSourceConfig: (cfg) => ipcRenderer.invoke('update:setSourceConfig', cfg),

  // auth / login window
  register: (email, password) => ipcRenderer.invoke('auth:register', { email, password }),
  login: (email, password) => ipcRenderer.invoke('auth:login', { email, password }),
  skipLogin: () => ipcRenderer.invoke('auth:skip'),
  logout: () => ipcRenderer.invoke('auth:logout'),
  getProfile: () => ipcRenderer.invoke('auth:getProfile'),

  // network setup + actions
  getNetworkSetup: () => ipcRenderer.invoke('network:getSetupConfig'),
  setNetworkSetup: (cfg) => ipcRenderer.invoke('network:setSetupConfig', cfg),
  sendChat: (to, body) => ipcRenderer.invoke('network:sendChat', { to, body }),
  corunRequest: (to) => ipcRenderer.invoke('network:corunRequest', to),
  corunRespond: (to, accepted) => ipcRenderer.invoke('network:corunRespond', { to, accepted }),
  corunCommand: (to, command) => ipcRenderer.invoke('network:corunCommand', { to, command }),
  corunEnd: (to) => ipcRenderer.invoke('network:corunEnd', to),
  corunPeers: () => ipcRenderer.invoke('network:corunPeers'),
  isNetworkConnected: () => ipcRenderer.invoke('network:isConnected'),
  onNetworkEvent: (cb) => ipcRenderer.on('network:event', (_e, data) => cb(data)),

  // config
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch) => ipcRenderer.invoke('config:set', patch),
  graphicsInfo: () => ipcRenderer.invoke('graphics:info'),

  // weather
  lookupWeather: (args) => ipcRenderer.invoke('weather:lookup', args),

  // on-air state + layout
  updateOnAir: (patch) => ipcRenderer.invoke('onair:update', patch),
  getOnAirState: () => ipcRenderer.invoke('onair:getState'),
  triggerBreaking: () => ipcRenderer.invoke('onair:triggerBreaking'),
  updateLayout: (patch) => ipcRenderer.invoke('layout:update', patch),
  resetLayout: () => ipcRenderer.invoke('layout:reset'),
  getLayout: () => ipcRenderer.invoke('layout:get'),

  // OBS
  obsConnect: (args) => ipcRenderer.invoke('obs:connect', args),
  obsDisconnect: () => ipcRenderer.invoke('obs:disconnect'),
  obsScenes: () => ipcRenderer.invoke('obs:scenes'),
  obsSetScene: (sceneName) => ipcRenderer.invoke('obs:setScene', sceneName),
  obsEnsureSource: (args) => ipcRenderer.invoke('obs:ensureSource', args),
  obsSetSourceVisible: (args) => ipcRenderer.invoke('obs:setSourceVisible', args),
  obsRefreshSource: (sourceName) => ipcRenderer.invoke('obs:refreshSource', sourceName),
  onObsStatus: (cb) => ipcRenderer.on('obs:status', (_e, data) => cb(data)),
});
