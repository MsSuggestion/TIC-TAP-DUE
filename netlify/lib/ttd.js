'use strict';
/* Tic Tap Due tester system (Nov 28). Same idea as the NumberState beta, kept completely separate.
   Settings live ONLY in Netlify environment variables for the tictapdue site, never in this public repo:
     TTD_ADMINS (or TTD_ADMIN_EMAILS) comma list of admin emails (the owner and Coa). Only these can open the admin page tools.
     TTD_APP_URL       the Tic Tap Due app link handed to testers (kept out of the public pages).
     TTD_DAYS          days each tester gets, counted from their first visit after joining (default 1)
     TTD_MAX_TESTERS   testers allowed at a time (default 60). Revoked testers and finished testers don't count.
   Netlify checks each sign-in token and gives it to us as context.clientContext.user; changing accounts uses the
   short-lived admin token Netlify puts in context.clientContext.identity. */
const ADMINS = () => [process.env.TTD_ADMINS, process.env.TTD_ADMIN_EMAILS].map(v => String(v || '')).join(',').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const DAYS = () => +(process.env.TTD_DAYS || 1);
const MAX = () => +(process.env.TTD_MAX_TESTERS || 60);
const isAdmin = e => ADMINS().includes(String(e || '').trim().toLowerCase());
const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) });

async function idFetch(context, path, opt = {}) {
  const id = context.clientContext && context.clientContext.identity;
  if (!id || !id.url || !id.token) throw new Error('identity not available');
  const base = process.env.URL ? process.env.URL.replace(/\/$/, '') + '/.netlify/identity' : id.url;
  const r = await fetch(base + path, { ...opt, headers: { Authorization: 'Bearer ' + id.token, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
  if (!r.ok) { const e = new Error('identity ' + r.status); e.status = r.status; throw e; }
  return r.status === 204 ? null : r.json();
}
const getUser = (c, id) => idFetch(c, '/admin/users/' + encodeURIComponent(id));
const putUser = (c, id, attrs) => idFetch(c, '/admin/users/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(attrs) });
async function listUsers(c) { const out = []; for (let page = 1; page < 20; page++) { const r = await idFetch(c, `/admin/users?page=${page}&per_page=100`); const L = (r && r.users) || []; out.push(...L); if (L.length < 100) break; } return out; }

/* who is calling, re-read fresh from Identity */
async function caller(event, context) {
  if (event.httpMethod !== 'POST') return { err: json(405, { error: 'POST only' }) };
  const t = context.clientContext && context.clientContext.user;
  if (!t || !t.sub) return { err: json(401, { error: 'signed out' }) };
  let u; try { u = await getUser(context, t.sub); } catch (e) { return { err: json(e.status === 404 ? 401 : 500, { error: 'cannot read account' }) }; }
  let body = {}; try { body = JSON.parse(event.body || '{}'); } catch { return { err: json(400, { error: 'bad json' }) }; }
  return { u, body };
}
/* devices a tester signed in from (welcome page). Each browser keeps its own random id; k = a short label like "iPhone · Safari". */
const devList = am => Object.entries(am.ttd_dev || {}).map(([id, d]) => ({ id, k: String(d.k || 'device').slice(0, 40), first: +d.f || 0, last: +d.l || 0, opens: +d.n || 0 })).sort((a, b) => b.last - a.last);
async function noteDevice(context, u, dev, open, now = Date.now()) {
  if (!dev || !/^[a-z0-9]{10,32}$/.test(String(dev.id || ''))) return;
  const all = { ...((u.app_metadata || {}).ttd_dev || {}) }, id = dev.id, old = all[id];
  if (old && !open && now - (+old.l || 0) < 10 * 60e3) return; /* seen in the last 10 min: nothing to write */
  all[id] = { k: String(dev.k || 'device').replace(/[^\w ·.()-]/g, '').slice(0, 40), f: old ? +old.f : now, l: now, n: (old ? +old.n || 0 : 0) + (open ? 1 : 0) };
  const keep = Object.entries(all).sort((a, b) => (+b[1].l) - (+a[1].l)).slice(0, 12);
  await putUser(context, u.id, { app_metadata: { ttd_dev: Object.fromEntries(keep) } });
}
/* a tester's status (admins are never testers) */
function state(u, now = Date.now()) {
  const am = u.app_metadata || {}, um = u.user_metadata || {};
  const start = +am.ttd_start || 0, end = start ? start + DAYS() * 864e5 : 0;
  return { email: u.email, name: String(um.full_name || '').slice(0, 40), admin: isAdmin(u.email), joined: !!u.confirmed_at, ageOk: !!am.ttd_age_ok,
    start, end, expired: !!start && now > end, revoked: !!am.ttd_revoked, invitedBy: am.ttd_invited_by || '', lastSignIn: u.last_sign_in_at || null, devices: devList(am) };
}
module.exports = { devList, noteDevice, ADMINS, DAYS, MAX, isAdmin, json, idFetch, getUser, putUser, listUsers, caller, state };
