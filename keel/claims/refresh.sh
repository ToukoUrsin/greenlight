#!/usr/bin/env bash
# claims/refresh.sh: re-read all result files and redraw everything that shows a number (README tables, claims table,
# docs/stack.svg, docs/pitch.md, docs/video.md, docs/description.md, docs/pitch-facts.md). ~2 s, no network.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 claims/build.py
python3 docs/mkstack.py
python3 docs/mkdocs.py
python3 docs/mkfacts.py
