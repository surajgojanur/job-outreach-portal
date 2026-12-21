#!/usr/bin/env python3
"""Add the connections found by collect.js to the portal. Usage: python3 import_people.py"""
import json, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'portal'))
import portal as P

people = json.loads((HERE / 'data/role-links.json').read_text())['people']
c = P.connect()
with P.write(c):
    for x in people: P.put_person(c, x['name'], role=x['headline'], linkedin=x['url'], source='LinkedIn connection', quiet=True)
print(len(people), 'connections read into the portal')
