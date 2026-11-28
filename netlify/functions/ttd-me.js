'use strict';
/* A signed-in tester's own status. Every call notes which device it came from (body.dev); op "open" also counts an app open.
   op "age": records the 18+ answer. Their day starts the first time they ask for
   their status after saying they are 18+. The app link (TTD_APP_URL) is only sent while their day is open. */
const L = require('../lib/ttd');
exports.handler = async (event, context) => {
  const c = await L.caller(event, context); if (c.err) return c.err;
  let { u, body } = c; const now = Date.now();
  if (L.isAdmin(u.email)) return L.json(200, { admin: true, link: process.env.TTD_APP_URL || '' });
  const am = u.app_metadata || {};
  try { await L.noteDevice(context, u, body.dev, body.op === 'open', now); } catch (_) { /* never block a tester over the device note */ }
  if (am.ttd_revoked) return L.json(200, { revoked: true });
  if (body.op === 'open') return L.json(200, { ok: true });
  if (body.op === 'age') {
    if (body.yes !== true) { await L.putUser(context, u.id, { app_metadata: { ttd_said_no: now } }); return L.json(200, { saidNo: true }); }
    await L.putUser(context, u.id, { app_metadata: { ttd_age_ok: now } }); u = await L.getUser(context, u.id);
  }
  let s = L.state(u, now);
  if (!s.ageOk) return L.json(200, { needAge: true, name: s.name });
  if (!s.start) { await L.putUser(context, u.id, { app_metadata: { ttd_start: now } }); s = L.state({ ...u, app_metadata: { ...(u.app_metadata || {}), ttd_start: now } }, now); }
  if (s.expired) return L.json(200, { expired: true, end: s.end, name: s.name });
  return L.json(200, { ok: true, name: s.name, start: s.start, end: s.end, link: process.env.TTD_APP_URL || '' });
};
