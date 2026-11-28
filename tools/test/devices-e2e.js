/* Devices: a tester who signs in on 2 phones/computers shows "⚠️ 2 devices" on the admin page. node tools/test/devices-e2e.js */
const { spawn } = require('child_process'); const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const PORT = +process.env.E2E_PORT || 8931, B = `http://localhost:${PORT}`, MAIL = '/tmp/ttd-mock-mail-dev.json';
const COA = 'coa@ttd.test', APP = 'https://claude.ai/artifact/TEST-APP-LINK';
const R = []; const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, c ? '' : i); };
const link = (to, kind) => JSON.parse(fs.readFileSync(MAIL)).filter(m => m.to === to && m.kind === kind).pop().link;
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'mock-netlify.js'), PORT], { env: { ...process.env, MOCK_MAIL: MAIL, TTD_ADMIN_EMAILS: COA, TTD_APP_URL: APP }, stdio: 'ignore' }); await sleep(900);
  const b = await chromium.launch(); const errs = [];
  try {
    const cp = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); cp.on('pageerror', e => errs.push(e.message));
    await cp.goto(link(COA, 'invite')); await cp.fill('#pw', 'coa-pass-123'); await cp.fill('#pw2', 'coa-pass-123'); await cp.click('#fPw button'); await cp.waitForSelector('#vAdmin:not([hidden])');
    await cp.fill('#n', 'Tina'); await cp.fill('#ie', 'tina@x.test'); await cp.click('#fInv button'); await cp.waitForFunction(() => /tina@x.test/.test(document.getElementById('tbl').textContent));
    ok('new tester: Devices shows —', /—/.test(await cp.textContent('td:nth-child(3)')));
    /* device 1: iPhone */
    const p1 = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); p1.on('pageerror', e => errs.push(e.message));
    await p1.goto(link('tina@x.test', 'invite')); await p1.fill('#pw', 'tina-pass-1'); await p1.fill('#pw2', 'tina-pass-1'); await p1.click('#fPw button');
    await p1.waitForSelector('#vAge:not([hidden])'); await p1.click('#bYes'); await p1.waitForSelector('#vGo:not([hidden])');
    await p1.context().route(APP, r => r.fulfill({ body: 'app' })); await p1.click('#go'); await sleep(600);
    await cp.reload(); await cp.waitForSelector('td[data-email="tina@x.test"]');
    let t = await cp.textContent('#tbl'); ok('one device: "1 device", no warning', /1 device/.test(t) && !/⚠️/.test(t), t);
    /* device 2: Windows computer, same tester signs in */
    const p2 = await (await b.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' })).newPage(); p2.on('pageerror', e => errs.push(e.message));
    await p2.goto(B + '/welcome/'); await p2.fill('#e', 'tina@x.test'); await p2.fill('#p', 'tina-pass-1'); await p2.click('#fIn button'); await p2.waitForSelector('#vGo:not([hidden])');
    /* device 3: Android phone */
    const p3 = await (await b.newContext({ ...devices['Pixel 7'] })).newPage(); p3.on('pageerror', e => errs.push(e.message));
    await p3.goto(B + '/welcome/'); await p3.fill('#e', 'tina@x.test'); await p3.fill('#p', 'tina-pass-1'); await p3.click('#fIn button'); await p3.waitForSelector('#vGo:not([hidden])');
    await cp.reload(); await cp.waitForSelector('td[data-email="tina@x.test"]'); await cp.click('td:nth-child(3) summary');
    t = await cp.textContent('#tbl');
    ok('three devices: "⚠️ 3 devices"', /⚠️ 3 devices/.test(t), t);
    ok('lists iPhone, Windows computer and Android phone', /iPhone · Safari/.test(t) && /Windows computer · Chrome/.test(t) && /Android phone · Chrome/.test(t), t);
    ok('counts the app open on the iPhone', /iPhone · Safari[^]*opened app 1×/.test(t), t);
    /* the same browser coming back is still one device */
    await p1.reload(); await p1.waitForSelector('#vGo:not([hidden])'); await cp.reload(); await cp.waitForSelector('td[data-email="tina@x.test"]');
    ok('same phone again does not add a device', /⚠️ 3 devices/.test(await cp.textContent('#tbl')));
    ok('admin page still fits 390px', await cp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await cp.screenshot({ path: '/home/claude/audit/ttd-admin-devices.png', fullPage: true });
    ok('no page errors', !errs.length, errs.join(' | '));
  } finally { await b.close(); srv.kill(); }
  const f = R.filter(x => !x).length; console.log(f ? f + ' FAILED' : 'ALL PASS (' + R.length + ')'); process.exit(f ? 1 : 0);
})();
