#!/usr/bin/env node
// Collect profile LINKS only (no profile visits) of 1st-degree connections who are
// founders, co-founders, CEOs or HR. Resumable: run again until it says complete.
// Usage: node collect.js
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { roles, writeExcel } = require('./excel');
const { pause } = require('./human');

const lib = require('./lib');
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const STATE = path.join(DATA, 'role-links.json');
const XLSX = path.join(DATA, 'role-links.xlsx');
const MAX_PAGES = Number(process.env.MAX_PAGES || 40); // search pages per run
const SEARCHES = ['founder', 'co-founder', 'cofounder', 'CEO', 'HR', 'human resources', 'recruiter', 'talent acquisition'];

(async () => {
  fs.mkdirSync(DATA, { recursive: true });
  const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { searches: {}, people: [] };
  const save = () => fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
  const ctx = await chromium.launchPersistentContext(lib.account('linkedin').profile, { channel: 'chrome', headless: false });
  let pages = 0;
  try {
    const page = ctx.pages()[0] || await ctx.newPage();
    for (const term of SEARCHES) {
      const s = state.searches[term] ||= { next: 1, done: false };
      while (!s.done && pages < MAX_PAGES) {
        pages++;
        await page.goto(`https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(term)}&network=%5B%22F%22%5D&page=${s.next}`);
        await pause(page, 6);
        if (/login|authwall|checkpoint/.test(page.url())) throw new Error('LinkedIn asked for login or a security check. Stopped.');
        const found = await page.$$eval('main a[href*="/in/"]', links => links
          .filter(a => a.innerText.includes('• 1st'))
          .map(a => {
            const lines = a.innerText.split('\n').map(x => x.trim()).filter(Boolean);
            const i = lines.findIndex(x => x.includes('• 1st'));
            return { url: a.href.split('?')[0], name: lines[0].split('•')[0].trim(), headline: lines[i + 1] || '' };
          }));
        if (!found.length) {
          const body = await page.locator('body').innerText();
          if (/no results found/i.test(body)) { s.done = true; save(); break; }
          throw new Error(`No people read on "${term}" page ${s.next} (slow page or LinkedIn search limit). Stopped.`);
        }
        for (const p of found) if (!state.people.some(q => q.url === p.url)) state.people.push(p);
        console.log(`${term} page ${s.next}: ${state.people.length} unique links`);
        s.next++;
        save();
      }
    }
  } finally {
    save();
    await ctx.close();
    await writeExcel(state.people, XLSX);
    const left = SEARCHES.filter(t => !state.searches[t]?.done);
    console.log(`\n${state.people.length} links, ${state.people.filter(p => roles(p.headline).length).length} matched by headline. ${XLSX}`);
    console.log(left.length ? `Not complete, run again for: ${left.join(', ')}` : 'Complete.');
  }
})().catch(e => { console.error(e.message); process.exit(1); });
