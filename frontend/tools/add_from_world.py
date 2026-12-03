"""Add a business from the pitch screen's data to the site's snapshot, so the site can show the same
business the live demo shows (the demo's hero is in New York; the site's snapshot is this morning's Helsinki).

Reads world/public/data/dossier/<slug>.json (what world/tools/dossier/build.ts wrote from the real dossier)
and world/public/data/city/businesses.json, and writes one record in the snapshot's own shape into
frontend/public/data/snapshot.json, replacing an earlier record of the same slug. Nothing is invented:
a field the pitch screen's data does not hold is left empty, and only a captured homepage headline is
marked as the business's own words.

Usage: python3 frontend/tools/add_from_world.py swmsweets [more slugs]
Then:  python3 frontend/tools/mirror_media.py          (its films, from the live site)
       bun brief/cli.ts make swmsweets && bun brief/cli.ts aggregate   (its sheet), and restart sheets/server.ts

Changes:
- 2026-12-03: Initial implementation
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
WORLD = ROOT / 'world' / 'public' / 'data'
SNAPSHOT = ROOT / 'frontend' / 'public' / 'data' / 'snapshot.json'


def host(url: str) -> str:
    return (url or '').split('//')[-1].split('/')[0].removeprefix('www.')


def record(slug: str) -> dict:
    d = json.loads((WORLD / 'dossier' / f'{slug}.json').read_text())
    pins = json.loads((WORLD / 'city' / 'businesses.json').read_text())
    pin = next((p for p in pins if p.get('slug') == slug), {})
    film = pin.get('film') or {}
    own = d.get('own_ads') or {}
    brand = (d.get('brand') or {}).get('roles') or {}
    history = d.get('history') or []
    site = host(d.get('url', ''))

    evidence = []

    def row(claim: str, quote: str, url: str, via: str, at: str) -> None:
        evidence.append({'id': f'e{len(evidence) + 1}', 'claim': claim, 'quote': quote, 'source': host(url),
                         'source_url': url, 'via': via, 'fetched_at': at})

    if d.get('one_liner'):
        row(f"Homepage: {d['one_liner']}", '', d['url'], 'keenable-fetch', d.get('created_at') or '')
    for h in history:
        day = (h.get('as_of') or '')[:10]
        row(f"Homepage as captured {day}: \"{h.get('headline', '')}\"", h.get('headline', ''), h.get('src') or d['url'],
            'keenable-time-machine', h.get('at') or '')
        if h.get('note'):
            row(f"Homepage as captured {day}: {h['note']}", '', h.get('src') or d['url'], 'keenable-time-machine', h.get('at') or '')
    if own.get('src'):
        video = 'with a video ad' if own.get('has_video') else 'no video ad'
        row(f"Meta Ad Library: {own.get('running', 0)} ad(s) running, {video}", '', own['src'], 'keenable-fetch', own.get('at') or '')

    reviews = [{'quote': r['quote'], 'author': r.get('author') or '', 'source': r.get('source') or host(r.get('src', '')),
                'source_url': r.get('src') or ''} for r in d.get('reviews') or [] if r.get('quote')]
    latest = max(history, key=lambda h: h.get('as_of') or '', default={})

    return {
        'slug': slug, 'standin': False, 'paid': None, 'created_at': d.get('created_at'),
        'has_preview': bool(film), 'has_wide': True, 'has_tile': bool(film), 'has_poster': bool(film),
        'logo_path': None, 'photos': [],
        'name': d['name'], 'url': d['url'], 'kind': 'smb', 'segment': d.get('segment') or '',
        'city': d.get('city') or '', 'lat': d.get('lat'), 'lon': d.get('lon'), 'language': 'en',
        'one_liner': d.get('one_liner') or '', 'address': d.get('address') or '', 'founded': d.get('founded') or '',
        'headline': latest.get('headline') or '',
        'brand_primary': brand.get('primary') or '', 'brand_accent': brand.get('accent') or '',
        'signals': {'score': d.get('score') or 0, 'no_video_ads': not own.get('has_video'), 'why': d.get('why') or [],
                    'trigger_en': '', 'usable_photos': len(d.get('photos') or [])},
        'own_ads': {'running': own.get('running') or 0, 'has_video_ads': bool(own.get('has_video')), 'source_url': own.get('src') or ''},
        'keenable': {'calls': (d.get('keenable') or {}).get('calls') or 0, 'cost_usd': (d.get('keenable') or {}).get('cost_usd') or 0,
                     'features': (d.get('keenable') or {}).get('features') or [], 'seconds': (d.get('keenable') or {}).get('seconds') or 0},
        'reviews': reviews, 'evidence': evidence,
        'storyboard': {'concept': '', 'hook': '', 'duration_s': film.get('seconds') or 0, 'template': ''} if film else None,
        'status': {'stage': 'edit', 'substage': 'done', 'mode': 'studio', 'note': '', 'shots_done': 0, 'shots_total': 0,
                   'updated_at': pin.get('foundAt') and d.get('built_at') or d.get('created_at')},
        'from': f'world/public/data/dossier/{slug}.json',
    }


def main() -> None:
    slugs = sys.argv[1:]
    if not slugs:
        sys.exit(__doc__)
    snap = json.loads(SNAPSHOT.read_text())
    for slug in slugs:
        rec = record(slug)
        snap['biz'] = [b for b in snap['biz'] if b['slug'] != slug] + [rec]
        print(f"{slug}: {rec['name']}, {rec['address']}; {len(rec['evidence'])} evidence rows, {len(rec['reviews'])} reviews, film {rec['storyboard']['duration_s'] if rec['storyboard'] else 'none'} s")
    # The snapshot is kept minified, as the file was written; anything else rewrites every line of it.
    SNAPSHOT.write_text(json.dumps(snap, ensure_ascii=False, separators=(',', ':')))


if __name__ == '__main__':
    main()
