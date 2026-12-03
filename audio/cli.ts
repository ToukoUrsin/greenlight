#!/usr/bin/env bun
// Greenlight audio lane CLI. See audio/README.md.
import * as A from "./index.ts";

const [cmd, ...rest] = process.argv.slice(2);
const arg: Record<string, string> = {};
for (let i = 0; i < rest.length; i++) if (rest[i].startsWith("--")) { const k = rest[i].slice(2); arg[k] = rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[++i] : "true"; }
const num = (k: string) => (arg[k] !== undefined ? Number(arg[k]) : undefined);
const need = (k: string) => { if (!arg[k]) { console.error(`missing --${k}`); process.exit(2); } return arg[k]; };
const t0 = Date.now();

switch (cmd) {
  case "score": {
    const m = await A.score({ slug: need("slug"), seconds: num("seconds"), mood: arg.mood, bpm: num("bpm"), prompt: arg.prompt, raw: arg.raw, drop: num("drop"), tries: num("tries"), reuse: arg.reuse === "true", model: arg.model, variant: arg.variant, fast: arg.fast === "true" });   // --fast: live orders, one try, no All-In-One, beat grid from the tempo and the drop
    console.log(JSON.stringify({ file: m.file, json: m.file.replace(/wav$/, "json"), duration_s: m.duration_s, bpm: m.bpm, beats: m.beats.length, downbeats: m.downbeats.length, sections: m.sections, drop_s: m.drop_s, drop: m.drop, analyzer: m.analyzer, crosscheck: m.crosscheck, quality: m.quality, loudness: m.loudness, generated: m.generated, planned: m.planned, seconds: (Date.now() - t0) / 1000 }, null, 1));
    break;
  }
  case "remeasure": {   // measure the music on disk again; --align pulls a late drop onto the planned time
    const m = await A.remeasure({ slug: need("slug"), align: arg.align === "true" });
    console.log(JSON.stringify({ file: m.file, bpm: m.bpm, drop_s: m.drop_s, drop: m.drop, planned: m.planned, generated: m.generated, quality: m.quality, end_hit_s: m.end_hit_s, analyzer: m.analyzer, crosscheck: m.crosscheck, seconds: (Date.now() - t0) / 1000 }, null, 1));
    break;
  }
  case "grid": {
    const g = A.grid({ slug: need("slug"), shots: num("shots"), hero: num("hero"), endCardMin: num("endcard"), minShot: num("min") });
    console.log(JSON.stringify({ file: `grid.json`, bpm: g.bpm, drop_s: g.drop_s, hero_index: g.hero_index, analyzer: g.analyzer, cuts: g.cuts, shots: g.shots.map(({ accents, ...s }) => s) }, null, 1));
    break;
  }
  case "analyze": {
    const m = await A.analyze(need("file"), { expectDrop: num("drop"), hintBpm: num("bpm"), fast: arg.fast === "true" });
    console.log(JSON.stringify({ ...m, energy: undefined }, null, 1));
    break;
  }
  default: {
    const more = await import("./more.ts").catch(() => null);
    if (more && (await more.run(cmd, arg, num, need))) break;
    console.error("usage: bun audio/cli.ts score|remeasure|grid|sfx|library|mix|verify|proof|usage|analyze ... (see audio/README.md)"); process.exit(2);
  }
}
