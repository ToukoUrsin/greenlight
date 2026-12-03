// Blender station: blockout -> finished shot pairs, stacked (blockout top, finished bottom).
// Rerun: cd /home/ubuntu/work/arctichack/world && PATH=/home/ubuntu/work/arctichack/factory/farm/bin:$PATH nice -n 10 bun tools/studio/blender.ts
// (encodes go to the farm through the ffmpeg wrapper; a rerun with nothing new encodes nothing and takes about 2 s)
// Picks were chosen by eye from every real control pair on disk (3 Dec, ~13:40 UTC): contact sheets in /tmp/studio-blender/.
import { existsSync, statSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const RUNS = "/bulk3/runs/arctichack";
const B = RUNS + "/biz";
const MEDIA = RUNS + "/world/media/studio/blender";
const OUT_JSON = process.env.BLENDER_OUT || "/home/ubuntu/work/arctichack/world/public/data/studio/blender.json";
const URL = "./media/studio/blender";
const W = 720, H = 1280, FPS = 30;

type Pick = { slug: string; shot: string; blockout: string; final: string; log?: string; candidates?: string; why: string; inFilm?: { what: string; source: string } };
// Ranked best first.
const PICKS: Pick[] = [
  { slug: "xocolab", shot: "flat1 (take ltx6_2)", blockout: B + "/xocolab/studio/blender/flat1/blockout.mp4", final: B + "/xocolab/studio/blender/ltx6_2.mp4", log: B + "/xocolab/studio/blender/ltx6_2.log", why: "chocolate pour into a bonbon mould on marble; grey ladle becomes glossy chocolate" },
  // the pair that is in a shipped film: Kaffa's mug shot (2.5 to 5.0 s of its final.mp4). Same files as RUNS/review/studio/kaffaroastery/s2_blockout.mp4 and s2_ltx.mp4 (md5 checked 3 Dec 14:00 UTC).
  { slug: "kaffaroastery", shot: "s2 (take C5)", blockout: B + "/kaffaroastery/studio/blockout/s2C/blockout.mp4", final: B + "/kaffaroastery/studio/shots/s2_ltxC5.mp4", log: B + "/kaffaroastery/studio/shots/ltxC5.log", why: "look-down sweep over a coffee mug; grey cup becomes a glazed mug", inFilm: { what: "the mug shot at 2.5 to 5.0 s of Kaffa Roastery's film", source: "/home/ubuntu/work/arctichack/status/studio.md (M1), " + B + "/kaffaroastery/final.mp4" } },
  { slug: "stadinpanimo", shot: "tap2 (take pour_d)", blockout: B + "/stadinpanimo/studio/blender/tap2/blockout.mp4", final: B + "/stadinpanimo/studio/shots/pour_d.mp4", log: B + "/stadinpanimo/studio/shots/pour_d.log", why: "beer pour, glass fills, push-in; yellow cylinder becomes a foaming pint" },
  { slug: "helsinkiflowerstudio", shot: "s2", blockout: B + "/helsinkiflowerstudio/blockout/s2/blockout.mp4", final: B + "/helsinkiflowerstudio/shots/s2.blockout-ltx.mp4", candidates: B + "/helsinkiflowerstudio/shots/candidates.json", why: "push-in on a table; pink bottle block becomes a vase of roses" },
  { slug: "ekberg", shot: "s2b (take ltx-d41)", blockout: B + "/ekberg/studio/blender/s2b/blockout.mp4", final: B + "/ekberg/studio/blender/ltx-d41.mp4", log: B + "/ekberg/studio/blender/ltx-d41.log", why: "push-in on a loaf before a wood oven; cream blocks become floured bread" },
  { slug: "piilola", shot: "door2 (take door2_s11)", blockout: B + "/piilola/studio/blender/door2/blockout.mp4", final: B + "/piilola/studio/shots/door2_s11.mp4", log: B + "/piilola/studio/shots/door2_s11.log", why: "hallway, door swings open to daylight; box corridor becomes a lit entrance" },
];

// ONE BUSINESS: does the pitch business (and each alternate in show.json) have a blockout and a finished shot on one camera move?
const SHOW = "/home/ubuntu/work/arctichack/world/public/data/show.json";
const gaps: string[] = [
  "Every finished side is LTX-2.3 IC-LoRA control from the blockout's own render; no pair made with LTX-2.5 exists (status/ltx-serve.md: 2.5 Layout-To-Render tested, not adopted).",
  "Blockouts of lehmusroastery s1 s2 and opalwhiteatelier s1 s2 were rendered again after their LTX takes (stale --fix, status/blender.md), so those pairs no longer share one camera and are left out.",
  "No 16:9 pair exists: every blockout on disk is 720x1280 (9:16).",
];

const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const mtime = (f: string) => statSync(f).mtimeMs;
const fresh = (out: string, srcs: string[]) => existsSync(out) && srcs.every((s) => mtime(out) > mtime(s));
function dur(f: string): number {
  return +sh("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", f]).trim();
}
function ff(args: string[]) {
  sh("nice", ["-n", "10", "ffmpeg", "-y", "-v", "error", "-threads", "2", ...args]);
}
function readJson(f: string): any { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; } }
function lastJsonLine(f: string): any {
  if (!existsSync(f)) return null;
  const lines = readFileSync(f, "utf8").trim().split("\n").reverse();
  for (const l of lines) { if (l.startsWith("{")) { try { return JSON.parse(l); } catch {} } }
  return null;
}

mkdirSync(MEDIA, { recursive: true });
const pairs: any[] = [];
const showBiz: Record<string, string> = readJson(SHOW)?.biz ?? {};
const business: Record<string, { city: string; hasPair: boolean; why: string; source: string }> = {};
for (const [city, slug] of Object.entries(showBiz)) {
  const has = PICKS.some((p) => p.slug === slug);
  const dir = `${B}/${slug}`;
  const making = [dir + "/MAKING.md", dir + "/studio/MAKING.md"].find((f) => existsSync(f)) ?? "";
  const noBlender = making ? (/[^.\n]*\bNo Blender\b[^.\n]*\.?|[^.\n]*Blender: cut by the plan[^.\n]*\.?/i.exec(readFileSync(making, "utf8"))?.[0] ?? "").trim() : "";
  const empty = !existsSync(dir + "/blockout") && (!existsSync(dir + "/studio/blender") || sh("ls", ["-A", dir + "/studio/blender"]).trim() === "") && !existsSync(dir + "/studio/blockout");
  business[slug] = {
    city, hasPair: has,
    why: has ? "blockout and finished take on one camera move" : (empty ? "no blockout on disk (studio/blender is empty, no blockout folder)" : "blockout files exist but no finished take on the same camera") + (noBlender ? '; its MAKING.md says: "' + noBlender.slice(-90).trim() + '"' : ""),
    source: has ? dir + "/studio" : (making || dir),
  };
  if (!has) gaps.push(`${slug} (${city} in show.json) has no Blender pair: ${business[slug].why}. Its film is motion design plus LTX takes from the shop's own photos; the station shows pairs of other businesses and names each.`);
}
for (const p of PICKS) {
  if (!existsSync(p.blockout) || !existsSync(p.final)) { gaps.push(`${p.slug} ${p.shot}: file missing (${p.blockout} or ${p.final})`); continue; }
  const id = (p.slug + "-" + p.shot.split(" ")[0]).replace(/[^a-z0-9-]/gi, "-").toLowerCase();
  const seconds = Math.floor(Math.min(dur(p.blockout), dur(p.final)) * 100) / 100;
  const vid = `${MEDIA}/${id}.mp4`, pa = `${MEDIA}/${id}-after.jpg`, pb = `${MEDIA}/${id}-before.jpg`;
  const srcs = [p.blockout, p.final];
  const scale = `fps=${FPS},scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},setsar=1`;
  if (!fresh(vid, srcs)) {
    ff(["-i", p.blockout, "-i", p.final, "-filter_complex", `[0:v]${scale}[a];[1:v]${scale}[b];[a][b]vstack=inputs=2,format=yuv420p[v]`,
      "-map", "[v]", "-t", String(seconds), "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-g", "15", "-pix_fmt", "yuv420p", "-movflags", "+faststart", vid]);
  }
  const t = (seconds * 0.4).toFixed(2);
  const still = `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H}`;
  if (!fresh(pa, srcs)) ff(["-ss", t, "-i", p.final, "-vf", still, "-frames:v", "1", "-q:v", "3", pa]);
  if (!fresh(pb, srcs)) ff(["-ss", t, "-i", p.blockout, "-vf", still, "-frames:v", "1", "-q:v", "3", pb]);

  const dossier = readJson(`${B}/${p.slug}/dossier.json`);
  const log = p.log ? lastJsonLine(p.log) : null;
  let gpuSeconds: number | undefined = log?.gpu_seconds;
  let model: string = log?.model || "";
  if (p.candidates) {
    const c = readJson(p.candidates);
    const shotKey = p.shot.split(" ")[0];
    const hit = (c?.[shotKey] || []).find((x: any) => x.file === p.final);
    if (hit) gpuSeconds = hit.gpu_seconds;
  }
  if (!model) model = "Lightricks/LTX-2.3 (22B distilled 1.1)"; // engine "ltx" = LTX-2.3 per status/ltx-serve.md
  const finalH = +sh("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=height", "-of", "default=nw=1:nk=1", p.final]).trim();
  const route = `Blender blockout, then LTX-2.3 IC-LoRA control (same camera), ${finalH >= 1900 ? "upscaled to 1080p" : finalH + "p"}`;
  pairs.push({
    id, rank: pairs.length + 1, slug: p.slug, name: dossier?.name || p.slug, shot: p.shot,
    pair: `${URL}/${id}.mp4`, layout: "vstack: blockout top half, finished bottom half",
    w: W, h: H, fps: FPS, seconds,
    poster: `${URL}/${id}-after.jpg`, posterBefore: `${URL}/${id}-before.jpg`,
    route, model, gpuSeconds, usd: log?.usd, machine: log?.machine || log?.gpu,
    note: p.why, becomes: (p.why.split(";").pop() || "").trim().split(/ becomes? /), inFilm: p.inFilm,
    source: { blockout: p.blockout, final: p.final, gpu: p.log || p.candidates, name: `${B}/${p.slug}/dossier.json`, route: "/home/ubuntu/work/arctichack/status/ltx-serve.md" },
  });
  console.log("ok", id, seconds + "s", gpuSeconds);
}
// every blockout the Blender lane rendered for a business today (what "blocked in Blender" amounts to on disk)
const found = sh("find", [B, "-maxdepth", "5", "-name", "node_modules", "-prune", "-o", "-name", "blockout.mp4", "-print"]).trim().split("\n").filter(Boolean);
const totals = { blockouts: found.length, businesses: new Set(found.map((f) => f.slice(B.length + 1).split("/")[0])).size, source: "find " + B + " -maxdepth 5 -name blockout.mp4" };
mkdirSync(OUT_JSON.replace(/\/[^/]+$/, ""), { recursive: true });
writeFileSync(OUT_JSON, JSON.stringify({ generatedAt: new Date().toISOString(), station: "blender", say: "Every shot is blocked in Blender first, then rendered for real.", totals, business, pairs, gaps }, null, 2));
console.log("wrote", OUT_JSON, pairs.length, "pairs");
