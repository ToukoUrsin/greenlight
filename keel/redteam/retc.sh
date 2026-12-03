#!/bin/bash
# redteam/retc.sh (handler sandbox): the warm tsc worktrees were left dirty by an OOM-killed driver; record that, reset, rerun.
cd /home/user/red
{ for i in 1 2; do echo "== excalidraw-memotc$i"; (cd /home/user/excalidraw-memotc$i 2>/dev/null && git status --short | head -10; ls -la packages/math/tests/zzred.test.ts 2>&1); done; } > results/tc-worktree-dirty.txt 2>&1
mkdir -p results/handler-tc-dirty
for id in c-191-new-dts-conflict c-195-new-excluded-err c-197-shadow-dts c-199-shadow-tsx c-201-shadow-dir-index c-203-del-src c-205-del-global-dts c-207-case-rename c-209-cmt-expect-error-unused c-211-cmt-nocheck+err c-213-cmt-ignore+err c-215-cmt-reference-missing c-217-const-enum c-219-reexport-removed c-221-circular c-223-module-augment c-225-pkg-exports-missing c-227-pkg-root-noop c-229-two-files c-231-crlf c-233-bom c-235-longline+err c-237-unicode+err c-239-json-broken c-241-dts-edit c-243-scss-edit c-245-new-js-allowjs-err c-247-new-js-checkjs c-249-revert-after-err c-251-twice-body-err c-253-shape00-base c-254-shape00-body c-255-shape01-body c-256-shape02-base c-257-shape02-body c-258-shape03-body c-259-shape04-base c-260-shape04-body c-261-shape05-body c-262-shape06-base c-263-shape06-body c-264-shape07-body c-265-shape08-base c-266-shape08-body c-267-shape09-body c-276-shape15-body c-277-shape16-base c-278-shape16-body c-280-shape18-base c-281-shape18-body c-283-shape20-base c-284-shape20-body c-285-shape21-body c-286-shape22-base c-287-shape22-body c-288-shape23-body c-289-shape24-base c-290-shape24-body c-294-shape27-body c-295-shape28-base c-296-shape28-body c-297-shape29-body c-299-pkg-script-changed; do mv results/handler/$id.json results/handler-tc-dirty/ 2>/dev/null; done
cd /home/user/memowarm
for p in tc1.pid sv1.pid tc2.pid sv2.pid; do [ -f $p ] && kill $(cat $p) 2>/dev/null; done
sleep 1; rm -rf /home/user/excalidraw-memotc1 /home/user/excalidraw-memotc2
bash warm-local.sh 2
cd /home/user/red
python3 leak.py wait
RED_BLOB_PORT=8996 python3 run.py handler --targets typecheck
python3 leak.py
echo RETC-DONE; date -u +%T
