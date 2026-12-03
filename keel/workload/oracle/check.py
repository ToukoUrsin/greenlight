#!/usr/bin/env python3
"""Consistency of the oracle with the coverage map and the miner: python3 workload/oracle/check.py"""
import json,glob,gzip
import os
W=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cov={json.loads(l)['test']:json.loads(l) for l in gzip.open(W+'/oracle/coverage/covmap.jsonl.gz','rt')}
n=miss=extra=0; sizes=[]; err=[]; nocov=[]
for p in sorted(glob.glob(W+'/oracle/mutants/*.json')):
    o=json.load(open(p)); m=json.load(open(W+'/mutants/'+o['id']+'/meta.json')); n+=1
    if o.get('error') or not o.get('files_seen'): err.append(o['id'])
    ft={t.split(' > ')[0] for t in m['failing_tests']}
    ch=set(o['changed_test_files'])
    if not ft<=ch: miss+=1; print('miner-failing not in oracle', o['id'], ft-ch)
    sizes.append(len(ch))
    # coverage soundness: changed test files must cover the mutated line
    for t in ch:
        r=cov.get(t,{}).get('files',{}).get(m['file'],[])
        if not any(a<=m['line']<=b for a,b in r): print('changed but not covering line', o['id'], t); nocov.append([o['id'],t])
print('mutants',n,'miner-failing missing',miss,'errors',err)
import statistics; print('changed test files per mutant: median',statistics.median(sizes),'max',max(sizes),'mean',round(sum(sizes)/len(sizes),1))
fx=[json.load(open(p)) for p in sorted(glob.glob(W+'/oracle/fixes/*.json'))]
fd=sorted(os.path.basename(p)[:-5] for p in glob.glob(W+'/oracle/fixdeltas/*.json'))
res={'mutants':n,'mutants_with_error':err,'miner_failing_not_in_oracle':miss,'changed_test_file_not_covering_mutated_line':nocov,
     'mutants_where_line_coverage_selection_is_sound':n-len({a for a,_ in nocov}),
     'changed_test_files_per_mutant':{'median':statistics.median(sizes),'mean':round(sum(sizes)/len(sizes),2),'max':max(sizes),'of':len(cov)},
     'fix_states':len(fx),'fix_states_without_record':[s for s in fd if not os.path.exists(W+'/oracle/fixes/'+s+'.json')],
     'fix_identical_to_base':sum(1 for f in fx if f.get('identical_to_base')),'fix_ran':sum(1 for f in fx if not f.get('identical_to_base')),
     'fix_changing_test_results':sorted(f['id'] for f in fx if f.get('changed_test_files')),'fix_errors':sorted(f['id'] for f in fx if f.get('error')),
     'fix_records_inconsistent_with_delta':sorted(f['id'] for f in fx if os.path.exists(W+'/oracle/fixdeltas/'+f['id']+'.json') and (not json.load(open(W+'/oracle/fixdeltas/'+f['id']+'.json'))['delta']) != bool(f.get('identical_to_base')))}
os.makedirs(W+'/results',exist_ok=True); json.dump(res,open(W+'/results/oracle-check.json','w'),indent=1)
print('fix states',res['fix_states'],'identical',res['fix_identical_to_base'],'ran',res['fix_ran'],'changing',res['fix_changing_test_results'],'missing',res['fix_states_without_record'])
