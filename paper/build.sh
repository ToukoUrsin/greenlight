#!/usr/bin/env bash
# builds paper/paper.pdf: refs.bib + sources.jsonl from lit/*.jsonl, alias keys rewritten, then tectonic
set -e
cd "$(dirname "$0")"
bun tools/bib.ts
python3 -I tools/aliases.py
nice -n 10 ~/.local/bin/tectonic -r 2 paper.tex 2>&1 | grep -E "error|Warning: Citation|undefined|Writing" | sort | uniq | head -40
