#!/usr/bin/env python3
"""First run: creates the local database with a LinkedIn account, an email account and the playbooks.
Usage: python3 setup.py you@example.com        Safe to run again: nothing existing is overwritten."""
import json, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / 'portal'))
import portal as P

if len(sys.argv) != 2 or not P.EMAIL.match(sys.argv[1]): sys.exit(__doc__)
c = P.connect()
accounts = [dict(id='linkedin', label='LinkedIn', kind='linkedin', daily_limit=10, profile='~/.job-outreach/browser'),
            dict(id='email', label='Email', kind='email', address=sys.argv[1], daily_limit=10, profile='~/.job-outreach/browser')]
with P.write(c):
    for table, rows in (('accounts', accounts), ('playbooks', json.loads((HERE / 'examples/playbooks.json').read_text()))):
        for row in rows:
            if not c.execute(f'select 1 from {table} where id=?', (row['id'],)).fetchone():
                P.insert(c, table, row, quiet=True); print('added', table[:-1], row['id'])
print('Done. Next: python3 portal/portal.py today')
