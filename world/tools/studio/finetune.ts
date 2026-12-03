// finetune.ts: data + media for the studio lane station "finetune" (Greenlight World).
// Rerun: cd /home/ubuntu/work/arctichack/world && PATH=/home/ubuntu/work/arctichack/factory/farm/bin:$PATH nice -n 10 bun tools/studio/finetune.ts
// (the farm ffmpeg first on PATH, so no encode runs on the box)
// Reads only; writes public/data/studio/finetune.json and /bulk3/runs/arctichack/world/media/studio/finetune/.
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const REPO = "/home/ubuntu/work/arctichack";
const STATUS = REPO + "/status/ads-train.md";
const L = "/bulk3/runs/arctichack/learn";
const R1 = L + "/ads-round1", R2 = L + "/ads-round2";
const CLIPS = "/bulk2/runs/arctichack/learn/ads-round1/clips"; // local copy of every clip in signal.jsonl (RUNS/learn/ads-round1/clips symlink)
const MEDIA = "/bulk3/runs/arctichack/world/media/studio/finetune";
const URL = "./media/studio/finetune";
const OUT = REPO + "/world/public/data/studio/finetune.json";
mkdirSync(MEDIA, { recursive: true });
mkdirSync(REPO + "/world/public/data/studio", { recursive: true });

const gaps: string[] = [];
const jsonl = (p: string) => readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const short = (s: string, n = 140) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…");
const fresh = (out: string, src: string) => existsSync(out) && statSync(out).mtimeMs > statSync(src).mtimeMs;
function ff(args: string[]) {
  const r = spawnSync("nice", ["-n", "10", "ffmpeg", "-v", "error", "-y", "-threads", "2", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("ffmpeg failed: " + args.join(" ") + "\n" + r.stderr);
}
function probe(p: string) {
  const r = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", p], { encoding: "utf8" });
  const j = JSON.parse(r.stdout);
  return { w: j.streams[0].width as number, h: j.streams[0].height as number, d: Number(j.format.duration) };
}
const X264 = ["-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "medium", "-g", "15", "-movflags", "+faststart"];

// ---------- 1) counts (status/ads-train.md lines + RUNS/learn/ads-round2/counts.json) ----------
const st = readFileSync(STATUS, "utf8").split("\n");
const lineOf = (re: RegExp) => { const i = st.findIndex((l) => re.test(l)); return i < 0 ? null : { n: i + 1, text: st[i] }; };
const num = (s: string) => Number(s.replace(/,/g, ""));
const r2 = lineOf(/Round-2 data is built/);
const ruleL = lineOf(/Labelled by a rule fixed beforehand/);
const c2 = JSON.parse(readFileSync(R2 + "/counts.json", "utf8"));
let counts: any = null;
if (r2) {
  const m = r2.text.match(/([\d,]+) Ad Library video ads \(([\d,]+) performers, ([\d,]+) non-performers, ([\d,]+) brands with both\), ([\d,]+) clips captioned, ([\d,]+) usable \(([\d,]+) performer, ([\d,]+) non-performer\), ([\d,]+) brands/);
  if (m) {
    const src = "status/ads-train.md:" + r2.n;
    counts = {
      round: "ads-round2",
      adsRead: num(m[1]), performers: num(m[2]), nonPerformers: num(m[3]), brandsWithBoth: num(m[4]),
      clipsCaptioned: num(m[5]), usableClips: num(m[6]), usablePerformer: num(m[7]), usableNonPerformer: num(m[8]), brands: num(m[9]),
      rule: "Performer: shown 30+ days. Non-performer: stopped within 7 days. Fixed before any training.",
      medianDaysPerformer: c2.days_running_median?.p ?? null,
      medianDaysNon: c2.days_running_median?.n ?? null,
      source: src,
      sources: {
        adsRead: src, performers: src, nonPerformers: src, brandsWithBoth: src, clipsCaptioned: src, usableClips: src, brands: src,
        rule: ruleL ? "status/ads-train.md:" + ruleL.n + " (gpu/train-ads/label.py)" : "gpu/train-ads/label.py",
        medianDaysPerformer: R2 + "/counts.json days_running_median.p (usable round-2 clips)",
        medianDaysNon: R2 + "/counts.json days_running_median.n (usable round-2 clips)",
      },
      brandsNote: "brands = brands with usable clips (" + c2.brands + " in counts.json)",
    };
  }
}
if (!counts) gaps.push("counts: could not parse the 'Round-2 data is built' line in status/ads-train.md");

// ---------- 2) long / died real ad clips (RUNS/learn/ads-round2/signal.jsonl) ----------
// Picked by looking at contact sheets of the longest-running performers and fastest-stopped non-performers
// (usable, product-led niche, little burned-in text, one per brand).
// Order = days, longest first. The station shows the first 8 of each.
const LONG = ["1869639000041158_s02", "3584669468438952_s00", "1105258840510620_s05", "1948280479041324_s00", "1203479800700441_s08", "2252844581866645_s01", "990655000574243_s00", "1199917015371975_s00"];
const DIED = ["1530582301334301_s03", "710614757701382_s00", "1614488210072938_s04", "1456289862507691_s00", "1665338167894795_s19", "2565261270596164_s01", "1068664638844238_s00", "869605085503759_s05"];
const sig = new Map(jsonl(R2 + "/signal.jsonl").map((r: any) => [r.id, r]));
const clipMeta = new Map(jsonl(R2 + "/clips.jsonl").map((r: any) => [r.clip_id, r]));
const brands = new Map((JSON.parse(readFileSync(R2 + "/brands.json", "utf8")) as any[]).map((b) => [b.brand, b]));
function domainOf(u?: string) { try { return u ? new globalThis.URL(u).hostname.replace(/^www\./, "") : undefined; } catch { return undefined; } }
const TILE = 330; // px on the short side: tiles are shown 189 x 324 (portrait, cover), sixteen play at once
function makeClip(id: string, label: "long" | "died") {
  const r: any = sig.get(id);
  if (!r) { gaps.push(label + ": clip " + id + " not in signal.jsonl any more"); return null; }
  const src = CLIPS + "/" + id + ".mp4";
  if (!existsSync(src)) { gaps.push(label + ": clip file missing " + src); return null; }
  const out = MEDIA + "/" + label + "-" + id + "-s" + TILE + ".mp4", poster = MEDIA + "/" + label + "-" + id + ".jpg";
  const shot = clipMeta.get(id)?.shot_seconds ?? probe(src).d;
  const dur = Math.min(4, shot);
  if (!fresh(out, src)) ff(["-i", src, "-t", String(dur), "-vf", "scale='if(gt(iw,ih),-2," + TILE + ")':'if(gt(iw,ih)," + TILE + ",-2)',fps=24", ...X264, out]);
  if (!fresh(poster, src)) ff(["-ss", String(Math.min(1, dur / 2)), "-i", src, "-frames:v", "1", "-vf", "scale='min(480,iw)':-2", "-q:v", "3", poster]);
  const b: any = brands.get(r.brand);
  const s = r.signal || {};
  return {
    id, brand: r.brand.trim(), name: r.brand.trim().split(/ [-–|] /)[0], domain: domainOf(b?.site) ?? undefined,
    days: Math.round(s.days_running), label,
    stillRunning: !!s.still_running, started: s.start ?? null, stopped: s.still_running ? null : (s.end ?? null),
    segment: r.segment, hook: r.hook_type, country: r.country,
    clip: URL + "/" + label + "-" + id + "-s" + TILE + ".mp4", poster: URL + "/" + label + "-" + id + ".jpg", seconds: Number(dur.toFixed(2)),
    why: r.why,
    adLibrary: r.source_url, brandAds: b?.ads_library,
    source: R2 + "/signal.jsonl (id " + id + "); ad: " + r.source_url,
  };
}
const long = LONG.map((id) => makeClip(id, "long")).filter(Boolean);
const died = DIED.map((id) => makeClip(id, "died")).filter(Boolean);

// ---------- 3) proof pairs: source is base | ours side by side, 1408x1360 = 80 px label bar + two 704x1280 halves;
// written stacked (base on top, ours below), 544x990 each. The station shows the first 3. ----------
const jobs = new Map(jsonl(R1 + "/eval_jobs.jsonl").map((j: any) => [j.id, j]));
const LORA: Record<string, string> = {
  d10: "P - N (round 1): LoRA trained on 70 performer clips minus LoRA on 70 non-performer clips",
  p: "P (round 1): LoRA trained on 70 performer clips",
};
const PAIRS: { set: string; id: string; name: string; why: string }[] = [
  { set: "d10", id: "p07_push-in", name: "Ginger beer bottle", why: "Same push-in: ours ends close on the label, the bottle fills the frame; base stays wide." },
  { set: "d10", id: "p12_push-in", name: "Olive oil bottle", why: "Ours moves in on the bottle until the label is big; base keeps the whole table." },
  { set: "d10", id: "haaganleipa-1_push-in", name: "Rye bread (Haagan Leipä)", why: "Same push-in on the loaves: ours ends nearer, each loaf bigger in frame." },
  { set: "d10", id: "p17_push-in", name: "Craft beer bottles", why: "Ours gets nearer to the two bottles; labels larger than in base." },
  { set: "d10", id: "p12_life", name: "Olive oil pour", why: "Ours frames the pour tighter: the bowl of oil is bigger and nearer." },
  { set: "p", id: "kakkugalleria-1_light-sweep", name: "Raspberry macaron (Kakkugalleria)", why: "Ours fills the frame with the plate; base keeps a frame-in-frame border." },
];
const pairs: any[] = [];
for (const p of PAIRS) {
  const src = R1 + "/proof/" + p.set + "/pairs/" + p.id + ".mp4";
  if (!existsSync(src)) { gaps.push("pairs: missing " + src); continue; }
  const pr = probe(src);
  const hw = pr.w / 2, top = pr.h - 1280, hh = 1280; // label bar on top
  const W = 544, H = 990; // one half after scaling (704x1280 -> 544x990; shown 544 px wide = 4 of 12 columns, three at once)
  const tag = p.set + "-" + p.id;
  const out = MEDIA + "/pair-" + tag + "-" + W + ".mp4";
  if (!fresh(out, src))
    ff(["-i", src, "-filter_complex",
      "[0:v]split[a][b];[a]crop=" + hw + ":" + hh + ":0:" + top + ",scale=" + W + ":" + H + ",setsar=1[t];[b]crop=" + hw + ":" + hh + ":" + hw + ":" + top + ",scale=" + W + ":" + H + ",setsar=1[u];[t][u]vstack[v]",
      "-map", "[v]", ...X264, out]);
  const at = Math.max(0, pr.d - 0.1).toFixed(2);
  for (const [side, x] of [["base", 0], ["ours", hw]] as const) {
    const pp = MEDIA + "/pair-" + tag + "-" + W + "-" + side + ".jpg";
    if (!fresh(pp, src)) ff(["-ss", at, "-i", src, "-frames:v", "1", "-vf", "crop=" + hw + ":" + hh + ":" + x + ":" + top + ",scale=" + W + ":" + H, "-q:v", "3", pp]);
  }
  const j: any = jobs.get(p.id);
  if (!j) gaps.push("pairs: no eval job for " + p.id);
  pairs.push({
    id: tag, name: p.name, subject: j?.subject, motion: j?.motion,
    pair: URL + "/pair-" + tag + "-" + W + ".mp4", layout: "stacked: base on top, ours on bottom",
    w: W, h: H, seconds: Number(pr.d.toFixed(2)),
    posterBase: URL + "/pair-" + tag + "-" + W + "-base.jpg", posterOurs: URL + "/pair-" + tag + "-" + W + "-ours.jpg", posterAt: Number(at),
    prompt: j?.prompt ?? null, promptShort: j ? short(j.prompt) : null, seed: j?.seed ?? null,
    photo: j?.local_image ?? null, photoSource: j?.local_image ?? null,
    base: "LTX-2.3 22B distilled, no LoRA", lora: LORA[p.set], loraId: p.set, round: "ads-round1",
    why: p.why,
    gate: "round 1 gate: not passed (no candidate passed)",
    source: src + " (base left, ours right); prompt/seed/photo: " + R1 + "/eval_jobs.jsonl id " + p.id,
  });
}

// ---------- 3b) shot-choice pairs (Touko 16:30 EET 3.12.: the base-against-ours swipe goes; this is what is measured) ----------
// Same photo, same base model, same seed: a handheld camera (top) against the move the outcome critic chose (bottom).
// Everything here is read from RUNS/learn/ads-round2-policy/proof/slide.json (written by the ads-train thread).
const POLICY = L + "/ads-round2-policy", SLIDE = POLICY + "/proof/slide.json";
const CHIP: Record<string, string> = { handheld: "Handheld", hand: "A hand", daylight: "Daylight" };
const SHOW = ["haaganleipa-1", "klaush-1", "katjakotikoski-1"]; // helsinginkahvipaahtimo-1 smears its printed labels: not shown
let choice: any = null;
if (existsSync(SLIDE)) {
  const s = JSON.parse(readFileSync(SLIDE, "utf8"));
  const CW = 544, CH = 990; // one half (704x1280 scaled)
  const cp: any[] = [];
  for (const ph of SHOW) {
    const p = (s.pairs || []).find((x: any) => x.photo === ph);
    if (!p || !existsSync(p.before.clip) || !existsSync(p.after.clip)) { gaps.push("choice: clips missing for " + ph); continue; }
    const tag = ph + "-" + p.before.move + "-" + p.after.move;
    const out = MEDIA + "/choice-" + tag + "-" + CW + ".mp4";
    if (!(fresh(out, p.before.clip) && fresh(out, p.after.clip)))
      ff(["-i", p.before.clip, "-i", p.after.clip, "-filter_complex",
        "[0:v]scale=" + CW + ":" + CH + ",setsar=1[t];[1:v]scale=" + CW + ":" + CH + ",setsar=1[u];[t][u]vstack[v]", "-map", "[v]", ...X264, out]);
    for (const [side, clip] of [["before", p.before.clip], ["after", p.after.clip]] as const) {
      const pp = MEDIA + "/choice-" + tag + "-" + CW + "-" + side + ".jpg"; // first frame, so poster and video start alike
      if (!fresh(pp, clip)) ff(["-i", clip, "-frames:v", "1", "-vf", "scale=" + CW + ":" + CH, "-q:v", "3", pp]);
    }
    cp.push({
      id: tag, photo: ph, pair: URL + "/choice-" + tag + "-" + CW + ".mp4", layout: "stacked: handheld on top, the chosen move below",
      w: CW, h: CH, seconds: Number(probe(out).d.toFixed(2)),
      posterBase: URL + "/choice-" + tag + "-" + CW + "-before.jpg", posterOurs: URL + "/choice-" + tag + "-" + CW + "-after.jpg",
      chipLeft: CHIP[p.before.move] ?? p.before.move, chipRight: CHIP[p.after.move] ?? p.after.move,
      before: p.before, after: p.after,
      source: SLIDE + " pairs[photo=" + ph + "]; clips: " + p.before.clip + " , " + p.after.clip,
    });
  }
  // the scorer at work: the six ways the lead photo was shot, ranked by the description scorer before anything was rendered
  const leadPhoto = "haaganleipa-1"; // of the shown photos the one whose top-ranked version (a hand) is also the clip in its swipe
  const lp = (s.pairs || []).find((x: any) => x.photo === leadPhoto);
  const lead = lp?.versions?.length ? {
    photo: leadPhoto, scene: lp.scene,
    versions: lp.versions.map((v: any) => ({ move: v.move, label: String(v.label).replace(/\s*\(our default\)/, ""), labelInSlide: v.label, ending: v.ending,
      scoreBeforeRender: v.scoreBeforeRender, scoreAfterRender: v.scoreAfterRender, clip: v.clip })).sort((a: any, b: any) => b.scoreBeforeRender - a.scoreBeforeRender),
    note: s.versionsNote, source: SLIDE + " pairs[photo=" + leadPhoto + "].versions",
  } : null;
  if (!lead) gaps.push("choice: slide.json has no versions for " + leadPhoto + ", so no ranked list");
  // the second scorer's data: OTHER data than the ads (never summed with adsRead)
  let big: any = null;
  if (s.bigNumber) {
    const b = s.bigNumber;
    const hits: Record<string, string[]> = { videos: [], accounts: [] };
    if (existsSync(b.source)) {
      const walk = (o: any, path: string) => {
        if (o && typeof o === "object") for (const k of Object.keys(o)) walk(o[k], path + "." + k);
        else { if (o === b.videos) hits.videos.push(path); if (o === b.accounts) hits.accounts.push(path); }
      };
      walk(JSON.parse(readFileSync(b.source, "utf8")), "");
    }
    const agrees = hits.videos.length > 0 && hits.accounts.length > 0;
    if (!agrees) gaps.push("MISMATCH or missing: slide.json bigNumber (" + b.videos + " videos, " + b.accounts + " businesses) not both found in " + b.source);
    big = { videos: b.videos, businesses: b.accounts, what: b.what, aucInsideUnseenAccount: b.aucInsideUnseenAccount, ci90: b.ci90, limits: b.limits,
      agreesWithSource: agrees, foundAt: { videos: hits.videos.slice(0, 3), businesses: hits.accounts.slice(0, 3) },
      source: SLIDE + " bigNumber", sourceOfSource: b.source };
    gaps.push("Second number (" + b.videos + " videos): " + b.limits);
  } else gaps.push("choice: slide.json has no bigNumber, so no second number");
  choice = {
    lead, big,
    up: s.headline.up, of: s.headline.of, diff: s.headline.diff, se: s.headline.se, z: s.headline.z,
    label: "products: its pick beats a handheld shot",
    what: s.what, limits: s.limits, notShown: "helsinginkahvipaahtimo-1 (printed labels smear in the hand clip)",
    source: SLIDE + " headline; " + s.headline.source, slideWrittenAt: s.writtenAt, pairs: cp,
  };
  gaps.push("Shot-choice swipes: base LTX-2.3 clips, NO fine-tuned weights (slide.json 'what'). The score is the frame critic P(performer), fitted on the same real ads. " + s.limits);
} else gaps.push("choice: " + SLIDE + " missing, so no shot-choice pairs and no '10 of 12'");

// ---------- gate: round of the pairs (ads-round1) + any later gate.json ----------
function gateOf(round: string) {
  const p = L + "/" + round + "/gate.json";
  if (!existsSync(p)) return null;
  const g = JSON.parse(readFileSync(p, "utf8"));
  const passed = (g.candidates || []).some((c: any) => c.pass === true && !(c.why || []).some((w: string) => /control|never published/.test(w)));
  const best = (g.candidates || []).filter((c: any) => !/^(r|n)$/.test(c.name)).sort((a: any, b: any) => b.vs_base.p.diff - a.vs_base.p.diff)[0];
  const d10 = (g.candidates || []).find((c: any) => c.name === "d10");
  return { round, at: g.at, passed: passed || !!g.winner, winner: g.winner ?? null, rule: g.rule, base_p: g.base?.mean?.p ?? null,
    best: best ? { name: best.name, p_change: best.vs_base.p.diff, se: best.vs_base.p.se, up: best.vs_base.p.up, down: best.vs_base.p.down } : null,
    critic_auc: g.critic?.auc_brand_heldout ?? null, source: p,
    d10: d10 ? { p_change: d10.vs_base.p.diff, se: d10.vs_base.p.se, up: d10.vs_base.p.up, down: d10.vs_base.p.down } : null };
}
const g1 = gateOf("ads-round1");
const later = readdirSync(L).filter((d) => d.startsWith("ads-round") && d !== "ads-round1").map(gateOf).filter(Boolean) as any[];
const nullL = lineOf(/ROUND 1 IS A NULL/);
const gate = g1 ? {
  round: "ads-round1",
  passed: g1.passed,
  text: g1.passed ? "Round 1 passed its gate." :
    "Gate not passed: P - N moved the outcome critic " + (g1.d10?.p_change! >= 0 ? "+" : "") + g1.d10?.p_change + " (se " + g1.d10?.se + "), within noise. Nothing published.",
  full: nullL ? nullL.text.replace(/^- /, "") : null,
  rule: g1.rule, best: g1.best, pMinusN: g1.d10, criticAuc: g1.critic_auc,
  later: later.map((g) => ({ round: g.round, at: g.at, passed: g.passed, best: g.best, source: g.source })),
  source: g1.source + (nullL ? "; status/ads-train.md:" + nullL.n : ""),
} : null;
if (!gate) gaps.push("gate: " + R1 + "/gate.json missing");
for (const d of readdirSync(L).filter((d) => d.startsWith("ads-round") && d !== "ads-round1"))
  if (existsSync(L + "/" + d + "/proof") && d !== "ads-round2") gaps.push("NOTE: " + d + "/proof exists now; its pairs are not picked into this file yet");
if (later.some((g) => g.passed)) gaps.push("NOTE: a later round passed its gate (" + later.filter((g) => g.passed).map((g) => g.round).join(", ") + "); its pairs are not in this file yet");

// standing gaps (checked when written)
const sideL = lineOf(/Side by side \(base left, ours right/);
gaps.push("No round has passed its gate, so there is no measured gain behind 'it learned to show products closer, bigger, more appetizing'. Status says of the pairs: 'The clips differ in small ways, not visibly better' (status/ads-train.md:" + (sideL?.n ?? "?") + "). The 'why' lines are what is visible in these chosen pairs, not a measurement.");
gaps.push("Later rounds: " + (later.length ? later.map((g) => g.round + " gate " + (g.passed ? "PASSED" : "not passed") + " (" + g.at + ")").join("; ") : "no gate.json") + ". Round 2 has pairs of its slider LoRA (" + R2 + "/proof/slider/pairs, same 24 shots); looked at by eye 14:00 UTC 3.12.: the round-1 P - N pairs show the closer framing at least as clearly, so all pairs here are round 1 (one LoRA for every pair on screen).");
gaps.push("Photos p07, p12, p17 (bottles) come from RUNS/learn/round1/photos with no record of business or photographer; only kakkugalleria-1 is a business photo (RUNS/biz/kakkugalleria/assets/photo-02.jpg).");
// the paper's own count of collected ads (must agree with status/ads-train.md)
const PAPER = REPO + "/paper/tables/data_summary.tex";
if (counts && existsSync(PAPER)) {
  const pm = readFileSync(PAPER, "utf8").match(/Ads read\s*&\s*([\d,]+)/);
  if (pm) {
    counts.paperAdsRead = num(pm[1]);
    counts.sources.paperAdsRead = "paper/tables/data_summary.tex (Ads read); also paper/sections/abstract.tex";
    if (counts.paperAdsRead !== counts.adsRead) gaps.push("MISMATCH: paper says " + pm[1] + " ads read, status/ads-train.md says " + counts.adsRead);
  } else gaps.push("paper/tables/data_summary.tex has no 'Ads read' row any more");
}
gaps.push("'10,000 ads' in the beat: the real number is " + (counts?.adsRead ?? "?") + " Ad Library video ads read; the LoRAs in the pairs were trained on 70 + 70 clips (round 1), not on all of them.");

// where the fine-tunes ran (the line "Our own video model, fine-tuned on Verda GPUs." on the station)
const MACH = R1 + "/machines.json";
let fineTune: any = null;
if (existsSync(MACH)) {
  const m = JSON.parse(readFileSync(MACH, "utf8"));
  const all = [...(m.machines || []), ...(m.deleted || [])];
  const types: Record<string, number> = {};
  for (const x of all) if (x.type) types[x.type] = (types[x.type] || 0) + 1;
  const tot = m.totals || {};
  if (tot.gpus == null || tot.gpu_hours_rented == null) gaps.push("fineTune: " + MACH + " has no totals.gpus / totals.gpu_hours_rented, so the Verda line has no numbers");
  fineTune = { line: tot.gpus != null && tot.gpu_hours_rented != null ? "Fine-tuned on Verda: " + tot.gpus + " GPUs, " + tot.gpu_hours_rented + " GPU-hours" : "Fine-tuned on Verda GPUs", totals: { machines: tot.machines, gpus: tot.gpus, gpu_hours_rented: tot.gpu_hours_rented, first_created: tot.first_created, last_deleted: tot.last_deleted }, machines: all.length, types, stillRunning: (m.machines || []).length,
    runs: all.map((x: any) => ({ name: x.name, type: x.type ?? null, runs: x.runs ?? null })), source: MACH,
    limit: "No round passed its gate: the line says where the fine-tunes ran, not that the model got better. The file does not name the provider; the director's brief does (Verda)." };
} else gaps.push("fineTune: " + MACH + " missing, so nothing backs the Verda line");
const out = { generatedAt: new Date().toISOString(), counts, long, died, choice, fineTune, pairs, gate, gaps }; // pairs (base against the round-1 LoRA) are kept but no longer shown
writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log("wrote", OUT, "long", long.length, "died", died.length, "pairs", pairs.length, "gaps", gaps.length);
