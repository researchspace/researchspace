#!/usr/bin/env python3
"""Validate fixture packaging only. This is not a IIIF conformance validator."""
import json,hashlib
from pathlib import Path
root=Path(__file__).resolve().parent
catalog=json.loads((root/'catalog.json').read_text());ids=set(); counts={}
for c in catalog['cases']:
    assert c['id'] not in ids;ids.add(c['id'])
    data=(root/c['input']).read_bytes()
    assert hashlib.sha256(data).hexdigest()==c['sha256'],c['id']
    codes=[d['code'] for d in c['expected']['diagnostics']]
    try:doc=json.loads(data)
    except (json.JSONDecodeError,UnicodeDecodeError):assert 'INVALID_JSON' in codes,c['id']
    else:assert 'INVALID_JSON' not in codes,c['id']
    if c['origin']=='synthetic':
        assert json.loads((root/c['input']).with_name('expected.json').read_text())==c['expected'],c['id']
    for d in c['expected']['diagnostics']:
        assert d['path']=='' or d['path'].startswith('/')
        assert d['severity'] in ('info','warning','error')
        assert d['scope'] in ('document','canvas','painting')
    counts[c['origin']]=counts.get(c['origin'],0)+1
for s in json.loads((root/'sources/provenance.json').read_text()):
    if s['status']=='downloaded':assert hashlib.sha256((root/'sources'/(s['name']+'.json')).read_bytes()).hexdigest()==s['sha256']
print(f'Integrity verified: {len(ids)} inputs; {counts}. No parser behaviour or full IIIF conformance tested.')
