#!/usr/bin/env node
// Reply in an existing LinkedIn thread. Usage: node reply.js <profile-url> <message-file>
// Stops without sending if the last message in the thread is from the other person.
const fs = require('fs');
const lib = require('./lib');
const [url, file] = process.argv.slice(2);
(async () => {
  const text = fs.readFileSync(file, 'utf8').trim();
  const { page, close } = await lib.open(lib.account('linkedin'));
  try {
    await page.goto(url, { timeout: 25000, waitUntil: 'domcontentloaded' }); await page.waitForTimeout(3500);
    if (/login|authwall|checkpoint/.test(page.url())) throw new Error('login or security check');
    const name = (await page.title()).split('|')[0].replace(/^\(\d+\)\s*/, '').trim();
    const href = await page.locator('main a[href*="/messaging/compose"]').first().getAttribute('href', { timeout: 8000 });
    await page.goto(new URL(href, 'https://www.linkedin.com').href, { timeout: 25000, waitUntil: 'domcontentloaded' }); await page.waitForTimeout(5000);
    const first = name.split(' ')[0];
    if (!text.includes(first) || !(await page.locator('main').first().innerText()).includes(name)) throw new Error('recipient not confirmed: ' + name);
    const senders = await page.locator('main .msg-s-message-group__name').allInnerTexts();
    if (!senders.length || senders.at(-1).includes(first)) throw new Error('not sent, check thread: last sender ' + (senders.at(-1) || 'unknown'));
    const box = page.locator('.msg-form__contenteditable').last();
    await box.click({ timeout: 8000 }); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete');
    await page.keyboard.insertText(text);
    const id = await lib.send({ to: url, account: 'linkedin', name, kind: 'followup', body: text }, async () => {
      await page.locator('button.msg-form__send-button, button[type=submit]:has-text("Send")').last().click({ timeout: 8000 });
      await page.waitForTimeout(5000);
      if ((await box.innerText()).trim()) throw new Error('UNCERTAIN: text still in box');
    });
    console.log('SENT to', name, '| recorded as message', id);
  } finally { await close(); }
})().catch(e => { console.log(e.message.split('\n')[0]); process.exit(1); });
