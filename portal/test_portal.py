#!/usr/bin/env python3
"""python3 test_portal.py   uses a temporary folder; never touches the real portal"""
import csv, json, os, tempfile, threading, unittest, urllib.error, urllib.request
from pathlib import Path
T = Path(tempfile.mkdtemp()); os.environ.update(PORTAL_ROOT=str(T / 'internships'), PORTAL_DB=str(T / 'p/portal.db'), PORTAL_TODAY='2026-12-19', PORTAL_WHO='test')
import portal as P, web
TR = P.JS / 'tracker'; TR.mkdir(parents=True); (P.JS / 'outreach').mkdir(); (P.JS / 'company').mkdir()

class Tests(unittest.TestCase):
    def setUp(s):
        for f in T.glob('p/portal.db*'): f.unlink()
        for f in P.FILES.values(): f.write_text('[]' if f.suffix == '.json' else '')
        s.c = P.connect()
        for i, k, n in (('linkedin', 'linkedin', 10), ('g1', 'email', None), ('g2', 'email', None), ('gmail-main', 'email', None)): P.insert(s.c, 'accounts', dict(id=i, label=i, kind=k, daily_limit=n), quiet=True)
    def tearDown(s): s.c.close()
    def one(s, q, *a): return s.c.execute(q, a).fetchone()
    def test_ramp(s):
        P.update(s.c, 'accounts', 'g1', {'daily_limit': 5, 'ramp': ' 5X3, 10x4,20'}); lim = lambda: (P.raise_limits(s.c), s.one("select daily_limit,ramp from accounts where id='g1'"))[1]
        def day(d, n, bounce=0):
            for i in range(n): P.add_sent(s.c, f'p{i}@x{d}n{i}.com', 'g1', day=f'2026-12-{d:02}', status='bounced' if i < bounce else 'sent')
        s.assertEqual(tuple(lim()), (5, '5x3,10x4,20'))
        day(1, 5); day(2, 5); day(3, 2); day(4, 5, 1); day(19, 5); s.assertEqual(lim()[0], 5)          # too few, a bounce, and today do not count
        s.assertEqual(P.ramp_state(s.c, s.one("select * from accounts where id='g1'")), (5, 1, 10))
        day(5, 3); P.update(s.c, 'accounts', 'g1', {'status': 'paused'}); s.assertEqual(lim()[0], 5); s.assertEqual(P.account_info(s.c, 'g1')['left'], 0)
        P.update(s.c, 'accounts', 'g1', {'status': 'active'}); s.assertEqual(tuple(lim()), (10, '5x3,10x4,20'))
        s.assertEqual([a['ramp_note'] for a in web.everything(s.c)['accounts'] if a['ramp']], ['goes to 20 a day after 4 more good sending days'])
        for d in (6, 7, 8, 9): day(d, 10)
        s.assertEqual(lim()[0], 20)
        P.update(s.c, 'accounts', 'g1', {'daily_limit': 8}); s.assertEqual(tuple(lim()), (8, ''))          # set by hand: stays
        for bad in ('5x3', '10x3,5', 'x', '5x0,9'):
            with s.assertRaises(P.Bad): P.update(s.c, 'accounts', 'g1', {'ramp': bad})
    def test_same_job_different_links(s):
        for u in ('https://in.linkedin.com/jobs/view/intern-at-harman-4493877971', 'https://www.linkedin.com/jobs/view/4493877971/?trk=x'): P.put_job(s.c, dict(url=u, company='H', role='I'))
        s.assertEqual(s.one('select count(*) from jobs')[0], 1)
        for x in 'ab': P.put_job(s.c, dict(url='https://www.instahyre.com/candidate/opportunities/?matching=true#' + x, company=x, role='r'))
        P.put_job(s.c, dict(url='https://x.com/j?gh_jid=1', company='x')); P.put_job(s.c, dict(url='https://x.com/j?gh_jid=2', company='x'))
        s.assertEqual(s.one('select count(*) from jobs')[0], 5)
    def test_script_cannot_undo_applied(s):
        i, _ = P.put_job(s.c, dict(url='https://a.com/1', company='A', role='Dev', status='applied'))
        P.put_job(s.c, dict(url='https://a.com/1', status='needs-user', next_step='captcha'))
        r = s.one('select * from jobs'); s.assertEqual((r['status'], r['applied_on'], r['next_step']), ('applied', '2026-12-19', ''))
        P.put_job(s.c, dict(url='https://b.com/9', company='A Pvt Ltd', role='dev', status='found')); s.assertEqual(list(P.twins(s.c).values()), [i])
        s.assertFalse([x for x in P.due(s.c) if x['tbl'] == 'jobs'])
    def test_one_person_across_accounts(s):
        P.put_person(s.c, 'Asha Rao', 'Acme', email='asha@acme.in'); P.put_person(s.c, 'Asha R', linkedin='https://www.linkedin.com/in/Asha-Rao/')
        P.put_person(s.c, email='ASHA@acme.in', linkedin='https://linkedin.com/in/asha-rao?x=1')
        s.assertEqual(s.one('select count(*) from people')[0], 1)
        P.add_sent(s.c, 'asha@acme.in', 'g1')
        for q in ('asha@acme.in', 'https://www.linkedin.com/in/asha-rao/', 'asha rao'): s.assertTrue(P.check(s.c, q)[0][0][1], q)
        P.put_person(s.c, 'Ben', 'Acme Technologies', email='ben@acme.in'); s.assertEqual(len(P.check(s.c, 'ben@acme.in')[1]), 1)
        s.assertEqual(P.main(['check', 'asha@acme.in']), 3); s.assertEqual(P.main(['check', 'ben@acme.in']), 0)
    def test_same_name_two_people(s):
        P.put_person(s.c, 'Arun', 'One', email='arun@one.in'); P.put_person(s.c, 'Arun', 'Two', email='arun@two.in'); s.assertEqual(s.one('select count(*) from people')[0], 2)
    def test_follow_up_schedule_and_reply(s):
        os.environ['PORTAL_TODAY'] = '2026-12-10'; P.add_sent(s.c, 'li:x-y', 'linkedin', name='X Y')
        s.assertEqual(s.one('select follow_up_on from messages')[0], '2026-12-14'); os.environ['PORTAL_TODAY'] = '2026-12-14'; s.assertEqual(len(P.due(s.c)), 1)
        P.add_sent(s.c, 'li:x-y', 'linkedin'); s.assertEqual([r[0] for r in s.c.execute('select follow_up_on from messages order by id')], ['', '2026-12-19'])
        s.assertEqual(s.one('select kind from messages order by id desc')[0], 'followup'); os.environ['PORTAL_TODAY'] = '2026-12-19'; s.assertEqual(len(P.due(s.c)), 1)
        P.reply(s.c, 1, note='yes'); s.assertEqual(P.due(s.c), [])
    def test_draft_becomes_sent_and_repeat_is_ignored(s):
        p = P.put_person(s.c, 'D', email='d@d.in'); P.insert_message(s.c, p, channel='email', account='g1', status='draft', body='hello'); s.assertFalse(P.history(s.c, p))
        P.add_sent(s.c, 'd@d.in', 'g2'); P.add_sent(s.c, 'd@d.in', 'g2'); r = s.one('select count(*),max(status),max(body),max(account) from messages'); s.assertEqual(tuple(r), (1, 'sent', 'hello', 'g2'))
    def test_send_is_recorded_before_the_click(s):
        i = P.sending(s.c, to='a@b.in', account='g1', name='A B', subject='S', body='B'); s.assertEqual(s.one('select status from messages')[0], 'uncertain')
        s.assertEqual(P.main(['check', 'a@b.in']), 3); s.assertEqual(P.usage(s.c)['messages'], {'g1': 1})
        P.confirm(s.c, i); P.confirm(s.c, i); r = s.one('select * from messages'); s.assertEqual((r['status'], r['follow_up_on'], r['notes'], r['body'], bool(r['sent_at'])), ('sent', '2026-12-24', '', 'B', True))
        s.assertEqual(s.one('select count(*) from messages')[0], 1)
        P.update(s.c, 'messages', i, {'status': 'bounced'}); s.assertEqual(s.one('select follow_up_on from messages')[0], '')
        with s.assertRaises(P.Bad): P.confirm(s.c, 99)
    def test_counts_per_day_and_account(s):
        P.update(s.c, 'accounts', 'g1', {'address': 'Me1@x.com'}); P.insert(s.c, 'accounts', dict(id='naukri', label='N', kind='job site', address='me1@x.com', daily_limit=5), quiet=True)
        P.add_sent(s.c, 'a@b.in', 'me1@x.com'); P.add_sent(s.c, 'c@b.in', 'g2', day='2026-12-18'); P.add_sent(s.c, 'li:q', 'linkedin')
        p = P.put_person(s.c, 'O', email='o@o.in')
        for st, ch in (('draft', 'email'), ('skipped', 'email'), ('earlier', 'linkedin'), ('earlier', 'email'), ('bounced', 'email')): P.insert_message(s.c, p, channel=ch, account='g2', status=st, sent_on='2026-12-18')
        P.legacy(s.c, 'jobs', dict(url='https://www.naukri.com/j/1', company='C', role='R', status='applied')); P.legacy(s.c, 'jobs', dict(url='https://c.com/j/1', company='D', role='R', status='applied'))
        s.assertEqual([r[0] for r in s.c.execute('select account from jobs order by id')], ['g1', 'gmail-main'])
        s.assertEqual(P.daily(s.c), {'2026-12-19': {'g1': 1, 'linkedin': 1, 'applications': 2}, '2026-12-18': {'g2': 3}}); s.assertEqual(P.daily(s.c, '2026-12-19', '2026-12-19', 'g1'), {'2026-12-19': {'g1': 1, 'applications': 1}})
        s.assertEqual(P.account_info(s.c, 'ME1@x.com')['id'], 'g1'); s.assertEqual(P.account_info(s.c, 'linkedin')['left'], 9)
        for to, ac in (('a@b.in', 'naukri'), ('li:q', 'g1')):
            with s.assertRaises(P.Bad): P.add_sent(s.c, to, ac)
        s.assertEqual(P.main(['stats', 'all']), 0); s.assertEqual(P.main(['stats', 'today', 'g1']), 0)
    def test_tags_and_unconfirmed_sends(s):
        p = P.put_person(s.c, 'F', role='Co-founder', email='f@f.in'); P.update(s.c, 'people', p, {'tags': ' AI , ai,  Big  co '}); s.assertEqual(s.one('select tags from people')[0], 'AI, Big co')
        i = P.sending(s.c, to='f@f.in', account='g1', kind='referral'); P.confirm(s.c, i); P.add_sent(s.c, 'f@f.in', 'g1'); s.assertEqual(s.one('select tags from people')[0], 'AI, Big co, referral, founder')
        i = P.sending(s.c, to='g@g.in', account='g1'); s.assertEqual([x['group'] for x in P.due(s.c)], ['Check these sends']); P.confirm(s.c, i); s.assertEqual(P.due(s.c), [])
    def test_run_needs_every_check(s):
        ok = dict(title='Fix x', steps='# Push\ngit push origin x', explain='e' * 30, check1='1' * 30, check2='2' * 30, check3='3' * 30)
        i = P.insert(s.c, 'runs', {**ok, 'check2': ''}); s.assertEqual(P.due(s.c), [])
        for f in ({'status': 'ready'}, {'status': 'ready', 'check2': 'fine'}):
            with s.assertRaises(P.Bad): P.update(s.c, 'runs', i, f)
        P.update(s.c, 'runs', i, {'status': 'ready', 'check2': '2' * 30}); s.assertEqual([x['group'] for x in P.due(s.c)], ['Run these yourself'])
        P.update(s.c, 'runs', i, {'steps': ok['steps'] + ' '}); P.update(s.c, 'runs', i, {'steps': ok['steps'] + '\n# More'}); s.assertEqual(s.one('select status from runs')[0], 'draft')
        with s.assertRaises(P.Bad):
            with P.write(s.c): P.insert(s.c, 'runs', dict(title='y', status='ready'))
        s.assertEqual(s.one('select count(*) from runs')[0], 1); s.assertEqual(P.main(['runs']), 0); s.assertEqual(len(web.everything(s.c)['runs']), 1)
    def test_targets(s):
        for n in ('Bolna', 'Other', 'Gone'): P.put_company(s.c, n)
        with s.assertRaises(P.Bad): P.update(s.c, 'companies', 1, {'track': 'nope'})
        P.update(s.c, 'companies', 1, {'track': 'to-contact', 'next_step': 'ask', 'repo': 'https://github.com/b/b'}); P.update(s.c, 'companies', 3, {'track': 'closed'})
        s.assertEqual([(t['name'], t['last']) for t in P.targets(s.c)], [('Bolna', None), ('Gone', None)]); s.assertEqual([(x['group'], x['why']) for x in P.due(s.c)], [('Target companies', 'ask')])
        P.add_sent(s.c, 'x@bolna.ai', 'g1', name='X', company='Bolna AI'); s.assertEqual(P.targets(s.c)[0]['last']['status'], 'sent'); s.assertEqual(P.due(s.c), [])
        s.assertEqual(web.everything(s.c)['targets'][1]['name'], 'X'); s.assertEqual(P.main(['targets']), 0); s.assertEqual(P.main(['today']), 0)
    def test_bad_input(s):
        for f in (dict(company='A', role='b', status='aplied'), dict(company='A', role='b', deadline='20/12'), dict(company='A', role='b', nope='1'), dict(url='')):
            with s.assertRaises(P.Bad): P.put_job(s.c, f)
        with s.assertRaises(P.Bad): P.add_sent(s.c, 'a@b.in', 'nobody')
    def test_stale_edit_and_undo(s):
        i, _ = P.put_job(s.c, dict(url='https://a.com/1', company='A', role='r')); seen = s.one('select updated from jobs')[0]
        P.update(s.c, 'jobs', i, {'status': 'applied'}, seen=seen)
        with s.assertRaises(P.Bad): P.update(s.c, 'jobs', i, {'notes': 'x'}, seen=seen)
        P.undo(s.c, s.one('select max(id) from activity')[0]); s.assertEqual(s.one('select status from jobs')[0], 'found')
    def test_old_files_round_trip_and_outside_edits(s):
        P.put_job(s.c, dict(url='https://a.com/1', company='Ä, "q"', role='r')); P.add_sent(s.c, 'li:m-n', 'linkedin', name='M N'); P.add_sent(s.c, 'r@h.com', 'g1', name='R S', company='H', kind='referral')
        P.files(s.c); n = s.one('select count(*) from messages')[0]; before = {k: p.read_text() for k, p in P.FILES.items()}; P.files(s.c); s.assertEqual(before, {k: p.read_text() for k, p in P.FILES.items()})
        rows = list(csv.DictReader(P.FILES['jobs'].open(newline=''))); s.assertEqual(rows[0]['company'], 'Ä, "q"'); rows[0]['status'] = 'applied'; rows[0]['applied_on'] = '2026-12-18'
        P.FILES['jobs'].write_text(P.as_csv(P.JOB_COLS, rows)); d = json.loads(P.FILES['referrals'].read_text()); d[0]['status'] = 'replied'; P.FILES['referrals'].write_text(json.dumps(d))
        e = list(csv.DictReader(P.FILES['emails'].open(newline=''))); e[0]['status'] = 'replied'; P.FILES['emails'].write_text(P.as_csv(P.MAIL_COLS, e))
        P.files(s.c); s.assertEqual(s.one('select status from jobs')[0], 'applied'); s.assertEqual([r[0] for r in s.c.execute('select status from messages')], ['replied'] * 2); s.assertEqual(s.one('select count(*) from messages')[0], n)
    def test_older_scripts(s):
        P.legacy(s.c, 'emails', dict(email='a@b.in', status='linkedin-sent', sent_on='2026-12-19', name='A B')); P.legacy(s.c, 'emails', dict(email='z@b.in', status='sent')); P.legacy(s.c, 'emails', dict(email='z@b.in', status='replied'))
        s.assertEqual([tuple(r) for r in s.c.execute('select channel,account,status from messages')], [('linkedin', 'linkedin', 'sent'), ('email', '', 'replied')])
        P.read_jobs(s.c, 'company,role,status,url\r\nA,r,applied,https://a.com/7\r\n'); s.assertEqual(s.one('select applied_on from jobs')[0], '')
    def test_ledger(s):
        L = P.JS / 'company/ledger.jsonl'; r = lambda **k: json.dumps({'at': '2026-12-18T10:00:00', 'company': 'C', 'title': 'T', 'why': '', **k}) + '\n'
        L.write_text(r(url='https://c.com/1', state='applied', why='site confirmed') + r(url='https://c.com/1', state='failed') + r(url='https://c.com/2', state='submitting') + r(url='https://c.com/3', state='dry-ok') + '{"half')
        P.ledgers(s.c); P.ledgers(s.c); L.unlink(); s.assertEqual([tuple(x) for x in s.c.execute('select status,proof from jobs order by id')], [('applied', 'site confirmed'), ('unverified', '')])
    def test_writers_at_the_same_time(s):
        def go(n):
            c = P.connect()
            for i in range(15):
                with P.write(c): P.put_job(c, dict(url=f'https://z.com/{n}/{i}', company='Z', role=str(i)))
                P.files(c)
            c.close()
        ts = [threading.Thread(target=go, args=(n,)) for n in range(4)]; [t.start() for t in ts]; [t.join() for t in ts]
        s.assertEqual(s.one('select count(*) from jobs')[0], 60); s.assertEqual(len(list(csv.DictReader(P.FILES['jobs'].open(newline='')))), 60)
    def test_web_is_private(s):
        (P.JS / 'a.md').write_text('hi'); (P.JS / 'pw.txt').write_text('x'); (P.JS / '.secret.md').write_text('x'); (T / 'out.md').write_text('x')
        srv = web.ThreadingHTTPServer(('127.0.0.1', 0), web.H); threading.Thread(target=srv.serve_forever, daemon=True).start(); port = srv.server_address[1]
        def get(path, head={}, body=None):
            try:
                with urllib.request.urlopen(urllib.request.Request(f'http://127.0.0.1:{port}{path}', data=body, headers=head)) as r: return r.status
            except urllib.error.HTTPError as e: e.close(); return e.code
        task = json.dumps({'fields': {'title': 't'}}).encode(); ok = {'X-Portal': '1'}
        s.assertEqual([get(p) for p in ('/', '/app.js', '/api/all', '/file?p=job-search/a.md')], [200] * 4)
        s.assertEqual([get('/file?p=' + p) for p in ('job-search/pw.txt', 'job-search/.secret.md', '../out.md', '/etc/passwd')], [404] * 4)
        s.assertEqual(get('/api/all', {'Host': 'evil.com'}), 403); s.assertEqual(get('/api/task', body=task), 403); s.assertEqual(get('/api/task', ok, task), 200); s.assertEqual(get('/api/task', ok, b'{bad'), 400)
        srv.shutdown(); srv.server_close()
unittest.main(verbosity=0)
