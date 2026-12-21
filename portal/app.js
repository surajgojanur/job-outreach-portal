'use strict';
let D, tab = 'today', af = {}, view = {}, sort = {}, openGroups = new Set(), moreFilters = {}, limit = 60, dirty = false, P = {}, I = {}, M = {};
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const link = (u, t, cls = '') => /^https?:\/\//i.test(u || '') ? `<a class="${cls}" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t || 'Open')}</a>` : '';
const file = (p, t) => p ? `<a href="/file?p=${encodeURIComponent(p)}" target="_blank">${esc(t || p)}</a>` : '';
const day = d => d ? new Date(d.slice(0, 10) + 'T00:00').toLocaleDateString('en-GB', {day: 'numeric', month: 'short', ...(d.slice(0, 4) === D.today.slice(0, 4) ? {} : {year: 'numeric'})}) : '';
const near = d => !d ? '' : d === D.today ? 'Today' : d === shift(D.today, -1) ? 'Yesterday' : d === shift(D.today, 1) ? 'Tomorrow' : day(d);
const NAMES = {'to-contact': 'to contact', 'needs-user': 'needs you', referral_promised: 'referral promised', 'referral-pending': 'waiting for referral', 'not-on-company-board': 'not on company site', uncertain: 'check if sent', earlier: 'older chat', found: 'not applied yet', lead: 'idea', unverified: 'check on site', 'to-ask': 'to ask', dropped: 'not interested', followup: 'follow-up'};
const TONE = {ready: 'warn', contacted: 'warn', contributing: 'good', applied: 'good', interview: 'good', offer: 'good', referred: 'good', replied: 'good', promised: 'good', active: 'good', done: 'good', 'needs-user': 'warn', referral_promised: 'warn', 'referral-pending': 'warn', unverified: 'warn', uncertain: 'warn', draft: 'warn', 'to-ask': 'warn', 'needs you': 'warn', failed: 'bad', rejected: 'bad', bounced: 'bad', declined: 'bad'};
const tag = s => s ? `<span class="tag ${TONE[s] || ''}">${esc(NAMES[s] || s)}</span>` : '';
const ICON = {runs: 'M4 5h16v14H4zM7 9l3 3-3 3M12 15h5', targets: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', today: 'M4 12l5 5L20 6', jobs: 'M4 8h16v11H4zM9 8V5h6v3', outreach: 'M4 6h16v12H4zM4 7l8 6 8-6', people: 'M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5 20c.6-4 3.400-6 7-6s6.400 2 7 6', daily: 'M5 20v-7M12 20V5M19 20v-11', companies: 'M5 20V5h9v15M14 10h5v10M8 9h3M8 13h3M3 20h18', accounts: 'M12 4l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V7z', playbooks: 'M5 5h6a2 2 0 0 1 1 2v12a2 2 0 0 0-1-1H5zM19 5h-6a2 2 0 0 0-1 2v12a2 2 0 0 1 1-1h6z', activity: 'M12 7v5l3 2M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', files: 'M6 4h8l4 4v12H6zM14 4v4h4'};
const TABS = {today: 'Today', jobs: 'Applications', outreach: 'Messages', people: 'People', daily: 'Sent by day', targets: 'Targets', runs: 'To run', companies: 'Companies', accounts: 'Accounts', playbooks: 'How we work', activity: 'History', files: 'Files'};
const MORE = 'companies';        // the first of the less used sections
const REACHED = m => !['draft', 'skipped'].includes(m.status);
const SENT = m => REACHED(m) && m.sent_on && !(m.status === 'earlier' && m.channel === 'linkedin');   // counts on a day; portal.py has the same rule
const ANSWERED = ['replied', 'promised', 'referred', 'declined'];
const lin = p => { const i = (I[p] || []).find(i => i.kind === 'linkedin'); return i ? 'https://www.linkedin.com/in/' + encodeURIComponent(i.value) + '/' : ''; };
const mail = p => (I[p] || []).find(i => i.kind === 'email');
const who = p => P[p]?.name || mail(p)?.value || P[p]?.company || 'Unnamed';
const acc = id => D.accounts.find(a => a.id === id)?.label || id || 'not recorded';
const is = (...s) => x => s.includes(x.status);
const NEED = j => is('needs-user', 'unverified', 'failed')(j) && !D.twins[j.id];
const APPLIED = ['applied', 'interview', 'offer', 'rejected'];
const ckey = n => (n || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/\b(pvt|private|ltd|limited|inc|llp|llc|technologies|technology|india|solutions|labs)\b/g, ' ').replace(/[^a-z0-9]/g, '') || (n || '').toLowerCase().replace(/[^a-z0-9]/g, '');

async function api(path, body) {
  let r; try { r = await fetch('/api/' + path, body ? {method: 'POST', headers: {'X-Portal': '1', 'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {}); } catch { throw Error('The portal is not running. Start it, then reload this page.'); }
  const j = await r.json(); if (!r.ok) throw Error(j.error || 'Something went wrong'); return j;
}
function toast(t, undo) { const e = $('#toast'); e.innerHTML = `<span>${esc(t)}</span>${undo ? `<button data-undo="${undo}">Undo</button>` : ''}`; if (e.matches(':popover-open')) e.hidePopover(); e.showPopover(); clearTimeout(toast.t); toast.t = setTimeout(() => e.matches(':popover-open') && e.hidePopover(), undo ? 8000 : 4000); }
async function load() {
  D = await api('all'); P = {}; I = {}; M = {};
  D.people.forEach(p => P[p.id] = p); D.identities.forEach(i => (I[i.person] ??= []).push(i));
  D.messages.sort((a, b) => (a.sent_on || '').localeCompare(b.sent_on || '') || a.id - b.id).forEach(m => (M[m.person] ??= []).push(m)); draw();
}
async function act(name, body, ok, canUndo) {
  try { await api(name, body); await load(); const a = D.activity[0]; if (ok) toast(ok, canUndo && a?.can_undo && a.who === 'me' ? a.id : 0); return true; } catch (e) { toast(e.message); return false; }
}
const set = (table, id, f, ok) => act('save', {table, id, fields: f}, ok, true);

// ---------- filters: kept in the address bar, so a filtered view can be bookmarked ----------
const shift = (d, n) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); };
const PERIODS = {today: ['Today', t => [t, t]], yesterday: ['Yesterday', t => [shift(t, -1), shift(t, -1)]], week: ['Last 7 days', t => [shift(t, -6), t]], days30: ['Last 30 days', t => [shift(t, -29), t]], month: ['This month', t => [t.slice(0, 8) + '01', t]]};
const range = f => PERIODS[f.period] ? PERIODS[f.period][1](D.today) : [f.from || '', f.to || '9'];
const inRange = (d, f) => { const [a, b] = range(f); return (!a && b === '9') || !!d && d >= a && d <= b; };
const last = p => (M[p] || []).filter(REACHED).at(-1);
const SPLIT = t => (t || '').split(',').map(x => x.trim()).filter(Boolean);
const NONE = '(none)', one = v => [v || NONE], cap = s => s === 'linkedin' ? 'LinkedIn' : s.charAt(0).toUpperCase() + s.slice(1);
const FILTERS = {   // field: [label, values a row has, name of a value]; date = the day a row is filtered on
  outreach: {date: m => m.sent_on, f: {account: ['Account', m => one(m.account), acc], kind: ['Kind', m => one(m.kind), cap], status: ['State', m => one(m.status)], batch: ['Batch', m => one(m.batch)], tag: ['Person tag', m => SPLIT(P[m.person]?.tags)]}},
  jobs: {date: j => j.applied_on, f: {status: ['Status', j => one(j.status)], account: ['Email or account used', j => one(j.account), acc], source: ['Applied on site', j => one(j.source), cap], referral: ['Referral', j => one(j.referral)]}},
  people: {date: p => last(p.id)?.sent_on, f: {account: ['Contacted from', p => [...new Set((M[p.id] || []).filter(REACHED).map(m => m.account || NONE))], acc], status: ['Last message', p => [last(p.id)?.status || 'not contacted']], reach: ['Reachable by', p => [...new Set([...(I[p.id] || []).map(i => i.kind), ...(p.phone ? ['phone'] : [])])], cap], tag: ['Tag', p => SPLIT(p.tags)]}},
  daily: {date: x => x.day, f: {account: ['Account', x => one(x.account), acc], kind: ['Kind', x => one(x.kind), cap]}},
};
function narrow(t, rows, tests, main = 2) {   // each list shows only choices that exist under the other filters, with counts
  const S = FILTERS[t], f = af[t] ??= {}, ok = (r, skip) => inRange(S.date(r), f) && Object.entries(S.f).every(([k, [, get]]) => k === skip || !f[k] || get(r).includes(f[k])), keys = Object.keys(S.f);
  const nice = (k, v) => v === NONE ? 'Not recorded' : S.f[k][2] ? S.f[k][2](v) : cap(NAMES[v] || v);
  const sel = k => { const [name, get] = S.f[k], n = {}; rows.filter(r => ok(r, k)).forEach(r => get(r).forEach(v => n[v] = (n[v] || 0) + 1)); if (f[k] && !n[f[k]]) n[f[k]] = 0;
    return `<label>${name}<select data-f="${k}"><option value="">All</option>${Object.entries(n).sort((a, b) => b[1] - a[1]).map(([v, c]) => `<option value="${esc(v)}" ${f[k] === v ? 'selected' : ''}>${esc(nice(k, v))} (${c})</option>`).join('')}</select></label>`; };
  const open = moreFilters[t], hidden = keys.slice(main).filter(k => f[k]).length + (f.from || f.to ? 1 : 0);
  const on = [...(PERIODS[f.period] ? [['period', PERIODS[f.period][0]]] : []), ...(f.from || f.to ? [['dates', f.from === f.to ? day(f.from) : `${day(f.from) || 'Start'} to ${day(f.to) || 'now'}`]] : []), ...keys.filter(k => f[k]).map(k => [k, `${S.f[k][0]}: ${nice(k, f[k])}`])];
  let left = rows.filter(r => ok(r)), chips = '';
  if (tests) { const o = {all: ['All', left.length]}; for (const [k, [n, g]] of Object.entries(tests)) { const c = left.filter(g).length; if (c || view[t] === k) o[k] = [n, c]; }
    chips = `<div class="seg wrap" role="group" aria-label="Show">${Object.entries(o).map(([k, [n, c]]) => `<button data-view="${k}" aria-pressed="${(view[t] || 'all') === k}">${esc(n)} <i>${c}</i></button>`).join('')}</div>`; if (tests[view[t]]) left = left.filter(tests[view[t]][1]); }
  return [`${chips}<div class="filters" role="group" aria-label="Filters"><div class="seg" role="group" aria-label="When"><button data-period="" aria-pressed="${!f.period && !f.from && !f.to}">Any time</button>${Object.entries(PERIODS).map(([k, [n]]) => `<button data-period="${k}" aria-pressed="${f.period === k}">${n}</button>`).join('')}</div>
    ${keys.slice(0, main).map(sel).join('')}<button data-morefilters aria-expanded="${!!open}">${open ? 'Fewer filters' : 'More filters'}${!open && hidden ? ` (${hidden} on)` : ''}</button>
    ${open ? `<div class="break"></div><label>From<input type="date" data-f="from" value="${esc(f.from)}"></label><label>To<input type="date" data-f="to" value="${esc(f.to)}"></label>${keys.slice(main).map(sel).join('')}` : ''}</div>
    ${on.length ? `<div class="on">${on.map(([k, n]) => `<button class="chip" data-off="${k}" aria-label="Remove filter ${esc(n)}">${esc(n)} <span aria-hidden="true">×</span></button>`).join('')}<button class="plain" data-clear>Clear all</button></div>` : ''}`, left];
}
const goto = (t, f, text, cls = 'num', v = '') => `<button class="${cls}" data-goto="${t}" data-with="${esc(JSON.stringify(f))}" data-v="${v}">${text}</button>`;
const perAccount = ms => Object.entries(ms.filter(SENT).reduce((n, m) => (n[m.account || NONE] = (n[m.account || NONE] || 0) + 1, n), {})).sort((a, b) => b[1] - a[1]).map(([a, n]) => `${esc(a === NONE ? 'Account not recorded' : acc(a))} ${n}`).join(', ');
const hit = (...v) => { const q = $('#q').value.trim().toLowerCase(); return !q || q.split(/\s+/).every(w => v.join(' ').toLowerCase().includes(w)); };
const find = {   // what the search box looks through, per section
  jobs: j => hit(j.company, j.role, j.area, j.source, j.status, NAMES[j.status], j.referral, acc(j.account), j.next_step, j.notes),
  outreach: m => hit(who(m.person), P[m.person]?.company, P[m.person]?.tags, m.kind, m.status, acc(m.account), D.accounts.find(a => a.id === m.account)?.address, m.batch, m.subject, m.notes, m.body),
  people: p => hit(p.name, p.company, p.role, p.notes, p.tags, p.phone, ...(I[p.id] || []).map(i => i.value)),
  companies: c => hit(c.name, c.area, c.about, c.founders, c.notes, c.phone, c.hiring, c.next_step),
  targets: c => hit(c.name, c.area, c.about, c.founders, c.notes, c.hiring, c.laptop, c.next_step, c.track),
};
const elsewhere = () => { if (!$('#q').value.trim()) return ''; const l = [['jobs', D.jobs], ['outreach', D.messages], ['people', D.people], ['companies', D.companies]].filter(([t]) => t !== tab).map(([t, r]) => [t, r.filter(find[t]).length]).filter(([, n]) => n);
  return l.length ? `<p class="also">Also found in ${l.map(([t, n]) => `<button class="num" data-also="${t}">${TABS[t]} (${n})</button>`).join(' ')}</p>` : ''; };

// ---------- lists ----------
// cols: {h: heading, c: cell, s: value to sort by, w: wide, n: short and unbroken}
function grid(t, cols, rows, {key, empty = 'Nothing here yet.', none = 'Nothing matches. Remove a filter or change the search.', top = ''} = {}) {
  const s = sort[t]; if (s) { const g = cols[s.i].s; rows = [...rows].sort((a, b) => { const x = g(a) ?? '', y = g(b) ?? ''; if (x === '' || y === '') return (x === '') - (y === ''); return s.dir * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))); }); }
  const filtered = $('#q').value.trim() || Object.values(af[t] || {}).some(Boolean) || (view[t] || 'all') !== 'all';
  if (!rows.length) return `<div class="box empty">${filtered ? none : empty}${filtered ? '<p><button data-clear>Show everything</button></p>' : ''}</div>`;
  return `<div class="box"><table><thead><tr>${cols.map((c, i) => `<th scope="col" ${s?.i === i ? `aria-sort="${s.dir > 0 ? 'ascending' : 'descending'}"` : ''}>${c.s ? `<button data-sort="${t}:${i}">${c.h}<span aria-hidden="true">${s?.i === i ? (s.dir > 0 ? ' ↑' : ' ↓') : ''}</span></button>` : c.h}</th>`).join('')}</tr></thead><tbody>${top}${rows.slice(0, limit).map(r => `<tr ${key ? `data-open="${esc(key(r))}"` : ''}>${cols.map(c => `<td class="${c.w ? 'wide' : ''} ${c.n ? 'd' : ''}" data-l="${c.h}">${c.c(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${rows.length > limit ? `<p class="row more"><button data-more>Show 200 more</button><span class="dim">Showing ${limit} of ${rows.length}</span></p>` : ''}`;
}
const title = (key, main, sub) => `<button class="title" data-open="${esc(key)}">${esc(main)}</button>${sub ? `<div class="dim">${sub}</div>` : ''}`;
const head = (t, sub, extra = '') => `<div class="head"><div><h1>${t}</h1><p class="dim">${sub}</p></div>${extra}</div>`;
const meter = (name, u, l, go) => { const st = !l ? '' : u > l ? 'Over the limit' : u === l ? 'Limit reached' : `${l - u} left`;
  return `<button class="meter" data-goto="${go[0]}" data-with="${esc(JSON.stringify(go[1]))}"><span class="name">${esc(name)}</span><span class="val"><b>${u}</b>${l ? ` of ${l}` : ' sent'}</span><span class="track" aria-hidden="true"><i class="${l && u >= l ? 'full' : ''}" style="width:${l ? Math.min(100, u / l * 100) : 0}%"></i></span><span class="dim ${l && u > l ? 'over' : ''}">${st || 'No limit set'}</span></button>`; };

// ---------- the to-do list ----------
const GROUPS = {   // what each group means, in plain words
  'Check these sends': 'A script stopped before it could confirm. Look in the sent folder.', 'Closing soon': 'Applications that close within 5 days.', 'Follow up': 'No reply yet, and it is time to write again.',
  'Referral promised': 'They said they would refer you.', 'Apply directly': 'You asked for a referral and nobody has referred you yet.', 'Your tasks': '', 'Asked of Claude': 'Done when you ask Claude to check the portal.', 'Run these yourself': 'Checked and ready. Copy each command into your terminal.', 'Target companies': 'Companies we want to get into and have not written to yet.', 'Finish or check application': 'A captcha or a question only you can answer.'};
const todoButtons = x => {
  const b = (a, t, cls = '') => `<button class="small ${cls}" data-do="${a}" data-id="${x.id}">${t}</button>`, go = x.link ? link(x.link, 'Open job', 'button small main') : '';
  if (x.tbl === 'tasks') return (x.link ? link(x.link, 'Open', 'button small') : '') + b('done', 'Done', 'main');
  if (x.tbl === 'runs') return `<button class="small main" data-tab="runs">See the commands</button>`;
  if (x.tbl === 'jobs') return go + b('applied', 'I applied') + b('drop', 'Not interested', 'plain');
  if (x.tbl === 'companies') return link(x.link, 'Code', 'button small') + `<button class="small main" data-open="companies:${x.id}">Open</button>`;
  if (x.group === 'Check these sends') return b('wassent', 'It was sent') + b('notsent', 'It was not sent');
  return (lin(x.person) ? link(lin(x.person), 'LinkedIn', 'button small') : mail(x.person) ? `<button class="small" data-copy="${esc(mail(x.person).value)}">Copy email</button>` : '') + `<button class="small main" data-reply="${x.person}">${x.group === 'Referral promised' ? 'Update' : 'They answered'}</button>`; };

const V = {
  today() {
    const g = {}; D.due.filter(x => hit(x.title, x.why, x.group)).forEach(x => (g[x.group] ??= []).push(x));
    const urgent = D.due.filter(x => x.rank < 2 && x.group !== 'Asked of Claude').length, h = new Date().getHours(), A = D.accounts.filter(a => ['linkedin', 'email'].includes(a.kind));
    const c = f => D.messages.filter(f).length, sites = D.accounts.filter(a => a.kind === 'job site' && a.daily_limit);
    const stat = [[D.jobs.filter(is(...APPLIED)).length, 'applications', 'jobs', 'applied'], [c(m => SENT(m) && m.channel === 'linkedin'), 'LinkedIn messages', 'outreach', 'li'], [c(m => SENT(m) && m.channel === 'email'), 'emails', 'outreach', 'em'], [c(is('replied', 'promised', 'referred')), 'people answered', 'outreach', 'ans']];
    return head(h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening', `${new Date(D.today + 'T00:00').toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long'})}. ${urgent ? `${urgent} ${urgent === 1 ? 'thing needs' : 'things need'} you first.` : 'Nothing urgent.'}`)
      + `<h2>Sent today</h2><div class="meters">${meter('Applications', D.usage.applied_total, D.usage.apply_limit, ['jobs', {period: 'today'}])}${A.map(a => meter(a.label.replace(/^Gmail \((.+)\)$/, (_, x) => x === 'main' ? 'Gmail main' : x), D.usage.messages[a.id] || 0, a.daily_limit, ['outreach', {account: a.id, period: 'today'}])).join('')}</div>
      <details class="quiet" data-keep="sites" ${openGroups.has('sites') ? 'open' : ''}><summary>Job sites: ${sites.reduce((n, a) => n + (D.usage.applications[a.id] || 0), 0)} today</summary><p>${sites.map(a => `${esc(a.label)} ${D.usage.applications[a.id] || 0} of ${a.daily_limit}`).join(', ')}</p></details>
      <h2>To do</h2>` + (Object.entries(g).map(([k, xs]) => { const all = openGroups.has(k) || $('#q').value.trim(), show = all ? xs : xs.slice(0, 4);
        return `<section class="box todo"><header><h3>${esc(k)} <span class="count">${xs.length}</span></h3><p class="dim">${esc(GROUPS[k] || '')}</p></header>${show.map(x => `<div class="item" data-open="${x.tbl}:${x.id}"><div>${title(x.tbl + ':' + x.id, x.title, esc((x.why || '').slice(0, 150)))}</div>${x.due ? `<span class="when ${x.due <= shift(D.today, 1) ? 'soon' : ''}">${near(x.due)}</span>` : ''}<div class="do">${todoButtons(x)}</div></div>`).join('')}${xs.length > 4 && !$('#q').value.trim() ? `<button class="plain all" data-group="${esc(k)}">${all ? 'Show fewer' : `Show all ${xs.length}`}</button>` : ''}</section>`; }).join('') || `<div class="box empty">${$('#q').value.trim() ? 'No to-do matches this search.' : 'All clear. Nothing is due today.'}</div>`)
      + `<h2>So far</h2><div class="stats">${stat.map(([n, t, to, v]) => `<button data-goto="${to}" data-with="{}" data-v="${v}"><b>${n}</b> ${t}</button>`).join('')}</div>`;
  },
  jobs() {
    const [bar, r] = narrow('jobs', D.jobs.filter(find.jobs).sort((a, b) => (b.applied_on || b.updated).localeCompare(a.applied_on || a.updated)), {need: ['Needs you', NEED], open: ['Not applied yet', is('lead', 'found', 'referral-pending', 'referral_promised')], ref: ['Referrals', j => j.referral], applied: ['Applied', is('applied')], on: ['Interview or offer', is('interview', 'offer')], end: ['Closed', is('rejected', 'closed', 'ineligible', 'dropped', 'not-on-company-board')]});
    return head('Applications', 'Every job, from idea to offer.', '<button class="main" data-addkind="job">Add a job</button>') + bar + elsewhere() + grid('jobs', [
      {h: 'Job', w: 1, s: j => j.company.toLowerCase(), c: j => title('jobs:' + j.id, j.company || 'Unnamed', esc(j.role) + (j.area ? ' · ' + esc(j.area) : ''))},
      {h: 'Status', s: j => NAMES[j.status] || j.status, c: j => tag(j.status) + (D.twins[j.id] ? '<div class="dim">applied through another link</div>' : '')},
      {h: 'Referral', s: j => j.referral, c: j => tag(j.referral)},
      {h: 'Applied', n: 1, s: j => j.applied_on, c: j => near(j.applied_on)},
      {h: 'On', s: j => j.source, c: j => esc(cap(j.source)) + (j.account && j.account !== j.source ? `<div class="dim">${esc(acc(j.account))}</div>` : '')},
      {h: 'Next step', w: 1, c: j => (j.deadline ? `<span class="tag warn">closes ${near(j.deadline)}</span> ` : '') + `<span class="dim">${esc(j.next_step.slice(0, 110))}</span>`},
      {h: '', n: 1, c: j => link(j.url, 'Open job')}], r, {key: j => 'jobs:' + j.id});
  },
  outreach() {
    const [bar, r] = narrow('outreach', [...D.messages].reverse().filter(find.outreach), {li: ['LinkedIn', m => m.channel === 'linkedin' && SENT(m)], em: ['Email', m => m.channel === 'email' && SENT(m)], ref: ['Referrals', m => m.kind === 'referral'], ans: ['Answered', is(...ANSWERED)], bad: ['Bounced or unsure', is('bounced', 'uncertain')], draft: ['Drafts', is('draft')]});
    return head('Messages', 'Everything sent or drafted, from every account.', '<button class="main" data-addkind="sent">Record a message</button>') + bar + elsewhere() + (r.some(SENT) ? `<p class="sum"><strong>${r.filter(SENT).length} sent</strong> <span class="dim">${perAccount(r)}</span></p>` : '') + grid('outreach', [
      {h: 'Person', w: 1, s: m => who(m.person).toLowerCase(), c: m => title('messages:' + m.id, who(m.person) + (P[m.person]?.company ? ' · ' + P[m.person].company : ''), esc((m.subject || m.body || m.notes).slice(0, 100)))},
      {h: 'State', s: m => NAMES[m.status] || m.status, c: m => tag(m.status)},
      {h: 'Kind', s: m => m.kind, c: m => esc(cap(NAMES[m.kind] || m.kind))},
      {h: 'From', s: m => acc(m.account), c: m => esc(acc(m.account))},
      {h: 'Sent', n: 1, s: m => m.sent_on + (m.sent_at || ''), c: m => near(m.sent_on) + (m.sent_at ? ` <span class="dim">${m.sent_at.slice(11, 16)}</span>` : '')},
      {h: 'Follow up', n: 1, s: m => m.follow_up_on, c: m => near(m.follow_up_on)}], r, {key: m => 'messages:' + m.id});
  },
  people() {
    const got = p => (M[p.id] || []).some(REACHED), ans = p => (M[p.id] || []).some(is('replied', 'promised', 'referred'));
    const [bar, r] = narrow('people', D.people.filter(find.people).sort((a, b) => (last(b.id)?.sent_on || '').localeCompare(last(a.id)?.sent_on || '') || who(a.id).localeCompare(who(b.id))), {got: ['Contacted', got], ans: ['Answered', ans], not: ['Not contacted', p => !got(p) && !p.stop], mail: ['Not contacted, has email', p => !got(p) && !p.stop && mail(p.id)], founder: ['Founders', p => /founder/i.test(p.tags)], phone: ['Has phone', p => p.phone], stop: ['Do not contact', p => p.stop]});
    return head('People', 'One record per person, across every account.', '<button class="main" data-addkind="person">Add a person</button>') + bar + elsewhere() + grid('people', [
      {h: 'Person', w: 1, s: p => who(p.id).toLowerCase(), c: p => title('people:' + p.id, who(p.id) + (p.company ? ' · ' + p.company : ''), esc(p.role.slice(0, 90)))},
      {h: 'Last message', s: p => p.stop ? '' : last(p.id)?.status, c: p => p.stop ? '<span class="tag bad">do not contact</span>' : tag(last(p.id)?.status) || '<span class="dim">not contacted</span>'},
      {h: 'When', n: 1, s: p => last(p.id)?.sent_on, c: p => near(last(p.id)?.sent_on) + (last(p.id) ? `<div class="dim">${esc(acc(last(p.id).account))}</div>` : '')},
      {h: 'Reach them', w: 1, c: p => `${esc(mail(p.id)?.value || '')} ${link(lin(p.id), 'LinkedIn')}${p.phone ? `<div class="dim">${esc(p.phone)}</div>` : ''}`},
      {h: 'Tags', c: p => { const t = SPLIT(p.tags); return t.slice(0, 2).map(x => `<span class="tag">${esc(x)}</span>`).join(' ') + (t.length > 2 ? ` <span class="dim">+${t.length - 2}</span>` : ''); }}], r, {key: p => 'people:' + p.id});
  },
  daily() {
    const all = [...D.messages.filter(m => SENT(m) && find.outreach(m)).map(m => ({m, day: m.sent_on, account: m.account, kind: m.kind})), ...D.jobs.filter(j => j.applied_on && find.jobs(j)).map(j => ({j, day: j.applied_on, account: j.account, kind: 'application'}))];
    const [bar, rows] = narrow('daily', all), f = af.daily, A = D.accounts.filter(a => ['linkedin', 'email'].includes(a.kind)), days = {}, lim = a => D.accounts.find(x => x.id === a)?.daily_limit;
    const ids = [...A.map(a => a.id), ''].filter(a => rows.some(x => x.m && x.account === a) || a && !f.account && !f.kind);
    rows.forEach(x => (days[x.day] ??= []).push(x)); if (inRange(D.today, f) && !f.account && !f.kind && !$('#q').value.trim()) days[D.today] ??= [];
    const extra = f.kind && f.kind !== 'application' ? {kind: f.kind} : {}, job = f.account ? {account: f.account} : {}, zero = '<span class="dim">0</span>';
    const num = (xs, a, w) => { const n = xs.filter(x => x.m && x.account === a).length, l = lim(a); return n ? goto('outreach', {...w, ...extra, account: a || NONE}, n, 'num' + (w.from === D.today && w.to === D.today && l && n > l ? ' over' : '')) : zero; }, apps = (xs, w) => { const n = xs.filter(x => x.j).length; return n ? goto('jobs', {...w, ...job}, n) : zero; };
    const at = d => ({from: d, to: d}), span = f.period ? {period: f.period} : {from: f.from, to: f.to}, list = Object.keys(days).sort().reverse().map(d => ({d, xs: days[d]}));
    const cols = [{h: 'Day', n: 1, s: r => r.d, c: r => `<strong>${near(r.d)}</strong> <span class="dim">${new Date(r.d + 'T00:00').toLocaleDateString('en-GB', {weekday: 'short'})}</span>`}, {h: 'Messages', s: r => r.xs.filter(x => x.m).length, c: r => `<strong>${r.xs.filter(x => x.m).length}</strong>`}, ...ids.map(a => ({h: esc(a ? acc(a) : 'Not recorded'), s: r => r.xs.filter(x => x.m && x.account === a).length, c: r => num(r.xs, a, at(r.d))})), {h: 'Applications', s: r => r.xs.filter(x => x.j).length, c: r => apps(r.xs, at(r.d))}];
    const total = `<tr class="sum"><td data-l="Day"><strong>Total</strong></td><td data-l="Messages"><strong>${rows.filter(x => x.m).length}</strong></td>${ids.map(a => `<td data-l="${esc(a ? acc(a) : 'Not recorded')}">${num(rows, a, span)}</td>`).join('')}<td data-l="Applications">${apps(rows, span)}</td></tr>`;
    return head('Sent by day', 'Press any number to see exactly what was sent.') + bar + grid('daily', cols, list, {top: total, empty: 'Nothing has been sent yet.'});
  },
  companies() {
    return head('Companies', 'Research from the area searches. Scores come from two lists, so compare them loosely.') + elsewhere() + grid('companies', [
      {h: 'Company', w: 1, s: c => c.name.toLowerCase(), c: c => title('companies:' + c.id, c.name, esc(c.area.slice(0, 70)))}, {h: 'What they do', w: 1, c: c => esc(c.about.slice(0, 120))}, {h: 'Founders', s: c => c.founders, c: c => esc(c.founders)},
      {h: 'Contact', w: 1, c: c => esc(c.contact.slice(0, 80)) + (c.phone ? `<div class="dim">${esc(c.phone)}</div>` : '')}, {h: 'Score', s: c => c.score === '' ? '' : +c.score || 0, c: c => esc(c.score)}, {h: '', n: 1, c: c => link(c.site, 'Website')}], D.companies.filter(find.companies).sort((a, b) => (+b.score || 0) - (+a.score || 0) || a.name.localeCompare(b.name)), {key: c => 'companies:' + c.id});
  },
  targets() {
    const rows = D.companies.filter(c => c.track && find.targets(c)), rank = c => c.track === 'closed' ? 99 : -D.track.indexOf(c.track), m = c => D.targets[c.id];
    return head('Targets', 'Companies you are trying to get into. To add one, open it under Companies and choose a stage.') + grid('targets', [
      {h: 'Company', w: 1, s: c => c.name.toLowerCase(), c: c => title('companies:' + c.id, c.name, esc(c.area.slice(0, 50)) + (c.laptop ? `<br>Laptop: ${esc(c.laptop)}` : ''))}, {h: 'Stage', s: rank, c: c => tag(c.track)},
      {h: 'Last message', s: c => m(c)?.sent_on || '', c: c => m(c) ? `<button class="num" data-open="messages:${m(c).id}">${near(m(c).sent_on) || 'Open'}</button><div class="dim">${esc(m(c).name)}</div>` : '<span class="dim">none</span>'},
      {h: 'Next step', w: 1, c: c => esc(c.next_step)},
      {h: 'Links', n: 1, c: c => [link(c.repo, 'Code'), link(c.chat, 'Chat'), link(c.site, 'Website')].filter(Boolean).join('<br>')}], rows.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)), {key: c => 'companies:' + c.id, empty: 'No target companies yet.'});
  },
  runs() {
    const co = r => D.companies.find(c => c.id === r.company)?.name || '', all = D.runs.filter(r => hit(r.title, r.why, r.status, co(r), r.steps)), now = all.filter(is('ready', 'failed')), rest = all.filter(r => !now.includes(r)).reverse();
    const step = (s, i) => { const [h, ...b] = s.split('\n'), named = h.startsWith('# '), code = (named ? b : [h, ...b]).join('\n').trim(); return `<div class="letter"><div class="row"><strong>${i + 1}. ${esc(named ? h.slice(2) : 'Run this')}</strong>${code ? `<button class="small push" data-copy="${esc(code)}">Copy</button>` : ''}</div>${code ? `<pre>${esc(code)}</pre>` : ''}</div>`; };
    const paste = (t, v) => v ? `<div class="letter"><div class="row"><strong>${t}</strong><button class="small push" data-copy="${esc(v)}">Copy</button></div><pre>${esc(v)}</pre></div>` : '';
    const proof = r => `<details data-keep="run${r.id}" ${openGroups.has('run' + r.id) ? 'open' : ''}><summary>Read before you run it: what it does and how it was checked</summary>${facts([['In plain words', r.explain && `<pre>${esc(r.explain)}</pre>`], ['Check 1: proof', r.check1 && `<pre>${esc(r.check1)}</pre>`], ['Check 2: second reviewer', r.check2 && `<pre>${esc(r.check2)}</pre>`], ['Check 3: fresh copy', r.check3 && `<pre>${esc(r.check3)}</pre>`]])}</details>`;
    return head('To run', 'Commands only you run, so everything is done from your own account. Run them in order. Stop at the first error.') + (now.map(r => `<section class="box todo runs"><header><h3>${esc(r.title)} ${tag(r.status)}</h3><p class="dim">${esc([co(r), r.why].filter(Boolean).join(' · '))}</p></header><div class="runbody">${proof(r)}${r.steps.trim() ? r.steps.trim().split(/\n\s*\n(?=# )/).map(step).join('') : ''}${r.link ? `<p>${link(r.link, 'Open the page on GitHub', 'button')}</p>` : ''}${paste('Title to paste', r.paste_title)}${paste('Text to paste', r.paste_body)}
      <div class="row act"><button class="main" data-do="ran" data-id="${r.id}">I ran it, all fine</button><button data-do="runfailed" data-id="${r.id}">It failed</button><button data-open="runs:${r.id}">Add what it printed</button></div></div></section>`).join('') || `<div class="box empty">${$('#q').value.trim() ? 'Nothing matches.' : 'Nothing to run now. Claude puts commands here after all checks pass.'}</div>`)
      + (rest.length ? '<h2>Earlier and being prepared</h2>' + grid('runs', [{h: 'What', w: 1, c: r => title('runs:' + r.id, r.title, esc(co(r)))}, {h: 'State', c: r => tag(r.status)}, {h: 'Result', w: 1, c: r => esc(r.result.slice(0, 160))}, {h: 'When', n: 1, c: r => near(r.updated.slice(0, 10))}], rest, {key: r => 'runs:' + r.id}) : '');
  },
  accounts() {
    const n = (a, f = () => true) => a.kind === 'job site' ? D.jobs.filter(j => j.source === a.id && j.applied_on && f({sent_on: j.applied_on})).length : D.messages.filter(m => m.account === a.id && SENT(m) && f(m)).length, st = (a, ...s) => a.kind === 'job site' ? '' : D.messages.filter(m => m.account === a.id && s.includes(m.status)).length;
    const cols = [{h: 'Account', w: 1, s: a => a.label, c: a => title('accounts:' + a.id, a.label, esc(a.address))}, {h: 'Today', s: a => n(a, m => m.sent_on === D.today), c: a => { const u = n(a, m => m.sent_on === D.today), l = a.daily_limit; return `<span class="${l && u > l ? 'over' : ''}">${u}${l ? ` of ${l}` : ''}</span>${a.ramp_note ? `<div class="dim">${esc(a.ramp_note)}</div>` : ''}`; }}, {h: 'Last 7 days', s: a => n(a, m => m.sent_on >= shift(D.today, -6)), c: a => n(a, m => m.sent_on >= shift(D.today, -6))}, {h: 'In total', s: a => n(a), c: a => n(a) ? goto(a.kind === 'job site' ? 'jobs' : 'outreach', {[a.kind === 'job site' ? 'source' : 'account']: a.id}, n(a)) : 0}];
    const send = [{h: 'Answered', s: a => st(a, ...ANSWERED), c: a => st(a, ...ANSWERED)}, {h: 'Bounced', s: a => st(a, 'bounced'), c: a => st(a, 'bounced')}], end = [{h: 'State', s: a => a.status, c: a => tag(a.status)}], all = D.accounts.filter(a => hit(a.label, a.address, a.purpose, a.notes)), sites = all.filter(a => a.kind === 'job site');
    const s = sort.accounts; sort.accounts = null; const b = grid('accounts', [...cols, {h: 'Used for', w: 1, c: a => esc(a.purpose)}, ...end].map(c => ({...c, s: null})), sites, {key: a => 'accounts:' + a.id}); sort.accounts = s;
    return head('Accounts', 'Open one to change its daily limit. Passwords are never stored here.') + '<h2>Sending accounts</h2>' + grid('accounts', [...cols, ...send, ...end], all.filter(a => a.kind !== 'job site'), {key: a => 'accounts:' + a.id}) + '<h2>Job sites</h2>' + b;
  },
  playbooks() {
    const L = {asks: 'You say', skill: 'Skill or script', steps: 'Steps', tools: 'Files', limits: 'Limits', approval: 'Your approval', lessons: 'Learned'};
    return head('How we work', 'Claude reads the matching guide before each task. Edit one to change how that task is done.') + `<div class="box">${D.playbooks.filter(b => hit(...Object.values(b))).map(b => `<details data-keep="pb${esc(b.id)}" ${openGroups.has('pb' + b.id) ? 'open' : ''}><summary>${esc(b.title)} <span class="dim">${esc(b.asks)}</span></summary><div><dl>${Object.entries(L).filter(([k]) => b[k]).map(([k, t]) => `<dt>${t}</dt><dd><pre>${esc(b[k])}</pre></dd>`).join('')}</dl><p><button data-open="playbooks:${esc(b.id)}">Edit this guide</button></p></div></details>`).join('') || '<p class="empty">Nothing matches.</p>'}</div>`;
  },
  activity() {
    return head('History', 'Every change, newest first. The last 300 are shown.') + grid('activity', [{h: 'What', w: 1, c: a => esc(a.what)}, {h: 'Who', c: a => a.who === 'me' ? 'You' : a.who === 'claude' ? 'Claude' : esc(a.who)}, {h: 'When', n: 1, c: a => `${near(a.at.slice(0, 10))} <span class="dim">${a.at.slice(11, 16)}</span>`}, {h: '', n: 1, c: a => a.can_undo ? `<button class="small" data-undo="${a.id}">Undo</button>` : ''}], D.activity.filter(a => hit(a.what, a.who)));
  },
  files() { return head('Files', 'Resumes, reports and guides in the internships folder.') + grid('files', [{h: 'File', w: 1, s: f => f.split('/').pop().toLowerCase(), c: f => file(f, f.split('/').pop())}, {h: 'Folder', w: 1, s: f => f, c: f => `<span class="dim">${esc(f.split('/').slice(0, -1).join(' / '))}</span>`}], D.files.filter(f => hit(f))); },
};
function open_(t, f = {}) { tab = V[t] ? t : 'today'; af[tab] = f; limit = 60; }
function fromHash() { const [t, q] = location.hash.slice(1).split('?'), f = Object.fromEntries(new URLSearchParams(q || '')); const v = f.show; delete f.show; open_(t, f); view[tab] = v || 'all'; }
const toHash = () => { const q = new URLSearchParams([...Object.entries(af[tab] || {}), ['show', (view[tab] || 'all') === 'all' ? '' : view[tab]]].filter(([, v]) => v)).toString(); return '#' + tab + (q ? '?' + q : ''); };
const push = () => { history.pushState(null, '', toHash()); draw(); scrollTo(0, 0); };
function draw() {
  if (location.hash !== toHash()) history.replaceState(null, '', toHash());
  const n = {today: D.due.filter(x => x.rank < 2 && x.group !== 'Asked of Claude').length, jobs: D.jobs.filter(NEED).length, outreach: D.messages.filter(is('uncertain')).length}, tip = {today: 'to do', jobs: 'need you', outreach: 'to check'};
  $('#nav').innerHTML = Object.entries(TABS).map(([k, t]) => `${k === MORE ? '<span class="sep">More</span>' : ''}<button data-tab="${k}" ${k === tab ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}"/></svg>${t}${n[k] ? ` <span class="count">${n[k]}<span class="sr"> ${tip[k]}</span></span>` : ''}</button>`).join('');
  $('#q').placeholder = `Search ${TABS[tab].toLowerCase()}  ( / )`; $('#q').setAttribute('aria-label', 'Search ' + TABS[tab]); document.title = `${TABS[tab]} · Job search`;
  $('#main').innerHTML = V[tab]();
}

// ---------- the side panel ----------
const opts = (list, v) => list.map(o => { const [k, t] = Array.isArray(o) ? o : [o, NAMES[o] || o]; return `<option value="${esc(k)}" ${String(v ?? '') === String(k) ? 'selected' : ''}>${esc(t)}</option>`; }).join('');
const accs = (kinds) => [['', 'Not recorded'], ...D.accounts.filter(a => !kinds || kinds.includes(a.kind)).map(a => [a.id, a.label])];
const F = {   // field: label, type (long text, date, or choices)
  jobs: () => [['company', 'Company'], ['role', 'Role'], ['status', 'Status', D.job_status], ['referral', 'Referral', [['', 'Not needed'], ['to-ask', 'To ask'], ['asked', 'Asked'], ['promised', 'Promised'], ['referred', 'Referred'], ['declined', 'Declined']]], ['applied_on', 'Applied on', 'date'], ['deadline', 'Closes on', 'date'], ['posted_on', 'Posted on', 'date'], ['area', 'Location'], ['account', 'Account used', accs()], ['next_step', 'Next step', 'long'], ['notes', 'Notes', 'long'], ['resume', 'Resume file'], ['url', 'Link']],
  people: () => [['name', 'Name'], ['company', 'Company'], ['tags', 'Tags (comma separated)'], ['phone', 'Phone'], ['role', 'Role', 'long'], ['notes', 'Notes', 'long'], ['stop', 'Contact', [[0, 'Allowed'], [1, 'Do not contact']]]],
  messages: () => [['status', 'State', D.msg_status], ['account', 'Account', accs(['email', 'linkedin'])], ['sent_on', 'Sent on', 'date'], ['follow_up_on', 'Follow up on', 'date'], ['notes', 'Notes', 'long'], ['subject', 'Subject', 'full'], ['body', 'Message', 'long']],
  tasks: () => [['title', 'Task', 'full'], ['why', 'Details', 'long'], ['who', 'For', [['me', 'Me'], ['claude', 'Claude']]], ['due', 'Due', 'date'], ['status', 'State', ['open', 'done']], ['link', 'Link']],
  accounts: () => [['label', 'Name'], ['address', 'Address'], ['purpose', 'Used for', 'full'], ['daily_limit', 'Daily limit'], ['ramp', 'Automatic increase, e.g. 5x3,10x4,20 (changing the limit by hand turns it off)', 'full'], ['status', 'State', [...new Set(['active', 'needs you', 'paused', 'closing', 'closed'])]], ['profile', 'Browser profile', 'full'], ['notes', 'Notes (no passwords)', 'long']],
  companies: () => [['name', 'Company'], ['track', 'Stage (choose one to make it a target)', D.track.map(t => [t, t ? cap(NAMES[t] || t) : 'Not a target'])], ['next_step', 'Next step', 'long'], ['hiring', 'Hiring', 'long'], ['repo', 'Code link'], ['chat', 'Chat link'], ['laptop', 'Works on your laptop'], ['site', 'Website'], ['phone', 'Phone'], ['area', 'Location'], ['founders', 'Founders'], ['contact', 'Contact'], ['score', 'Score'], ['about', 'What they do', 'long'], ['notes', 'Notes', 'long']],
  runs: () => [['status', 'State', D.run_status], ['link', 'Link'], ['result', 'What it printed (paste the error here)', 'long']],
  playbooks: () => [['title', 'Title', 'full'], ['asks', 'You say', 'full'], ['skill', 'Skill or script', 'full'], ['steps', 'Steps', 'long'], ['tools', 'Files', 'long'], ['limits', 'Limits', 'long'], ['approval', 'Your approval', 'long'], ['lessons', 'Learned', 'long']],
};
const fields = (list, r) => list.map(([k, t, y]) => `<label class="${y === 'long' || y === 'full' ? 'full' : ''}">${t}${Array.isArray(y) ? `<select name="${k}">${opts(y, r[k])}</select>` : y === 'long' ? `<textarea name="${k}" rows="${Math.min(14, 2 + String(r[k] ?? '').split('\n').length)}">${esc(r[k])}</textarea>` : `<input name="${k}" type="${y === 'date' ? 'date' : 'text'}" value="${esc(r[k])}">`}</label>`).join('');
const facts = l => `<dl>${l.filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
const copy = (v, t) => v ? `<button class="small" data-copy="${esc(v)}">${t}</button>` : '';
const history_ = (p, skip) => (M[p] || []).filter(m => m.id !== skip).slice().reverse().map(m => `<details class="msg"><summary>${tag(m.status)} <span>${esc(cap(NAMES[m.kind] || m.kind))} from ${esc(acc(m.account))}</span> <span class="dim">${near(m.sent_on)}</span></summary><div>${m.subject ? `<p><strong>${esc(m.subject)}</strong></p>` : ''}<pre>${esc(m.body || m.notes || 'The text was not saved.')}</pre><p><button class="small" data-open="messages:${m.id}">Open</button></p></div></details>`).join('');
const answer = p => `<form class="answer" data-answer="${p}"><label class="full">What did they say? <textarea name="note" rows="2" placeholder="Optional"></textarea></label><div class="full row"><button class="main" name="status" value="replied">They replied</button><button name="status" value="promised">Promised a referral</button><button name="status" value="referred">Referred me</button><button name="status" value="declined">Said no</button></div></form>`;
function show(html) { $('#dlgbody').innerHTML = html; dirty = false; if (!$('#dlg').open) $('#dlg').showModal(); $('#dlg').scrollTop = 0; }
function edit(key, focusAnswer) {
  const [t, id] = key.split(/:(.*)/s), r = D[t].find(x => String(x.id) === id); if (!r) return;
  let top = '', end = '', name, sub = '';
  const form = `<form data-save="${t}" data-id="${esc(id)}" data-seen="${esc(r.updated)}">${t === 'jobs' && r.url ? fields(F[t](), r).replace('<input name="url"', '<input name="url" readonly') : fields(F[t](), r)}<div class="full row"><button class="main">Save changes</button></div></form>`;
  if (t === 'jobs') { name = r.company || 'Job'; sub = esc(r.role);
    const mates = D.people.filter(p => r.company && ckey(p.company) === ckey(r.company)).sort((a, b) => (last(b.id) ? 1 : 0) - (last(a.id) ? 1 : 0)), done = APPLIED.includes(r.status);
    top = `<div class="row act">${link(r.url, 'Open job', 'button main')}${done ? '' : `<button data-do="applied" data-id="${id}">I applied</button><button data-do="drop" data-id="${id}">Not interested</button>`}${is('applied')(r) ? `<button data-do="interview" data-id="${id}">Got an interview</button><button data-do="rejected" data-id="${id}">Rejected</button>` : ''}</div>`
      + facts([['Status', tag(r.status) + (r.proof ? ' <span class="dim">confirmed by the site</span>' : '')], ['Referral', tag(r.referral)], ['Next step', esc(r.next_step)], ['Closes', near(r.deadline)], ['Applied', near(r.applied_on) && near(r.applied_on) + (r.account ? ` with ${esc(acc(r.account))}` : '')], ['Location', esc(r.area)], ['Resume', /\.pdf$/.test(r.resume) && !r.resume.startsWith('/') ? file('job-search/' + r.resume, 'Open the resume used') : esc(r.resume)], ['Notes', r.notes && `<pre>${esc(r.notes)}</pre>`]]);
    end = mates.length ? `<h2>People you know of at ${esc(r.company)} (${mates.length})</h2>${mates.slice(0, 12).map(p => `<div class="mate"><div>${title('people:' + p.id, who(p.id), esc(p.role.slice(0, 70)))}</div>${tag(last(p.id)?.status) || '<span class="dim">not contacted</span>'}</div>`).join('')}` : ''; }
  if (t === 'people' || t === 'messages') { const p = t === 'people' ? r.id : r.person, x = P[p]; name = who(p); sub = [x.company, x.role].filter(Boolean).map(esc).join(' · ');
    const reach = `<div class="row act">${link(lin(p), 'LinkedIn', 'button')}${(I[p] || []).filter(i => i.kind === 'email').map(i => copy(i.value, 'Copy ' + esc(i.value))).join('')}${x.phone ? copy(x.phone, 'Copy ' + esc(x.phone)) : ''}${t === 'messages' ? `<button data-open="people:${p}">See everything about them</button>` : ''}</div>${x.stop ? '<p class="note">Do not contact this person.</p>' : ''}`, got = (M[p] || []).filter(m => REACHED(m) && m.status !== 'bounced'), waiting = got.length && !got.some(is(...ANSWERED)),
      reply = !got.length || t === 'messages' && r.status === 'bounced' ? '' : waiting || focusAnswer ? answer(p) : `<details class="editbox"><summary>Update what they said</summary>${answer(p)}</details>`;
    if (t === 'messages') top = reach + (r.status === 'uncertain' ? `<div class="note">Not confirmed. Look in the sent folder.<div class="row"><button data-do="wassent" data-id="${id}">It was sent</button><button data-do="notsent" data-id="${id}">It was not sent</button></div></div>` : '')
      + facts([['State', tag(r.status)], ['From', esc(acc(r.account))], ['Sent', near(r.sent_on) + (r.sent_at ? ' at ' + r.sent_at.slice(11, 16) : '')], ['Follow up', near(r.follow_up_on)], ['Subject', esc(r.subject)], ['Attached', esc(r.file?.split('/').pop())], ['Notes', r.notes && `<pre>${esc(r.notes)}</pre>`]]) + (r.body ? `<div class="letter"><div class="row"><strong>Message</strong><button class="small push" data-copytext>Copy text</button></div><pre>${esc(r.body)}</pre></div>` : '<p class="dim">The text of this message was not saved.</p>') + reply + (is('sent')(r) && r.channel === 'email' ? `<p><button data-do="bounced" data-id="${id}">It bounced</button></p>` : '');
    else { top = reach + facts([['Tags', SPLIT(x.tags).map(v => `<span class="tag">${esc(v)}</span>`).join(' ')], ['Notes', x.notes && `<pre>${esc(x.notes)}</pre>`]]) + reply; end = `<h2>Messages</h2>${history_(p) || '<p class="dim">You have not written to them yet.</p>'}<p><button data-log="${p}">Record a message you sent</button></p>`; } }
  const detail = ['jobs', 'people', 'messages'].includes(t); name ??= {tasks: 'Task', accounts: r.label, companies: r.name, playbooks: r.title, runs: r.title}[t];
  show(`<div class="dhead"><div><h1 tabindex="-1">${esc(name)}</h1>${sub ? `<p class="dim">${sub}</p>` : ''}</div><button data-close aria-label="Close">Close</button></div>${t === 'companies' ? `<div class="row act">${link(r.site, 'Website', 'button')}${link(r.repo, 'Code', 'button')}${link(r.chat, 'Chat', 'button')}</div>` : ''}${t === 'tasks' && r.link ? `<p>${link(r.link, 'Open the link')}</p>` : ''}${top}${end}${detail ? `<details class="editbox"><summary>Edit details</summary>${form}</details>` : form}`);
  if (focusAnswer) $('#dlg textarea[name=note]')?.focus();
}
const ADD = {
  task: ['Add a task', () => [['title', 'What needs doing', 'full'], ['why', 'Details', 'long'], ['who', 'For', [['claude', 'Claude'], ['me', 'Me']]], ['due', 'Due', 'date']]],
  job: ['Add a job', () => [['url', 'Link', 'full'], ['company', 'Company'], ['role', 'Role'], ['status', 'Status', D.job_status.slice(1)], ['deadline', 'Closes on', 'date'], ['next_step', 'Next step', 'full']]],
  person: ['Add a person', () => [['name', 'Name'], ['company', 'Company'], ['role', 'Role'], ['email', 'Email'], ['linkedin', 'LinkedIn profile link', 'full']]],
  sent: ['Record a message you sent', () => [['to', 'Email or LinkedIn profile link', 'full'], ['account', 'Sent from', accs(['email', 'linkedin']).slice(1)], ['kind', 'Kind', ['cold', 'referral', 'followup']], ['name', 'Name'], ['company', 'Company'], ['day', 'Sent on', 'date'], ['body', 'Message', 'long']]],
};
function add(k = 'task', r = {}) { show(`<div class="dhead"><h1>${ADD[k][0]}</h1><button data-close>Close</button></div><div class="seg wrap">${Object.entries(ADD).map(([x, [t]]) => `<button data-addkind="${x}" aria-pressed="${x === k}">${t}</button>`).join('')}</div>${k === 'task' ? '<p class="dim">Tasks for Claude wait here until you ask Claude to check the portal.</p>' : ''}<form data-add="${k}">${fields(ADD[k][1](), {day: D.today, ...r})}<div class="full row"><button class="main">Add</button></div></form>`); }
const DO = {
  ran: i => set('runs', i, {status: 'done'}, 'Saved. Claude will check the result next.'), runfailed: async i => { const ok = await set('runs', i, {status: 'failed'}, 'Saved. Paste the error so Claude can fix it.'); if (ok) setTimeout(() => edit('runs:' + i), 0); return ok; },   // one-press actions; each can be undone from the message at the bottom
  done: i => set('tasks', i, {status: 'done'}, 'Task done'), applied: i => set('jobs', i, {status: 'applied', applied_on: D.today, next_step: ''}, 'Marked as applied today'), drop: i => set('jobs', i, {status: 'dropped'}, 'Moved to Closed'),
  interview: i => set('jobs', i, {status: 'interview'}, 'Interview saved. Well done!'), rejected: i => set('jobs', i, {status: 'rejected'}, 'Marked as rejected'), bounced: i => set('messages', i, {status: 'bounced'}, 'Marked as bounced'),
  notsent: i => set('messages', i, {status: 'skipped'}, 'Marked as not sent'), wassent: i => act('confirm', {id: +i}, 'Marked as sent'),
};
const closeDlg = () => { if (dirty && !confirm('You have changes that are not saved. Close anyway?')) return; dirty = false; $('#dlg').close(); };
const theme = t => { document.documentElement.dataset.theme = t; $('#theme').textContent = {auto: 'Theme: auto', light: 'Theme: light', dark: 'Theme: dark'}[t]; };

document.addEventListener('click', async e => {
  if (e.target.closest('a')) return; if (e.target.id === 'dlg') return closeDlg();
  const b = e.target.closest('button'), d = b?.dataset || {}, f = af[tab] ??= {};
  if (b?.form?.dataset.answer) return;
  if (d.tab) { const same = d.tab === tab; open_(d.tab, same ? {} : af[d.tab]); if (same) view[tab] = 'all'; $('#q').value = ''; push(); }
  else if (d.also) { open_(d.also, {}); view[tab] = 'all'; push(); }
  else if (d.goto) { open_(d.goto, JSON.parse(d.with)); view[tab] = d.v || 'all'; $('#q').value = ''; push(); }
  else if (d.view) { view[tab] = d.view; limit = 60; draw(); $(`[data-view="${d.view}"]`)?.focus(); }
  else if ('period' in d) { f.period = d.period; f.from = f.to = ''; limit = 60; draw(); $(`[data-period="${d.period}"]`)?.focus(); }
  else if (d.off) { if (d.off === 'dates') f.from = f.to = ''; else f[d.off] = ''; draw(); }
  else if ('morefilters' in d) { moreFilters[tab] = !moreFilters[tab]; draw(); $('[data-morefilters]')?.focus(); }
  else if ('clear' in d) { af[tab] = {}; view[tab] = 'all'; $('#q').value = ''; limit = 60; draw(); }
  else if (d.sort) { const [t, i] = d.sort.split(':'), s = sort[t]; sort[t] = s?.i === +i ? (s.dir > 0 ? {i: +i, dir: -1} : null) : {i: +i, dir: 1}; draw(); $(`[data-sort="${d.sort}"]`)?.focus(); }
  else if ('more' in d) { const y = scrollY; limit += 200; draw(); scrollTo(0, y); }
  else if (d.group) { openGroups.has(d.group) ? openGroups.delete(d.group) : openGroups.add(d.group); draw(); }
  else if ('close' in d) closeDlg();
  else if (d.do) { b.disabled = true; if (await DO[d.do](d.id)) { dirty = false; $('#dlg').close(); } else b.disabled = false; }
  else if (d.undo) { $('#toast').hidePopover?.(); act('undo', {id: +d.undo}, 'Undone'); }
  else if (d.reply) edit('people:' + d.reply, true);
  else if (d.copy || 'copytext' in d) { const t = d.copy || b.closest('.letter').querySelector('pre').textContent; navigator.clipboard.writeText(t).then(() => toast('Copied'), () => toast('Could not copy. Select the text instead.')); }
  else if (d.log) { const p = +d.log, i = mail(p); add('sent', {to: lin(p) || i?.value, name: P[p].name, company: P[p].company}); }
  else if (d.addkind) add(d.addkind);
  else if (b?.id === 'add') add();
  else if (b?.id === 'theme') { const t = {auto: 'light', light: 'dark', dark: 'auto'}[document.documentElement.dataset.theme]; localStorage.theme = t; theme(t); }
  else if (b?.id === 'sync') { b.disabled = true; b.textContent = 'Syncing…'; await act('sync', {}, 'Up to date, and backed up'); b.disabled = false; b.textContent = 'Sync'; }
  else if (d.open) { if (!dirty || confirm('You have changes that are not saved. Leave them?')) edit(d.open); }
  else if (!b && !e.target.closest('summary,dialog,input,select,label') && e.target.closest('[data-open]') && !String(getSelection())) edit(e.target.closest('[data-open]').dataset.open);
});
document.addEventListener('toggle', e => { const k = e.target.dataset?.keep; if (k) e.target.open ? openGroups.add(k) : openGroups.delete(k); }, true);
document.addEventListener('change', e => {
  const k = e.target.dataset?.f; if (!k) return; const v = e.target.value, f = af[tab] ??= {};
  if ((k === 'from' || k === 'to') && v && v < '2000') return;      // the year is still being typed
  f[k] = v; if (k === 'from' || k === 'to') f.period = '';
  limit = 60; draw(); $(`.filters [data-f="${k}"]`)?.focus();
});
$('#dlg').addEventListener('input', e => { if (e.target.closest('form')) dirty = true; });
$('#dlg').addEventListener('cancel', e => { e.preventDefault(); closeDlg(); });
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, v = Object.fromEntries(new FormData(f)), d = f.dataset, b = e.submitter; if (b) b.disabled = true;
  const ok = d.answer ? await act('reply', {person: +d.answer, note: v.note, status: b.value}, 'Saved. Follow-ups to them have stopped.') : d.save ? await act('save', {table: d.save, id: d.id, seen: d.seen, fields: 'stop' in v ? {...v, stop: +v.stop} : v}, 'Saved', true) : await act(d.add, {fields: v}, 'Added');
  if (ok) { dirty = false; $('#dlg').close(); } else if (b) b.disabled = false;
});
let wait; $('#q').addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(() => { limit = 60; draw(); }, 120); });
document.addEventListener('keydown', e => { if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || $('#dlg').open || e.ctrlKey || e.metaKey || e.altKey) { if (e.key === 'Escape' && document.activeElement.id === 'q') { $('#q').value = ''; draw(); $('#q').blur(); } return; }
  if (e.key === '/') { e.preventDefault(); $('#q').focus(); } else if (e.key === 'n') { e.preventDefault(); add(); } else if (/^[1-5]$/.test(e.key)) $(`[data-tab="${Object.keys(TABS)[e.key - 1]}"]`).click(); });
addEventListener('popstate', () => { if (D) { fromHash(); draw(); } });
setInterval(async () => { if (document.hidden || $('#dlg').open || document.activeElement?.dataset?.f) return; try { const v = await api('version'); if (v.version !== D?.version || v.today !== D?.today) { const y = scrollY; await load(); scrollTo(0, y); } } catch {} }, 5000);
theme(['light', 'dark'].includes(localStorage.theme) ? localStorage.theme : 'auto');
fromHash(); load().catch(e => $('#main').innerHTML = `<div class="box empty">${esc(e.message)}</div>`);
