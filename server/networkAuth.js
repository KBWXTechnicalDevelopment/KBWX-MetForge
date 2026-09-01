/**
 * HTTP client for the relay Worker's /register and /login endpoints.
 * The stored `workerUrl` is the wss://.../ws address; this derives the
 * matching https base for plain HTTP calls.
 */

function httpBaseFrom(workerUrl) {
  return workerUrl
    .replace(/^wss:\/\//, 'https://')
    .replace(/^ws:\/\//, 'http://')
    .replace(/\/ws\/?$/, '');
}

async function postJson(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data; // { email, token }
}

function register(workerUrl, email, password) {
  return postJson(`${httpBaseFrom(workerUrl)}/register`, { email, password });
}

function login(workerUrl, email, password) {
  return postJson(`${httpBaseFrom(workerUrl)}/login`, { email, password });
}

module.exports = { register, login };
