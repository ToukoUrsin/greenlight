#!/usr/bin/env bun
// Presenter clips: a synthetic person says one line to camera, lips in sync. Lane: presenter (status/presenter.md).
//   bun factory/talk.ts --text "..." --presenter NAME [--voice ID] [--lang en|fi] [--seconds N] [--seed N] [--fast [--size 720]] --out FILE.mp4
//   Default = FULL quality (14:10 EET note): InfiniteTalk without the step-distill LoRA, 40 steps, text guidance 5, audio guidance 4, native 720x1280,
//   stills from Z-Image (full model, 1088x1920). Runs on arctic-talk1 (4x H200) and arctic-talk2 (2x B200), one ComfyUI per GPU, least busy GPU first.
//   --fast = the old mode (lightx2v 4-step LoRA, 576x1024 scaled up, Z-Image-Turbo still). GL_TALK_HOST=root@IP pins one host (port 8188, e.g. arctic-3d).
//   bun factory/talk.ts --text "..." --presenter NAME --voice-only --out FILE.wav     (the same voice for lines under cutaways; no GPU)
//   bun factory/talk.ts --list
// Out: FILE.mp4 720x1280, 30 fps, H.264 + AAC 48 kHz (voice at -16 LUFS), FILE.wav (the voice alone, same timing), FILE.json (what was made, with what).
// Rules (SPEC.md, 13:30 EET note), enforced below where a program can:
//   the presenter is synthetic (still made from a text description, gpu/talk/presenters.json), the voice is an ElevenLabs premade voice (no clones),
//   the presenter never poses as a customer, founder or employee and never says they use or love the product:
//   the line is the business's own words, or a verbatim public review read as a quote ("One customer wrote: ...").
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createHash } from "node:crypto";
import { ledger, sh } from "../audio/paths.ts";
import { gated, wait429, RETRIES_429 } from "../audio/elgate.ts";

const REPO = resolve(import.meta.dir, "..");
const RUNS = process.env.GL_RUNS || "/bulk3/runs/arctichack";
// Full-quality presenter machines (Verda account 2, status/presenter.md). GL_TALK_HOSTS="root@IP,root@IP" overrides; GL_TALK_HOST pins one (old single-GPU layout).
const HOSTS = (process.env.GL_TALK_HOST || process.env.GL_TALK_HOSTS || "root@x.x.x.x,root@x.x.x.x,root@x.x.x.x").split(",").map((s) => s.trim()).filter(Boolean);
const PINNED = !!process.env.GL_TALK_HOST;
const KEY = process.env.GL_TALK_KEY || `${process.env.HOME}/.ssh/verda_render_20260922`;
const sshTo = (host: string) => ["ssh", "-o", "StrictHostKeyChecking=no", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=20", "-o", "BatchMode=yes", "-i", KEY, host];
const SCP = ["scp", "-q", "-o", "StrictHostKeyChecking=no", "-i", KEY];
const CACHE = `${RUNS}/presenter/voice`;
const P = JSON.parse(readFileSync(`${REPO}/gpu/talk/presenters.json`, "utf8"));
// ElevenLabs premade (stock) voices only. A cloned or community voice is refused.
const STOCK: Record<string, string> = {
  cgSgspJ2msm6clMCkdW9: "Jessica (woman, young)", XrExE9yKIg1WjnnlVkGX: "Matilda (woman, middle-aged)", bIHbv24MWmeRgasZH58o: "Will (man, young)", pqHfZKP75CvOlQylNhV4: "Bill (man, older)",
  EXAVITQu4vr4xnSDxMaL: "Sarah", FGY2WhTYpPnrIDTdsKH5: "Laura", Xb7hH8MSUJpSbSDYk0k2: "Alice", hpp4J3VqNfWAUOO0d1Us: "Bella", pFZP5JQG7iQjIQuC4Bku: "Lily",
  CwhRBWXzGAHq8TQ4Fs17: "Roger", IKne3meq5aSn9XLyUdCD: "Charlie", JBFqnCBsd6RMkjVDRZzb: "George", TX3LPaxmHKxFdv7VOQHJ: "Liam", cjVigY5qzO86Huf0OWal: "Eric", iP95p4xoKVk53GoZ742B: "Chris", nPczCjzI2devNBz1zQrb: "Brian", onwK4e9ZLuTAKqWW03F9: "Daniel", SAz9YHcvj6GT2YYXdXww: "River",
};

function args() {
  const a: Record<string, string | boolean> = {}; const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) if (v[i].startsWith("--")) { const k = v[i].slice(2); if (i + 1 < v.length && !v[i + 1].startsWith("--")) a[k] = v[++i]; else a[k] = true; }
  return a;
}
const die = (m: string): never => { console.error("talk: " + m); process.exit(1); };
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

// The presenter is nobody: not a customer, not the founder, not staff. First person is only allowed inside a review read as a quote.
export function ruleCheck(text: string): string | null {
  const quoted = /(customer|reviewer|review|buyer|guest|visitor|jury|judge|asiakas|arvio|arvostelu|ostaja|tuomari)[^.:!?]{0,40}(wrote|writes|said|says|put it|kirjoitti|kirjoittaa|sanoi|sanoo)\s*[:,]/i.test(text) || /^(they|their|[A-ZÅÄÖ][\wåäö' ]{1,40}) (say|says|said|write|writes|wrote|ask|asks|asked|call it|put it)\b[^.:!?]{0,30}[:,]/i.test(text) || /(omin sanoin|sanovat|sanoo|kysyy|kysyvät|kirjoittaa|kirjoittavat)\s*[:,]/i.test(text);
  const bad: [RegExp, string][] = [
    [/\bI\s+(use|love|drink|buy|bought|tried|recommend|order|ordered|switched)\b/i, "the presenter says they use, love, buy or recommend it"],
    [/\b(I'm|I am|as)\s+(the|a|an)\s+(owner|founder|customer|barista|employee|roaster|baker|chef)\b/i, "the presenter poses as a customer, founder or employee"],
    [/\bmy\s+(favou?rite|go-to|shop|roastery|bakery|café|cafe|business|company)\b/i, "the presenter poses as a customer or owner"],
    [/\b(käytän|rakastan|ostin|tilasin|suosittelen|juon)\b/i, "the presenter says they use, love, buy or recommend it (fi)"],
    [/\b(olen|oon)\s+(asiakas|omistaja|perustaja|paahtaja|työntekijä)/i, "the presenter poses as a customer, founder or employee (fi)"],
  ];
  if (quoted) return null;
  for (const [re, why] of bad) if (re.test(text)) return why + '. Say the business\'s own words in third person, or read a public review as a quote: "One customer wrote: ...".';
  if (/\b(we|our|us)\b/i.test(text) || /\b(me|meidän|meillä|meiltä)\b/i.test(text)) return 'first person plural makes the presenter one of the staff. Frame it: "They say: ..." / "Kaffa asks: ..." / "Heidän omin sanoin: ...", or say it in third person.';
  return null;
}

async function tts(text: string, voice: string, lang: string, model: string): Promise<string> {
  mkdirSync(CACHE, { recursive: true });
  const id = sha([text, voice, lang, model, "v1"].join("|"));
  const wav = `${CACHE}/${id}.wav`;
  if (existsSync(wav)) return wav;
  // Eleven v4 (default since 4 Dec 2026; Touko: the multilingual v2 voice sounded like AI speech, worst in Finnish): the language is named, the model's own delivery is left alone.
  // The stability / style settings below belong to multilingual v2 (--model eleven_multilingual_v2) and are not sent to v3 or v4.
  const body: Record<string, unknown> = model === "eleven_multilingual_v2" ? { text, model_id: model, voice_settings: { stability: 0.42, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true } } : { text, model_id: model, language_code: lang };
  const bodyFile = `${CACHE}/${id}.req.json`, pcm = `${CACHE}/${id}.pcm`;
  writeFileSync(bodyFile, JSON.stringify(body));
  const script = 'curl -sS -m 120 -o "$GL_OUT" -w "%{time_total} %{http_code}" -X POST "$GL_URL" -H "xi-api-key: $ELEVENLABS_API_KEY" -H "Content-Type: application/json" --data-binary @"$GL_BODY"';
  const env = { GL_OUT: pcm, GL_URL: `https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=pcm_48000`, GL_BODY: bodyFile };
  // the account allows 5 ElevenLabs requests at once, shared with music and effects: the request waits for one of the machine's 5 slots (audio/elgate.sh),
  // and a 429 from a busy account (requests from other machines) waits and goes again instead of failing the line (4 Dec 2026: 13 lines died on a 429)
  const cmd = process.env.ELEVENLABS_API_KEY ? gated(["sh", "-c", script]) : ["hsec", "exec", "--only", "ELEVENLABS_API_KEY", "--", ...gated(["sh", "-c", script])];
  const t0 = Date.now(); let r = await sh(cmd, { env }), n429 = 0;
  let status = parseInt(r.out.trim().slice(-3)) || 0;
  while (status === 429 && n429 < RETRIES_429) { n429++; await wait429(); r = await sh(cmd, { env }); status = parseInt(r.out.trim().slice(-3)) || 0; }
  ledger({ kind: "tts", lane: "presenter", model, voice, chars: text.length, status, api_s: parseFloat(r.out.trim().split(" ")[0]) || undefined, total_s: Math.round((Date.now() - t0) / 100) / 10, retries_429: n429 || undefined, out: wav });
  if (status !== 200) { let e = r.err; try { e = readFileSync(pcm, "utf8").slice(0, 400); } catch {} die(`ElevenLabs text-to-speech ${status}: ${e}`); }
  // raw 16-bit mono 48 kHz -> wav (header only, no ffmpeg on the box)
  const data = readFileSync(pcm); const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(48000, 24); h.writeUInt32LE(96000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(data.length, 40);
  writeFileSync(wav, Buffer.concat([h, data]));
  return wav;
}
const wavSeconds = (f: string) => (readFileSync(f).length - 44) / 96000;

async function run(cmd: string[], what: string) { const r = await sh(cmd); if (r.code !== 0) die(`${what} failed: ${(r.err || r.out).slice(-1200)}`); return r.out; }

async function main() {
  const a = args();
  if (a.list) {
    for (const [n, p] of Object.entries<any>(P.people)) console.log(`${n.padEnd(6)} ${p.gender}, ${p.age}, ${p.place.padEnd(12)} voice ${p.voice_name} (${p.voice})  still ${RUNS}/presenter/people/${n}/still_full.png`);
    console.log("All four are synthetic: stills made from text descriptions (Z-Image full model, still_full.png; --fast uses the Z-Image-Turbo still.png), ElevenLabs premade voices. Any premade voice id works with --voice.");
    return;
  }
  const text = String(a.text || "").trim(), name = String(a.presenter || ""), out = a.out ? resolve(String(a.out)) : "";
  if (!text || !name || !out) die('usage: bun factory/talk.ts --text "..." --presenter NAME [--voice ID] [--lang en|fi] [--seconds N] [--seed N] --out FILE.mp4   |   --list');
  const p = P.people[name]; if (!p) die(`no presenter "${name}". Have: ${Object.keys(P.people).join(", ")}`);
  const why = ruleCheck(text); if (why) die("line refused: " + why);
  const voice = String(a.voice || p.voice); if (!STOCK[voice]) die(`voice ${voice} is not an ElevenLabs premade voice (clones and community voices are not allowed). --list shows the defaults.`);
  const lang = String(a.lang || "en"); if (!["en", "fi"].includes(lang)) die("--lang en|fi");
  const model = String(a.model || "eleven_v4");
  const t0 = Date.now();
  const wav = await tts(text, voice, lang, model);
  const speech = wavSeconds(wav);
  mkdirSync(dirname(out), { recursive: true });
  if (a["voice-only"]) { copyFileSync(wav, out); console.log(JSON.stringify({ ok: true, out, speech_s: +speech.toFixed(3), voice, model })); return; }
  if (speech > 5.4) die(`the line takes ${speech.toFixed(1)} s to say; a presenter line is 2 to 5 s (5.4 s at most). Split it into two clips.`);
  const seed = Number(a.seed || 7), min = Number(a.seconds || 0);
  const job = sha([text, name, voice, lang, seed, min, Date.now()].join("|"));
  const prompt = `A vertical smartphone video of ${(!a.fast && p.who_full) ? p.who_full : p.who}, in ${p.setting}. ${p.gender === "woman" ? "She" : "He"} is talking directly to the camera, looking into the lens, speaking in a relaxed and friendly way with clear natural lip movements, small natural head movements, natural blinking and a warm expression. ${p.gender === "woman" ? "Her" : "His"} shoulders move slightly as ${p.gender === "woman" ? "she" : "he"} speaks. The camera is handheld and almost still. Realistic, natural light, real skin texture.`;
  const full = !a.fast;
  const base = String(a.base || process.env.GL_TALK_BASE || "480");
  const q = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'";
  // Pick the least busy GPU over every host (pick.py on each), then claim it; on a dead host (spot machine taken back) try the next one.
  async function pickHost(exclude: Set<string>): Promise<{ host: string; port: number } | null> {
    const cand = HOSTS.filter((h) => !exclude.has(h));
    if (PINNED) return cand.length ? { host: cand[0], port: 8188 } : null;
    const loads = await Promise.all(cand.map(async (h) => {
      const r = await sh([...sshTo(h), "cd /workspace/talk && (bash start_all.sh >/dev/null 2>&1; python3 pick.py --peek)"]);
      const [l, p] = r.out.trim().split("\n").pop()!.split(" ").map(Number);
      return { h, l: r.code === 0 && p ? l : 1e9, p };
    }));
    loads.sort((x, y) => x.l - y.l || Math.random() - 0.5);
    for (const c of loads) {
      if (c.l >= 1e9) continue;
      const r = await sh([...sshTo(c.h), "cd /workspace/talk && python3 pick.py --claim"]);
      const p = Number(r.out.trim().split("\n").pop()!.split(" ")[1]);
      if (r.code === 0 && p) return { host: c.h, port: p };
    }
    return null;
  }
  const tried = new Set<string>();
  let info: any = null, HOST = "", lastErr = "";
  const jd = `/workspace/talk/jobs/${job}`;
  for (let attempt = 0; attempt < HOSTS.length && !info; attempt++) {
    const pick = await pickHost(tried);
    if (!pick) break;
    HOST = pick.host; tried.add(HOST);
    const SSH = sshTo(HOST);
    const still = full ? `$( [ -f people/${name}/still_full.png ] && echo people/${name}/still_full.png || echo people/${name}/still.png )` : `people/${name}/still.png`;
    const port = pick.port, cout = PINNED ? "" : ` --port ${port} --comfy-out /workspace/talk/out${port - 8188}`;
    const remote = `cd /workspace/talk && ${PINNED ? "bash start.sh" : "bash start_all.sh"} >/dev/null 2>&1; ${a.front ? "GL_TALK_FRONT=1 " : ""}python3 run_clip.py --image ${still} --audio ${jd}/voice.wav --out ${jd}/out.mp4 --prompt ${q(prompt)} --seed ${seed} --min-seconds ${min}${cout}${full ? " --full --base " + (base === "720" ? "720" : "480") : ""}${a.steps ? " --steps " + Number(a.steps) : ""}${a.cfg ? " --cfg " + Number(a.cfg) : ""}${a["audio-cfg"] ? " --audio-cfg " + Number(a["audio-cfg"]) : ""}${a.lora ? " --lora " + Number(a.lora) : ""}${a.shift ? " --shift " + Number(a.shift) : ""}${a.engine ? " --engine " + (a.engine === "s2v" ? "s2v" : "infinitetalk") : ""}${a["audio-scale"] ? " --audio-scale " + Number(a["audio-scale"]) : ""}${a.tripod ? " --tripod" : ""}${!full && String(a.size || "") === "720" ? " --w 720 --h 1280" : ""}`;
    const m = await sh([...SSH, `mkdir -p ${jd}`]); if (m.code !== 0) { lastErr = "ssh " + HOST + ": " + m.err.slice(-300); continue; }
    const c = await sh([...SCP, wav, `${HOST}:${jd}/voice.wav`]); if (c.code !== 0) { lastErr = "copy voice: " + c.err.slice(-300); continue; }
    const r = await sh([...SSH, remote]);
    if (r.code !== 0) { lastErr = `render on ${HOST}:${port} failed: ${(r.err || r.out).slice(-1200)}`; if (/ComfyUI (error|refused)|line too long|no frames/.test(r.out + r.err)) die(lastErr); continue; }
    info = JSON.parse(r.out.trim().split("\n").pop()!);
    info.host = HOST;
  }
  if (!info) die(lastErr || "no presenter machine answers (status/presenter.md)");
  await run([...SCP, `${HOST}:${jd}/out.mp4`, out], "copy clip");
  const side = out.replace(/\.mp4$/, "");
  await run([...SCP, `${HOST}:${jd}/voice_padded.wav`, side + ".wav"], "copy voice");
  const stillModel = full ? "Z-Image still (full model, Apache-2.0)" : "Z-Image-Turbo still (Apache-2.0)";
  // Internal record only. No disclosure string here: the buyer page says nothing about how the ad is made (14:10 EET note); the fact stays in presenter_is.
  const meta = { ok: true, out, voice_wav: side + ".wav", text, lang, presenter: name, presenter_is: "synthetic (AI-made); still from a text description, never a real person",
    voice, voice_name: STOCK[voice], voice_is: "ElevenLabs premade voice, " + model, still: `${RUNS}/presenter/people/${name}/${full ? "still_full.png" : "still.png"}`, mode: full ? "full" : "fast",
    models: a.engine === "s2v" ? ["Wan 2.2 S2V-14B (Apache-2.0) + lightx2v 4-step LoRA (Apache-2.0)", "wav2vec2-large-english (Apache-2.0)", "RIFE 4.26 (MIT)", stillModel]
      : full ? [`InfiniteTalk single (MeiGen-AI, Apache-2.0) on Wan 2.1 I2V-14B-${base === "720" ? "720" : "480"}P (Apache-2.0), 40 steps, text guidance 5, audio guidance 4, no step-distill LoRA`, "chinese-wav2vec2-base (TencentGameMate, MIT)", "CLIP ViT-H vision (MIT)", "RIFE 4.26 (MIT)", stillModel]
      : ["InfiniteTalk single (MeiGen-AI, Apache-2.0) on Wan 2.1 I2V-14B-480P (Apache-2.0) + lightx2v step-distill LoRA (Apache-2.0)", "chinese-wav2vec2-base (TencentGameMate, MIT)", "CLIP ViT-H vision (MIT)", "RIFE 4.26 (MIT)", stillModel],
    ...info, out, seconds_total: +((Date.now() - t0) / 1000).toFixed(1), made_at: new Date().toISOString() };
  if (info.image) (meta as any).still = `${RUNS}/presenter/people/${name}/${info.image}`;
  delete (meta as any).image;
  writeFileSync(side + ".json", JSON.stringify(meta, null, 2));
  console.log(JSON.stringify(meta));
}
if (import.meta.main) main();
