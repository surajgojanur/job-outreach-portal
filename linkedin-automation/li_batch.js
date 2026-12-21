#!/usr/bin/env node
// Send queued LinkedIn DMs. Usage: node li_batch.js <folder with queue.json> <max sends> [--dry]
// Skips anyone already contacted from any account (portal), with an existing conversation, or in sent.json.
// queue.json: [{name, slug, url, msg, resume, company?, job?, kind?}]; job=<portal job id> marks it as a referral request.
// Stops at the portal's daily LinkedIn limit; add --over-limit only when the user agreed. Records each send in the portal.
const fs = require('fs'), path = require('path');
const lib = require('./lib');
const J = path.join(__dirname, '../job-search');
const [dir, max, ...flags] = process.argv.slice(2), dry = flags.includes('--dry');
const ACC = lib.account('linkedin'), room = () => lib.account('linkedin').left;
const queue = JSON.parse(fs.readFileSync(path.join(dir, 'queue.json')));
const logFile = path.join(dir, 'sent.json');
const log = fs.existsSync(logFile) ? JSON.parse(fs.readFileSync(logFile)) : {};
(async () => {
  const { page, close } = await lib.open(ACC); let n = 0;
  try {
    for (const q of queue) {
      if (n >= Number(max)) break;
      if (log[q.slug]) continue;
      if (!dry && !flags.includes('--over-limit') && room() <= 0) { console.log('Daily LinkedIn limit reached: stopped'); break; }
      const seen = lib.contacted(q.url);
      if (seen) { console.log('SKIPPED', q.name, '| contacted before:', seen); continue; }
      try {
        await page.goto(q.url, { timeout: 30000, waitUntil: 'domcontentloaded' }); await page.waitForTimeout(4000 + Math.random() * 3000);
        if (/login|authwall|checkpoint/.test(page.url())) throw new Error('STOP');
        const top = await page.locator('main section').first().innerText({ timeout: 8000 });   // 1st-degree connections only
        if (!/[·•]\s*1st\b/.test(top)) throw new Error('not a 1st-degree connection');
        const href = await page.locator('main a[href*="/messaging/compose"]').first().getAttribute('href', { timeout: 8000 });
        await page.goto(new URL(href, 'https://www.linkedin.com').href, { timeout: 30000, waitUntil: 'domcontentloaded' }); await page.waitForTimeout(6000);
        const area = () => page.locator('main').first().innerText({ timeout: 8000 });
        const first = q.name.split(' ')[0];
        if (!(await area()).includes(first)) throw new Error('recipient not confirmed');
        const earlier = await page.locator('main .msg-s-message-list__event').count();
        if (earlier) throw new Error('existing conversation');
        const box = page.locator('.msg-form__contenteditable').last();
        await box.click({ timeout: 8000 }); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete');
        await page.keyboard.insertText(q.msg);
        await page.locator('.msg-form input[type=file]').last().setInputFiles(path.join(J, q.resume)); await page.waitForTimeout(6000);
        if (!(await area()).includes('Attached')) throw new Error('attachment not confirmed');
        if (dry) {
          await page.screenshot({ path: path.join(dir, `dry-${q.slug}.png`) });
          console.log('DRY OK', q.name); n++;
          await box.click(); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete');
          continue;
        }
        await lib.send({ to: q.url, account: ACC.id, name: q.name, company: q.company, role: q.role, batch: path.basename(path.resolve(dir)), body: q.msg, file: q.resume, kind: q.kind || (q.job ? 'referral' : ''), job: q.job }, async () => {
          await page.locator('button.msg-form__send-button, button[type=submit]:has-text("Send")').last().click({ timeout: 8000 });
          await page.waitForTimeout(5000);
          if ((await box.innerText()).trim()) throw new Error('text still in box after Send');
        });
        log[q.slug] = 'sent'; n++; console.log('SENT', n, q.name);
        fs.writeFileSync(logFile, JSON.stringify(log, null, 1));
        await page.waitForTimeout(15000 + Math.random() * 20000);
      } catch (e) {
        if (e.message === 'STOP') { console.log('LinkedIn security check: stopped'); break; }
        console.log(e.clicked ? 'UNCERTAIN' : 'NOT SENT', q.name, '|', e.message.split('\n')[0]);
        if (e.clicked) { log[q.slug] = 'uncertain'; fs.writeFileSync(logFile, JSON.stringify(log, null, 1)); }
      }
    }
  } finally { console.log('total', n); await close(); }
})().catch(e => { console.error(e.message.split('\n')[0]); process.exit(1); });
