/**
 * Minimal OBS WebSocket v5 client.
 * Implements the Hello -> Identify -> Identified handshake (with password
 * auth) and Request/RequestResponse messaging directly over `ws`, per the
 * obs-websocket 5.x protocol spec. No third-party OBS library required.
 */
const WebSocket = require('ws');
const crypto = require('crypto');

const OP = {
  HELLO: 0,
  IDENTIFY: 1,
  IDENTIFIED: 2,
  REIDENTIFY: 3,
  EVENT: 5,
  REQUEST: 6,
  REQUEST_RESPONSE: 7,
};

function sha256Base64(str) {
  return crypto.createHash('sha256').update(str).digest('base64');
}

class ObsClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.pending = new Map(); // requestId -> {resolve, reject}
    this.reqCounter = 0;
    this.onStatus = () => {};
  }

  /**
   * @param {string} host  e.g. "localhost"
   * @param {number} port  e.g. 4455
   * @param {string} password  OBS WebSocket server password
   */
  connect(host, port, password) {
    return new Promise((resolve, reject) => {
      const url = `ws://${host}:${port}`;
      let settled = false;
      const ws = new WebSocket(url);
      this.ws = ws;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.terminate();
          reject(new Error('Timed out connecting to OBS WebSocket'));
        }
      }, 8000);

      ws.on('open', () => {
        this.onStatus('connecting', 'Socket open, waiting for Hello…');
      });

      ws.on('message', (raw) => {
        let msg;
        try { msg = JSON.parse(raw.toString()); } catch { return; }

        if (msg.op === OP.HELLO) {
          const d = msg.d;
          const identify = {
            op: OP.IDENTIFY,
            d: {
              rpcVersion: d.rpcVersion,
              eventSubscriptions: 33, // General + Scenes (enough for our needs)
            },
          };
          if (d.authentication) {
            if (!password) {
              clearTimeout(timeout);
              settled = true;
              ws.close();
              reject(new Error('OBS requires a password but none was provided'));
              return;
            }
            const secret = sha256Base64(password + d.authentication.salt);
            const authResponse = sha256Base64(secret + d.authentication.challenge);
            identify.d.authentication = authResponse;
          }
          ws.send(JSON.stringify(identify));
        } else if (msg.op === OP.IDENTIFIED) {
          clearTimeout(timeout);
          this.connected = true;
          settled = true;
          this.onStatus('connected', 'Identified with OBS WebSocket server.');
          resolve(true);
        } else if (msg.op === OP.REQUEST_RESPONSE) {
          const { requestId, requestStatus, responseData } = msg.d;
          const p = this.pending.get(requestId);
          if (p) {
            this.pending.delete(requestId);
            if (requestStatus && requestStatus.result) {
              p.resolve(responseData || {});
            } else {
              p.reject(new Error((requestStatus && requestStatus.comment) || 'OBS request failed'));
            }
          }
        } else if (msg.op === OP.EVENT) {
          // Not currently consumed, but available for future use.
        }
      });

      ws.on('error', (err) => {
        this.onStatus('error', err.message);
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(err);
        }
      });

      ws.on('close', () => {
        this.connected = false;
        this.onStatus('disconnected', 'Connection to OBS closed.');
      });
    });
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
  }

  request(requestType, requestData = {}) {
    if (!this.connected) return Promise.reject(new Error('Not connected to OBS'));
    const requestId = `r${++this.reqCounter}`;
    const payload = { op: OP.REQUEST, d: { requestType, requestId, requestData } };
    return new Promise((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
      setTimeout(() => {
        if (this.pending.has(requestId)) {
          this.pending.delete(requestId);
          reject(new Error(`OBS request "${requestType}" timed out`));
        }
      }, 6000);
    });
  }

  async getSceneList() {
    const res = await this.request('GetSceneList');
    return res.scenes.map((s) => s.sceneName).reverse();
  }

  async setCurrentProgramScene(sceneName) {
    return this.request('SetCurrentProgramScene', { sceneName });
  }

  async getSceneItemId(sceneName, sourceName) {
    const res = await this.request('GetSceneItemId', { sceneName, sourceName });
    return res.sceneItemId;
  }

  async sceneItemExists(sceneName, sourceName) {
    try {
      await this.getSceneItemId(sceneName, sourceName);
      return true;
    } catch {
      return false;
    }
  }

  /** Creates a browser_source input in the given scene, or leaves it alone if it already exists. */
  async ensureBrowserSource(sceneName, sourceName, url, width, height) {
    const exists = await this.sceneItemExists(sceneName, sourceName);
    if (!exists) {
      await this.request('CreateInput', {
        sceneName,
        inputName: sourceName,
        inputKind: 'browser_source',
        inputSettings: { url, width, height, fps: 30, shutdown: false },
        sceneItemEnabled: true,
      });
      return { created: true };
    }
    // Already exists — just push the latest URL/size in case it changed.
    await this.request('SetInputSettings', {
      inputName: sourceName,
      inputSettings: { url, width, height },
      overlay: true,
    });
    return { created: false };
  }

  async setSceneItemEnabled(sceneName, sourceName, enabled) {
    const sceneItemId = await this.getSceneItemId(sceneName, sourceName);
    return this.request('SetSceneItemEnabled', { sceneName, sceneItemId, sceneItemEnabled: enabled });
  }

  async refreshBrowserSource(sourceName) {
    return this.request('PressInputPropertiesButton', {
      inputName: sourceName,
      propertyName: 'refreshnocache',
    });
  }
}

module.exports = { ObsClient };
