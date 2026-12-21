#!/usr/bin/env node
// Open an account's own browser so you can sign in once. Close the window when done.
// Usage: node login.js [linkedin|email]
const lib = require('./lib');
const id = process.argv[2] || 'linkedin';
(async () => {
  const { page } = await lib.open(lib.account(id));
  await page.goto(id === 'linkedin' ? 'https://www.linkedin.com/login' : 'https://mail.google.com/', { waitUntil: 'domcontentloaded' });
  console.log('Sign in in the browser window, then close it.');
  await page.context().waitForEvent('close', { timeout: 0 });
})().catch(e => { console.error(e.message.split('\n')[0]); process.exit(1); });
