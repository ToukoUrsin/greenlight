#!/bin/bash
# bash demo/film/snap.sh "3,9,12,20,36,43,49,53,61,70,81,90,100,108,113,118" -> snaps/*.png (look at them before claiming anything)
cd "$(dirname "$0")"
bun build.ts >/dev/null
rm -rf snaps; mkdir -p snaps
npx --yes hyperframes@0.9.104 snapshot --at "$1" > snaps/log.txt 2>&1
cp .hyperframes/artifacts/snapshots/*/*.png .hyperframes/artifacts/snapshots/*/*.jpg snaps/ 2>/dev/null
rm -rf .hyperframes/artifacts/snapshots/*
ls snaps
