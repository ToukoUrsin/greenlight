#!/usr/bin/env bash
# Production follows main: every push to main that changes the site goes to https://tomorrowsstudio.com (Fly app tomorrowstudio).
# Runs on the box as the unit arctic-site-deploy (frontend/deploy/arctic-site-deploy.service). Every 20 s it asks GitHub where main is.
# For a new commit that changes the site's files (frontend/, sheets/, contracts/, brief/, recut/, the fonts) it
#   1. exports that commit (git archive; this checkout's working tree, index and branches are never touched),
#   2. runs the smoke test of the version that is live (to know whether it passed before),
#   3. runs frontend/deploy.sh on the export (the snapshot comes from this checkout, where the night publisher keeps it current;
#      deploy.sh ends with the smoke test, frontend/tools/smoke.sh),
#   4. waits until /version.txt on the site names the commit,
#   5. runs the publisher's --heal,
#   6. marks the commit on GitHub: a green check or a red cross "site / tomorrowsstudio.com".
# A commit that changes nothing of the site (status/, pipeline/, the snapshot alone, this script) is not deployed.
# A failed build leaves the site as it was; the next push is tried again with everything since the last good deploy.
# A release whose smoke test fails where it passed before is taken back: the previous image goes on the machine again.
# Held, with a red cross, until somebody on the box runs --force:
#   - a rewritten main (the commit that is live is not in main's history any more),
#   - a commit without PostHog (the snippet in index.html, src/analytics.ts, the /ingest proxy): nothing may reduce what we
#     collect from customers without Touko's yes. With his yes: SITE_LESS_TRACKING_OK=1 frontend/deploy/auto.sh --force
# Log and state: /bulk3/runs/arctichack/autodeploy/ (log, deployed-sha, deploy-<sha>.log, heal-<sha>.jsonl). Pause: touch STOP there.
# By hand:  frontend/deploy/auto.sh --once    one look, then exit
#           frontend/deploy/auto.sh --force   put main online now, whatever changed
#           frontend/deploy/auto.sh --back    put the image from before the last deploy back (main is deployed again at its next push)
# Not covered: the buyer and payment server (web/, Fly app greenlight-arctic) is still deployed by hand with web/deploy.sh.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RUNS="${GL_RUNS:-/bulk3/runs/arctichack}"
DIR="$RUNS/autodeploy"; mkdir -p "$DIR"
APP=tomorrowstudio
URL="$(git -C "$ROOT" remote get-url origin)"
GH="$(printf '%s' "$URL" | sed -E 's#^.*github\.com[:/]##; s#\.git$##')"
REF=refs/autodeploy/main   # our own ref, fetched by URL: origin/main in this checkout moves only when its users fetch
SITE="${SITE_URL:-https://tomorrowsstudio.com}"
SITE_LOCK="$RUNS/pipeline/night-publish/locks/site.lock"   # the publisher's lock, as in deploy.sh
PATHS=(frontend sheets contracts brief recut editor/remotion/public/fonts)
SKIP=(':(exclude)frontend/public/data/snapshot.json' ':(exclude)frontend/tsconfig.tsbuildinfo' ':(exclude)frontend/deploy.sh'
  ':(exclude)frontend/deploy/auto.sh' ':(exclude)frontend/deploy/arctic-site-deploy.service' ':(exclude,glob)frontend/*.md')
ONCE=0; FORCE=0; BACK=0
for a in "$@"; do case "$a" in --once) ONCE=1 ;; --force) ONCE=1; FORCE=1 ;; --back) ONCE=1; BACK=1 ;; *) echo "usage: auto.sh [--once | --force | --back]"; exit 2 ;; esac; done

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*" | tee -a "$DIR/log"; }
mark() {   # SHA STATE TEXT: the check next to the commit on GitHub
  gh api -X POST "repos/$GH/statuses/$1" -f state="$2" -f context='site / tomorrowsstudio.com' -f description="${3:0:138}" -f target_url="$SITE/version.txt" > /dev/null 2>&1 \
    || log "${1:0:7}: could not mark the commit on GitHub ($2)"
}
# fly with the token that reaches only this app (hsec TOMORROWSTUDIO_FLY_DEPLOY_TOKEN)
fly_app() { hsec exec --only TOMORROWSTUDIO_FLY_DEPLOY_TOKEN -- sh -c 'FLY_API_TOKEN="$TOMORROWSTUDIO_FLY_DEPLOY_TOKEN" exec fly "$@"' fly "$@" 8>&-; }
live_image() {
  fly_app image show -a "$APP" --json 2> /dev/null | node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => { try { let j = JSON.parse(s); j = Array.isArray(j) ? j[0] : j; if (j.Registry && j.Repository && j.Tag) console.log(j.Registry + "/" + j.Repository + ":" + j.Tag) } catch {} })'
}
tracking_ok() {   # SHA: PostHog is still in the pages and the site still passes /ingest on
  [ "$(git -C "$ROOT" show "$1:frontend/index.html" 2> /dev/null | grep -ci posthog)" -gt 0 ] \
    && git -C "$ROOT" cat-file -e "$1:frontend/src/analytics.ts" 2> /dev/null \
    && [ "$(git -C "$ROOT" show "$1:frontend/vite.config.ts" 2> /dev/null | grep -c '/ingest')" -gt 0 ]
}
hold() {   # SHA WHY: not deployed until somebody on the box says so
  log "${1:0:7}: HELD, not deployed: $2. To put main online anyway: frontend/deploy/auto.sh --force"
  mark "$1" failure "Not deployed: $2"; echo "$1" > "$DIR/seen-sha"
}
heal() {   # NAME: the films' records back into the new machine's snapshot
  local rc=1 ok bad
  for _ in 1 2; do
    (cd "$ROOT" && timeout 1800 bun pipeline/night-publish.ts --heal > "$DIR/heal-$1.jsonl" 2> "$DIR/heal-$1.err" 8>&-); rc=$?
    [ "$rc" = 0 ] && break; sleep 30
  done
  ok="$(grep -c '"ok":true' "$DIR/heal-$1.jsonl" 2> /dev/null || true)"; bad="$(grep -c '"ok":false' "$DIR/heal-$1.jsonl" 2> /dev/null || true)"
  if [ "$rc" = 0 ]; then log "$1: heal done, ${ok:-0} films ok, ${bad:-0} not ok ($DIR/heal-$1.jsonl)"
  else log "$1: HEAL FAILED (exit $rc): run  bun pipeline/night-publish.ts --heal  ($DIR/heal-$1.err: $(tail -2 "$DIR/heal-$1.err" | tr '\n' ' ' | cut -c1-300))"; fi
}
put_back() {   # IMAGE: that image on the machine again. 0 when the site answers.
  local toml="$DIR/good-fly.toml" code
  [ -f "$toml" ] || toml="$DIR/stage/fly.toml"
  (flock -x -w 600 9 || exit 1; cd "$DIR" && fly_app deploy --image "$1" --ha=false --now -a "$APP" -c "$toml" 9>&-) 9>> "$SITE_LOCK" > "$DIR/back.log" 2>&1 \
    || log "putting $1 back: fly deploy failed ($DIR/back.log: $(tail -2 "$DIR/back.log" | tr '\n' ' ' | cut -c1-300))"
  for _ in $(seq 1 40); do
    code="$(curl -s -m 8 -o /dev/null -w '%{http_code}' "$SITE/?$RANDOM" 2> /dev/null || true)"
    [ "$code" = 200 ] && [ "$(live_image)" = "$1" ] && return 0
    sleep 3
  done
  return 1
}

# 0: this commit is dealt with. 1: try again at the next look.
handle() {
  local sha short last changed rc v n prev before
  git -C "$ROOT" fetch -q --no-tags "$URL" "+refs/heads/main:$REF" 2>> "$DIR/log" || { log "fetch failed, trying again"; return 1; }
  sha="$(git -C "$ROOT" rev-parse "$REF")"; short="${sha:0:7}"
  last="$(cat "$DIR/deployed-sha" 2> /dev/null || true)"
  if [ "$FORCE" = 1 ]; then changed="(forced)"
  elif [ -z "$last" ]; then echo "$sha" > "$DIR/deployed-sha"; echo "$sha" > "$DIR/seen-sha"; log "$short: first look, taken as what is live"; return 0
  elif ! git -C "$ROOT" merge-base --is-ancestor "$last" "$sha" 2> /dev/null; then hold "$sha" "main was rewritten, the live commit ${last:0:7} is not in its history"; return 0
  else changed="$(git -C "$ROOT" diff --name-only "$last" "$sha" -- "${PATHS[@]}" "${SKIP[@]}")"; fi
  if [ -z "$changed" ]; then echo "$sha" > "$DIR/deployed-sha"; echo "$sha" > "$DIR/seen-sha"; log "$short: nothing of the site changed, not deployed"; return 0; fi
  if [ "${SITE_LESS_TRACKING_OK:-0}" != 1 ] && ! tracking_ok "$sha"; then hold "$sha" "it drops PostHog (index.html, src/analytics.ts or /ingest), that needs Touko's yes"; return 0; fi
  fly_app version > /dev/null 2>&1 || { log "$short: hsec gives no TOMORROWSTUDIO_FLY_DEPLOY_TOKEN now (locked?), trying again"; sleep 40; return 1; }

  log "$short: deploying, $(printf '%s\n' "$changed" | wc -l) site files changed since ${last:0:7}: $(printf '%s\n' "$changed" | head -6 | tr '\n' ' ')"
  mark "$sha" pending "Going to tomorrowsstudio.com (about 3 min)"
  prev="$(live_image)"
  rm -rf "$DIR/src"; mkdir -p "$DIR/src"
  if ! git -C "$ROOT" archive "$sha" -- "${PATHS[@]}" | tar -x -C "$DIR/src"; then
    log "$short: DEPLOY FAILED, could not export the commit. The site is as it was."; mark "$sha" failure "Not deployed: the commit could not be exported"; echo "$sha" > "$DIR/seen-sha"; return 0
  fi
  # did the live version pass its own smoke test just now? Only then is a failure after the release this commit's.
  before=1
  if [ -n "$last" ] && git -C "$ROOT" show "$last:frontend/tools/smoke.sh" > "$DIR/smoke-before.sh" 2> /dev/null; then
    bash "$DIR/smoke-before.sh" > "$DIR/smoke-before.log" 2>&1 8>&- || before=0
  fi
  SITE_SRC="$DIR/src" SITE_STAGE="$DIR/stage" SITE_SHA="$sha" bash "$ROOT/frontend/deploy.sh" > "$DIR/deploy-$short.log" 2>&1 8>&-; rc=$?
  v=""; n=60; [ "$rc" = 0 ] || n=4   # deploy.sh also fails when its smoke test fails after a good release: /version.txt tells which
  for _ in $(seq 1 "$n"); do v="$(curl -fsS -m 5 "$SITE/version.txt?$RANDOM" 2> /dev/null || true)"; case "$v" in "$sha"*) break ;; esac; sleep 3; done
  echo "$sha" > "$DIR/seen-sha"
  case "$v" in
    "$sha"*) ;;
    *)
      if [ "$rc" != 0 ]; then
        log "$short: DEPLOY FAILED (exit $rc). The site is as it was. $DIR/deploy-$short.log ends: $(tail -4 "$DIR/deploy-$short.log" | tr '\n' ' ' | cut -c1-400)"
        mark "$sha" failure "Not deployed: the build or the release failed, the site is as it was"
      else
        log "$short: DEPLOY UNCLEAR: deploy.sh ended well but $SITE/version.txt says '${v:0:70}'"
        mark "$sha" failure "The deploy ended well but the site does not answer with this commit"
      fi
      return 0 ;;
  esac
  if [ "$rc" != 0 ] && [ "$before" = 1 ] && [ -n "$prev" ]; then
    v="$(grep -m 1 'FAIL' "$DIR/deploy-$short.log" | sed 's/^ *FAIL *//' | cut -c1-90)"
    log "$short: THE SMOKE TEST FAILED after the release, where it passed before ($DIR/deploy-$short.log): $(grep -m 6 'FAIL' "$DIR/deploy-$short.log" | tr '\n' ' ' | cut -c1-500). Putting $prev back."
    if put_back "$prev"; then
      log "$short: TAKEN BACK, the previous version (${last:0:7}) is live again"
      mark "$sha" failure "Taken back, the previous version is live. Smoke test: $v"
    else
      log "$short: SITE NOT BACK after the smoke test failed and $prev was put back ($DIR/back.log)"
      mark "$sha" failure "Smoke test failed and the previous version did not come back: tell Touko"
      tell-touko --urgent "tomorrowsstudio.com: commit $short failed the smoke test after its deploy and the previous version did not come back. Log: $DIR/log, $DIR/back.log" > /dev/null 2>&1 || true
    fi
    heal "$short"
    return 0
  fi
  echo "$sha" > "$DIR/deployed-sha"
  cp "$DIR/stage/fly.toml" "$DIR/good-fly.toml"
  if [ -n "$prev" ]; then echo "$prev" > "$DIR/previous-image"; echo "$last" > "$DIR/previous-sha"; fi
  if [ "$rc" = 0 ]; then log "$short: LIVE on $SITE, smoke test passed"; mark "$sha" success "Live on tomorrowsstudio.com, smoke test passed"
  else
    log "$short: LIVE, AND THE SMOKE TEST FAILS, as it did before this commit ($DIR/deploy-$short.log): $(grep -m 6 'FAIL' "$DIR/deploy-$short.log" | tr '\n' ' ' | cut -c1-500)"
    mark "$sha" failure "Live on tomorrowsstudio.com; the smoke test fails, as it did before this commit"
  fi
  heal "$short"
  return 0
}

back() {
  local img sha
  img="$(cat "$DIR/previous-image" 2> /dev/null || true)"; sha="$(cat "$DIR/previous-sha" 2> /dev/null || true)"
  [ -n "$img" ] || { echo "no previous image is recorded in $DIR/previous-image"; return 1; }
  log "back: putting $img (${sha:0:7}) on the machine again"
  if put_back "$img"; then
    [ -n "$sha" ] && echo "$sha" > "$DIR/deployed-sha"
    rm -f "$DIR/previous-image" "$DIR/previous-sha"
    log "back: live again: ${sha:0:7}. Main goes online again at its next push that changes the site, or with --force."
    heal back
  else log "back: THE SITE DOES NOT ANSWER WITH THAT IMAGE ($DIR/back.log)"; return 1; fi
}

if [ "$BACK" = 1 ]; then (flock -x -w 3600 8 || exit 1; back) 8>> "$DIR/lock"; exit $?; fi
[ "$ONCE" = 1 ] || log "watching $GH main for $SITE (deployed: $(cut -c1-7 "$DIR/deployed-sha" 2> /dev/null || echo nothing yet))"
while :; do
  if [ "$ONCE" = 1 ] || [ ! -e "$DIR/STOP" ]; then
    now="$(git ls-remote "$URL" refs/heads/main 2> /dev/null | cut -f1)"
    if [ -n "$now" ] && { [ "$FORCE" = 1 ] || [ "$now" != "$(cat "$DIR/seen-sha" 2> /dev/null || true)" ]; }; then
      (flock -x -w 3600 8 || exit 1; handle) 8>> "$DIR/lock"
    fi
  fi
  [ "$ONCE" = 1 ] && exit 0
  sleep 20
done
