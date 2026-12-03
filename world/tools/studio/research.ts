// Station 1 "studio" research data: own ads, competitor ads, market (fine-tune set) clips, takeaways.
// Run: cd /home/ubuntu/work/arctichack/world && nice -n 10 bun tools/studio/research.ts
import { readFileSync, existsSync, statSync, mkdirSync, readdirSync, writeFileSync, copyFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const RUNS = "/bulk3/runs/arctichack";
const BIZ = RUNS + "/biz";
const MEDIA = RUNS + "/world/media/studio/research";
const URLBASE = "./media/studio/research";
const OUT = "/home/ubuntu/work/arctichack/world/public/data/studio/research.json";
const SIGNAL = RUNS + "/learn/ads-round2/signal.jsonl";
const CLIPSJ = RUNS + "/learn/ads-round2/clips.jsonl";
const CLIPDIR = RUNS + "/learn/ads-round1/clips";
const NOW = Date.now();
const gaps: string[] = [];
for (const d of ["", "/comp", "/own", "/market"]) mkdirSync(MEDIA + d, { recursive: true });

type Ad = { brand: string; domain?: string; days: number | null; label: "long" | "died" | "mid"; running?: boolean; started?: string; stopped?: string; format?: string; image?: string; clip?: string; text?: string; textFull?: string; source: string; [k: string]: unknown };

// ---------- helpers ----------
const fresh = (out: string, src: string) => existsSync(out) && statSync(out).mtimeMs >= statSync(src).mtimeMs && statSync(out).size > 0;
// video encodes go to the render farm (Touko 15:34 EET: nothing heavy on the box); stills stay local and light
const FARM_FFMPEG = "/home/ubuntu/work/arctichack/factory/farm/bin/ffmpeg";
function ff(args: string[], farm = false): boolean {
  const bin = farm && existsSync(FARM_FFMPEG) ? FARM_FFMPEG : "ffmpeg";
  const r = spawnSync("nice", ["-n", "10", bin, "-hide_banner", "-loglevel", "error", "-y", "-threads", "2", ...args], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, GL_FARM_QUIET: "1", PATH: "/home/ubuntu/work/arctichack/factory/farm/bin:" + process.env.PATH } });
  if (r.status !== 0) console.error("ffmpeg failed:", args.join(" "), String(r.stderr).slice(0, 300));
  return r.status === 0;
}
function toJpg(src: string, out: string, max = 720): boolean {
  if (fresh(out, src)) return true;
  return ff(["-i", src, "-frames:v", "1", "-vf", "scale='if(gte(iw,ih),min(" + max + ",iw),-2)':'if(gte(iw,ih),-2,min(" + max + ",ih))'", "-q:v", "3", out]);
}
function probeDur(src: string): number {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src]);
  return parseFloat(String(r.stdout)) || 0;
}
function toClip(src: string, out: string, poster: string): boolean {
  let ok = true;
  if (!fresh(out, src)) ok = ff(["-i", src, "-t", "5", "-an", "-vf", "scale='min(480,iw)':-2:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "medium", "-g", "15", "-movflags", "+faststart", out], true);
  if (ok && !fresh(poster, out)) {
    const t = Math.min(1, probeDur(out) / 2);
    ok = ff(["-ss", t.toFixed(2), "-i", out, "-frames:v", "1", "-q:v", "3", poster]);
  }
  return ok;
}
const label = (days: number | null, running?: boolean): Ad["label"] =>
  days == null ? "mid" : days >= 30 ? "long" : days <= 7 && !running ? "died" : "mid";
const daysSince = (iso?: string) => (iso ? Math.max(0, Math.floor((NOW - Date.parse(iso + "T00:00:00Z")) / 86400000)) : null);
function short(s: string, n = 140): string {
  s = s.replace(/\s+/g, " ").trim();
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const i = cut.lastIndexOf(" ");
  return (i > n * 0.6 ? cut.slice(0, i) : cut).replace(/[,;:.\-–(\s]+$/, "") + "…";
}
function cleanAdText(t?: string): string {
  if (!t) return "";
  return t.replace(/&amp;/g, "&").replace(/Open Dropdown/g, "").replace(/!\[[^\]]*\]\(\s*/g, "").replace(/\[[^\]]*\]\(\s*/g, "").replace(/\*+/g, "").replace(/\s+/g, " ").trim();
}
function cleanMd(t: string): string {
  return t.replace(/^\s*(#+|[-*]|\d+\.)\s*/, "").replace(/^[*_]+/, "").replace(/\*\*/g, "").replace(/`/g, "").replace(/\s+/g, " ").trim();
}
// display version: drop evidence refs like [d35], (e35), (dossier e7, d54: ...)
function displayMd(t: string): string {
  return t.replace(/\s*\[(?:[de]\d+[^\]]*)\]/g, "").replace(/\s*\((?:[^()]*\b[de]\d+\b[^()]*)\)/g, "").replace(/\s+([,.;:])/g, "$1").replace(/\s+/g, " ").trim();
}
const readJson = (p: string) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

// ---------- targets ----------
const slugs = readdirSync(BIZ).filter((s) => !s.startsWith("_") && existsSync(BIZ + "/" + s + "/dossier.json"));
type T = { slug: string; d: any; final: boolean; pitchCity: boolean };
const targets: T[] = [];
for (const slug of slugs) {
  const d = readJson(BIZ + "/" + slug + "/dossier.json");
  if (!d) { gaps.push(slug + ": dossier.json unreadable"); continue; }
  const final = existsSync(BIZ + "/" + slug + "/final.mp4");
  const pitchCity = /new york|boston|brooklyn|manhattan|queens/i.test(String(d.city || "")) && (d.competitor_ads || []).length > 0;
  if (final || pitchCity) targets.push({ slug, d, final, pitchCity });
}

// ---------- market pool from the fine-tune set ----------
const clipFiles = new Set(readdirSync(CLIPDIR));
const adText = new Map<string, string>();
for (const l of readFileSync(CLIPSJ, "utf8").split("\n")) {
  if (!l) continue;
  try { const j = JSON.parse(l); if (j.ad_text && !adText.has(j.ad_id)) adText.set(j.ad_id, String(j.ad_text)); } catch {}
}
const sig: any[] = [];
for (const l of readFileSync(SIGNAL, "utf8").split("\n")) {
  if (!l) continue;
  try {
    const j = JSON.parse(l);
    if (j.signal?.kind !== "meta-ad-library-run-time") continue;
    const f = String(j.clip).split("/").pop()!;
    if (!clipFiles.has(f)) continue;
    j._file = CLIPDIR + "/" + f;
    sig.push(j);
  } catch {}
}
const sigById = new Map(sig.map((j) => [j.id, j]));
function segWords(d: any): string {
  return (String(d.segment || "") + " " + String(d.one_liner || "")).toLowerCase();
}
function marketSegs(d: any): string[] {
  const w = segWords(d);
  const seg = String(d.segment || "");
  const map: Record<string, string[]> = {
    "coffee-roastery": ["coffee-roastery", "cafe"], bakery: ["bakery", "cafe"], chocolate: ["chocolate", "food-product", "bakery"],
    ceramics: ["ceramics", "design"], candles: ["candles", "design"], tea: ["tea", "drink-product", "cafe"],
    icecream: ["icecream", "food-product"], skincare: ["skincare"], design: ["design"], florist: ["florist"],
    "craft-brewery": ["drink-product", "food-product"], jewellery: ["jewellery", "fashion"], "plant-based-meat": ["food-product", "restaurant"],
  };
  if (map[seg]) return map[seg];
  if (/skincare|deodorant|soap|cosmetic/.test(w)) return ["skincare"];
  if (/jewel|watch|smyck/.test(w)) return ["jewellery", "fashion"];
  if (/coffee/.test(w)) return map["coffee-roastery"];
  if (/chocolate/.test(w)) return map.chocolate;
  return [];
}
function toMarketAd(j: any, studied: boolean): Ad | null {
  const base = j.id as string;
  const out = MEDIA + "/market/" + base + ".mp4";
  const poster = MEDIA + "/market/" + base + ".jpg";
  if (!toClip(j._file, out, poster)) return null;
  const s = j.signal;
  const days = Math.round(Number(s.days_running) * 10) / 10;
  const t = cleanAdText(adText.get(j.ad_id));
  const ad: Ad = {
    brand: String(j.brand).trim(), days, label: label(days, !!s.still_running), running: !!s.still_running,
    started: s.start || undefined, stopped: s.end || undefined, format: "video",
    clip: URLBASE + "/market/" + base + ".mp4", image: URLBASE + "/market/" + base + ".jpg",
    segment: j.segment, country: j.country, source: j.source_url, sid: j.id,
  };
  if (t) ad.text = short(t, 110);
  if (studied) ad.studied = true;
  return ad;
}
const KW: Record<string, RegExp> = {
  chocolate: /\bchocolates?\b|\bcocoa\b|cacao|praline|truffle|bonbon/gi, candles: /\bcandles?\b|tealight/gi, ceramics: /ceramic|pottery|stoneware|porcelain|glaze/gi,
  tea: /\btea\b|matcha|chai/gi, icecream: /ice cream|gelato|sorbet|popsicle/gi, bakery: /croissant|bread|pastry|pastries|\bcakes?\b|cookie|brownie|bakery|baker\b|loaf|sourdough/gi,
  "coffee-roastery": /coffee|espresso|beans|latte|roast/gi, skincare: /serum|skincare|lotion|moisturi|soap|cream/gi, jewellery: /necklace|earring|bracelet|jewel|\bring\b/gi,
  florist: /flower|bouquet|tulip|blossom/gi, "craft-brewery": /\bbeer\b|brewery|\bale\b|lager/gi,
};
// when a segment is thin in the fine-tune set, the nearest product family (still matched by words in the caption)
const NEAR: Record<string, string[]> = { chocolate: ["bakery"], icecream: ["chocolate", "bakery"], candles: ["ceramics"], tea: ["coffee-roastery"], ceramics: ["candles"], "craft-brewery": ["coffee-roastery"] };
function pickMarket(segs: string[], kwKey: string, studiedIds: string[], n = 4): { long: any[]; died: any[] } {
  const kw = KW[kwKey];
  const near = (NEAR[kwKey] || []).map((k) => KW[k]);
  const nearN = (j: any) => near.reduce((s, re) => s + (String(j.caption || "").match(re) || []).length, 0);
  const kwN = (j: any) => (kw ? (String(j.caption || "").match(kw) || []).length : 0);
  // fit: 0 = primary segment and words in the caption, 1 = primary segment, 2 = caption names it twice, 3 = related segment
  const FOODSEG = ["bakery", "cafe", "coffee-roastery", "food-product", "drink-product", "restaurant", "chocolate", "icecream", "tea"];
  const GOODSEG = ["design", "ceramics", "candles", "jewellery", "fashion", "skincare", "florist", "shop"];
  const kwSegs = FOODSEG.includes(segs[0]) ? FOODSEG : GOODSEG.concat(["cafe", "coffee-roastery"]);
  const fit = (j: any) => { const k = kwSegs.includes(j.segment) || kwN(j) >= 2 ? kwN(j) : 0; const si = segs.indexOf(j.segment); if (si === 0 && k) return 0; if (si === 0) return 1; if (k >= 2) return 2; if (si > 0 && k) return 3; if (k && j.usable) return 4; if (j.usable && kwSegs.includes(j.segment) && nearN(j) >= 2) return 5; if (si > 0 && !kw) return 6 + si; return 99; };
  // usable (passed the fine-tune screen) first; in the business's own segment also clips screened out only for a face or heavy text (fine to show, not to train on)
  const okUse = (j: any, died: boolean) => j.usable ? 0 : (segs.indexOf(j.segment) === 0 || kwN(j) >= 2) && ["a face is the main subject", "heavy burned-in text", "not a small business in our niche"].includes(j.dropped_because) && !(j.segment === "other" && j.dropped_because !== "not a small business in our niche" && false) && !(j.segment === "other" && kwN(j) < 3) ? 3 : 99;
  const isLong = (j: any) => j.label === "performer" && j.signal.days_running >= 30;
  const isDied = (j: any) => j.label === "non_performer" && j.signal.days_running <= 7 && !j.signal.still_running;
  const pick = (died: boolean) => {
    const pred = died ? isDied : isLong;
    const rank = (j: any) => okUse(j, died) + fit(j) * 2 + ((j.src_h || 0) < 300 ? 3 : 0) + (died && j.signal.days_running < 1 ? 1 : 0);
    const studied = studiedIds.map((id) => sigById.get(id)).filter((j) => j && pred(j) && j.usable && fit(j) < 99).map((j) => ({ ...j, _studied: true }));
    const rest = sig.filter((j) => pred(j) && fit(j) < 99 && okUse(j, died) < 99);
    rest.sort((a, b) => rank(a) - rank(b) || (died ? a.signal.days_running - b.signal.days_running : b.signal.days_running - a.signal.days_running));
    const seenB = new Set<string>(), seenA = new Set<string>(), res: any[] = [];
    // strict pass: own segment or the caption names the product; loose pass (related segment only) just to reach 3
    for (const j of [...studied, ...rest.filter((j) => fit(j) <= 4), ...rest.filter((j) => fit(j) > 4)]) {
      if (res.length >= n || (fit(j) > 4 && res.length >= 3)) break;
      if (j._studied) j._fit = fit(j);
      if (seenA.has(j.ad_id) || seenB.has(j.brand)) continue;
      seenA.add(j.ad_id); seenB.add(j.brand); res.push(j);
    }
    return res;
  };
  return { long: pick(false), died: pick(true) };
}

// ---------- takeaways ----------
function docFiles(slug: string): string[] {
  const b = BIZ + "/" + slug;
  const fs = [b + "/studio/MAKING.md", b + "/MAKING.md", b + "/DEEP.md"];
  if (existsSync(b + "/plan")) for (const f of readdirSync(b + "/plan").sort()) if (f.endsWith(".md")) fs.push(b + "/plan/" + f);
  return fs.filter((f) => existsSync(f));
}
function takeaways(slug: string): { list: { text: string; full: string; source: string }[]; studied: string[] } {
  const AD = /\b(ads?|Ad Library|carousels?|boosted)\b/i;
  const SIG = /(\d+\s*days|\bnever\b|\bstatic\b|\bstills?\b|stopped|longest|no video|has_video_ads|competitor|\bran\b|running (Meta )?ads?|beat\b)/i;
  const cands: { score: number; full: string; text: string; source: string }[] = [];
  const studied: string[] = [];
  for (const f of docFiles(slug)) {
    const lines = readFileSync(f, "utf8").split("\n");
    lines.forEach((raw, i) => {
      for (const m of raw.matchAll(/\b(\d{13,17}_s\d{2})\b/g)) if (!studied.includes(m[1])) studied.push(m[1]);
      const l = raw.trim();
      if (l.length < 40 || l.startsWith("|")) return;
      if (!AD.test(l) || !SIG.test(l)) return;
      if (/MAKING\.md|done\.jsonl|look\.ts|editor check|verify --mix|\bfps\b|\bbpm\b|Evidence only|^\W*Spine:|\bCUT\b|Sources?:|[Ss]tudied:/.test(l)) return;
      const full = cleanMd(l);
      // keep only the sentences about ads
      const sents = displayMd(full).split(/(?<=[.!?;])\s+/).filter((s) => AD.test(s) || (SIG.test(s) && /\d+\s*days/.test(s)));
      if (!sents.length) return;
      const disp = sents.join(" ").replace(/^Why (the owner pays )?(USD\/)?EUR 99:\s*/i, "");
      let score = 0;
      if (/\d+\s*days/i.test(disp)) score += 3;
      if (/never|no video|none is video|static|stills?\b|nothing moves/i.test(disp)) score += 3;
      if (/competitor|longest/i.test(disp)) score += 2;
      if (/MAKING/.test(f)) score += 2;
      if (/DEEP/.test(f)) score += 1;
      if (disp.length > 400) score -= 2;
      cands.push({ score, full, text: short(disp.charAt(0).toUpperCase() + disp.slice(1)), source: f + ":" + (i + 1) });
    });
  }
  cands.sort((a, b) => b.score - a.score);
  const list: { text: string; full: string; source: string }[] = [];
  for (const c of cands) {
    if (list.length >= 3) break;
    const key = c.text.toLowerCase().slice(0, 40);
    if (list.some((x) => x.text.toLowerCase().slice(0, 40) === key)) continue;
    list.push({ text: c.text, full: c.full, source: c.source });
  }
  return { list, studied };
}

// "- 894193627092753_s00 (coffee): looking into a bag ... Lesson: words arrive word by word with the VO" (plan/*.md, MAKING.md)
function studiedLessons(slug: string): { id: string; kind?: string; saw: string; lesson: string; source: string }[] {
  const out: { id: string; kind?: string; saw: string; lesson: string; source: string }[] = [];
  for (const f of docFiles(slug)) {
    readFileSync(f, "utf8").split("\n").forEach((raw, i) => {
      const m = raw.match(/^\s*[-*]\s+((?:\d{13,17})_s\d{2}(?:\s*[,\/]\s*(?:\d{13,17})?_s\d{2})*)\s*(?:\(([^)]*)\))?\s*:\s*(.+)$/);
      if (!m) return;
      const lm = m[3].match(/^(.*?)(?:\bLesson:|\bWe take:)\s*(.+)$/);
      if (!lm) return;
      const id = m[1].match(/\d{13,17}_s\d{2}/)![0];
      if (out.some((x) => x.id === id)) return;
      const lesson = cleanMd(lm[2]).replace(/\.$/, "");
      // the bracket is the agent's own note; keep only the trade word (its run-time guesses are not the measured ones)
      const kind = m[2] ? m[2].split(",")[0].trim() : undefined;
      out.push({ id, kind, saw: short(cleanMd(lm[1]).replace(/[.;\s]+$/, ""), 120), lesson: short(lesson.charAt(0).toUpperCase() + lesson.slice(1), 120), source: f + ":" + (i + 1) });
    });
  }
  return out;
}

// ---------- per business ----------
const SHOW: string[] = Object.values((readJson("/home/ubuntu/work/arctichack/world/public/data/show.json") || {}).biz || {}).map(String);
function cleanName(n: string): string { return String(n || "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim(); }
function segLabel(d: any): string {
  const s = String(d.segment || "");
  if (s.length < 20) return s;
  const w = segWords(d);
  if (/skincare/.test(w)) return "skincare"; if (/deodorant|soap/.test(w)) return "body care"; if (/watch/.test(w)) return "watches"; if (/jewel/.test(w)) return "jewellery";
  return "online brand";
}
const bySlug: Record<string, any> = {};
const score: Record<string, number> = {};
const marketCache = new Map<string, Ad | null>();
for (const { slug, d, final, pitchCity } of targets) {
  const b = BIZ + "/" + slug;
  const name = cleanName(d.name);
  // own ads
  const oa = d.own_ads || {};
  const deepAdsDir = b + "/deep/assets/ads";
  const deepImgs = existsSync(deepAdsDir) ? readdirSync(deepAdsDir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f) && !/^contact/.test(f)).sort() : [];
  const deepLines = existsSync(b + "/DEEP.md") ? readFileSync(b + "/DEEP.md", "utf8").split("\n") : [];
  const own: Ad[] = [];
  const seenOwn = new Set<string>();
  const ownActive = /active_status=active/.test(String(oa.source_url || ""));
  for (const a of oa.ads || []) {
    const id = String(a.library_id || a.id || "");
    seenOwn.add(id);
    const days = daysSince(a.started);
    const img = deepImgs.find((f) => id && f.includes(id));
    const t = cleanAdText(a.text);
    const ad: Ad = { brand: cleanName(a.page || name), domain: a.advertiser, days, label: label(days, ownActive), running: ownActive || undefined, started: a.started, format: a.format, source: a.source_url || oa.source_url, id: id || undefined };
    // the dossier keeps only the start of the ad copy: show it as read, with an ellipsis where the read was cut
    if (t) ad.text = /[.!?]$/.test(t) && t.length <= 230 ? t : short(t, 230).replace(/[,;:\s…]+$/, "") + "…";
    if (img && toJpg(deepAdsDir + "/" + img, MEDIA + "/own/" + slug + "-" + id + ".jpg")) ad.image = URLBASE + "/own/" + slug + "-" + id + ".jpg";
    own.push(ad);
  }
  // own creatives found by deep research (not in the dossier's active read)
  const deepById = new Map<string, string>();
  for (const f of deepImgs) { const m = f.match(/(\d{13,17})/); const k = m ? m[1] : f; if (!deepById.has(k)) deepById.set(k, f); }
  const sources = readJson(b + "/deep/assets/SOURCES.json");
  const srcList: any[] = Array.isArray(sources) ? sources : sources?.files || [];
  let deepAdded = 0;
  for (const [id, f] of deepById) {
    if (seenOwn.has(id) || deepAdded >= 8) continue;
    const srcRow = srcList.find((r) => String(r.file || "").endsWith("/" + f));
    const lineIdx = /^\d+$/.test(id) ? deepLines.findIndex((l) => l.includes(id)) : -1;
    const line = lineIdx >= 0 ? deepLines[lineIdx] : "";
    const dm = line.match(/(\d+)\s*days/);
    const days = dm ? Number(dm[1]) : null;
    const out = MEDIA + "/own/" + slug + "-" + id.replace(/[^\w.-]/g, "_").replace(/\.(jpe?g|png|webp)$/i, "") + ".jpg";
    if (!toJpg(deepAdsDir + "/" + f, out)) continue;
    const ad: Ad = { brand: name, days, label: label(days, false), format: "image", image: URLBASE + "/own/" + out.split("/").pop(), source: srcRow?.source_url && srcRow.source_url !== "https://www.facebook.com/ads/library/" ? srcRow.source_url : /^\d+$/.test(id) ? "https://www.facebook.com/ads/library/?id=" + id : deepAdsDir + "/" + f, sourceFile: deepAdsDir + "/" + f };
    if (line) { const full = cleanMd(line); ad.text = short(displayMd(full)); ad.textSource = b + "/DEEP.md:" + (lineIdx + 1); }
    else if (srcRow?.note) { ad.text = short(srcRow.note); ad.textSource = b + "/deep/assets/SOURCES.json"; }
    own.push(ad);
    deepAdded++;
  }
  own.sort((a, b) => (b.format === "video" ? 1 : 0) - (a.format === "video" ? 1 : 0) || (b.image ? 1 : 0) - (a.image ? 1 : 0) || (b.days ?? -1) - (a.days ?? -1));
  // their own mark (the hunter's assets/logo.png), shown on their lane when we hold no picture of the ad itself
  let ownLogo: string | undefined;
  const logoSrc = b + "/assets/logo.png";
  if (existsSync(logoSrc) && statSync(logoSrc).size < 300000) {
    const out = MEDIA + "/own/" + slug + "-logo.png";
    try { if (!fresh(out, logoSrc)) copyFileSync(logoSrc, out); ownLogo = URLBASE + "/own/" + slug + "-logo.png"; } catch {}
  }
  // competitors
  const comps: Ad[] = [];
  for (const c of d.competitor_ads || []) {
    const running = /active_status=active/.test(String(c.search_url || "")) ? true : undefined;
    const days = c.days_running ?? null;
    const ad: Ad = { brand: cleanName(c.advertiser), domain: c.advertiser_domain, days, label: label(days, running), running, started: c.started, format: c.format, source: c.source_url };
    if (c.sells) ad.sells = short(String(c.sells), 100);
    if (c.text) { const t = cleanAdText(c.text); if (t) ad.text = short(t, 110); }
    // same trade as the business? (Genius Greens sells protein bars: found under "bean to bar", not a chocolate maker)
    const tradeRe = KW[String(d.segment)];
    if (tradeRe && !new RegExp(tradeRe.source, "i").test([c.advertiser, c.advertiser_domain, c.sells].join(" "))) ad.off = true;
    if (c.image && existsSync(b + "/" + c.image)) {
      const base = String(c.image).split("/").pop()!.replace(/\.\w+$/, "");
      if (toJpg(b + "/" + c.image, MEDIA + "/comp/" + base + ".jpg")) ad.image = URLBASE + "/comp/" + base + ".jpg";
    }
    comps.push(ad);
  }
  comps.sort((a, b) => (a.off ? 1 : 0) - (b.off ? 1 : 0) || (b.days ?? -1) - (a.days ?? -1));
  // market
  const tk = takeaways(slug);
  const segs = marketSegs(d);
  const market: Ad[] = [];
  if (segs.length) {
    const kwKey = KW[d.segment] ? d.segment : (Object.keys(KW).find((k) => segs[0] === k) || segs[0]);
    const { long, died } = pickMarket(segs, kwKey, [], 3);
    for (const j of [...long, ...died]) {
      if (!marketCache.has(j.id)) marketCache.set(j.id, toMarketAd(j, false));
      const m = marketCache.get(j.id);
      if (m) market.push(j._studied ? { ...m, studied: true, studiedIn: slug } : m);
      if (m && j.segment !== segs[0]) (market[market.length - 1] as any).matchedBy = "nearby segment '" + j.segment + "' (words in caption)";
    }
    if (long.length < 3) gaps.push(slug + ": only " + long.length + " long-running market clips in segments " + segs.join("/"));
    if (died.length < 3) gaps.push(slug + ": only " + died.length + " died-in-days market clips in segments " + segs.join("/"));
  } else gaps.push(slug + ": no fine-tune segment matches '" + d.segment + "', no market clips");
  if (!(d.competitor_ads || []).length) gaps.push(slug + ": no competitor ads in dossier");
  if (!tk.list.length) gaps.push(slug + ": no takeaway line about ads in MAKING/DEEP/plan");
  // the ads the director agents really studied before writing (their plan files name each ad and what they took from it)
  const studied: Ad[] = [];
  if (SHOW.includes(slug) || final) for (const s of studiedLessons(slug)) {
    if (studied.length >= 6) break;
    const j = sigById.get(s.id);
    if (!j || studied.some((x) => x.brand === String(j.brand).trim())) continue;
    if (!marketCache.has(j.id)) marketCache.set(j.id, toMarketAd(j, false));
    const m = marketCache.get(j.id);
    if (m) studied.push({ ...m, text: undefined, kind: s.kind, saw: s.saw, lesson: s.lesson, lessonSource: s.source });
  }
  bySlug[slug] = {
    slug, name, city: d.city || null, country: d.country || null, segment: segLabel(d), hasFinal: final, pitchCity,
    own: { checked: !!oa.read_ok, running: oa.running ?? null, hasVideo: !!oa.has_video_ads, source: oa.source_url || null, count: own.length, logo: ownLogo, logoSource: ownLogo ? logoSrc : undefined, ads: own.slice(0, 4) },
    competitors: comps.slice(0, 6), market, studied, takeaway: tk.list.map(({ text, source }) => ({ text, source })),
    source: b + "/dossier.json",
  };
  score[slug] = (final ? 30 : 0) + (pitchCity && /new york|brooklyn/i.test(d.city) ? 25 : pitchCity ? 10 : 0) + Math.min(own.length, 4) * 3 + own.filter((a) => a.image).length * 2 + comps.filter((c) => c.image).length * 2 + comps.filter((c) => c.label === "long").length + Math.min(market.length, 8) + tk.list.length * 4 + (d.kind === "tech" ? -50 : 0);
}
const rank = Object.keys(bySlug).sort((a, b) => score[b] - score[a]);
gaps.push("competitor ads: Meta Ad Library pages give no stop date for ads still running; competitor 'stopped' is never set (all were read with active_status=active)");
gaps.push("own ads: the dossier's own_ads carry no creative image; own ad pictures exist only where deep research saved them (deep/assets/ads: " + targets.filter((t) => existsSync(BIZ + "/" + t.slug + "/deep/assets/ads")).map((t) => t.slug).join(", ") + ")");
gaps.push("own ads: no performance (days) for own ads beyond start date; days = today - started for ads read as active");
// every picture and clip the JSON names must exist on disk, else the field is dropped (no 404 on stage)
let droppedMedia = 0;
const onDisk = (u?: unknown) => typeof u === "string" && existsSync(u.replace(URLBASE, MEDIA)) && statSync(u.replace(URLBASE, MEDIA)).size > 0;
for (const b of Object.values(bySlug)) for (const a of [...b.own.ads, ...b.competitors, ...b.market, ...b.studied]) for (const k of ["image", "clip"]) if (a[k] && !onDisk(a[k])) { gaps.push(b.slug + ": dropped missing " + a[k]); delete a[k]; droppedMedia++; }
for (const b of Object.values(bySlug)) if (b.own.logo && !onDisk(b.own.logo)) { delete b.own.logo; droppedMedia++; }
// the three businesses of the show first and always; the rest by rank while the file stays under 200 KB (limit 250)
const order = [...SHOW.filter((s) => bySlug[s]), ...rank.filter((s) => !SHOW.includes(s))];
const kept: Record<string, any> = {};
let bytes = 3000;
for (const s of order) { const n = JSON.stringify(bySlug[s]).length; if (!SHOW.includes(s) && bytes + n > 200000) continue; kept[s] = bySlug[s]; bytes += n; }
const keptGaps = gaps.filter((g) => !/^[\w-]+: /.test(g) || kept[g.split(":")[0]]).filter((g) => SHOW.includes(g.split(":")[0]) || !/^[\w-]+: /.test(g));
mkdirSync(OUT.replace(/\/[^/]+$/, ""), { recursive: true });
const today = new Date().toISOString().slice(0, 10);
const sources = { own: "RUNS/biz/<slug>/dossier.json own_ads (Meta Ad Library read by the hunter)", competitors: "RUNS/biz/<slug>/dossier.json competitor_ads", market: SIGNAL + " (ad.sid = id; clip from " + CLIPDIR + ")", studied: "RUNS/biz/<slug>/plan/*.md and MAKING.md (lessonSource = file:line)" };
writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), today, rank: rank.filter((s) => kept[s]), bySlug: kept, sources, gaps: keptGaps }));
console.log("size", statSync(OUT).size, "bytes; kept", Object.keys(kept).length, "of", rank.length, "; dropped media", droppedMedia);
console.log("wrote", OUT, rank.length, "businesses; top:", rank.slice(0, 8).join(", "), "; market clips:", marketCache.size, "; gaps:", gaps.length);
