/* Local stand-in for Netlify, for testing only (never deployed as a page: it lives in tools/, outside public/).
   Serves the site, , fakes Netlify Identity (invite, password sign-in, refresh,
   reset, admin API) with signed tokens, and runs netlify/functions with the same context Netlify gives them.
   node tools/mock-netlify.js PORT   (env OWNER_EMAIL) — writes outgoing emails to /tmp/mock-netlify-mail.json */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..'), PUB = ROOT; /* Tic Tap Due site publishes the repo root */
const PORT = +process.argv[2] || 8888, SECRET = 'local-test-secret', MAIL = process.env.MOCK_MAIL || '/tmp/mock-netlify-mail.json';
const users = new Map(); const tokens = new Map(); const refresh = new Map(); fs.writeFileSync(MAIL, '[]');
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const sign = p => { const h = b64({ alg: 'HS256', typ: 'JWT' }), b = b64(p); return h + '.' + b + '.' + crypto.createHmac('sha256', SECRET).update(h + '.' + b).digest('base64url'); };
const verify = t => { try { const [h, b, s] = String(t).split('.'); if (crypto.createHmac('sha256', SECRET).update(h + '.' + b).digest('base64url') !== s) return null; const p = JSON.parse(Buffer.from(b, 'base64url')); return p.exp * 1000 > Date.now() ? p : null; } catch { return null; } };
const mail = (to, kind, token) => { const L = JSON.parse(fs.readFileSync(MAIL)); L.push({ to, kind, link: `http://localhost:${PORT}/#${kind}_token=${token}` }); fs.writeFileSync(MAIL, JSON.stringify(L)); };
const pub = u => ({ id: u.id, email: u.email, confirmed_at: u.confirmed_at, invited_at: u.invited_at, app_metadata: u.app_metadata, user_metadata: u.user_metadata, last_sign_in_at: u.last_sign_in_at });
function issue(u) { u.last_sign_in_at = new Date().toISOString(); const r = crypto.randomBytes(16).toString('hex'); refresh.set(r, u.id);
  return { access_token: sign({ sub: u.id, email: u.email, app_metadata: u.app_metadata, user_metadata: u.user_metadata, exp: Math.floor(Date.now() / 1000) + 3600 }), refresh_token: r, expires_in: 3600, token_type: 'bearer' }; }
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const body = req => new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => r(d)); });
const cookies = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(x => x.trim().split('=')).filter(x => x[0]));
globalThis.Netlify = { env: { get: k => process.env[k] } };
const ADMIN = 'admin-' + crypto.randomBytes(8).toString('hex');

async function identity(req, res, p) {
  const raw = await body(req); const j = (() => { try { return JSON.parse(raw); } catch { return Object.fromEntries(new URLSearchParams(raw)); } })();
  const auth = String(req.headers.authorization || '').replace(/^Bearer /, '');
  if (p === '/token') {
    if (j.grant_type === 'password') { const u = [...users.values()].find(x => x.email === String(j.username).toLowerCase()); if (!u || !u.confirmed_at || u.pw !== j.password) return send(res, 400, { error: 'invalid_grant', error_description: 'No user found with that email, or password invalid.' }); return send(res, 200, issue(u)); }
    if (j.grant_type === 'refresh_token') { const id = refresh.get(j.refresh_token); const u = id && users.get(id); if (!u) return send(res, 400, { error: 'invalid_grant' }); refresh.delete(j.refresh_token); return send(res, 200, issue(u)); }
  }
  if (p === '/verify') {
    const u = [...users.values()].find(x => (j.type === 'signup' && x.invite === j.token) || (j.type === 'recovery' && x.recovery === j.token));
    if (!u) return send(res, 404, { msg: 'User not found' });
    if (j.type === 'signup') { u.pw = j.password; u.confirmed_at = new Date().toISOString(); u.invite = null; } else u.recovery = null;
    return send(res, 200, issue(u));
  }
  if (p === '/signup' && process.env.MOCK_OPEN_SIGNUP) { /* test only: what if registration were left open (no invite) */ const email = String(j.email).toLowerCase(); if ([...users.values()].some(x => x.email === email)) return send(res, 422, {}); const id = crypto.randomUUID(); users.set(id, { id, email, pw: j.password, confirmed_at: new Date().toISOString(), app_metadata: { provider: 'email' }, user_metadata: {} }); return send(res, 200, pub(users.get(id))); }
  if (p === '/recover') { const u = [...users.values()].find(x => x.email === String(j.email).toLowerCase()); if (u) { u.recovery = crypto.randomBytes(8).toString('hex'); mail(u.email, 'recovery', u.recovery); } return send(res, 200, {}); }
  if (p === '/user') { const t = verify(auth); const u = t && users.get(t.sub); if (!u) return send(res, 401, { msg: 'bad token' });
    if (req.method === 'PUT') { if (j.password) u.pw = j.password; if (j.data) u.user_metadata = { ...u.user_metadata, ...j.data }; } return send(res, 200, pub(u)); }
  if (p === '/logout') { const t = verify(auth); if (!t) return send(res, 401, { msg: 'bad token' }); for (const [r, id] of [...refresh]) if (id === t.sub) refresh.delete(r); return send(res, 204, ''); } /* like real GoTrue: ends every sign-in of the account */
  /* admin API (functions only) */
  if (auth !== ADMIN) return send(res, 401, { msg: 'admin only' });
  if (p === '/invite') { const email = String(j.email).toLowerCase(); if ([...users.values()].some(x => x.email === email)) return send(res, 422, { msg: 'A user with this email address has already been registered' });
    const id = crypto.randomUUID(); const inv = crypto.randomBytes(8).toString('hex'); users.set(id, { id, email, invite: inv, invited_at: new Date().toISOString(), app_metadata: { provider: 'email' }, user_metadata: j.data || {} }); mail(email, 'invite', inv); return send(res, 200, pub(users.get(id))); }
  if (p.startsWith('/admin/users')) {
    const id = decodeURIComponent(p.split('/')[3] || '');
    if (!id) return send(res, 200, { users: [...users.values()].map(pub) });
    const u = users.get(id); if (!u) return send(res, 404, { msg: 'not found' });
    if (req.method === 'PUT') { /* like real GoTrue: merge top-level keys, null deletes a key */
      const merge = (o, d) => { o = o || {}; for (const [k, v] of Object.entries(d)) { if (v === null) delete o[k]; else o[k] = v; } return o; };
      if (j.app_metadata) u.app_metadata = merge(u.app_metadata, j.app_metadata); if (j.user_metadata) u.user_metadata = merge(u.user_metadata, j.user_metadata); }
    if (req.method === 'DELETE') { users.delete(id); return send(res, 204, ''); }
    return send(res, 200, pub(u));
  }
  send(res, 404, { msg: 'no' });
}
const CALLS = {}; /* test hook: how many times each function ran */
async function fn(req, res, name) {
  CALLS[name] = (CALLS[name] || 0) + 1;
  const file = path.join(ROOT, 'netlify', 'functions', name + '.js'); if (!/^[a-z-]+$/.test(name) || !fs.existsSync(file)) return send(res, 404, 'no');
  delete require.cache[require.resolve(file)];
  const t = verify(String(req.headers.authorization || '').replace(/^Bearer /, ''));
  const r = await require(file).handler({ httpMethod: req.method, body: await body(req), headers: req.headers }, { clientContext: { user: t || undefined, identity: { url: `http://localhost:${PORT}/.netlify/identity`, token: ADMIN } } });
  res.writeHead(r.statusCode, r.headers || {}); res.end(r.body);
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json' };
function file(res, p) { let f = path.join(PUB, p); if (!f.startsWith(PUB)) return send(res, 404, 'no'); if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html'; /* Netlify pretty URLs */ if (!fs.existsSync(f)) return send(res, 404, 'Not found', 'text/plain'); res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'private, no-store' }); res.end(fs.readFileSync(f)); }
http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'); const p = decodeURIComponent(u.pathname);
    if (p.startsWith('/.netlify/identity')) return identity(req, res, p.slice('/.netlify/identity'.length));
    if (p.startsWith('/.netlify/functions/')) return fn(req, res, p.split('/')[3]);
    if (p === '/__admin/calls') return send(res, 200, CALLS); /* test hook */
    if (p.startsWith('/__admin/users')) return send(res, 200, [...users.values()]); /* test hook */
    if (p === '/__admin/hour') { const j = JSON.parse(await body(req)); if (j.hour == null) delete process.env.BETA_TEST_HOUR; else process.env.BETA_TEST_HOUR = String(j.hour); return send(res, 200, {}); } /* test hook: pretend it is this hour in Central time */
    if (p === '/__admin/set') { const j = JSON.parse(await body(req)); const x = [...users.values()].find(v => v.email === j.email); Object.assign(x.app_metadata, j.app_metadata); return send(res, 200, {}); } /* test hook */
    file(res, p);
  } catch (e) { console.error(e); send(res, 500, 'error'); }
}).listen(PORT, () => {
  /* the owner is invited first, like on the real site */
  for (const [n, em] of ([process.env.TTD_ADMINS, process.env.TTD_ADMIN_EMAILS].filter(Boolean).join(',') || 'owner@x.test').split(',').entries()) { const id = crypto.randomUUID(); const inv = 'admininvite' + n; users.set(id, { id, email: em.trim().toLowerCase(), invite: inv, app_metadata: { provider: 'email' }, user_metadata: {} }); mail(users.get(id).email, 'invite', inv); }
  console.log('mock netlify on', PORT);
});
module.exports = { users };
