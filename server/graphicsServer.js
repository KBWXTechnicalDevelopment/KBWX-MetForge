const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');

const DEFAULT_LAYOUT = {
  theme: {
    bgTop: '#0B1830',
    bgBottom: '#050B18',
    accent: '#3FC1C9',
    accent2: '#2E7CF6',
    textPrimary: '#EDEFF2',
    textSecondary: '#8B96A6',
    cardStyle: 'glass', // glass | solid | outline
    cardOpacity: 0.55,
    cardBlur: 6,
    cornerRadius: 14,
    glow: true,
    shimmer: false,
    fontDisplay: 'Archivo',
    fontBody: 'Inter',
  },
  modules: {
    topbar: { x: 0, y: 0, w: 1920, h: 92, visible: true, opts: {} },
    alertBar: { x: 0, y: 92, w: 1920, h: 64, visible: true, opts: { autoShow: true } },
    chyron: { x: 56, y: 900, w: 900, h: 96, visible: true, opts: {} },
    ticker: { x: 0, y: 1022, w: 1920, h: 58, visible: true, opts: { speedSec: 34 } },
    current: { x: 56, y: 200, w: 760, h: 380, visible: true, opts: { showStats: true } },
    hourly: { x: 56, y: 610, w: 1808, h: 220, visible: false, opts: { hoursShown: 8 } },
    extended: { x: 56, y: 200, w: 1808, h: 620, visible: false, opts: { daysShown: 7 } },
    radar: { x: 860, y: 200, w: 1004, h: 620, visible: false, opts: {} },
    spc: { x: 56, y: 200, w: 900, h: 620, visible: false, opts: { day: 1 } },
    clock: { x: 1600, y: 200, w: 264, h: 110, visible: false, opts: { format24h: false } },
  },
};

function deepMerge(target, patch) {
  if (typeof patch !== 'object' || patch === null) return patch;
  const out = { ...target };
  for (const key of Object.keys(patch)) {
    if (typeof patch[key] === 'object' && patch[key] !== null && !Array.isArray(patch[key])) {
      out[key] = deepMerge(target ? target[key] : undefined, patch[key]);
    } else {
      out[key] = patch[key];
    }
  }
  return out;
}

function cloneDefaultLayout() {
  return JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
}

function createGraphicsServer(port = 5590, options = {}) {
  const { initialLayout, onLayoutChange } = options;
  const app = express();
  app.use(express.static(path.join(__dirname, '..', 'graphics')));
  app.get('/onair', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'graphics', 'onair.html'));
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/live' });

  let latestState = {
    isLive: true,
    headline: 'Good afternoon — here is your forecast',
    subhead: 'Chief Meteorologist',
    sponsor: 'KBWX MetForge Studio',
    breaking: false,
    tickerItems: ['Local forecast updating…'],
    weather: null,
    layout: initialLayout ? deepMerge(cloneDefaultLayout(), initialLayout) : cloneDefaultLayout(),
  };

  const clients = new Set();

  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.send(JSON.stringify({ type: 'state', payload: latestState }));

    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      if (msg.type === 'layout-update') {
        latestState = { ...latestState, layout: deepMerge(latestState.layout, msg.patch || {}) };
        if (onLayoutChange) onLayoutChange(latestState.layout);
        broadcast();
      } else if (msg.type === 'layout-reset') {
        latestState = { ...latestState, layout: cloneDefaultLayout() };
        if (onLayoutChange) onLayoutChange(latestState.layout);
        broadcast();
      }
    });

    ws.on('close', () => clients.delete(ws));
  });

  function broadcast() {
    const payload = JSON.stringify({ type: 'state', payload: latestState });
    for (const ws of clients) {
      if (ws.readyState === ws.OPEN) ws.send(payload);
    }
  }

  function broadcastState(patch) {
    latestState = { ...latestState, ...patch };
    broadcast();
    return latestState;
  }

  function updateLayout(patch) {
    latestState = { ...latestState, layout: deepMerge(latestState.layout, patch || {}) };
    if (onLayoutChange) onLayoutChange(latestState.layout);
    broadcast();
    return latestState.layout;
  }

  function resetLayout() {
    latestState = { ...latestState, layout: cloneDefaultLayout() };
    if (onLayoutChange) onLayoutChange(latestState.layout);
    broadcast();
    return latestState.layout;
  }

  function pulse(eventName, data) {
    const msg = JSON.stringify({ type: 'event', event: eventName, data });
    for (const ws of clients) {
      if (ws.readyState === ws.OPEN) ws.send(msg);
    }
  }

  return new Promise((resolve, reject) => {
    server.listen(port, '127.0.0.1', () => {
      resolve({
        server,
        port,
        getState: () => latestState,
        broadcastState,
        updateLayout,
        resetLayout,
        pulse,
        clientCount: () => clients.size,
      });
    });
    server.on('error', reject);
  });
}

module.exports = { createGraphicsServer, DEFAULT_LAYOUT };
