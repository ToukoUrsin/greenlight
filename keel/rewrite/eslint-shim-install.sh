#!/bin/bash
# rewrite/eslint-shim-install.sh  (run ON a keel-base machine, next to bin/keel-lint + results/manifest.base.json; deploy-lint.sh copies them)
# Builds /home/user/rwlint/eslint-shim: a drop-in for node_modules/.bin/eslint. Bind it over that path inside a call's mount
# namespace (keeld: run_cmd(binds=[("/home/user/rwlint/eslint-shim", WS + "/node_modules/.bin/eslint")])) and EVERY lint
# invocation shape (pnpm test:code, npx eslint .., pnpm exec eslint .., node_modules/.bin/eslint .., inside pipes, redirects,
# subshells, '&', compound commands) is answered by keel-lint with real shell semantics around it: no command pattern at all.
# Uncertified argv, another cwd, ESLint-relevant environment (TIMING, DEBUG, FORCE_COLOR, NODE_ENV, ...), a terminal, or a missing
# keel-lint -> the original pnpm shim (= the real ESLint) runs, same bytes.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); H=/home/user/rwlint; BASE=${KEEL_BASE:-/home/user/excalidraw}
mkdir -p $H/certs; chmod 1777 $H/certs
# every file is swapped with mv, so a redeploy on a serving machine never shows a half-written file
if [ -f $HERE/bin/keel-lint ]; then install -m 755 $HERE/bin/keel-lint $H/keel-lint.tmp; mv $H/keel-lint.tmp $H/keel-lint; fi
if [ -f $HERE/results/manifest.base.json ]; then cp $HERE/results/manifest.base.json $H/manifest.json.tmp; mv $H/manifest.json.tmp $H/manifest.json; fi
ORIG=$BASE/node_modules/.bin/eslint
grep -q 'keel eslint drop-in' $ORIG && { echo "base .bin/eslint is already a shim"; exit 1; }
{
cat <<EOF
#!/bin/sh
# keel eslint drop-in (rewrite/eslint-shim-install.sh). Inner call (KEEL_LINT_INNER) or foreign cwd -> original pnpm shim below.
# Declined (real ESLint runs): environment that changes ESLint's bytes (TIMING table, DEBUG trace, colours, parser/babel env, flat
# config switch, node options) and a terminal on stdout/stderr (colours).
keel_env="\${TIMING+x}\${DEBUG+x}\${FORCE_COLOR+x}\${NO_COLOR+x}\${NODE_DISABLE_COLORS+x}\${CLICOLOR_FORCE+x}\${NODE_OPTIONS+x}\${NODE_ENV+x}\${BABEL_ENV+x}\${NODE_DEBUG+x}\${ESLINT_USE_FLAT_CONFIG+x}"
if [ -z "\$KEEL_LINT_INNER" ] && [ -z "\$keel_env" ] && [ ! -t 1 ] && [ ! -t 2 ] && [ -x $H/keel-lint ] && [ "\$(pwd -P)" = "$BASE" ]; then
  KEEL_LINT_INNER=1; KEEL_MANIFEST=$H/manifest.json; KEEL_CERTS=\${KEEL_CERTS:-$H/certs}; export KEEL_LINT_INNER KEEL_MANIFEST KEEL_CERTS
  if [ -n "\$KEEL_STATS_DIR" ]; then KEEL_STATS=\$KEEL_STATS_DIR/\$\$.json; export KEEL_STATS; fi
  exec $H/keel-lint eslint "\$@"
fi
EOF
tail -n +2 $ORIG
} > $H/eslint-shim.tmp
chmod 755 $H/eslint-shim.tmp; mv $H/eslint-shim.tmp $H/eslint-shim
echo "shim: $H/eslint-shim  (bind over $BASE/node_modules/.bin/eslint in the call's mount namespace)"
