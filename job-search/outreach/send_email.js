#!/usr/bin/env node
// Send a batch of emails from one account. Usage: node send_email.js <batch folder> <account id or address> [max] [--dry]
// emails.json: [{to, subject, body, resume, name?, company?, kind?, job?, account?}]. Entries marked for another account are left for it.
// The portal decides the browser profile, skips anyone contacted before, and counts each email against the account that sent it.
// --dry writes the first email in the browser, checks it, and sends nothing. The limit in the portal's account, if set, is respected.
const fs = require('fs'), path = require('path');
const lib = require('../../linkedin-automation/lib');
const [folder, who, ...rest] = process.argv.slice(2), dry = rest.includes('--dry'), max = dry ? 1 : Number(rest.find(x => /^\d+$/.test(x)) || 99);
if (!folder || !who) { console.error('node send_email.js <batch folder> <account> [max] [--dry]'); process.exit(1); }
const dir = path.resolve(folder), acc = lib.account(who), me = acc.address, gmail = /gmail\.com$/i.test(me), batch = path.basename(dir);
if (acc.kind !== 'email') { console.error(acc.label + ' is not an email account'); process.exit(1); }
const list = JSON.parse(fs.readFileSync(path.join(dir, 'emails.json'))).filter(m => !m.account || [acc.id, me.toLowerCase()].includes(m.account.toLowerCase()));
const LOG = path.join(dir, `sent-${acc.id}.json`), log = fs.existsSync(LOG) ? JSON.parse(fs.readFileSync(LOG)) : {};
const save = () => dry || fs.writeFileSync(LOG, JSON.stringify(log, null, 1)), enc = encodeURIComponent;
let G;
async function signedIn(page) {
  if (!gmail) return;
  for (let i = 0; i < 4; i++) {
    await page.goto(`https://mail.google.com/mail/u/${i}/#inbox`, { timeout: 40000, waitUntil: 'domcontentloaded' }); await page.waitForTimeout(6000);
    if (!/mail\.google\.com\/mail/.test(page.url())) break;
    if ((await page.title()).toLowerCase().includes(me.toLowerCase())) return void (G = `https://mail.google.com/mail/u/${i}/`);
  }
  throw new Error('not signed in as ' + me);
}
async function bounces(page) {
  await page.goto(gmail ? G + '#search/' + enc('from:(mailer-daemon OR postmaster) newer_than:1d') : 'https://outlook.cloud.microsoft/mail/'); await page.waitForTimeout(7000);
  const rows = gmail ? await page.locator('tr.zA:visible').allInnerTexts() : (await page.locator('div[role=option]').allInnerTexts()).filter(t => /undeliverable|delivery (has )?fail|postmaster|mailer-daemon/i.test(t));
  const txt = rows.join('\n').toLowerCase();
  return list.filter(m => log[m.to] === 'sent' && txt.includes(m.to.toLowerCase())).map(m => m.to);
}
const shot = page => page.screenshot({ path: path.join(dir, `compose-${acc.id}.png`), timeout: 5000 }).catch(() => {});
async function writeGmail(page, m) {
  await page.goto(G + '#search/' + enc('in:sent to:' + m.to)); await page.waitForTimeout(5000);
  if (await page.locator('tr.zA:visible').count()) return null;
  await page.goto(G + '?view=cm&fs=1&tf=1&to=' + enc(m.to) + '&su=' + enc(m.subject) + '&body=' + enc(m.body));
  await page.locator('input[type=file][name=Filedata]').first().setInputFiles(m.resume);
  await page.locator('input[name=attach]').first().waitFor({ state: 'attached', timeout: 60000 }); await page.waitForTimeout(4000);
  if (await page.locator('input[name=subjectbox]').inputValue() !== m.subject) throw new Error('subject mismatch');
  if (!(await page.locator('div[aria-label="Message Body"]').innerText()).includes(m.body.slice(0, 60))) throw new Error('body mismatch');
  await shot(page);
  return async () => { await page.getByRole('button', { name: /^Send/ }).first().click(); await page.getByText('Message sent', { exact: false }).first().waitFor({ timeout: 30000 }); };
}
async function writeOutlook(page, m) {
  await page.goto('https://outlook.cloud.microsoft/mail/deeplink/compose?to=' + enc(m.to) + '&subject=' + enc(m.subject) + '&body=' + enc(m.body));
  const body = page.locator('div[aria-label^="Message body"]').first(); await body.waitFor({ timeout: 40000 }); await page.waitForTimeout(3000);
  await page.locator('input[type=file]:not([accept^="image"])').first().setInputFiles(m.resume);
  await page.getByText(path.basename(m.resume)).first().waitFor({ timeout: 40000 }); await page.waitForTimeout(5000);
  const txt = await page.locator('body').innerText(), subj = await page.locator('input[aria-label*="ubject"], input[placeholder*="ubject"]').first().inputValue();
  if (!txt.toLowerCase().includes(m.to.toLowerCase()) || subj !== m.subject || !(await body.innerText()).includes(m.body.slice(0, 60))) throw new Error('compose check failed');
  await shot(page);
  return async () => { await page.getByRole('button', { name: 'Send', exact: true }).first().click(); await body.waitFor({ state: 'detached', timeout: 30000 }); };
}
(async () => {
  console.log(`${acc.label}: ${acc.sent_today} sent today${acc.daily_limit === null ? '' : ', ' + acc.left + ' left'}; ${list.filter(m => !log[m.to]).length} waiting in ${batch}`);
  const { page, close } = await lib.open(acc); let n = 0;
  try {
    await signedIn(page);
    for (const m of list) {
      if (log[m.to]) continue;
      if (n >= max) break;
      if (!dry && lib.account(acc.id).left === 0) { console.log('daily limit for this account reached: stopped'); break; }
      const seen = lib.contacted(m.to);
      if (seen) { if (!dry) log[m.to] = 'already-contacted'; save(); console.log('skip', m.to, '|', seen); continue; }
      const click = await (gmail ? writeGmail : writeOutlook)(page, m);
      if (!click) { if (!dry) log[m.to] = 'already-in-sent'; save(); console.log('skip', m.to, '| already in this Sent folder but not in the portal: record it with portal.py sent'); continue; }
      if (dry) {   // remove the draft this left behind
        const gone = await page.getByRole('button', { name: /^Discard/ }).first().click({ timeout: 8000 }).then(() => true, () => false); await page.waitForTimeout(3000);
        if (gone) await page.getByRole('button', { name: /^(OK|Discard)$/ }).last().click({ timeout: 2500 }).catch(() => {});
        await page.waitForTimeout(2000); console.log('DRY OK', m.to, '| not sent', gone ? '| draft removed' : '| delete the draft yourself'); n++; continue;
      }
      log[m.to] = 'trying'; save();
      await lib.send({ to: m.to, account: acc.id, name: m.name, company: m.company, kind: m.kind || 'cold', batch, subject: m.subject, body: m.body, file: m.resume, job: m.job }, click);
      log[m.to] = 'sent'; save(); n++; console.log('sent', n, m.to, m.company || '');
      if (n % 5 === 0) { const b = await bounces(page); if (b.length) console.log('bounced', b.join(', ')); if (b.length >= 2) throw new Error('two bounces, stopping'); }
      await page.waitForTimeout(25000 + Math.random() * 25000);
    }
    if (n && !dry) { await page.waitForTimeout(20000); const b = await bounces(page); console.log('bounced at the end:', b.join(', ') || 'none'); }
  } finally { await close(); }
  console.log(`${acc.label}: ${lib.account(acc.id).sent_today} sent today`);
})().catch(e => { console.error('STOPPED', acc.id, '|', e.clicked ? 'check if the last one was sent |' : '', e.message.split('\n')[0]); process.exit(1); });
