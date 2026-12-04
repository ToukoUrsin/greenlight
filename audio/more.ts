// CLI commands beyond score and grid: sfx, library, mix, verify, proof.
import { sfx, buildLibrary, library, KINDS, remeasureEntry } from "./sfx.ts";
import { mix, verify, NoMix } from "./mix.ts";
import { proof } from "./proof.ts";
import { elUsage } from "./el.ts";
import { readFileSync } from "node:fs";
import { AUDIO } from "./paths.ts";

export async function run(cmd: string, arg: Record<string, string>, num: (k: string) => number | undefined, need: (k: string) => string): Promise<boolean> {
  switch (cmd) {
    case "sfx": {
      const e = await sfx({ kind: need("kind"), prompt: arg.prompt, seconds: num("seconds"), mode: arg.mode as any, variant: arg.variant, remeasure: arg.remeasure === "true", regen: arg.regen === "true" });
      console.log(JSON.stringify(e, null, 1)); return true;
    }
    case "library": {
      if (arg.check === "true" || arg.fix === "true") {
        // measure every effect on disk again (noise floor, attack, repeats) and stamp it in the index; --fix makes the ones with a problem again (three takes at most)
        const out: string[] = []; let bad = 0, fixed = 0, badCustom = 0;
        for (const e of Object.values(library())) {
          const named = !!KINDS[e.kind], call = (extra: Record<string, unknown>) => named ? sfx({ kind: e.kind, ...extra }) : sfx({ kind: e.kind, prompt: e.prompt, seconds: e.seconds, mode: e.mode, variant: (e as any).variant, ...extra });
          let m = await remeasureEntry(e); const before = m.problems || [];
          if (!named) { out.push(`${m.id.padEnd(16)} ${String(m.mode).padEnd(9)} peak ${String(m.peak_dbfs).padStart(6)} dBFS  floor ${String(m.noise_floor_dbfs ?? "-").padStart(6)}  snr ${String(m.snr_db ?? "-").padStart(5)} dB  attack ${String(m.attack_20db_ms ?? "-").padStart(5)} ms  ${before.length ? "PROBLEM: " + before.join("; ") : "ok"}  ("${m.prompt.split(",")[0]}")`); if (before.length) badCustom++; continue; }
          if (before.length && arg.fix === "true") { m = await call({ regen: true }); if (!(m.problems || []).length) fixed++; }
          if ((m.problems || []).length) bad++;
          out.push(`${m.id.padEnd(16)} ${m.mode.padEnd(9)} peak ${String(m.peak_dbfs).padStart(6)} dBFS  floor ${String(m.noise_floor_dbfs ?? "-").padStart(6)}  snr ${String(m.snr_db ?? "-").padStart(5)} dB  attack ${String(m.attack_20db_ms ?? "-").padStart(5)} ms  ${(m.problems || []).length ? "PROBLEM: " + m.problems!.join("; ") : "ok"}${before.length && !(m.problems || []).length ? "  (was: " + before.join("; ") + ")" : ""}`);
        }
        console.log(out.join("\n")); console.log(`${bad} named effects with a problem${arg.fix === "true" ? `, ${fixed} fixed by a new take` : ""}; ${badCustom} effects made from storyboard words with a problem (quiet file or noise)`); return true;
      }
      const es = arg.list === "true" ? Object.values(library()) : await buildLibrary(arg.kinds ? arg.kinds.split(",") : Object.keys(KINDS), num("concurrency") ?? 4, arg.remeasure === "true");
      console.log(es.map((e) => `${e.kind.padEnd(15)} ${e.mode.padEnd(9)} peak ${String(e.peak_ms).padStart(8)} ms  onset ${String(e.onset_ms).padStart(7)}  len ${String(e.duration_ms).padStart(7)}  crest ${String(e.crest_db).padStart(5)} dB  conf ${e.confidence}`).join("\n"));
      console.log(`${es.length} effects in RUNS/audio/sfx/index.json`); return true;
    }
    case "mix": {
      if (!arg.slug && !arg.music) need("slug");
      // voice: a "voice" list in the cut list ([{file, at | at_frame, from?, to?, speed?, text}], see audio/README.md) or --voice FILE --voice-at T
      const r = await mix({ slug: arg.slug, music: arg.music, cuts: arg.cuts, voice: arg.voice, voiceAt: num("voice-at"), lufs: num("lufs"), out: arg.out, seconds: num("seconds"), report: arg.report, calm: arg.calm === undefined ? undefined : arg.calm !== "false", fps: num("fps"), fx: num("fx") });
      console.log(JSON.stringify({ file: r.file, mix_json: `${(r as any).report_dir}/mix.json`, verify: `bun audio/cli.ts verify --mix ${(r as any).report_dir}/mix.json`, design: (r as any).design, duration_s: r.duration_s, lufs: r.lufs, true_peak_db: r.true_peak_db, effects: r.events.length, worst_err_ms: r.worst_err_ms, worst_heard_onset_err_ms: r.worst_heard_onset_err_ms, frame_ms: r.frame_ms, ok: r.ok, ducks: r.ducks, master_gain_db: r.master_gain_db, limiter_max_reduction_db: r.limiter_max_reduction_db, warning: (r as any).warning, music_audible_end_s: (r as any).music_audible_end_s, voice: (r as any).voice_mix ? { lines: (r as any).voice_mix.lines.length, speech_s: (r as any).voice_mix.speech_s, voice_over_music_db: (r as any).voice_mix.voice_over_music_db, music_goes_down_db: (r as any).voice_mix.music_goes_down_db, silent_lines: (r as any).voice_mix.silent_lines } : undefined, events: r.events.map((e) => `${e.kind} @ ${e.cut_t}s (frame ${e.cut_frame}): peak at ${e.peak_t}s, error ${e.err_ms} ms`) }, null, 1)); return true;
    }
    case "verify": {
      if (!arg.slug && !arg.mix) need("slug");
      let v: Awaited<ReturnType<typeof verify>>;
      try { v = await verify({ slug: arg.slug, mix: arg.mix }); } catch (e) { if (e instanceof NoMix) { console.log(e.message); process.exit(2); } throw e; }
      for (const r of v.rows) console.log(`${r.kind.padEnd(14)} ${r.mode.padEnd(9)} cut ${String(r.cut_t).padStart(7)}s f${String(r.cut_frame).padStart(4)}  placed ${String(r.placed_err_ms).padStart(6)} ms  stem ${String(r.stem_err_ms).padStart(6)} ms  attack starts ${String(r.attack_starts_ms ?? "-").padStart(6)} ms  heard-onset ${r.heard_onset_err_ms ?? "-"} ms${r.heard_from === "music" ? " (music beat)" : ""}  effect alone ${r.effect_alone_onset_ms ?? "-"} ms  vs music ${r.vs_music_db ?? "-"} dB`);
      const { rows, ...s } = v; console.log(JSON.stringify(s, null, 1));
      if (v.warning) console.log(`WARNING: ${v.warning}`);
      console.log(`WORST CASE: effect peak vs cut frame ${v.worst_placed_err_ms} ms (limit: one frame = ${v.frame_ms} ms). Earliest attack start of a hit vs its cut ${v.earliest_attack_start_ms ?? "-"} ms, steepest rise heard in the mix vs cut ${v.worst_heard_onset_err_ms} ms, music beat vs cut ${v.worst_music_beat_vs_cut_ms} ms.${v.effects_vs_music_db ? ` Effects sit ${-v.effects_vs_music_db.loudest} to ${-v.effects_vs_music_db.quietest} dB under the music.` : ""} ${v.voice ? ` Voice ${v.voice.voice_over_music_db?.median ?? "-"} dB over the music (quietest line ${v.voice.voice_over_music_db?.worst ?? "-"} dB, music goes down ${-v.voice.music_goes_down_db} dB under it)${v.voice.heard ? `, speech-to-text on the finished mix gives back ${v.voice.heard.heard} of ${v.voice.heard.words} words${v.voice.heard.missing.length ? " (missing: " + v.voice.heard.missing.join(", ") + ")" : ""}` : ", lines came without text: words not checked"}.` : ""} ${v.lufs} LUFS, true peak ${v.true_peak_db} dB → ${v.pass ? "PASS" : "FAIL"}`);
      if (!v.pass) process.exitCode = 1; return true;
    }
    case "proof": { if (!arg.slug && !arg.mix) need("slug"); console.log(JSON.stringify(await proof({ slug: arg.slug, mix: arg.mix }), null, 1)); return true; }
    case "usage": {
      // credits used on the ElevenLabs account today (every lane that makes sound with this key, not only this one) (no budget line: SPEC 14:10 EET).
      // List price taken as USD 0.22 per 1000 credits (the Creator plan rate); the account is on a grant, so no money moves. The lane's own calls are counted from its ledger.
      const u = await elUsage(), base = 281411, used = (u.character_count ?? base) - base;
      let music = 0, fx = 0, fxCredits = 0; try { for (const l of readFileSync(`${AUDIO}/ledger.jsonl`, "utf8").trim().split("\n")) { const r = JSON.parse(l); if (r.status !== 200) continue; if (r.kind === "music") music++; else if (r.kind === "sfx") { fx++; fxCredits += +r.cost || 0; } } } catch {}
      console.log(JSON.stringify({ ...u, account_credits_used_today: used, account_usd_at_list_price: +((used / 1000) * 0.22).toFixed(2), audio_cli_calls_today: { music_takes: music, sfx_takes: fx, sfx_credits: fxCredits }, note: "account figure includes the studio film agents' own ElevenLabs calls" })); return true;
    }
  }
  return false;
}
