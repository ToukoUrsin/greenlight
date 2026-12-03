#!/bin/bash
# gen/cold.sh: cold timings of pydantic v2.12.5 tools on a Boat sandbox, pinned to 4 CPUs (= a default sandbox) with taskset.
# usage on the sandbox: bash cold.sh > cold.txt   (repo at ~/pydantic, uv sync --frozen --group all --all-extras done)
cd ~/pydantic
T="taskset -c 0-3 /usr/bin/time -f %e_wall_%U_user_%S_sys"
.venv/bin/pyright --version >/dev/null 2>&1   # pyright pip wrapper downloads node on first use: not counted
.venv/bin/python -m compileall -q pydantic tests >/dev/null 2>&1
m(){ name=$1; shift; echo "== $name: $*"; ( $T "$@" > /tmp/cold-$name.out 2>&1 ) 2>&1 | tail -1; echo "exit=$? lastline: $(tail -1 /tmp/cold-$name.out)"; }
m pytest_full .venv/bin/python -m pytest -q -p no:cacheprovider tests
m pytest_full2 .venv/bin/python -m pytest -q -p no:cacheprovider tests
m pytest_one .venv/bin/python -m pytest -q -p no:cacheprovider tests/test_networks.py
m pytest_main .venv/bin/python -m pytest -q -p no:cacheprovider tests/test_main.py
m ruff_check .venv/bin/ruff check pydantic tests
m ruff_format .venv/bin/ruff format --check pydantic tests
m pyright .venv/bin/pyright pydantic
m mypy .venv/bin/mypy pydantic
m mypy2 .venv/bin/mypy pydantic
