#!/usr/bin/env node
// Send one LinkedIn DM. Usage: node dm.js <profile-url> <message-file> <attachment> [--send] [name=.. company=.. kind=.. job=..]
// Skips anyone already contacted and stops at the daily limit; add --over-limit only when the user agreed.
const fs = require('fs');
const lib = require('./lib');
const [url, msgFile, file, ...rest] = process.argv.slice(2), go = rest.includes('--send');
const extra = Object.fromEntries(rest.filter(x => x.includes('=')).map(x => x.split(/=(.*)/s).slice(0, 2)));
(async () => {
  const text = fs.readFileSync(msgFile, 'utf8').trim();
  const acc = lib.account('linkedin'), seen = lib.contacted(url);
  if (go && seen) throw new Error('contacted before: ' + seen + ' (use reply.js)');
  if (go && acc.left <= 0 && !rest.includes('--over-limit')) throw new Error('daily LinkedIn limit reached');
  const { page, close } = await lib.open(acc);
  try {
    await page.goto(url, { timeout: 20000, waitUntil: 'domcontentloaded' }); await page.waitForTimeout(4000);
    if (/login|authwall|checkpoint/.test(page.url())) throw new Error('login or security check');
    const href = await page.locator('main a[href*="/messaging/compose"]').first().getAttribute('href', { timeout: 8000 });
    await page.goto(new URL(href, 'https://www.linkedin.com').href, { timeout: 20000, waitUntil: 'domcontentloaded' }); await page.waitForTimeout(5000);
    const box = page.locator('.msg-form__contenteditable, [role=textbox][contenteditable=true]').last();
    await box.click({ timeout: 8000 });
    await page.keyboard.press('Control+A'); await page.keyboard.press('Delete');
    await page.keyboard.insertText(text);
    await page.locator('input[type=file]').last().setInputFiles(file); await page.waitForTimeout(6000);
    console.log('URL', page.url().split('?')[0]);
    console.log((await page.locator('main, [role=dialog]').first().innerText()).slice(-1500));
    if (!go) { await box.click(); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete'); return console.log('DRY RUN, not sent'); }
    const id = await lib.send({ ...extra, to: url, account: 'linkedin', body: text, file }, async () => {
      await page.locator('button.msg-form__send-button, button[type=submit]:has-text("Send")').last().click({ timeout: 8000 });
      await page.waitForTimeout(5000);
      if ((await box.innerText()).trim()) throw new Error('UNCERTAIN: text still in box');
    });
    console.log('SENT, recorded as message', id);
  } finally { await close(); }
})().catch(e => { console.error(e.message.split('\n')[0]); process.exit(1); });
