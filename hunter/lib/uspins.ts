// US dossiers -> RUNS/hunter/us-pins.json for the pitch screen, plus a check of every pin (street-level, inside its city, not duplicated).
//   bun hunter/cli.ts uspins [--json]
import { RUNS, ccOf, usArea, inArea, areaOk, streetOk, host } from './util.ts';
import { existsSync, readdirSync, readFileSync, writeFileSync, renameSync } from 'fs';
export function usPins() {
  const B = RUNS + '/biz'; const pins: any[] = []; const problems: string[] = []; const seenXY = new Map<string, string>(); const seenHost = new Map<string, string>(); const shared = new Map<string, string[]>();
  for (const s of readdirSync(B).sort()) {
    if (s.startsWith('_')) continue; const f = B + '/' + s + '/dossier.json'; if (!existsSync(f)) continue;
    let d: any; try { d = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { continue; }
    if (ccOf(d) !== 'US') continue;
    const p: string[] = []; const area = usArea(d.city); const g = d.facts?.geo_precision;
    if (d.slug !== s) p.push('slug mismatch ' + d.slug);
    if (!area) p.push('city not New York/Boston: ' + d.city);
    if (d.language !== 'en') p.push('language ' + d.language);
    if (!/country=US/.test(d.own_ads?.source_url || '')) p.push('own ads not read with country=US');
    const h = host(d.url); if (seenHost.has(h)) p.push('same site as ' + seenHost.get(h)); else seenHost.set(h, s);
    let pin = false;
    if (d.lat == null || d.lon == null) p.push('no pin (' + (g || 'no geo') + ')');
    else if (!['street-number', 'street'].includes(g)) p.push('pin not street-level: ' + g);
    else if (!inArea(area, d.lat, d.lon) || !areaOk(area, d.facts?.address, String(d.facts?.geocoder || '').replace(/^nominatim:\s*/, ''))) p.push('pin outside ' + (area?.city || d.city) + ' (' + (d.facts?.address || '') + ')');
    else { const k = d.lat.toFixed(4) + ',' + d.lon.toFixed(4); const num = (String(d.facts?.address || '').match(/^\s*(\d+[A-Za-z]?)\s+([A-Za-z]+)/) || []).slice(1).join(' ').toLowerCase();
      const ex = seenXY.get(k); if (ex && ex.split('|')[1] !== num) p.push('same pin as ' + ex.split('|')[0] + ' but another address'); else { if (ex) shared.set(k, [...(shared.get(k) || [ex.split('|')[0]]), s]); else seenXY.set(k, s + '|' + num); pin = true; } }
    if (pin) { const parts = String(d.facts?.geocoder || '').replace(/^nominatim:\s*/, '').split(',').map(x => x.trim()); const k = parts.findIndex((x, i) => /^\d{1,5}[A-Za-z]?(-\d+)?$/.test(x) && i < parts.length - 3 && !/^(United States|USA)$/.test(parts[i + 1] || ''));
      const addr = String(d.facts?.address || '').replace(/^[^,\d]*,\s*(?=\d)/, ''); // "Boston Public Market, 100 Hanover St" -> "100 Hanover St"
      if (k >= 0 && parts[k + 1] && !streetOk(addr, { house_number: parts[k], road: parts[k + 1] }, true)) p.push('geocoded to another street: "' + parts[k] + ' ' + parts[k + 1] + '" for "' + addr.split(',')[0] + '"'); }
    if (pin && !(d.facts?.address_source || d.facts?.geo_evidence_id)) p.push('address has no source');
    const borough = /Manhattan/i.test(d.facts?.geocoder || '') ? 'Manhattan' : /Brooklyn/i.test(d.facts?.geocoder || '') ? 'Brooklyn' : /Queens/i.test(d.facts?.geocoder || '') ? 'Queens' : /Bronx/i.test(d.facts?.geocoder || '') ? 'Bronx' : /Staten Island/i.test(d.facts?.geocoder || '') ? 'Staten Island' : /Cambridge/i.test(d.facts?.geocoder || '') ? 'Cambridge' : /Somerville/i.test(d.facts?.geocoder || '') ? 'Somerville' : /Brookline/i.test(d.facts?.geocoder || '') ? 'Brookline' : undefined;
    { const ids = new Set((d.evidence || []).map((e: any) => e.id)); const refs = [d.own_ads?.evidence_id, d.facts?.geo_evidence_id, d.facts?.home_evidence, d.signals?.trigger_evidence_id, ...(d.reviews || []).map((r: any) => r.evidence_id), ...(d.competitor_ads || []).map((c: any) => c.evidence_id)].filter(Boolean); const bad = refs.filter((r: string) => !ids.has(r)); if (bad.length) p.push('evidence ids missing: ' + [...new Set(bad)].slice(0, 5).join(','));
      if (!d.name || !d.url) p.push('no name/url'); if ((d.reviews || []).some((r: any) => !r.source_url)) p.push('review without source_url'); }
    if (p.length) problems.push(s + ': ' + p.join('; '));
    if (pin) pins.push({ slug: s, name: d.name, url: d.url, city: area!.city, country: 'US', segment: d.segment, lat: d.lat, lon: d.lon, address: d.facts?.address, address_source: d.facts?.address_source, geo_precision: g, borough, runs_ads: (d.own_ads?.running || 0) > 0, own_ads: d.own_ads?.running || 0, own_ads_source: d.own_ads?.source_url, has_film: existsSync(B + '/' + s + '/final.mp4') });
  }
  for (const x of pins) { const sh = shared.get(x.lat.toFixed(4) + ',' + x.lon.toFixed(4)); if (sh) x.shared_building = sh.filter(y => y !== x.slug); } // real shared buildings (a food incubator, a studio building): same address, so same pin
  const f = RUNS + '/hunter/us-pins.json'; writeFileSync(f + '.tmp', JSON.stringify(pins, null, 2)); renameSync(f + '.tmp', f);
  const by = (c: string) => pins.filter(x => x.city === c);
  const counts = { 'New York': by('New York').length, Manhattan: pins.filter(x => x.borough === 'Manhattan').length, Boston: by('Boston').length, runs_ads: pins.filter(x => x.runs_ads).length, has_film: pins.filter(x => x.has_film).length };
  return { file: f, counts, pins: pins.length, shared_buildings: [...shared.values()], problems, list: pins.map(x => x.city + ' | ' + x.slug + ' | ' + x.name + ' | ' + x.segment + ' | ' + x.address + (x.borough ? ' (' + x.borough + ')' : '') + ' | ' + x.geo_precision + (x.runs_ads ? ' | runs ads' : '') + (x.has_film ? ' | film' : '')) };
}
