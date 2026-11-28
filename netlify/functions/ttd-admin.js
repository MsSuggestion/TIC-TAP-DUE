'use strict';
/* Admins only (TTD_ADMINS: the owner and Coa): list Tic Tap Due testers, invite (up to TTD_MAX_TESTERS at a time),
   revoke, restore, give one more day. Anyone else gets 404. */
const L = require('../lib/ttd');
const validEmail = e => e.length <= 254 && /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(e);
exports.handler = async (event, context) => {
  const c = await L.caller(event, context); if (c.err) return c.err;
  const { u: me, body } = c;
  if (!L.isAdmin(me.email)) return L.json(404, { error: 'not found' });
  const users = await L.listUsers(context);
  const testers = users.filter(x => !L.isAdmin(x.email));
  const find = email => testers.find(x => String(x.email).toLowerCase() === String(email || '').trim().toLowerCase());
  const now = Date.now();
  if (body.op === 'invite') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!validEmail(email)) return L.json(400, { error: 'That email address does not look right.' });
    if (users.some(x => String(x.email).toLowerCase() === email)) return L.json(409, { error: 'That email already has an account or an invitation.' });
    const active = testers.filter(x => { const s = L.state(x, now); return !s.revoked && !s.expired; }).length;
    if (active >= L.MAX()) return L.json(409, { error: `All ${L.MAX()} tester spots are in use. Revoke a tester or wait for someone's day to end.` });
    const inv = await L.idFetch(context, '/invite', { method: 'POST', body: JSON.stringify({ email, data: { full_name: String(body.name || '').slice(0, 40) } }) });
    try { if (inv && inv.id) await L.putUser(context, inv.id, { app_metadata: { ttd_invited_by: me.email } }); } catch (_) {}
    return L.json(200, { ok: true, msg: `Invitation sent to ${email}.` });
  }
  if (['revoke', 'restore', 'extend', 'restart'].includes(body.op)) {
    const t = find(body.email); if (!t) return L.json(404, { error: 'No such tester.' });
    const am = t.app_metadata || {}, change = {};
    if (body.op === 'revoke') change.ttd_revoked = now;
    if (body.op === 'restore') change.ttd_revoked = null; /* Identity merges app_metadata; null removes the key */
    if (body.op === 'restart') { if (am.ttd_revoked) return L.json(409, { error: 'That tester is revoked. Restore them first. Nothing changed.' }); change.ttd_start = null; }
    if (body.op === 'extend') {
      if (!am.ttd_start) return L.json(409, { error: 'Their day has not started yet (it starts the first time they open their welcome page). Nothing changed.' });
      const end = +am.ttd_start + L.DAYS() * 864e5; change.ttd_start = (end < now ? now - L.DAYS() * 864e5 : +am.ttd_start) + 864e5; }
    await L.putUser(context, t.id, { app_metadata: change });
    const msg = { revoke: `Revoked ${t.email}. Their welcome page no longer shows the app link.`, restore: `Restored ${t.email}.`, restart: `${t.email}: their day starts again the next time they open their welcome page.`, extend: `${t.email} has one more day.` }[body.op];
    return L.json(200, { ok: true, msg });
  }
  const rows = testers.map(x => L.state(x, now)).sort((a, b) => a.email.localeCompare(b.email));
  return L.json(200, { me: me.email, testers: rows, max: L.MAX(), days: L.DAYS(), active: rows.filter(r => !r.revoked && !r.expired).length });
};
