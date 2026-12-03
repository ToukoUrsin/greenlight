"""Mirror the films into frontend/public/media so the wall and buyer page play from disk on slow Wi-Fi.

Plan: ideas/frontend-redesign-plan.md (stage risk: the venue link measured ~150 KB/s on 2026-12-03)

Reads public/data/snapshot.json, downloads each film's files from the live site in
priority order (small things for every film first, full films for the demo businesses
next, everything else last) and rewrites public/media/manifest.json after every file,
so the app can use a partial mirror. Safe to stop and rerun: finished files are kept.

Usage: python3 tools/mirror_media.py [--workers 4] [--only tiles|previews|finals|wides|posters]

Changes:
- 2026-12-03: Initial implementation
- 2026-12-03: Mirror wide cuts (preview-16x9, poster-16x9, final-16x9) where they exist
- 2026-12-03: Save the server's unlock answer per paid business (unlock.json), the live site restarted empty
- 2026-12-03: unlock.json only gains facts; a locked answer no longer erases a known key
"""
import argparse
import json
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

LIVE = 'https://greenlight-arctic.fly.dev'
UA = {'User-Agent': 'media-mirror'}
ROOT = Path(__file__).resolve().parent.parent
MEDIA = ROOT / 'public' / 'media'
lock = threading.Lock()
done_bytes = 0


def fetch(url: str, dest: Path) -> int:
    """Download url to dest atomically. Returns bytes written, 0 if already there, -1 on failure."""
    if dest.exists() and dest.stat().st_size > 0:
        return 0
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_suffix(dest.suffix + '.part')
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as res:
                expected = int(res.headers.get('content-length') or 0)
                data = res.read()
            if expected and len(data) != expected:
                raise IOError(f'short read {len(data)}/{expected}')
            part.write_bytes(data)
            part.replace(dest)
            return len(data)
        except urllib.error.HTTPError as err:
            if err.code in (402, 403, 404):
                return -1
            time.sleep(2 + attempt * 3)
        except Exception:
            time.sleep(2 + attempt * 3)
    return -1


def write_manifest() -> None:
    files = sorted(
        f'{p.parent.name}/{p.name}'
        for p in MEDIA.glob('*/*')
        if p.is_file() and (p.suffix in ('.mp4', '.jpg') or p.name == 'unlock.json') and p.stat().st_size > 0
    )
    tmp = MEDIA / 'manifest.json.part'
    tmp.write_text(json.dumps(files))
    tmp.replace(MEDIA / 'manifest.json')


def job(slug: str, name: str, url: str) -> None:
    global done_bytes
    n = fetch(url, MEDIA / slug / name)
    with lock:
        if n > 0:
            done_bytes += n
            write_manifest()
        state = 'ok' if n > 0 else 'kept' if n == 0 else 'MISSING'
        print(f'{state:8s} {slug}/{name} {n if n > 0 else ""}', flush=True)


def clean_stream(slug: str, key: str = 'stream') -> str | None:
    """Signed URL of the clean film ('stream') or its wide cut ('stream_wide'), only for paid businesses."""
    try:
        with urllib.request.urlopen(urllib.request.Request(f'{LIVE}/api/unlock/{slug}', headers=UA), timeout=30) as res:
            body = json.load(res)
        return LIVE + body[key] if body.get('paid') and body.get(key) else None
    except Exception:
        return None


def save_unlock(slug: str) -> None:
    """Keep the server's own answer about a payment (key, order, time, test flag) next to the film.

    The live site can restart empty; this file is then the page's record that the business paid.
    Signed URLs are left out because they expire. A record only ever gains facts: a failed,
    not-paid or locked answer changes nothing, and a field the new answer lacks keeps its old
    value. (On 3 Dec at 16:02 the server began answering {paid, locked} with no key, and a plain
    overwrite erased the key that had been read earlier.)
    """
    try:
        with urllib.request.urlopen(urllib.request.Request(f'{LIVE}/api/unlock/{slug}', headers=UA), timeout=30) as res:
            body = json.load(res)
    except Exception:
        return
    if not body.get('paid'):
        return
    dest = MEDIA / slug / 'unlock.json'
    try:
        record = json.loads(dest.read_text())
    except Exception:
        record = {}
    fresh = {k: body[k] for k in ('test', 'at', 'license_key', 'order_id', 'receipt_url') if body.get(k) is not None}
    if not fresh and record:
        print(f'kept     {slug}/unlock.json (server answered without details: {sorted(body)})', flush=True)
        return
    record.update(fresh)
    record['paid'] = True
    record['mirrored_at'] = time.strftime('%Y-%m-%dT%H:%M:%S%z')
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(record, indent=1))
    print(f'ok       {slug}/unlock.json', flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--workers', type=int, default=4)
    ap.add_argument('--only', choices=['tiles', 'previews', 'finals', 'wides', 'posters'])
    args = ap.parse_args()

    snap = json.loads((ROOT / 'public' / 'data' / 'snapshot.json').read_text())
    films = [b for b in snap['biz'] if b.get('has_preview')]
    # Demo order: the paid ones, the unpaid rehearsal backup, sponsors, then by hunter score.
    lead = ['kaffaroastery', 'kakkugalleria', 'helsinkiflowerstudio']
    films.sort(key=lambda b: (
        lead.index(b['slug']) if b['slug'] in lead else len(lead),
        0 if b.get('kind') == 'tech' else 1,
        -(b.get('signals') or {}).get('score', 0),
    ))
    slugs = [b['slug'] for b in films]
    paid = [b['slug'] for b in films if b.get('paid')]
    url = lambda s, f: f'{LIVE}/m/{s}/{f}'

    phases: list[tuple[str, list[tuple[str, str, str]]]] = [
        ('tiles', [(s, f, url(s, f)) for s in slugs for f in ('poster-s.jpg', 'tile.mp4')]),
        ('previews', [(s, 'preview.mp4', url(s, 'preview.mp4')) for s in slugs[:12]]),
        ('finals', [(s, 'final.mp4', u) for s in paid if (u := clean_stream(s))]),
        # Wide cuts exist only for some films (the two paid ones on 3 Dec); a 404 is normal here.
        ('wides', [(s, f, url(s, f)) for s in slugs for f in ('preview-16x9.mp4', 'poster-16x9.jpg')]
         + [(s, 'final-16x9.mp4', u) for s in paid if (u := clean_stream(s, 'stream_wide'))]),
        ('previews', [(s, 'preview.mp4', url(s, 'preview.mp4')) for s in slugs[12:]]),
        ('posters', [(s, 'poster.jpg', url(s, 'poster.jpg')) for s in slugs]),
    ]

    MEDIA.mkdir(parents=True, exist_ok=True)
    if not args.only or args.only == 'finals':
        for s in paid:
            save_unlock(s)
    start = time.time()
    for name, jobs in phases:
        if args.only and args.only != name:
            continue
        print(f'--- {name}: {len(jobs)} files', flush=True)
        with ThreadPoolExecutor(args.workers) as pool:
            list(pool.map(lambda j: job(*j), jobs))
        write_manifest()
    took = time.time() - start
    print(f'done: {done_bytes / 1e6:.1f} MB new in {took:.0f}s; manifest has '
          f'{len(json.loads((MEDIA / "manifest.json").read_text()))} files', flush=True)


if __name__ == '__main__':
    sys.exit(main())
