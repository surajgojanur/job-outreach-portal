#!/usr/bin/env python3
"""Job search portal: one database for applications, people, messages, accounts, tasks and playbooks.

  portal.py today                         what needs doing now
  portal.py playbook [name]               how we do a task (read this before starting one)
  portal.py check <email|profile url|name|company>   contacted before, from ANY account? exit 3 = yes
  portal.py find <text>                   search everything
  portal.py add job url=.. company=.. role=.. status=..     (adds, or updates the same job)
  portal.py add person name=.. email=.. linkedin=.. company=..
  portal.py add task title=.. who=me|claude due=YYYY-MM-DD why=..
  portal.py sent to=<email|profile url> account=<account> [name= company= kind=cold|referral|followup batch= body= file= job=<id>]
  portal.py sending to=.. account=.. ..   same fields, recorded BEFORE the click; then: portal.py confirm <message id>
  portal.py stats [today|7|30|all|DATE|FROM..TO] [account]      messages and applications per day, per account
  portal.py account <id or address>       the account as JSON: address, browser profile, limit, sent today
  portal.py set <job|person|message|task|account|playbook|company|run> <id> field=value ..
  portal.py targets                       companies we are trying to get into: stage, repo, next step (portal.py set company <id> track=..)
  portal.py runs                          commands waiting for me to run myself (portal.py add run title=.. steps=.. / set run <id> status=ready)
  portal.py replied <email|profile url|person id> [note=..]     stops follow-ups on every channel
  portal.py undo <activity id>            reverse one change
  portal.py sync                          pull in new results from scripts, back up, refresh the files
  portal.py remind                        sync plus a desktop reminder (schedule it yourself)
  portal.py serve [port]                  web page, this computer only (default 8790)
"""
import csv, datetime as dt, fcntl, hashlib, io, json, os, re, sqlite3, subprocess, sys
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlencode, urlsplit

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ.get('PORTAL_ROOT') or HERE.parent)
DB = Path(os.environ.get('PORTAL_DB') or HERE / 'portal.db')
JS = ROOT / 'job-search'
PORT = 8790
WHO = os.environ.get('PORTAL_WHO', 'claude')     # 'claude' means the AI agent, whichever you use

SCHEMA = """
create table if not exists accounts(id text primary key, label text, kind text, address text, profile text, purpose text,
  daily_limit integer, status text default 'active', notes text default '', updated text);
create table if not exists jobs(id integer primary key, ukey text unique not null, url text default '', company text default '', role text default '',
  area text default '', mode text default '', status text default 'found', source text default '', account text default '', resume text default '',
  applied_on text default '', posted_on text default '', deadline text default '', next_step text default '', proof text default '', notes text default '',
  created text, updated text);
create table if not exists people(id integer primary key, name text default '', company text default '', role text default '', source text default '',
  stop integer default 0, notes text default '', created text, updated text);
create table if not exists identities(kind text, value text, person integer references people(id) on delete cascade, note text default '', primary key(kind, value));
create table if not exists messages(id integer primary key, person integer references people(id), channel text, account text default '', kind text default 'cold',
  status text default 'sent', sent_on text default '', follow_up_on text default '', subject text default '', body text default '', file text default '',
  batch text default '', job integer, notes text default '', created text, updated text);
create index if not exists m_person on messages(person);
create table if not exists companies(id integer primary key, ckey text unique, name text, site text default '', area text default '', about text default '',
  founders text default '', contact text default '', score text default '', source text default '', notes text default '', updated text);
create table if not exists tasks(id integer primary key, title text, why text default '', who text default 'me', status text default 'open', due text default '',
  link text default '', created text, updated text);
create table if not exists runs(id integer primary key, title text, company integer, kind text default 'code', status text default 'draft', why text default '',
  steps text default '', paste_title text default '', paste_body text default '', link text default '', explain text default '', check1 text default '', check2 text default '', check3 text default '',
  result text default '', created text, updated text);
create table if not exists playbooks(id text primary key, title text, asks text default '', skill text default '', steps text default '', tools text default '',
  limits text default '', approval text default '', lessons text default '', sort integer default 50, updated text);
create table if not exists activity(id integer primary key, at text, who text, what text, tbl text, row text, before text, after text);
create table if not exists meta(k text primary key, v text);
"""
TABLES = {'job': 'jobs', 'person': 'people', 'message': 'messages', 'task': 'tasks', 'account': 'accounts', 'playbook': 'playbooks', 'company': 'companies', 'run': 'runs'}
LOCKED = {'id', 'ukey', 'ckey', 'created', 'updated', 'person'}
JOB_STATUS = ['lead', 'found', 'referral-pending', 'referral_promised', 'needs-user', 'unverified', 'failed', 'applied', 'interview', 'offer', 'rejected',
              'closed', 'ineligible', 'dropped', 'not-on-company-board']
REFERRAL = ['', 'to-ask', 'asked', 'promised', 'referred', 'declined']
TRACK = ['', 'to-contact', 'contacted', 'contributing', 'replied', 'interview', 'offer', 'closed']     # a company with a stage is a target
MSG_STATUS = ['draft', 'sent', 'uncertain', 'replied', 'promised', 'referred', 'declined', 'bounced', 'closed', 'skipped', 'earlier']
LATE = {'applied', 'interview', 'offer', 'rejected'}          # a script re-finding the job must not undo these
OUT = ('sent', 'uncertain', 'replied', 'promised', 'referred', 'declined', 'bounced', 'closed', 'earlier')
COUNTED = "status not in ('draft','skipped') and sent_on<>'' and not (status='earlier' and channel='linkedin')"   # what counts as sent on a day (app.js has the same rule)
OVER = ('replied', 'promised', 'referred', 'declined', 'closed')  # the person answered or the thread is finished
RUN_STATUS = ['draft', 'ready', 'done', 'failed', 'cancelled']
CHOICES = {('runs', 'status'): RUN_STATUS, ('runs', 'kind'): ['code', 'comment', 'setup'], ('companies', 'track'): TRACK, ('jobs', 'status'): JOB_STATUS, ('jobs', 'referral'): REFERRAL, ('messages', 'status'): MSG_STATUS, ('tasks', 'status'): ['open', 'done'], ('tasks', 'who'): ['me', 'claude']}
APPLY_LIMIT = 100      # applications a day over every site
DATES = {'applied_on', 'posted_on', 'deadline', 'sent_on', 'follow_up_on', 'due'}

class Bad(Exception): pass
today = lambda: os.environ.get('PORTAL_TODAY') or str(dt.date.today())
now = lambda: dt.datetime.now().isoformat(timespec='microseconds')
plus = lambda day, n: str(dt.date.fromisoformat(day) + dt.timedelta(n))

def connect():
    new = not DB.exists()
    if new: DB.parent.mkdir(parents=True, exist_ok=True); os.close(os.open(DB, os.O_CREAT | os.O_RDWR, 0o600))
    c = sqlite3.connect(DB, timeout=20, isolation_level=None)
    c.row_factory = sqlite3.Row
    c.execute('pragma foreign_keys=on')
    if new: c.execute('pragma journal_mode=wal')
    c.executescript(SCHEMA)
    for t, col in (('people', 'tags'), ('people', 'phone'), ('companies', 'phone'), ('jobs', 'referral'), ('messages', 'sent_at'), ('accounts', 'ramp'),
                   *(('companies', k) for k in ('track', 'repo', 'hiring', 'laptop', 'chat', 'next_step'))):      # added 19 Dec 2026
        if col not in [r[1] for r in c.execute(f'pragma table_info({t})')]:
            try: c.execute(f"alter table {t} add column {col} text default ''")
            except sqlite3.OperationalError: pass                                        # another process added it first
    return c

@contextmanager
def write(c):
    """One change at a time, all or nothing."""
    c.execute('begin immediate')
    try: yield c; c.execute('commit')
    except sqlite3.IntegrityError as e: c.execute('rollback'); raise Bad(f'already recorded, or linked to something missing ({e})')
    except BaseException: c.execute('rollback'); raise

# ---------- identity: the same job or person written in different ways ----------
TRACKING = re.compile(r'^(utm_|trk|ref|src|source|lipi|original|gh_src|mode$|position$|pagenum$)', re.I)
def ukey(url):
    u = urlsplit(url.strip()); host = u.netloc.lower().removeprefix('www.'); path = unquote(u.path).rstrip('/')
    if host.endswith('linkedin.com'):
        m = re.search(r'/jobs/view/(?:.*-)?(\d{6,})', path) or re.search(r'currentJobId=(\d+)', u.query)
        if m: return 'linkedin-job:' + m[1]
        host = 'linkedin.com'
    q = urlencode(sorted((k, v) for k, v in parse_qsl(u.query) if not TRACKING.match(k)))
    frag = '#' + u.fragment.lower() if u.fragment and not u.fragment.startswith(':~:') else ''
    return (host + path.lower() + ('?' + q if q else '') + frag) or url.strip().lower()
def li(url):
    m = re.search(r'/in/([^/?#]+)', url or ''); return unquote(m[1]).lower() if m else ''
def ckey(name):
    s = re.sub(r'\(.*?\)', ' ', (name or '').lower()); s = re.sub(r'\b(pvt|private|ltd|limited|inc|llp|llc|technologies|technology|india|solutions|labs)\b', ' ', s)
    return re.sub(r'[^a-z0-9]', '', s) or re.sub(r'[^a-z0-9]', '', (name or '').lower())
EMAIL = re.compile(r'^[\w.+%-]+@[\w-]+(\.[\w-]+)+$')
def ident(v):
    v = (v or '').strip()
    if v.startswith('li:'): return 'linkedin', unquote(v[3:]).lower()
    if '/in/' in v: return 'linkedin', li(v)
    if EMAIL.match(v): return 'email', v.lower()
    return None, v
def twins(c):
    """Open jobs that were already applied to through another link (same company and role)."""
    k = lambda r: (ckey(r['company']), re.sub(r'[^a-z0-9]', '', r['role'].lower()))
    done = {k(r): r['id'] for r in c.execute('select * from jobs') if r['status'] in LATE and r['company'] and r['role']}
    return {r['id']: done[k(r)] for r in c.execute('select * from jobs') if r['status'] not in LATE and k(r) in done}
def tidy_tags(v):
    """'Founder , founder,ai ' -> 'Founder, ai': one spelling, no repeats, so the tag filter stays right."""
    out = {}
    for x in str(v or '').split(','):
        if x.strip(): out.setdefault(' '.join(x.split()).lower(), ' '.join(x.split()))
    return ', '.join(out.values())
def ramp_steps(v):
    """'5x3,10x4,20' -> [(5, 3), (10, 4), (20, None)]: 5 a day for 3 days, 10 a day for 4 days, then 20"""
    out = []; parts = [x.strip().lower() for x in str(v).split(',') if x.strip()]
    for i, x in enumerate(parts):
        m = re.fullmatch(r'([1-9]\d*)x([1-9]\d*)' if i < len(parts) - 1 else r'([1-9]\d*)', x)
        if not m or out and int(m[1]) <= out[-1][0]: raise Bad('ramp must look like 5x3,10x4,20 (5 a day for 3 days, 10 for 4 days, then 20)')
        out.append((int(m[1]), int(m[2]) if m.lastindex > 1 else None))
    return out
ramp_text = lambda v: ','.join(f'{n}x{d}' if d else str(n) for n, d in ramp_steps(v))
RAMP_MIN = 3           # a day counts towards the next step only with this many emails sent and none bounced
def ramp_state(c, a):
    """(limit this account has earned, good sending days still needed for the next step, next limit)"""
    good = c.execute(f"select count(*) from (select sent_on from messages where account=? and sent_on<? and {COUNTED} group by sent_on having count(*)>=? and sum(status='bounced')=0)", (a['id'], today(), RAMP_MIN)).fetchone()[0]
    steps = ramp_steps(a['ramp'])
    for i, (n, d) in enumerate(steps):
        if d is None or good < d: return n, (d - good if d else 0), (steps[i + 1][0] if d else None)
        good -= d
def raise_limits(c):
    """Move warming-up accounts to the limit they have earned. Never lowers one; only while the account is active."""
    up = lambda: [(a['id'], ramp_state(c, a)[0], a['label']) for a in c.execute("select * from accounts where ramp<>'' and status='active'").fetchall() if ramp_state(c, a)[0] > (a['daily_limit'] or 0)]
    if up():
        with write(c):
            for i, n, name in up(): update(c, 'accounts', i, {'daily_limit': n}, f'{name}: daily limit raised to {n} automatically', auto=True)
def account_id(c, v):
    """An account by its id or by its address, so a script can say which email it used."""
    v = (v or '').strip(); r = c.execute("select id from accounts where id=? or (address<>'' and lower(address)=?) order by id=? desc, kind='email' desc", (v, v.lower(), v)).fetchone()
    return r[0] if r else v
def site_account(c, source):
    """The email a job site is signed in with; company forms are filled with the main Gmail."""
    if source == 'company site': return 'gmail-main' if c.execute("select 1 from accounts where id='gmail-main'").fetchone() else ''
    r = c.execute('select * from accounts where id=?', (source,)).fetchone()
    if not r: return ''
    if r['kind'] == 'linkedin': return r['id']
    m = c.execute("select id from accounts where kind='email' and lower(address)=?", ((r['address'] or '-').lower(),)).fetchone(); return m[0] if m else ''
def source_of(url):
    h = urlsplit(url).netloc.lower()
    for s in ('linkedin', 'naukri', 'hirist', 'instahyre', 'wellfound', 'cutshort', 'indeed', 'foundit', 'internshala'):
        if s in h: return s
    return 'company site' if h else ''

# ---------- changes: every one is recorded and can be undone ----------
def log(c, what, tbl='', row='', before=None, after=None, who=None):
    c.execute('insert into activity(at,who,what,tbl,row,before,after) values(?,?,?,?,?,?,?)', (now(), who or WHO, what, tbl, str(row),
              json.dumps(before) if before is not None else None, json.dumps(after) if after is not None else None))
def clean(c, t, f):
    cols = {r['name'] for r in c.execute(f'pragma table_info({t})')}
    bad = set(f) - cols
    if bad: raise Bad(f"unknown field {', '.join(sorted(bad))}; fields: {', '.join(sorted(cols - LOCKED))}")
    out = {}
    for k, v in f.items():
        v = v if isinstance(v, int) else ('' if v is None else str(v).strip())
        if k == 'tags': v = tidy_tags(v)
        if k == 'ramp' and v: v = ramp_text(v)
        if v and (t, k) in CHOICES and v not in CHOICES[t, k]: raise Bad(f"{k} must be one of: {', '.join(CHOICES[t, k])}")
        if v and k in DATES:
            try: dt.date.fromisoformat(v)
            except ValueError: raise Bad(f'{k} must be a date like {today()}')
        if k == 'account' and v: v = account_id(c, v)
        if k == 'account' and v and not c.execute('select 1 from accounts where id=?', (v,)).fetchone():
            raise Bad(f"unknown account {v}; accounts: {', '.join(r[0] for r in c.execute('select id from accounts'))}")
        if k in ('daily_limit', 'job', 'stop', 'sort') + (('company',) if t == 'runs' else ()) and not isinstance(v, int):
            if v and not v.isdigit(): raise Bad(f'{k} must be a whole number')
            v = int(v) if v else None
        out[k] = v
    return out
def gate(t, r, changed=()):
    """A command may be marked ready only when the work behind it was really checked."""
    if t != 'runs' or r['status'] != 'ready': return
    need = {'code': ('steps', 'explain', 'check1', 'check2', 'check3'), 'comment': ('link', 'paste_body', 'explain'), 'setup': ('steps', 'why')}[r['kind']]
    miss = [k for k in need if len((r[k] or '').strip()) < (30 if k.startswith('check') or k == 'explain' else 3)]
    if miss: raise Bad('not ready: fill in ' + ', '.join(miss))
def label(t, r):
    return {'jobs': lambda: f"{r['company']}: {r['role']}", 'people': lambda: r['name'] or r['company'] or f"person {r['id']}", 'tasks': lambda: r['title'],
            'accounts': lambda: r['label'], 'playbooks': lambda: r['title'], 'companies': lambda: r['name'], 'runs': lambda: r['title'], 'messages': lambda: f"message {r['id']}"}[t]()
def insert(c, t, f, what=None, quiet=False):
    f = clean(c, t, f); n = now(); cols = {r['name'] for r in c.execute(f'pragma table_info({t})')}
    f = {**f, 'updated': n, **({'created': n} if 'created' in cols else {})}
    i = c.execute(f"insert into {t}({','.join(f)}) values({','.join('?' * len(f))})", list(f.values())).lastrowid
    i = f.get('id', i)
    if t == 'runs': gate(t, c.execute('select * from runs where id=?', (i,)).fetchone())
    if not quiet:
        r = c.execute(f'select * from {t} where id=?', (i,)).fetchone(); log(c, what or f'Added {label(t, r)}', t, i, None, {k: r[k] for k in f if k != 'body'})
    return i
def update(c, t, i, f, what=None, seen=None, quiet=False, auto=False):
    old = c.execute(f'select * from {t} where id=?', (i,)).fetchone()
    if not old: raise Bad(f'no {t} row {i}')
    if seen and seen != old['updated']: raise Bad('This changed somewhere else since you opened it. Reopen it and try again.')
    f = {k: v for k, v in clean(c, t, f).items() if v != old[k]}
    if t == 'jobs' and f.get('url'): f['ukey'] = ukey(f['url'])
    if t == 'accounts' and 'daily_limit' in f and 'ramp' not in f and old['ramp'] and not auto: f['ramp'] = ''      # a limit set by hand wins
    if t == 'messages' and f.get('status') in ('bounced', 'skipped', *OVER) and old['follow_up_on']: f['follow_up_on'] = ''      # nothing to follow up
    if not f: return False
    if t == 'runs':
        if old['status'] == 'ready' and 'status' not in f and set(f) & {'steps', 'paste_title', 'paste_body'}: f['status'] = 'draft'      # changed after the checks: check again
        gate(t, {**dict(old), **f})
    c.execute(f"update {t} set {','.join(k + '=?' for k in f)},updated=? where id=?", [*f.values(), now(), i])
    if not quiet:
        w = what or f"{label(t, old)}: " + ', '.join(f"{k} → {str(v)[:60] or 'empty'}" for k, v in f.items())
        log(c, w, t, i, {k: old[k] for k in f}, f)
    return True
def undo(c, aid):
    a = c.execute('select * from activity where id=?', (aid,)).fetchone()
    if not a or not a['before'] or a['tbl'] not in TABLES.values(): raise Bad('that entry cannot be undone')
    b, f = json.loads(a['before']), json.loads(a['after'])
    r = c.execute(f"select * from {a['tbl']} where id=?", (a['row'],)).fetchone()
    if not r or any(r[k] != v for k, v in f.items()): raise Bad('it has been changed again since; edit it directly')
    update(c, a['tbl'], a['row'], b, f"Undid: {a['what'][:150]}")

# ---------- jobs ----------
def put_job(c, f, manual=False, quiet=False, stamp=True):
    f = {k: v for k, v in f.items() if v is not None}; url = f.get('url', '').strip()
    k = ukey(url) if url else 'nourl:' + ckey(f.get('company')) + ':' + re.sub(r'\W+', '', f.get('role', '').lower())
    if k == 'nourl::': raise Bad('a job needs url=, or company= and role=')
    old = c.execute('select * from jobs where ukey=?', (k,)).fetchone()
    if stamp and f.get('status') == 'applied' and not f.get('applied_on') and not (old and old['applied_on']): f['applied_on'] = today()
    if not old:
        return insert(c, 'jobs', {'source': source_of(url), **f, 'ukey': k}, quiet=quiet), 'added'
    f.pop('url', None)
    f = {a: b for a, b in f.items() if b != '' or manual}
    if not manual and old['status'] in LATE and f.get('status') and f['status'] not in LATE:
        for x in ('status', 'next_step'): f.pop(x, None)        # already applied: keep it
    return old['id'], 'updated' if update(c, 'jobs', old['id'], f, quiet=quiet) else 'unchanged'

# ---------- people and messages ----------
def find_person(c, *values, name='', company=''):
    for v in values:
        k, v = ident(v)
        if k:
            r = c.execute('select person from identities where kind=? and value=?', (k, v)).fetchone()
            if r: return r[0]
    if name and company:
        for r in c.execute('select id,company from people where lower(name)=?', (name.strip().lower(),)):
            if ckey(r['company']) == ckey(company): return r['id']
def put_person(c, name='', company='', role='', email='', linkedin='', phone='', note='', source='', quiet=False, **kw):
    ids = [x for x in (ident(email), ident(linkedin)) if x[0]] + ([('phone', re.sub(r'\D', '', str(phone)))] if phone else [])
    found = list(dict.fromkeys(r[0] for k, v in ids if k != 'phone' for r in c.execute('select person from identities where kind=? and value=?', (k, v))))
    if not found:
        p = find_person(c, name=name, company=company); found = [p] if p else []
    f = {k: v.strip() for k, v in dict(name=name, company=company, role=role, source=source).items() if v}
    if not found:
        if not (f or ids): raise Bad('a person needs a name, email or profile link')
        p = insert(c, 'people', {**f, **kw}, quiet=quiet)
    else:
        p = found[0]; old = c.execute('select * from people where id=?', (p,)).fetchone()
        for q in found[1:]: merge(c, p, q)
        fill = {k: v for k, v in f.items() if not old[k] or (k == 'name' and len(v) > len(old[k]) and v.lower().startswith(old[k].lower()))}
        update(c, 'people', p, {**fill, **kw}, quiet=quiet)
    for k, v in ids: c.execute('insert or ignore into identities values(?,?,?,?)', (k, v, p, note if k == 'email' else ''))
    return p
def merge(c, keep, drop):
    a, b = (c.execute('select * from people where id=?', (x,)).fetchone() for x in (keep, drop))
    c.execute('update identities set person=? where person=?', (keep, drop)); c.execute('update messages set person=? where person=?', (keep, drop))
    update(c, 'people', keep, {**{k: b[k] for k in ('name', 'company', 'role', 'source', 'tags', 'phone') if not a[k]}, 'stop': a['stop'] | b['stop'],
                               'notes': '\n'.join(x for x in (a['notes'], b['notes']) if x)}, quiet=True)
    c.execute('delete from people where id=?', (drop,)); log(c, f"Joined two records of the same person: {a['name'] or b['name']}", 'people', keep)
def history(c, p): return c.execute("select * from messages where person=? and status in (%s) order by sent_on,id" % ','.join('?' * len(OUT)), (p, *OUT)).fetchall()
def follow_date(c, p, channel, day):
    n = sum(1 for m in history(c, p) if m['status'] == 'sent')      # plan: first message, follow-up at 4-5 days, last nudge, then stop
    return plus(day, 4 if channel == 'linkedin' and n == 0 else 5) if n < 2 else ''
def add_sent(c, to, account, name='', company='', role='', kind='', batch='', subject='', body='', file='', job=None, day='', status='sent', notes='', quiet=False):
    k, v = ident(to); account = account_id(c, account)
    a = c.execute('select * from accounts where id=?', (account,)).fetchone()
    if not a: raise Bad(f"say which account it went from: {', '.join(r[0] for r in c.execute('select id from accounts'))}")
    if not k: raise Bad('to= must be an email address or a LinkedIn profile link')
    if a['kind'] not in ('email', 'linkedin'): raise Bad(f"{a['label']} is a {a['kind']}, not an account messages are sent from")
    if a['kind'] == 'email' and k != 'email': raise Bad('an email account needs an email address in to=')
    channel = a['kind']
    p = put_person(c, name, company, role, email=v if k == 'email' else '', linkedin='li:' + v if k == 'linkedin' else '', quiet=True)
    day = day or today(); who = c.execute('select * from people where id=?', (p,)).fetchone(); past = history(c, p)
    same = [m for m in past if m['sent_on'] == day and m['channel'] == channel and m['account'] == account and (not kind or m['kind'] == kind)]
    if same and not body and not batch: return same[-1]['id']      # the same send reported twice
    f = dict(channel=channel, account=account, kind=kind or ('followup' if past else 'cold'), status=status, sent_on=day, sent_at=now()[:19] if day == today() else '', subject=subject, body=body, file=file, batch=batch,
             job=job, notes=notes, follow_up_on=follow_date(c, p, channel, day) if status == 'sent' else '')
    auto = [x for x, yes in (('referral', f['kind'] == 'referral'), ('founder', re.search(r'founder', who['role'] or '', re.I))) if yes]
    update(c, 'people', p, {'tags': ', '.join([who['tags'], *auto])}, quiet=True)
    c.execute("update messages set follow_up_on='' where person=?", (p,))
    d = c.execute("select id from messages where person=? and status='draft' and channel=?", (p, channel)).fetchone()
    what = f"{'Messaged' if channel == 'linkedin' else 'Emailed'} {who['name'] or v} from {a['label']}"
    if d: update(c, 'messages', d['id'], {a: b for a, b in f.items() if b not in ('', None) or a == 'follow_up_on'}, what, quiet=quiet); return d['id']
    c.execute('insert into messages(person) values(?)', (p,)); i = c.execute('select last_insert_rowid()').fetchone()[0]
    c.execute('update messages set created=? where id=?', (now(), i)); update(c, 'messages', i, f, quiet=True)
    if not quiet: log(c, what, 'messages', i)
    return i
STARTED = 'Send started, not confirmed. Look in the sent folder before writing again.'
def sending(c, **f):
    """Recorded before the click: if the script dies, the person still counts as contacted and is not written to twice."""
    return add_sent(c, **{**f, 'status': 'uncertain', 'notes': STARTED})
def confirm(c, i):
    m = c.execute('select * from messages where id=?', (i,)).fetchone()
    if not m: raise Bad(f'no message {i}')
    if m['status'] != 'uncertain': return i
    update(c, 'messages', i, dict(status='sent', follow_up_on=follow_date(c, m['person'], m['channel'], m['sent_on']), notes=m['notes'].replace(STARTED, '').strip()), quiet=True)
    log(c, f"Confirmed sent: {c.execute('select name from people where id=?', (m['person'],)).fetchone()[0] or 'message ' + str(i)}", 'messages', i); return i
def reply(c, p, status='replied', note=''):
    ms = history(c, p)
    if not ms: raise Bad('no message to this person is recorded')
    m = ms[-1]; update(c, 'messages', m['id'], {'status': status, 'follow_up_on': '', **({'notes': (m['notes'] + '\n' + note).strip()} if note else {})},
                       f"{c.execute('select name from people where id=?', (p,)).fetchone()[0] or 'They'} {status}" + (f': {note[:100]}' if note else ''))
    c.execute("update messages set follow_up_on='' where person=?", (p,))
def check(c, q):
    """Everything known about contacting this person or company, across all accounts."""
    k, v = ident(q); exact = find_person(c, q) if k else None
    rows = [exact] if exact else [] if k else [r[0] for r in c.execute("select id from people where lower(name) like ?", (f'%{v.lower()}%',))]
    people = [c.execute('select * from people where id=?', (p,)).fetchone() for p in rows]
    key = ckey(people[0]['company']) if len(people) == 1 and people[0]['company'] else ckey(v) if not k else ''
    mates = [r for r in c.execute("select * from people where company<>''") if key and len(key) > 2 and ckey(r['company']) == key and r['id'] not in rows]
    return [(p, history(c, p['id'])) for p in people], [(p, h) for p in mates if (h := history(c, p['id']))]

# ---------- what needs doing ----------
def targets(c):
    """Companies being tracked, each with the last message to anyone there."""
    ms = [(ckey(m['company']), m) for m in c.execute("select m.*,p.name,p.company from messages m join people p on p.id=m.person where p.company<>'' and m.status in (%s) order by m.sent_on,m.id" % ','.join('?' * len(OUT)), OUT)]
    same = lambda a, b: a == b or min(len(a), len(b)) >= 5 and (a in b or b in a)      # "Bolna" and "Bolna AI" are one company
    rows = c.execute("select * from companies where track<>''").fetchall()
    return [{**dict(r), 'last': next((dict(m) for k, m in reversed(ms) if k and same(k, r['ckey'])), None)} for r in sorted(rows, key=lambda r: (r['track'] == 'closed', -TRACK.index(r['track']), r['name'].lower()))]

def due(c):
    t = today(); out = []; twin = twins(c)
    def add(rank, group, title, why, **kw):
        if kw['tbl'] == 'jobs' and (kw['id'] in twin or any(x['tbl'] == 'jobs' and x['id'] == kw['id'] for x in out)): return
        out.append(dict(rank=rank, group=group, title=title, why=why, **kw))
    for r in c.execute("select * from tasks where status='open'"):
        late = r['due'] and r['due'] <= t
        add(0 if late else 1.5, 'Your tasks' if r['who'] == 'me' else 'Asked of Claude', r['title'], r['why'], due=r['due'], tbl='tasks', id=r['id'], link=r['link'])
    for r in c.execute("select * from jobs where deadline<>'' and deadline>=? and deadline<=? and status in ('lead','found','referral-pending','referral_promised','needs-user')", (t, plus(t, 5))):
        add(0, 'Closing soon', f"{r['company']}: {r['role']}", r['next_step'], due=r['deadline'], tbl='jobs', id=r['id'], link=r['url'])
    for r in c.execute("select * from runs where status in ('ready','failed') order by id"):
        add(0, 'Run these yourself', r['title'], r['why'] if r['status'] == 'ready' else 'It failed: ask your agent to look', tbl='runs', id=r['id'], link=r['link'])
    replied = {r[0] for r in c.execute("select person from messages where status in (%s)" % ','.join('?' * len(OVER)), OVER)}
    for r in c.execute("""select m.*,p.name,p.company,p.stop from messages m join people p on p.id=m.person
                          where m.status='sent' and m.follow_up_on<>'' and m.follow_up_on<=? order by m.follow_up_on""", (t,)):
        if r['person'] not in replied and not r['stop']:
            add(1, 'Follow up', f"{r['name'] or 'Unnamed'}{' (' + r['company'] + ')' if r['company'] else ''}", f"{r['channel']} on {r['sent_on']}, no reply recorded", due=r['follow_up_on'], tbl='messages', id=r['id'], person=r['person'])
    for r in c.execute("""select m.*,p.name,p.company from messages m join people p on p.id=m.person where m.status='promised'"""):
        add(1, 'Referral promised', f"{r['name']} ({r['company']})", r['notes'], tbl='messages', id=r['id'], person=r['person'])
    for r in c.execute("select m.*,p.name,p.company from messages m join people p on p.id=m.person where m.status='uncertain' or (m.status='sent' and m.account='' and m.sent_on>='2026-12-19')"):
        add(0, 'Check these sends', f"{r['name'] or r['company'] or 'Unnamed'}", 'Not confirmed: look in the sent folder, then set the state to sent or skipped' if r['status'] == 'uncertain' else 'No account recorded: choose the one it went from', tbl='messages', id=r['id'], person=r['person'])
    wait = plus(t, -2)
    for j in c.execute("select * from jobs where status in ('found','referral-pending')"):
        ms = [m for m in c.execute("select m.*,p.company from messages m join people p on p.id=m.person where m.kind='referral' and m.status in ('sent','replied')") if ckey(m['company']) == ckey(j['company'])]
        if ms and min(m['sent_on'] for m in ms) <= wait: add(1, 'Apply directly', f"{j['company']}: {j['role']}", 'No referral after 2 days', tbl='jobs', id=j['id'], link=j['url'])
    for r in c.execute("select * from jobs where status in ('needs-user','unverified','failed') order by updated desc"):
        add(2, 'Finish or check application', f"{r['company']}: {r['role']}", r['next_step'] or r['status'], tbl='jobs', id=r['id'], link=r['url'])
    for r in targets(c):
        if r['track'] == 'to-contact' and not r['last']: add(2, 'Target companies', r['name'], r['next_step'] or 'Not contacted yet', tbl='companies', id=r['id'], link=r['repo'])
    return sorted(out, key=lambda x: (x['rank'], x.get('due') or '9'))
def usage(c):
    t = today(); m = dict(c.execute(f"select account,count(*) from messages where sent_on=? and {COUNTED} group by account", (t,)).fetchall())
    s = dict(c.execute("select source,count(*) from jobs where applied_on=? group by source", (t,)).fetchall())
    return {'messages': m, 'applications': s, 'applied_total': sum(s.values()), 'apply_limit': APPLY_LIMIT}

def daily(c, a='', b='9', account=''):
    """{day: {account: messages, 'applications': n}} for the days a..b"""
    out = {}
    for d, k, n in c.execute(f"select sent_on,account,count(*) from messages where {COUNTED} and sent_on between ? and ? and (?='' or account=?) group by 1,2", (a, b, account, account)): out.setdefault(d, {})[k or 'not recorded'] = n
    for d, n in c.execute("select applied_on,count(*) from jobs where applied_on between ? and ? and applied_on<>'' and (?='' or account=?) group by 1", (a, b, account, account)): out.setdefault(d, {})['applications'] = n
    return out
def account_info(c, v):
    a = c.execute('select * from accounts where id=?', (account_id(c, v),)).fetchone()
    if not a: raise Bad(f"unknown account {v}; accounts: {', '.join(r[0] for r in c.execute('select id from accounts'))}")
    n = usage(c)['applications' if a['kind'] == 'job site' else 'messages'].get(a['id'], 0)
    return {**{k: a[k] for k in ('id', 'label', 'kind', 'address', 'status', 'daily_limit')}, 'profile': os.path.expanduser(a['profile'] or ''), 'sent_today': n, 'left': 0 if a['status'] == 'paused' else None if a['daily_limit'] is None else max(0, a['daily_limit'] - n), 'ramp': a['ramp']}

# ---------- files the older scripts read: written from here, and edits made there are read back first ----------
FILES = {'jobs': JS / 'tracker/jobs.csv', 'emails': JS / 'tracker/emails.csv', 'referrals': JS / 'outreach/referrals.json'}
JOB_COLS = 'company role area mode status resume applied_on next_step url posted_on'.split()
MAIL_COLS = 'company name role email status resume sent_on follow_up_on'.split()
def as_csv(cols, rows):
    s = io.StringIO(newline=''); w = csv.DictWriter(s, cols); w.writeheader(); w.writerows(rows); return s.getvalue()
def addr(c, p):
    d = {}
    for r in c.execute('select kind,value from identities where person=? order by rowid desc', (p,)): d[r['kind']] = r['value']
    return d
def render(c):
    mails, refs = [], []
    for r in c.execute("select m.*,p.name,p.company,p.role from messages m join people p on p.id=m.person where m.status not in ('draft','earlier') order by m.id"):
        a = addr(c, r['person'])
        if r['kind'] == 'referral':
            refs.append({'name': r['name'], 'company': r['company'], 'url': 'https://www.linkedin.com/in/' + a['linkedin'] + '/' if 'linkedin' in a else '', 'sent_on': r['sent_on'], 'status': r['status'], 'note': r['notes']})
        else:
            s = 'no-open-role' if r['status'] == 'skipped' else 'linkedin-sent' if r['channel'] == 'linkedin' and r['status'] == 'sent' else r['status']
            mails.append({'company': r['company'], 'name': r['name'], 'role': r['role'], 'email': a.get('email') or ('li:' + a['linkedin'] if 'linkedin' in a else ''), 'status': s,
                          'resume': r['file'], 'sent_on': r['sent_on'], 'follow_up_on': r['follow_up_on']})
    jobs = [{k: r[k] for k in JOB_COLS} for r in c.execute("select * from jobs where url<>'' and status not in ('lead','failed') order by id")]
    return {'jobs': as_csv(JOB_COLS, jobs), 'emails': as_csv(MAIL_COLS, mails), 'referrals': json.dumps(refs, indent=1, ensure_ascii=False)}
sha = lambda s: hashlib.sha256(s.encode()).hexdigest()
def files(c):
    """Refresh the old files. If something else edited one, read that in first and keep a copy."""
    with (DB.parent / '.files.lock').open('w') as k:
        fcntl.flock(k, fcntl.LOCK_EX)
        for n, p in FILES.items():
            if not p.exists(): continue
            s = p.read_bytes().decode(); h = c.execute('select v from meta where k=?', ('file:' + n,)).fetchone()
            if h and h[0] != sha(s):
                b = DB.parent / 'backup'; b.mkdir(exist_ok=True); (b / f"{n}.edited-{dt.datetime.now():%Y%m%d-%H%M%S}{p.suffix}").write_text(s)
                with write(c): READ[n](c, s); log(c, f'Read changes made directly in {p.name}')
        for n, s in render(c).items():
            p = FILES[n]
            if not p.parent.exists(): continue
            if not p.exists() or p.read_bytes().decode() != s:
                t = p.with_name(p.name + '.tmp'); t.write_bytes(s.encode()); t.replace(p)
            c.execute('insert or replace into meta values(?,?)', ('file:' + n, sha(s)))
def read_jobs(c, s):
    for r in csv.DictReader(io.StringIO(s)):
        if r.get('url') or r.get('company'): put_job(c, {k: r.get(k) or '' for k in JOB_COLS}, stamp=False)   # never invent a date
def guess_account(r): return 'linkedin' if r['status'].startswith('linkedin') or r['email'].startswith('li:') else ''
def read_emails(c, s):
    for r in csv.DictReader(io.StringIO(s)):
        k, _ = ident(r['email']); p = find_person(c, r['email'], name=r['name'], company=r['company'])
        if not p and not r['email'] and r['name']: p = next((x[0] for x in c.execute('select id from people where lower(name)=?', (r['name'].lower(),))), None)
        if not p: p = put_person(c, r['name'], r['company'], r['role'], email=r['email'] if k == 'email' else '', linkedin=r['email'] if k == 'linkedin' else '', quiet=True)
        ch = 'linkedin' if guess_account(r) else 'email'
        st = {'linkedin-sent': 'sent', 'no-open-role': 'skipped'}.get(r['status'], r['status'])
        if st not in MSG_STATUS: st = 'uncertain'
        old = [m for m in c.execute("select * from messages where person=? and kind<>'referral' and status not in ('draft','earlier')", (p,)) if m['sent_on'] == r['sent_on'] and (ch == m['channel'] or st != 'sent')]
        f = dict(status=st, file=r['resume'] or '', sent_on=r['sent_on'] or '', follow_up_on=(r['follow_up_on'] or '') if st == 'sent' else '')
        if old: update(c, 'messages', old[-1]['id'], f)
        else: insert_message(c, p, channel=ch, account=guess_account(r), **f)
def read_referrals(c, s):
    for r in json.loads(s):
        p = put_person(c, r['name'], r['company'], linkedin=r.get('url') or '', quiet=True)
        old = c.execute("select * from messages where person=? and kind='referral' order by id desc", (p,)).fetchone()
        note = r.get('note') or ''; mail = 'email to' in note
        f = dict(status=r['status'] if r['status'] in MSG_STATUS else 'sent', sent_on=r['sent_on'], notes=note)
        if old: update(c, 'messages', old['id'], f)
        else: insert_message(c, p, channel='email' if mail else 'linkedin', account='' if mail else 'linkedin', kind='referral', follow_up_on=plus(r['sent_on'], 4) if f['status'] == 'sent' else '', **f)
        for e in re.findall(r'[\w.+-]+@[\w-]+\.[\w.]*\w', note): c.execute("insert or ignore into identities values('email',?,?,?)", (e.lower(), p, ''))
READ = {'jobs': read_jobs, 'emails': read_emails, 'referrals': read_referrals}
def insert_message(c, p, **f):
    i = c.execute('insert into messages(person,created) values(?,?)', (p, now())).lastrowid; update(c, 'messages', i, f, quiet=True); return i

# ---------- results written by the apply scripts and the older dashboard ----------
LEDGERS = {'company/ledger.jsonl': '', 'autoapply/ledger.jsonl': ''}
STATE = {'applied': 'applied', 'needs-answer': 'needs-user', 'captcha': 'needs-user', 'needs-code': 'needs-user', 'unverified': 'unverified', 'failed': 'failed',
         'ineligible': 'ineligible', 'already': 'applied', 'external': 'found', 'submitting': 'unverified'}
def ledgers(c):
    n = 0
    for f in LEDGERS:
        last = {}
        p = JS / f
        for l in p.read_text().splitlines() if p.exists() else []:
            try: r = json.loads(l); last[ukey(r['url'])] = r if not (last.get(ukey(r['url']), {}).get('state') == 'applied') else last[ukey(r['url'])]
            except (ValueError, KeyError): continue                       # half-written line
        for k, r in last.items():
            if r['state'] not in STATE: continue
            old = c.execute('select * from jobs where ukey=?', (k,)).fetchone()
            if r['state'] == 'submitting' and dt.datetime.now() - dt.datetime.fromisoformat(r['at']) < dt.timedelta(minutes=30): continue   # still running
            why = 'Submission was cut off: check on the site if it went through' if r['state'] == 'submitting' else r.get('why', '')[:400]
            if old:
                f = {'proof': why} if r['state'] == 'applied' and not old['proof'] else {}
                if r['state'] == 'applied' and not old['account'] and c.execute("select 1 from accounts where id='gmail-main'").fetchone(): f['account'] = 'gmail-main'
                if f: n += update(c, 'jobs', old['id'], f, quiet=True)
            else:
                put_job(c, dict(url=r['url'], company=r['company'], role=r['title'], status=STATE[r['state']], next_step='' if r['state'] == 'applied' else why,
                                account=site_account(c, source_of(r['url'])) if r['state'] == 'applied' else '', proof=why if r['state'] == 'applied' else '', applied_on=r['at'][:10] if r['state'] == 'applied' else ''), quiet=True); n += 1
    return n
def put_company(c, name, **f):
    k = ckey(name)
    if not k: return 0
    f = {a: str(b).strip() for a, b in f.items() if b and str(b).strip().upper() != 'NOT FOUND'}
    old = c.execute('select * from companies where ckey=?', (k,)).fetchone()
    if not old: insert(c, 'companies', {'name': name.strip(), 'ckey': k, **f}, quiet=True); return 1
    return int(update(c, 'companies', old['id'], {a: b for a, b in f.items() if not old[a]}, quiet=True))
def sync(c, excel=True):
    with write(c):
        a, b = ledgers(c), 0
        if a or b: log(c, f'Sync: {a} application results, {b} leads or companies')
    files(c)
    bk = DB.parent / 'backup'; bk.mkdir(exist_ok=True, mode=0o700); f = bk / f'portal-{today()}.db'
    if not f.exists():
        os.close(os.open(f, os.O_CREAT | os.O_RDWR, 0o600)); d = sqlite3.connect(f); c.backup(d); d.close()
        for x in sorted(bk.glob('portal-*.db'))[:-14]: x.unlink()
    if excel and (JS / 'build_tracker.py').exists():
        r = subprocess.run([JS / '.venv/bin/python', JS / 'build_tracker.py'], capture_output=True, text=True)
        if r.returncode: print('Excel copy not refreshed:', r.stderr[-200:])
    return a, b

# ---------- what the older scripts call through job-search/track.py ----------
def legacy(c, t, f):
    if t == 'jobs':
        if f.get('status') == 'applied' and not f.get('account'):          # the apply scripts use one known email per site
            old = c.execute('select account from jobs where ukey=?', (ukey(f['url']),)).fetchone() if f.get('url') else None
            if not (old and old[0]): f = {**f, 'account': site_account(c, source_of(f.get('url', '')))}
        return put_job(c, f)[1]
    s, to = f.get('status', ''), f.get('email', '')
    if s in ('sent', 'linkedin-sent'):
        acc = f.get('account') or ('linkedin' if s == 'linkedin-sent' else '')
        if acc: add_sent(c, to, acc, f.get('name', ''), f.get('company', ''), f.get('role', ''), file=f.get('resume', ''), day=f.get('sent_on', '')); return 'recorded'
        k, _ = ident(to); p = put_person(c, f.get('name', ''), f.get('company', ''), f.get('role', ''), email=to if k == 'email' else '', linkedin=to if k == 'linkedin' else '', quiet=True); day = f.get('sent_on') or today()
        insert_message(c, p, channel='email', status='sent', sent_on=day, follow_up_on=f.get('follow_up_on') or plus(day, 5), file=f.get('resume', ''), notes='Sending account was not recorded')
        log(c, f"Emailed {f.get('name') or to}; the sending account was not recorded", 'people', p); return 'recorded'
    p = find_person(c, to) or put_person(c, f.get('name', ''), f.get('company', ''), f.get('role', ''), email=to if ident(to)[0] == 'email' else '', linkedin=to if ident(to)[0] == 'linkedin' else '')
    if s in ('replied', 'bounced', 'closed', 'declined'): reply(c, p, s)
    return 'saved'
def notify(title, text):
    """A desktop notification on macOS or Linux."""
    if sys.platform == 'darwin':
        cmd = ['osascript', '-e', 'on run a', '-e', 'display notification (item 2 of a) with title (item 1 of a)', '-e', 'end run', title, text]
    else: cmd = ['notify-send', '-u', 'critical', title, text]
    try: subprocess.run(cmd)
    except FileNotFoundError: pass
def remind(c):
    d = [x for x in due(c) if x['rank'] < 2 and (x['group'] != 'Referral promised')]
    if d: notify(f'Job search: {len(d)} due today', '\n'.join(f"{x['group']}: {x['title']}" for x in d[:8]) + f'\nhttp://127.0.0.1:{PORT}')
    return d

# ---------- command line ----------
def pairs(a):
    bad = [x for x in a if '=' not in x]
    if bad: raise Bad(f'expected field=value, got: {bad[0]}')
    return dict(x.split('=', 1) for x in a)
def say_person(c, p, h, pre=''):
    a = addr(c, p['id']); print(f"{pre}#{p['id']} {p['name'] or '(no name)'} | {p['company']} | {', '.join(a.values())}{' | DO NOT CONTACT' if p['stop'] else ''}")
    for m in h: print(f"{pre}   {m['sent_on'] or 'earlier'} {m['channel']} {m['kind']} from {m['account'] or 'unknown account'}: {m['status']}{' | ' + m['notes'][:160] if m['notes'] else ''}")
def main(a):
    if not a or a[0] in ('-h', '--help', 'help'): print(__doc__); return 0
    cmd, a = a[0], a[1:]
    if cmd == 'serve': import web; return web.serve(int(a[0]) if a else PORT)
    c = connect(); raise_limits(c)
    if cmd == 'today':
        g = None
        for x in sorted(due(c), key=lambda x: (x['rank'], x['group'])):
            if x['group'] != g: g = x['group']; print(f'\n{g}')
            print(f"  [{'company' if x['tbl'] == 'companies' else x['tbl'][:-1]} {x['id']}] {x['title']}{' | due ' + x['due'] if x.get('due') else ''}{' | ' + x['why'][:110] if x['why'] else ''}")
        u = usage(c); print('\nSent today:', u['messages'] or 'nothing', '| Applied today:', u['applied_total'])
        for r in c.execute("select * from accounts where daily_limit is not null or kind='email'"): print(f"  {r['id']}: {u['applications' if r['kind'] == 'job site' else 'messages'].get(r['id'], 0)}{'/' + str(r['daily_limit']) if r['daily_limit'] is not None else ''}")
    elif cmd == 'stats':
        w = a[0] if a else '7'
        try:
            if w == 'all': x, y = '', '9'
            elif w == 'today' or w.isdigit(): x, y = plus(today(), 1 - (1 if w == 'today' else max(1, int(w)))), today()
            else: x, _, y = w.partition('..'); y = y or x; [dt.date.fromisoformat(z) for z in (x, y)]
        except ValueError: raise Bad('stats today, 7, 30, all, a date like 2026-12-19, or 2026-12-01..2026-12-19')
        d = daily(c, x, y, account_info(c, a[1])['id'] if a[1:] else ''); cols = [r[0] for r in c.execute("select id from accounts where kind in ('linkedin','email')")] + ['not recorded', 'applications']
        cols = [k for k in cols if any(k in v for v in d.values())]
        if not d: print('Nothing sent in that time.'); return 0
        print('day        ' + ''.join(f'{k:>17}' for k in cols) + f"{'messages':>10}")
        rows = [(k, d[k]) for k in sorted(d, reverse=True)]; rows.append(('total', {k: sum(v.get(k, 0) for v in d.values()) for k in cols}))
        for k, v in rows: print(f'{k:<11}' + ''.join(f'{v.get(q, 0):>17}' for q in cols) + f"{sum(n for q, n in v.items() if q != 'applications'):>10}")
    elif cmd == 'runs':
        for r in c.execute("select r.*,c.name from runs r left join companies c on c.id=r.company order by r.status not in ('ready','failed'),r.id desc"): print(f"run {r['id']} | {r['status']} | {r['name'] or ''} | {r['title']}{' | ' + r['result'][:200] if r['result'] else ''}")
    elif cmd == 'targets':
        for r in targets(c): print(f"{r['track']:<13}company {r['id']:<5}{r['name']} | {r['area']} | {'last message ' + r['last']['sent_on'] + ' (' + r['last']['status'] + ')' if r['last'] else 'not contacted'}\n{'':13}repo: {r['repo']}\n{'':13}hiring: {r['hiring']}\n{'':13}next: {r['next_step']}")
    elif cmd == 'account':
        if not a: raise Bad('account <id or address>')
        print(json.dumps(account_info(c, a[0])))
    elif cmd == 'playbook':
        rows = c.execute('select * from playbooks order by sort').fetchall(); want = [r for r in rows if a and a[0] in r['id']]
        if not want: [print(f"{r['id']:18} {r['title']} | {r['asks']}") for r in rows]; return 1 if a else 0
        for r in [x for x in rows if x['id'] == 'always' and x not in want] + want: print('\n## ' + r['title'] + ''.join(f"\n{k.upper()}: {r[k]}" for k in ('asks', 'skill', 'steps', 'tools', 'limits', 'approval', 'lessons') if r[k]))
    elif cmd == 'check':
        if not a: raise Bad('check who?')
        hit, mates = check(c, ' '.join(a)); stop = False
        for p, h in hit: say_person(c, p, h); stop |= bool(h) or bool(p['stop'])
        if mates: print('Others contacted at the same company:'); [say_person(c, p, h, '  ') for p, h in mates]
        if not stop: print('Not contacted before, as far as the portal knows.')
        return 3 if stop else 0
    elif cmd == 'find':
        q = f"%{' '.join(a).lower()}%"
        for r in c.execute("select * from jobs where lower(company||' '||role||' '||url||' '||notes) like ?", (q,)): print(f"job {r['id']} | {r['company']} | {r['role']} | {r['status']} {r['applied_on']} | {r['next_step'][:80]} | {r['url']}")
        for r in c.execute("select distinct p.* from people p left join identities i on i.person=p.id where lower(p.name||' '||p.company||' '||p.notes||' '||p.tags||' '||p.phone||' '||coalesce(i.value,'')) like ?", (q,)).fetchall(): say_person(c, r, history(c, r['id']), 'person ')
        for r in c.execute("select * from companies where lower(name||' '||about||' '||founders) like ?", (q,)): print(f"company {r['id']} | {r['name']} | {r['site']} | {r['about'][:80]}")
    elif cmd in ('add', 'set', 'sent', 'sending', 'confirm', 'replied', 'undo'):
        with write(c):
            if cmd == 'add':
                t, f = (a[0] if a else ''), pairs(a[1:])
                if t == 'job': i, w = put_job(c, f); t2 = twins(c).get(i); print(w, 'job', i, *([f'| already applied to the same role as job {t2}'] if t2 else []))
                elif t == 'person': print('person', put_person(c, **f))
                elif t in TABLES and t != 'message': print('added', t, insert(c, TABLES[t], {**f, **({'ckey': ckey(f.get('name'))} if t == 'company' else {})}))
                else: raise Bad('add what? job, person, task, account, playbook, company, run')
            elif cmd == 'set':
                if len(a) < 3 or a[0] not in TABLES: raise Bad('set <' + '|'.join(TABLES) + '> <id> field=value')
                print('saved' if update(c, TABLES[a[0]], a[1], pairs(a[2:])) else 'no change')
            elif cmd == 'sent': f = pairs(a); print('message', add_sent(c, f.pop('to', ''), f.pop('account', ''), **f))
            elif cmd == 'sending': print('message', sending(c, **pairs(a)))
            elif cmd == 'confirm':
                if not a or not a[0].isdigit(): raise Bad('confirm <message id>')
                print('message', confirm(c, int(a[0])))
            elif cmd == 'replied':
                p = find_person(c, a[0]) or (int(a[0]) if a[0].isdigit() else None)
                if not p: raise Bad('person not found')
                f = pairs(a[1:]); reply(c, p, f.get('status', 'replied'), f.get('note', '')); print('recorded; follow-ups stopped')
            else: undo(c, a[0]); print('undone')
        files(c)
    elif cmd == 'remind': sync(c); [print(x['group'], '|', x['title']) for x in remind(c)]
    elif cmd == 'sync': print('%d application results, %d leads or companies' % sync(c))
    else: raise Bad(f'unknown command {cmd}; run portal.py help')
    return 0
if __name__ == '__main__':
    try: sys.exit(main(sys.argv[1:]))
    except (Bad, TypeError) as e: sys.exit(f'Error: {e}')
