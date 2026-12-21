// Shared by every script that sends something. The portal's account list decides the browser profile, address and daily limit.
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const PORTAL = process.env.PORTAL_PY || path.join(__dirname, '../portal/portal.py');
function portal(...a) {
  try { return { code: 0, out: execFileSync('python3', [PORTAL, ...a], { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] }) }; }
  catch (e) { return { code: e.status ?? 1, out: ((e.stdout || '') + (e.stderr || '')).trim() || e.message }; }
}
const must = (...a) => { const r = portal(...a); if (r.code) throw new Error('portal: ' + r.out.slice(0, 200)); return r.out; };
const account = id => JSON.parse(must('account', id));
// contacted before, from any account? Returns the portal's line about it, or ''
function contacted(to) {
  const r = portal('check', to);
  if (r.code === 3) return r.out.split('\n').slice(0, 2).map(x => x.trim()).join(' | ');
  if (r.code) throw new Error('portal check failed: ' + r.out.slice(0, 200));
  return '';
}
// Opens the account's own browser. If the job browser already holds that profile, uses a new tab there and closes only that tab.
async function open(acc) {
  const main = path.basename(acc.profile) === 'playwright-profile';
  const live = main ? await chromium.connectOverCDP('http://127.0.0.1:9333', { timeout: 5000 }).catch(() => null) : null;
  if (live) { const page = await live.contexts()[0].newPage(); return { page, close: async () => { await page.close().catch(() => {}); await live.close(); } }; }
  const ctx = await chromium.launchPersistentContext(acc.profile, { channel: 'chrome', headless: false, timeout: 30000, viewport: { width: 1280, height: 850 }, ignoreDefaultArgs: ['--enable-automation'] });
  return { page: ctx.pages()[0] || await ctx.newPage(), close: () => ctx.close() };
}
// Record, click, confirm. If anything breaks after the record, the portal keeps it as "check if sent" and nobody is written to twice.
async function send(f, click) {
  const id = must('sending', ...Object.entries(f).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${v}`)).trim().split(' ').pop();
  try { await click(); must('confirm', id); } catch (e) { e.clicked = true; throw e; }
  return id;
}
module.exports = { portal, account, contacted, open, send };
