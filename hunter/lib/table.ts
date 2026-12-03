// One sourced table of small businesses for a segment + city, in a single Keenable SELECT query (SQL over live web search).
import { runSelect } from './select.ts';
import { RUNS, ensure, norm, now } from './util.ts';
import { writeFileSync } from 'fs';
const Q: Record<string, string[]> = {
  'coffee-roastery': ['specialty coffee roastery', 'kahvipaahtimo', 'pienpaahtimo kahvi'], bakery: ['artisan bakery', 'leipomo', 'hapanjuurileipä leipomo'], ceramics: ['ceramics studio', 'keramiikka studio', 'käsintehty keramiikka'],
  'craft-brewery': ['craft brewery', 'pienpanimo', 'craft beer taproom'], chocolate: ['chocolate maker', 'suklaapuoti', 'käsintehty suklaa'], skincare: ['natural skincare brand', 'luonnonkosmetiikka', 'kotimainen ihonhoito'],
  florist: ['florist', 'kukkakauppa', 'kukkasidonta'], design: ['design shop', 'design studio homeware', 'sisustus design kauppa'], candles: ['handmade candles', 'kynttilät käsintehty', 'tuoksukynttilä'],
};
export async function sourcedTable(segment: string, city: string) {
  const qs = (Q[segment] || [segment, segment, segment]).flatMap(q => [q + ' ' + city, q + ' ' + city + ' small independent']);
  const sql = "SELECT url, UNNEST(\n  SEM_EXTRACT_ALL(\n    content,\n    'a small independent " + segment.replace(/'/g, '') + " business located in " + city.replace(/'/g, '') + " or nearby',\n    name := 'business name',\n    website := 'the business own website URL if given',\n    neighbourhood := 'district or street',\n    what := 'what they sell, max 10 words',\n    evidence := 'per_field'\n  ),\n  recursive := true\n)\nFROM WEB_SEARCH(\n  " + qs.map(q => "'" + q.replace(/'/g, '') + "'").join(',\n  ') + "\n)\nWHERE SEM_MATCH(content, 'names one or more small independent " + segment + " businesses in " + city + "')";
  const t0 = Date.now(); const r = await runSelect(sql);
  const rsid = (String(r.text).match(/result_set_id:\s*(\w+)/) || [])[1];
  let grouped: any = null;
  if (rsid) {
    const g = ["SELECT", "  SEM_NORM(name, 'merge spellings of the same business') AS business,", "  count(DISTINCT url) AS sources,", "  list(DISTINCT url) AS source_urls,", "  max(website) AS website,", "  max(neighbourhood) AS neighbourhood,", "  max(what) AS what", "FROM " + rsid, "WHERE name IS NOT NULL", "GROUP BY SEM_NORM(name, 'merge spellings of the same business')", "ORDER BY sources DESC", "LIMIT 60"].join(String.fromCharCode(10));
    const gr = await runSelect(g); grouped = { sql: g, text: gr.text, data: gr.data };
    const gid = (String(gr.text).match(/result_set_id:\s*(\w+)/) || [])[1];
    if (gid) { const fq = ['SELECT business, sources, website, neighbourhood, what', 'FROM ' + gid, 'ORDER BY sources DESC', 'LIMIT 40'].join(String.fromCharCode(10)); const fr = await runSelect(fq); grouped.final = { sql: fq, text: fr.text, data: fr.data, result_set_id: gid }; }
  }
  const rows = Array.isArray(r.data?.rows) ? r.data.rows : Array.isArray(r.data) ? r.data : r.data?.result?.rows || r.data;
  const out = { segment, city, at: now(), seconds: Math.round((Date.now() - t0) / 1000), sql, isError: r.isError, rows, result_set_id: rsid, grouped, raw: typeof r.data === 'string' ? r.text.slice(0, 20000) : undefined, via: 'keenable-select' };
  ensure(RUNS + '/hunter/select'); const f = RUNS + '/hunter/select/' + segment + '-' + norm(city).replace(/ /g, '-') + '.json'; writeFileSync(f, JSON.stringify(out, null, 2));
  return { file: f, seconds: out.seconds, result_set_id: rsid, grouped: grouped ? String(grouped.final?.text || grouped.text).slice(0, 2500) : null, isError: r.isError, n: Array.isArray(rows) ? rows.length : null, sample: Array.isArray(rows) ? rows.slice(0, 5) : String(r.text).slice(0, 1500) };
}
