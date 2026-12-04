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
  case "pick": {   // the film's music from the library (audio/library.ts): no ElevenLabs call, no All-In-One run. Exit 3: no fit or library not ready, the caller runs score
    const L = await import("./library.ts");
    try {
      const m: any = await L.pick({ slug: need("slug"), seconds: num("seconds"), mood: arg.mood, bpm: num("bpm"), prompt: arg.prompt, drop: num("drop"), dry: arg.dry === "true" });
      if (arg.dry === "true") { console.log(JSON.stringify(m, null, 1)); break; }
      console.log(JSON.stringify({ file: m.file, json: m.file.replace(/wav$/, "json"), duration_s: m.duration_s, bpm: m.bpm, beats: m.beats.length, downbeats: m.downbeats.length, sections: m.sections, drop_s: m.drop_s, drop: m.drop, analyzer: m.analyzer, crosscheck: m.crosscheck, quality: m.quality, loudness: m.loudness, library: m.library, planned: m.planned, seconds: (Date.now() - t0) / 1000 }, null, 1));
    } catch (e) { if (e instanceof L.NoFit) { console.error("[audio] pick: " + e.message); process.exit(3); } throw e; }
    break;
  }
  case "tracks": {   // the music library: --build makes the missing tracks, --list shows them, --publish copies them into the repo for the film workers
    const L = await import("./library.ts");
    if (arg.build === "true") await L.build({ only: arg.only ? arg.only.split(",") : undefined, limit: num("limit"), concurrency: num("concurrency"), tries: num("tries"), regen: arg.regen === "true" });
    else if (arg.publish === "true") { L.reindex(); console.log(L.publish() + " tracks in " + L.MIRROR); }
    const es = arg.build === "true" ? L.index() : L.reindex(), u = L.usage(), all = L.specs();
    for (const e of es) console.log(e.id.padEnd(28) + " " + String(e.bpm).padStart(6) + " BPM  " + String(e.duration_s).padStart(6) + " s  drop " + String(e.drop_s).padStart(6) + " (" + String(e.drop_jump_db).padStart(5) + " dB)  hit " + String(e.end_hit_s ?? "-").padStart(6) + "  last sound " + String(e.audible_end_s ?? "-").padStart(6) + "  used " + String(u.total[e.id] || 0).padStart(3) + "  " + (e.ok ? "ok" : "PROBLEM: " + e.problems.join("; ")));
    console.log(es.filter((e) => e.ok).length + " usable of " + es.length + " made, " + all.length + " planned; missing: " + (all.filter((s) => !es.some((e) => e.id === s.id)).map((s) => s.id).join(" ") || "none"));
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
    console.error("usage: bun audio/cli.ts score|pick|tracks|remeasure|grid|sfx|library|mix|verify|proof|usage|analyze ... (see audio/README.md)"); process.exit(2);
  }
}
