/**
 * KBWX MetForge Studio — Chat/Co-Run relay + real authentication.
 *
 * Accounts are email + password. Passwords are never stored in plaintext:
 * each is hashed with PBKDF2-SHA256 (100,000 iterations, random salt) using
 * the Web Crypto API. Successful login issues a signed session token (HMAC-
 * SHA256, using the SESSION_SECRET you set as a Worker secret) that the app
 * stores and reconnects with — so this proves *account* ownership (you know
 * the password) even though it doesn't verify that you own the email inbox
 * itself (there's no confirmation link). That's a real, meaningful step up
 * from a self-declared address: nobody can use an address without also
 * knowing its password.
 *
 * Deploy:
 *   cd worker && npm install
 *   npx wrangler login
 *   npx wrangler secret put SESSION_SECRET      (paste any long random string)
 *   npx wrangler deploy
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PBKDF2_ITERATIONS = 100000;
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

// ---------- crypto helpers ----------

function toBase64Url(bytes) {
  let str = '';
  bytes.forEach((b) => { str += String.fromCharCode(b); });
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64Url(b64url) {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64url.length / 4) * 4, '=');
  const raw = atob(b64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

async function hashPassword(password, saltBytes) {
  const keyMaterial = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial, 256
  );
  return new Uint8Array(bits);
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function issueSessionToken(email, secret) {
  const payload = { email, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS };
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sig));
  return `${payloadB64}.${sigB64}`;
}

async function verifySessionToken(token, secret) {
  const parts = (token || '').split('.');
  if (parts.length !== 2) throw new Error('Malformed session token');
  const [payloadB64, sigB64] = parts;
  const key = await hmacKey(secret);
  const valid = await crypto.subtle.verify('HMAC', key, fromBase64Url(sigB64), new TextEncoder().encode(payloadB64));
  if (!valid) throw new Error('Invalid session signature');
  const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64)));
  if (payload.exp < Math.floor(Date.now() / 1000)) throw new Error('Session expired');
  return payload; // { email, exp }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

// ---------- Durable Object: accounts + relay hub ----------

export class Hub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map(); // email -> WebSocket
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/register' && request.method === 'POST') return this.handleRegister(request);
    if (url.pathname === '/login' && request.method === 'POST') return this.handleLogin(request);

    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }
      const token = url.searchParams.get('token');
      if (!token) return new Response('Missing session token', { status: 401 });

      let payload;
      try {
        payload = await verifySessionToken(token, this.env.SESSION_SECRET);
      } catch (err) {
        return new Response(`Auth failed: ${err.message}`, { status: 401 });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      this.attachSession(payload.email, server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not found', { status: 404 });
  }

  async handleRegister(request) {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid JSON body' }, 400); }
    const email = (body.email || '').trim().toLowerCase();
    const password = body.password || '';
    if (!EMAIL_RE.test(email)) return json({ error: 'Invalid email address' }, 400);
    if (password.length < 8) return json({ error: 'Password must be at least 8 characters' }, 400);

    const existing = await this.state.storage.get(`account:${email}`);
    if (existing) return json({ error: 'An account with this email already exists' }, 409);

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await hashPassword(password, salt);
    await this.state.storage.put(`account:${email}`, {
      salt: toBase64Url(salt),
      hash: toBase64Url(hash),
    });

    const token = await issueSessionToken(email, this.env.SESSION_SECRET);
    return json({ email, token });
  }

  async handleLogin(request) {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid JSON body' }, 400); }
    const email = (body.email || '').trim().toLowerCase();
    const password = body.password || '';

    const account = await this.state.storage.get(`account:${email}`);
    if (!account) return json({ error: 'No account with this email — create one first' }, 404);

    const salt = fromBase64Url(account.salt);
    const computedHash = await hashPassword(password, salt);
    const storedHash = fromBase64Url(account.hash);
    if (!timingSafeEqual(computedHash, storedHash)) {
      return json({ error: 'Incorrect password' }, 401);
    }

    const token = await issueSessionToken(email, this.env.SESSION_SECRET);
    return json({ email, token });
  }

  attachSession(email, ws) {
    const existing = this.sessions.get(email);
    if (existing) {
      try { existing.close(4000, 'Replaced by new connection'); } catch {}
    }
    this.sessions.set(email, ws);

    ws.send(JSON.stringify({ type: 'connected', address: email }));
    this.flushInbox(email, ws);

    ws.addEventListener('message', (evt) => this.handleMessage(email, ws, evt));
    ws.addEventListener('close', () => {
      if (this.sessions.get(email) === ws) this.sessions.delete(email);
    });
  }

  async flushInbox(email, ws) {
    const key = `inbox:${email}`;
    const queued = (await this.state.storage.get(key)) || [];
    if (queued.length) {
      for (const msg of queued) ws.send(JSON.stringify(msg));
      await this.state.storage.delete(key);
    }
  }

  async queueOffline(email, msg) {
    const key = `inbox:${email}`;
    const queued = (await this.state.storage.get(key)) || [];
    queued.push(msg);
    while (queued.length > 200) queued.shift();
    await this.state.storage.put(key, queued);
  }

  async handleMessage(fromEmail, ws, evt) {
    let msg;
    try { msg = JSON.parse(evt.data); } catch { return; }

    const { type, to } = msg;
    if (!type) return;

    if (type === 'whois') {
      const target = (to || '').toLowerCase();
      ws.send(JSON.stringify({ type: 'presence', address: target, online: this.sessions.has(target) }));
      return;
    }

    if (!to) return;
    const targetEmail = to.toLowerCase();
    const outgoing = { ...msg, from: fromEmail, ts: Date.now() };
    delete outgoing.to;
    outgoing.to = targetEmail;

    const targetSocket = this.sessions.get(targetEmail);
    if (targetSocket) {
      targetSocket.send(JSON.stringify(outgoing));
      if (type === 'chat') ws.send(JSON.stringify({ type: 'chat-ack', to: targetEmail, ts: outgoing.ts }));
    } else if (type === 'chat') {
      await this.queueOffline(targetEmail, outgoing);
      ws.send(JSON.stringify({ type: 'chat-queued', to: targetEmail, ts: outgoing.ts }));
    } else {
      ws.send(JSON.stringify({ type: 'error', message: `${targetEmail} is not currently online`, inReplyTo: type }));
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws' || url.pathname === '/register' || url.pathname === '/login') {
      const id = env.HUB.idFromName('global-hub');
      const stub = env.HUB.get(id);
      return stub.fetch(request);
    }
    if (url.pathname === '/health') return new Response('ok');
    return new Response('KBWX MetForge Studio relay. POST /register, /login, connect /ws?token=...', { status: 200 });
  },
};
