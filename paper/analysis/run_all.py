"""Entry point: reproduce every number, table and figure. Single process, run under nice.
  nice -n 19 python3 -P paper/analysis/run_all.py
(python3 -P rather than -I: sklearn and scipy live in the user site-packages on this box.)"""
import os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
for s in ('pixel.py', 'analyze.py', 'figs.py', 'tables.py', 'notes.py'):
    print('==', s, flush=True)
    subprocess.run(['nice', '-n', '19', sys.executable, '-P', os.path.join(HERE, s)], check=True, cwd='/tmp')
