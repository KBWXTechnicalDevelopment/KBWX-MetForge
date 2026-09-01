/**
 * Thin client for the KBWX MetForge Studio relay hub (Cloudflare Worker +
 * Durable Object). Connects using a self-declared email address as the
 * "networking address" — no verification of ownership happens here.
 */
const WebSocket = require('ws');

class NetworkClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.handlers = {}; // type -> [callbacks]
    this.reconnectInfo = null; // { workerUrl, getIdToken }
    this._reconnectTimer = null;
  }

  on(type, cb) {
    (this.handlers[type] = this.handlers[type] || []).push(cb);
  }

  _emit(type, data) {
    (this.handlers[type] || []).forEach((cb) => {
      try { cb(data); } catch (err) { console.error(`network handler error (${type})`, err); }
    });
  }

  connect(workerUrl, token) {
    const url = `${workerUrl}${workerUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.on('open', () => {
      this.connected = true;
      this._emit('open', {});
    });
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      this._emit(msg.type, msg);
      this._emit('*', msg);
    });
    ws.on('close', () => {
      this.connected = false;
      this._emit('close', {});
    });
    ws.on('error', (err) => {
      this._emit('error', { message: err.message });
    });
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
  }

  _send(payload) {
    if (!this.connected || !this.ws) throw new Error('Not connected to the network hub');
    this.ws.send(JSON.stringify(payload));
  }

  sendChat(to, body) { this._send({ type: 'chat', to, body }); }
  sendCorunRequest(to) { this._send({ type: 'corun-request', to }); }
  sendCorunResponse(to, accepted) { this._send({ type: 'corun-response', to, accepted }); }
  sendCorunCommand(to, command) { this._send({ type: 'corun-command', to, command }); }
  sendCorunEnd(to) { this._send({ type: 'corun-end', to }); }
  whois(address) { this._send({ type: 'whois', to: address }); }
}

module.exports = { NetworkClient };
