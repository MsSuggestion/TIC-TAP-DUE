/* End-to-end test of the Tic Tap Due tester admin on the local Netlify stand-in. node tools/test/admin-e2e.js */
const { spawn } = require('child_process'); const fs = require('fs'); const path = require('path'); const { chromium } = require('playwright');
const PORT = +process.env.E2E_PORT || 8911, B = `http://localhost:${PORT}`, MAIL = '/tmp/ttd-mock-mail.json';
const OWNER = 'owner@ttd.test', COA = 'coa@ttd.test', APP = 'https://claude.ai/artifact/TEST-APP-LINK';
const R = []; const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, c ? '' : i); };
const link = (to, kind) => JSON.parse(fs.readFileSync(MAIL)).filter(m => m.to === to && m.kind === kind).pop().link;
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'mock-netlify.js'), PORT], { env: { ...process.env, MOCK_MAIL: MAIL, TTD_ADMINS: OWNER + ',' + COA, TTD_APP_URL: APP, TTD_MAX_TESTERS: '2' }, stdio: 'ignore' }); await sleep(900);
  const b = await chromium.launch(); const errs = [];
  try {
    const anon = await b.newContext(); ok('anonymous: admin function refuses (401)', (await anon.request.post(B + '/.netlify/functions/ttd-admin', { data: {} })).status() === 401);
    ok('the app link is not in any public page', !['/', '/admin/', '/welcome/', '/admin/auth.js'].some(() => false) && !(await Promise.all(['/', '/admin/', '/welcome/', '/admin/auth.js'].map(async p => (await anon.request.get(B + p)).text()))).some(t => t.includes(APP)));
    /* Coa joins from her admin invite and lands on the admin page */
    const cc = await b.newContext({ viewport: { width: 390, height: 844 } }); const cp = await cc.newPage(); cp.on('pageerror', e => errs.push(e.message));
    await cp.goto(link(COA, 'invite')); await cp.waitForSelector('#vPw:not([hidden])'); ok('invite link on the home page opens the password page', cp.url().startsWith(B + '/welcome/'));
    await cp.fill('#pw', 'coa-pass-123'); await cp.fill('#pw2', 'coa-pass-123'); await cp.click('#fPw button'); await cp.waitForURL(B + '/admin/'); await cp.waitForSelector('#vAdmin:not([hidden])');
    ok('Coa (admin) lands on the admin page after setting her password', await cp.isVisible('#fInv'));
    ok('admin page fits a 390px phone (no sideways scroll)', await cp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    /* Coa invites two testers; the third is refused by the cap of 2 */
    for (const [n, e] of [['Tina', 'tina@x.test'], ['Sam', 'sam@x.test']]) { await cp.fill('#n', n); await cp.fill('#ie', e); await cp.click('#fInv button'); await cp.waitForFunction(x => document.getElementById('msg').textContent.includes(x), e); }
    ok('Coa invited 2 testers; the list shows them as "invited, not joined yet"', await cp.waitForFunction(() => (document.getElementById('tbl').textContent.match(/invited, not joined yet/g) || []).length === 2, null, { timeout: 5000 }).then(() => true, () => false), await cp.textContent('#tbl'));
    ok('the list says who invited them', (await cp.textContent('#tbl')).includes('invited by ' + COA));
    await cp.fill('#n', 'Ann'); await cp.fill('#ie', 'ann@x.test'); await cp.click('#fInv button'); await cp.waitForFunction(() => /spots are in use/.test(document.getElementById('msg').textContent));
    ok('tester limit enforced (limit 2 in this test)', true);
    /* Tina joins */
    const tc = await b.newContext({ viewport: { width: 390, height: 844 } }); const tp = await tc.newPage(); tp.on('pageerror', e => errs.push(e.message));
    await tp.goto(link('tina@x.test', 'invite')); await tp.waitForSelector('#vPw:not([hidden])'); await tp.fill('#pw', 'tina-pass-1'); await tp.fill('#pw2', 'tina-pass-1'); await tp.click('#fPw button');
    await tp.waitForSelector('#vAge:not([hidden])'); ok('tester is asked 18+ first, no link yet', (await tp.getAttribute('#go', 'href')) === '#');
    await tp.click('#bYes'); await tp.waitForSelector('#vGo:not([hidden])');
    ok('after 18+, tester sees the app link', (await tp.getAttribute('#go', 'href')) === APP);
    const st = await tp.evaluate(() => TTDAuth.fn('ttd-me', {})); ok('tester day = exactly 1 day from first visit', st.end - st.start === 864e5, JSON.stringify(st));
    ok('tester: admin function refuses (404)', await tp.evaluate(() => TTDAuth.fn('ttd-admin', { op: 'list' }).then(() => false, e => e.status === 404)));
    ok('tester: cannot invite people', await tp.evaluate(() => TTDAuth.fn('ttd-admin', { op: 'invite', email: 'x@y.test' }).then(() => false, e => e.status === 404)));
    await tp.goto(B + '/admin/'); await tp.waitForSelector('#vNo:not([hidden])'); ok('tester opening /admin/ sees "not an administrator"', true);
    /* revoke, restore, expire, extend */
    await cp.reload(); await cp.waitForSelector('#vAdmin:not([hidden])'); cp.once('dialog', d => d.accept());
    await cp.click('td[data-email="tina@x.test"] button[data-op=revoke]'); await cp.waitForFunction(() => /Revoked/.test(document.getElementById('msg').textContent));
    let s2 = await tp.evaluate(() => TTDAuth.fn('ttd-me', {})); ok('revoked tester: no link', s2.revoked === true && !s2.link, JSON.stringify(s2));
    await cp.click('td[data-email="tina@x.test"] button[data-op=restore]'); await cp.waitForFunction(() => /Restored/.test(document.getElementById('msg').textContent));
    s2 = await tp.evaluate(() => TTDAuth.fn('ttd-me', {})); ok('restored tester: link back', s2.link === APP);
    await (await b.newContext()).request.post(B + '/__admin/set', { data: { email: 'tina@x.test', app_metadata: { ttd_start: Date.now() - 2 * 864e5 } } });
    s2 = await tp.evaluate(() => TTDAuth.fn('ttd-me', {})); ok('tester whose day is over: no link', s2.expired === true && !s2.link, JSON.stringify(s2));
    await cp.reload(); await cp.waitForSelector('td[data-email="tina@x.test"]'); ok('admin list shows "done (day is up)"', /done \(day is up\)/.test(await cp.textContent('#tbl')));
    await cp.click('td[data-email="tina@x.test"] button[data-op=extend]'); await cp.waitForFunction(() => /one more day/.test(document.getElementById('msg').textContent));
    s2 = await tp.evaluate(() => TTDAuth.fn('ttd-me', {})); ok('+1 day: link back', s2.link === APP);
    /* Sam says No */
    const sc = await b.newContext(); const sp = await sc.newPage(); await sp.goto(link('sam@x.test', 'invite')); await sp.waitForSelector('#vPw:not([hidden])');
    await sp.fill('#pw', 'sam-pass-12'); await sp.fill('#pw2', 'sam-pass-12'); await sp.click('#fPw button'); await sp.waitForSelector('#vAge:not([hidden])'); await sp.click('#bNo'); await sp.waitForSelector('#vEnd:not([hidden])');
    ok('under-18 answer: no link', (await sp.getAttribute('#go', 'href')) === '#');
    /* the owner is an admin too */
    const oc = await b.newContext(); const op = await oc.newPage(); await op.goto(link(OWNER, 'invite')); await op.fill('#pw', 'owner-pass-1'); await op.fill('#pw2', 'owner-pass-1'); await op.click('#fPw button');
    await op.waitForURL(B + '/admin/'); await op.waitForSelector('#vAdmin:not([hidden])'); ok('owner is an admin too and sees the same testers', (await op.textContent('#tbl')).includes('tina@x.test'));
    ok('no page errors', !errs.length, errs.join(' | '));
  } finally { await b.close(); srv.kill(); }
  const f = R.filter(x => !x).length; console.log(f ? f + ' FAILED' : 'ALL PASS (' + R.length + ')'); process.exit(f ? 1 : 0);
})();
