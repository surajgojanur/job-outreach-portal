"""Local web page for portal.py. Listens on this computer only."""
import json, mimetypes, traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit
import portal as P
OPEN = {'.pdf', '.png', '.md', '.xlsx'}

def everything(c):
    P.raise_limits(c)
    q = lambda s: [dict(r) for r in c.execute(s)]
    d = {t: q(f'select * from {t}') for t in ('jobs', 'people', 'messages', 'accounts', 'tasks', 'companies', 'runs')}
    for a in d['accounts']:
        if a['ramp']: n, need, nxt = P.ramp_state(c, a); a['ramp_note'] = f"goes to {nxt} a day after {need} more good sending day{'s' * (need != 1)}" if nxt else 'fully warmed up'
    d['playbooks'] = q('select * from playbooks order by sort'); d['identities'] = q('select * from identities')
    d['activity'] = q('select id,at,who,what,tbl,row,before is not null as can_undo from activity order by id desc limit 300')
    d.update(targets={t['id']: t['last'] for t in P.targets(c)}, track=P.TRACK, run_status=P.RUN_STATUS, due=P.due(c), usage=P.usage(c), twins=P.twins(c), today=P.today(), version=version(c), job_status=P.JOB_STATUS, msg_status=P.MSG_STATUS)
    f = [p for g in ('job-search/company/resumes/*/*.pdf', 'job-search/resumes/*/*.pdf', 'job-search/*.xlsx', 'job-search/company/*.md', 'job-search/*.md', 'linkedin-automation/*.md') for p in P.ROOT.glob(g)]
    d['files'] = [str(p.relative_to(P.ROOT)) for p in sorted(f)]
    return d
version = lambda c: c.execute('select coalesce(max(id),0) from activity').fetchone()[0]

def act(c, a, f):
    if a == 'sync': return {'result': P.sync(c)}
    with P.write(c):
        if a == 'save':
            if f['table'] not in P.TABLES.values(): raise P.Bad('unknown table')
            v = {k: x for k, x in f['fields'].items() if k not in P.LOCKED}
            P.update(c, f['table'], f['id'], v, seen=f.get('seen')); r = f['id']
        elif a == 'job': r = P.put_job(c, f['fields'], manual=True)[0]
        elif a == 'person': r = P.put_person(c, **f['fields'])
        elif a == 'task': r = P.insert(c, 'tasks', f['fields'])
        elif a == 'sent': r = P.add_sent(c, **f['fields'])
        elif a == 'reply': r = P.reply(c, f['person'], f.get('status', 'replied'), f.get('note', ''))
        elif a == 'confirm': r = P.confirm(c, f['id'])
        elif a == 'undo': r = P.undo(c, f['id'])
        else: raise P.Bad('unknown action')
    P.files(c); return {'result': r}

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def out(self, code, body, kind='application/json'):
        b = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        for k, v in {'Content-Type': kind, 'Content-Length': len(b), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
                     'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'"}.items(): self.send_header(k, str(v))
        self.end_headers(); self.wfile.write(b)
    def ours(self):          # other web pages must not be able to read or change the portal
        port = self.server.server_address[1]
        return self.headers.get('Host') in (f'127.0.0.1:{port}', f'localhost:{port}')
    def run_(self, fn):
        c = None
        try: c = P.connect(); self.out(200, fn(c))
        except (P.Bad, KeyError, TypeError, ValueError) as e: self.out(400, {'error': str(e)})
        except Exception as e: traceback.print_exc(); self.out(500, {'error': f'{type(e).__name__}: {e}'})
        finally: c and c.close()
    def do_GET(self):
        if not self.ours(): return self.out(403, {'error': 'local use only'})
        u = urlsplit(self.path)
        if u.path == '/': return self.out(200, (P.HERE / 'index.html').read_bytes(), 'text/html; charset=utf-8')
        if u.path == '/app.js': return self.out(200, (P.HERE / 'app.js').read_bytes(), 'text/javascript; charset=utf-8')
        if u.path == '/style.css': return self.out(200, (P.HERE / 'style.css').read_bytes(), 'text/css; charset=utf-8')
        if u.path == '/api/all': return self.run_(everything)
        if u.path == '/api/version': return self.run_(lambda c: {'version': version(c), 'today': P.today()})
        if u.path == '/file':
            rel = parse_qs(u.query).get('p', [''])[0]; p = (P.ROOT / rel).resolve()
            if p.is_relative_to(P.ROOT.resolve()) and p.suffix in OPEN and p.is_file() and not any(x.startswith('.') for x in p.relative_to(P.ROOT.resolve()).parts):
                return self.out(200, p.read_bytes(), 'text/plain; charset=utf-8' if p.suffix == '.md' else mimetypes.guess_type(p.name)[0] or 'application/octet-stream')
        self.out(404, {'error': 'not found'})
    def do_POST(self):
        if not self.ours() or self.headers.get('X-Portal') != '1': return self.out(403, {'error': 'local use only'})
        n = int(self.headers.get('Content-Length') or 0)
        if n > 1_000_000: return self.out(413, {'error': 'too large'})
        raw = self.rfile.read(n)
        self.run_(lambda c: act(c, urlsplit(self.path).path.removeprefix('/api/'), json.loads(raw or b'{}')))

def serve(port):
    P.WHO = 'me'; s = ThreadingHTTPServer(('127.0.0.1', port), H); s.daemon_threads = True
    print(f'http://127.0.0.1:{port}', flush=True)
    try: s.serve_forever()
    except KeyboardInterrupt: pass
