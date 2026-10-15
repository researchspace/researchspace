#!/usr/bin/env python3
"""Check future parser-adapter results; never parse manifests or contact a server."""
import json,sys
from pathlib import Path

def subset(want,got,path=''):
    if isinstance(want,dict):
        assert isinstance(got,dict), f'{path}: expected object'
        for k,v in want.items():
            assert k in got, f'{path}/{k}: missing'
            subset(v,got[k],path+'/'+k)
    elif isinstance(want,list):
        assert isinstance(got,list) and len(want)==len(got), f'{path}: array length differs'
        for i,(a,b) in enumerate(zip(want,got)): subset(a,b,f'{path}/{i}')
    else: assert want==got, f'{path}: expected {want!r}, got {got!r}'

def main():
    root=Path(__file__).resolve().parent
    cases=json.loads((root/'catalog.json').read_text())['cases']
    results=json.loads(Path(sys.argv[1]).read_text())
    assert isinstance(results,list), 'Results must be an array'
    by_id={r['id']:r for r in results}
    assert len(by_id)==len(results),'Duplicate result IDs'
    assert set(by_id)=={c['id'] for c in cases},'Missing or unexpected case IDs'
    errors=[]
    for c in cases:
        e=c['expected']; r=by_id[c['id']]
        try:
            assert r['status']==e['status'],f"status: expected {e['status']}, got {r['status']}"
            if e['status']!='rejected': assert r.get('presentationVersion')==e['presentationVersion'],'presentationVersion differs'
            if e['canvasCount'] is not None: assert r.get('canvasCount')==e['canvasCount'],'canvasCount differs'
            assert r.get('networkDuringPureParse')==[],'Pure parse must record zero requests'
            for d in e['diagnostics']:
                assert any(all(g.get(k)==v for k,v in d.items()) for g in r.get('diagnostics',[])),f'Missing diagnostic {d}'
            subset(e.get('projection',{}),r.get('projection',{}),'projection')
        except (AssertionError,KeyError,TypeError) as ex: errors.append(f"{c['id']}: {ex}")
    if errors:
        print('\n'.join(errors));return 1
    print(f'{len(cases)} result contracts matched. Narrative assertions and viewer integration still need testing.');return 0
if __name__=='__main__':sys.exit(main())
