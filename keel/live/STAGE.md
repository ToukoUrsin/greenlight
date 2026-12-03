# STAGE: the two-pane live demo from the laptop (rehearsed 15:13 UTC over ssh at 200 x 52 incl. one restart; layout also checked at 180 x 48)
1. Laptop terminal, full screen, then shrink the font until `tput cols; tput lines` says at least 180 x 48 (rehearsed at 200 x 52). Connect: `ssh ubuntu@touko-agents` (Tailscale).
2. 16:05 UTC pre-flight (18 s): `cd ~/work/keel && python3 live/preflight.py $(cat live/state/demo-keel-url) live/demo/preflight-typed.txt`
   Good = 8 lines starting "bug ok", none over 15 s, last line "not warm or slower than 15 s: 0". Anything else: use step 6.
3. Start: `cd ~/work/keel && bash live/demo.sh`  (ready in about 5 s: two Claude Code panes, a status bar under each, the card at the bottom).
   This is the proven ticket m013+m014+m041. The keel machine has served it before, so its suites come from memo; the card says so.
4. ENTER = both agents get the same ticket at the same instant. Nothing else to press.
   RIGHT keel: done in 70-80 s; "solved" (cold recheck on a third machine) turns yes about 30 s later. LEFT plain: its first check round alone takes about 3 min; done after 10-19 min. Talk over the card; do not wait for plain.
5. Something hangs: Ctrl-b d, arrow-up, ENTER (`bash live/demo.sh` again). It closes the old panes, stops leftover checks on the plain sandbox, and is ready again in 5 s; then ENTER.
6. No network or no model: `bash live/demo.sh --replay` (recording of pair5 at 8x, about 100 s, needs the same 200 x 52) or live/demo/pair.mp4 in the deck.
7. Optional, riskier: `bash live/demo.sh --fresh` runs the next ticket the keel machine has never served (4 left; each run uses one up, the card says FIRST TIME).
   Only one fresh ticket was rehearsed (pair6: keel 80 s vs plain 620 s, both solved). First-time checks take 7-19 s instead of 1-3 s; an unrehearsed ticket can also fail.
8. End: Ctrl-b d leaves it running (plain finishes by itself); `tmux kill-session -t keel-demo` stops it. Sandboxes live until 17:30 UTC (keel machine 18:11).
