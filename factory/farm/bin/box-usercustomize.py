# Box-wide cap on implicit numeric thread pools (4.12.2026, farm lane; Touko: nothing but the agents loads the box).
# numpy/scipy start one OpenBLAS thread per core (80 here, twice with scipy's own copy) and spin them:
# one audio build.py held 35 cores for minutes. Explicit settings win (setdefault).
# Off for one run: GL_OFFBOX=0 or set OPENBLAS_NUM_THREADS yourself. Off for the box: touch ~/.config/offbox/blas-off
import os
if os.environ.get('GL_OFFBOX') != '0' and not os.path.exists(os.path.expanduser('~/.config/offbox/blas-off')):
    for _k in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS', 'NUMEXPR_NUM_THREADS', 'BLIS_NUM_THREADS'):
        os.environ.setdefault(_k, '8')
