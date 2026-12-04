#!/usr/bin/env bash
# Smoke test: is the site up, do an owner's pages open, does the film play, and can somebody pay?
# Run it before a deploy (against a local build) and after one (against production). curl only.
#
#   frontend/tools/smoke.sh                              production: tomorrowsstudio.com + films.tomorrowsstudio.com
#   frontend/tools/smoke.sh --site http://localhost:4173 a local `vite preview` (its /go, /m and /api go to the live film site)
#   frontend/tools/smoke.sh --no-pay                     skip the checkout checks
#   frontend/tools/smoke.sh --slug kaffaroastery --pay-slug boat --codes TRAIN29,TODAY49
#
# What it leaves behind: nothing on our side. The checkout checks open CREEM checkout sessions for --pay-slug
# (default: boat, a sponsor's ad, never a prospect) and close nothing; a session that nobody pays charges nobody.
# POSTs are sent with an empty body, which the services refuse (400) before writing anything.
#
# PASS/FAIL/WARN per line; exit 1 when anything FAILs. A WARN is something a person should look at
# (CREEM in test mode, a code CREEM does not know, the old landing page still deployed).
set -uo pipefail

SITE="https://tomorrowsstudio.com"
FILMS="https://films.tomorrowsstudio.com"
SLUG="kaffaroastery"
PAY_SLUG="boat"
CODES="TRAIN29,TODAY49"
PAY=1
while [ $# -gt 0 ]; do
  case "$1" in
    --site) SITE="${2%/}"; shift 2 ;;
    --films) FILMS="${2%/}"; shift 2 ;;
    --slug) SLUG="$2"; shift 2 ;;
    --pay-slug) PAY_SLUG="$2"; shift 2 ;;
    --codes) CODES="$2"; shift 2 ;;
    --no-pay) PAY=0; shift ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "unknown option $1"; exit 2 ;;
  esac
done
ONLINE=0; case "$SITE" in https://*) ONLINE=1 ;; esac

fails=0; warns=0; passes=0
pass() { passes=$((passes + 1)); printf '  PASS  %s\n' "$1"; }
fail() { fails=$((fails + 1)); printf '  FAIL  %s\n' "$1"; }
warn() { warns=$((warns + 1)); printf '  WARN  %s\n' "$1"; }
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

# get URL [curl options]: fills $code, $ctype, $loc and $TMP/body
get() {
  local url="$1"; shift
  local out
  out="$(curl -s -m 25 -o "$TMP/body" -w '%{http_code}\t%{content_type}\t%{redirect_url}' "$@" "$url" 2>/dev/null)" || out="000		"
  code="$(printf '%s' "$out" | cut -f1)"; ctype="$(printf '%s' "$out" | cut -f2)"; loc="$(printf '%s' "$out" | cut -f3)"
}
# expect NAME URL CODE [content-type part] [text the body must contain]
expect() {
  local name="$1" url="$2" want="$3" type="${4:-}" has="${5:-}"
  get "$url"
  if [ "$code" != "$want" ]; then fail "$name: $code, wanted $want ($url)"; return 1; fi
  if [ -n "$type" ] && ! printf '%s' "$ctype" | grep -qi "$type"; then fail "$name: answered $ctype, wanted $type ($url)"; return 1; fi
  if [ -n "$has" ] && ! grep -q -- "$has" "$TMP/body"; then fail "$name: the answer lacks '$has' ($url)"; return 1; fi
  pass "$name"
}
# refused NAME URL: an empty POST must be turned away by the service itself (400), not lost on the way (404, 5xx)
refused() {
  get "$2" -X POST -H 'content-type: text/plain' --data ''
  if [ "$code" = "400" ]; then pass "$1"; else fail "$1: an empty POST answered $code, wanted 400 ($2)"; fi
}
# film NAME URL: the first KB of a video, asked for as a browser does
film() {
  get "$2" -H 'Range: bytes=0-1023'
  if { [ "$code" = "206" ] || [ "$code" = "200" ]; } && printf '%s' "$ctype" | grep -qi 'video/mp4'; then pass "$1"; else fail "$1: $code $ctype ($2)"; fi
}
# checkout NAME URL: /go must hand the buyer to CREEM, and CREEM's page must open
checkout() {
  local name="$1" url="$2"
  get "$url"
  if [ "$code" != "302" ] && [ "$code" != "303" ]; then fail "$name: /go answered $code, wanted a redirect to CREEM ($url)"; return 1; fi
  if ! printf '%s' "$loc" | grep -Eqi '^https://([a-z0-9-]+\.)*creem\.io/'; then fail "$name: redirected to ${loc:-nowhere}, not to CREEM"; return 1; fi
  local to="$loc"
  get "$to" -L
  if [ "$code" != "200" ]; then fail "$name: CREEM's checkout page answered $code"; return 1; fi
  pass "$name"
  if printf '%s' "$to" | grep -q '/test/'; then warn "$name: CREEM is in TEST mode here, a real card is not charged"; fi
}

echo "site   $SITE"
echo "films  $FILMS"
echo "slug   $SLUG   pay-slug $PAY_SLUG"
echo

echo "The site"
if expect "landing page" "$SITE/" 200 html 'id="root"'; then
  cp "$TMP/body" "$TMP/index.html"
  js="$(grep -o 'assets/index-[^"]*\.js' "$TMP/index.html" | head -1)"
  css="$(grep -o 'assets/index-[^"]*\.css' "$TMP/index.html" | head -1)"
  if [ -n "$js" ] && expect "the page's script" "$SITE/$js" 200 javascript; then
    cp "$TMP/body" "$TMP/app.js"
    # The landing page of 3 Dec 18:00 (logo animation over a strip of films) names this class; the older one (one big film) does not.
    if grep -q 'ld-top-bare' "$TMP/app.js"; then pass "the landing page is the current one"; else warn "the OLD landing page is deployed (one big film at the top)"; fi
  else
    [ -n "$js" ] || fail "the landing page names no script"
  fi
  [ -n "$css" ] && expect "the page's styles" "$SITE/$css" 200 css
fi
expect "owner's page /v/$SLUG" "$SITE/v/$SLUG" 200 html 'id="root"'
expect "our work /work" "$SITE/work" 200 html
expect "sign-in /login" "$SITE/login" 200 html
expect "studio /portal" "$SITE/portal" 200 html
get "$SITE/data/snapshot.json" -I
if [ "$code" = "200" ]; then pass "the snapshot is there"; else fail "the snapshot: $code"; fi
# The owner's page reads the small record (/data/biz, what the night publisher writes); the console and the mirror read the full one.
expect "the owner page's record (/data/biz)" "$SITE/data/biz/$SLUG.json" 200 json '"slug"'
expect "one business's full record (/data/record)" "$SITE/data/record/$SLUG.json" 200 json '"biz"'
expect "the public film list (/data/wall.json)" "$SITE/data/wall.json" 200 json
get "$SITE/media/$SLUG/preview.mp4" -H 'Range: bytes=0-1023'
if [ "$code" = "206" ] || [ "$code" = "200" ]; then film "the film, from the site's own copy" "$SITE/media/$SLUG/preview.mp4"; else film "the film, through the site" "$SITE/m/$SLUG/preview.mp4"; fi
expect "the sheet service (/sheets/live)" "$SITE/sheets/live" 200 json '"payments"'
refused "the order form reaches the sheet service" "$SITE/sheets/orders"
if [ "$ONLINE" = 1 ]; then
  expect "orders (contact details) are closed to strangers" "$SITE/sheets/orders" 404
  expect "change requests are closed to strangers" "$SITE/sheets/feedback" 404
fi

echo
echo "The brand mirror and the live wall"
expect "mirror /on/$SLUG" "$SITE/on/$SLUG" 200 html 'id="root"'
expect "live wall /live" "$SITE/live" 200 html 'id="root"'
if expect "wall data (/data/livewall.json)" "$SITE/data/livewall.json" 200 json '"films"'; then
  total="$(grep -o '"total":[0-9]*' "$TMP/body" | head -1 | cut -d: -f2)"
  if [ "${total:-0}" -gt 0 ]; then pass "the wall counts $total films"; else fail "the wall counts no films"; fi
  site_host="$(grep -o '"host":"[^"]*"' "$TMP/body" | head -1 | cut -d'"' -f4)"
  [ -n "$site_host" ] && expect "lookup finds a film (/data/find?site=$site_host)" "$SITE/data/find?site=$site_host" 200 json '"found":true'
fi
expect "lookup says no for a site we do not have" "$SITE/data/find?site=no-such-store-example.com" 200 json '"found":false'
expect "wall reservations, public view (/sheets/wall)" "$SITE/sheets/wall" 200 json '"stage"'
refused "a reservation reaches the sheet service" "$SITE/sheets/wall"
[ "$ONLINE" = 1 ] && expect "reservations (contact details) are closed to strangers" "$SITE/sheets/wall/all" 404

echo
echo "The film site"
expect "it is up (/healthz)" "$FILMS/healthz" 200 json '"ok":true'
expect "buyer page /v/$SLUG" "$FILMS/v/$SLUG" 200 html 'window.GL='
film "the film (/m/$SLUG/preview.mp4)" "$FILMS/m/$SLUG/preview.mp4"
expect "paid or not (/api/unlock/$SLUG)" "$FILMS/api/unlock/$SLUG" 200 json '"paid"'
expect "the numbers are closed to strangers (/api/stats)" "$FILMS/api/stats" 404
get "$FILMS/api/creem/webhook" -X POST -H 'content-type: application/json' --data '{}'
case "$code" in
  400|401|403) pass "the payment webhook is there and refuses an unsigned call ($code)" ;;
  2*) fail "the payment webhook ACCEPTED an unsigned call ($code)" ;;
  *) fail "the payment webhook answered $code to an unsigned call" ;;
esac

if [ "$PAY" = 1 ]; then
  echo
  echo "Paying"
  checkout "checkout from the film site (/go/$PAY_SLUG)" "$FILMS/go/$PAY_SLUG"
  checkout "checkout through the site (/go/$PAY_SLUG)" "$SITE/go/$PAY_SLUG"
  checkout "checkout for the set of five (?plan=pack)" "$FILMS/go/$PAY_SLUG?plan=pack"
  for c in $(printf '%s' "$CODES" | tr ',' ' '); do
    get "$FILMS/go/$PAY_SLUG?code=$c"
    if printf '%s' "$loc" | grep -Eqi '^https://([a-z0-9-]+\.)*creem\.io/'; then pass "code $c opens a checkout"
    elif [ "$code" = "302" ] || [ "$code" = "303" ]; then warn "code $c: CREEM does not take it (not made yet, used up or past its time); buyers land back on the page at the usual price"
    else fail "code $c: /go answered $code"; fi
  done
fi

echo
echo "$passes passed, $warns to look at, $fails failed"
[ "$fails" = 0 ]
