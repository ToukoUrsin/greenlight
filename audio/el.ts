// ElevenLabs client: music and sound effects. Every generation is cached in RUNS/audio and logged in RUNS/audio/ledger.jsonl.
// The API key never enters this process unless the caller already exported it: the HTTP call runs inside `hsec exec --only ELEVENLABS_API_KEY`.
import { writeFileSync, readFileSync, renameSync, unlinkSync } from "node:fs";
import { AUDIO, ensure, exists, ledger, sh } from "./paths.ts";
import { gated } from "./elgate.ts";

const API = "https://api.elevenlabs.io";

// the subscription allows 5 requests at once (429 concurrent_limit_exceeded): with many films in flight a call waits its turn instead of failing
// the film's music (4 Dec 2026: a film went on with no music after one 429). Up to about 12 minutes of waiting, then the last answer stands.
// Since 23:45 UTC every request also waits for one of the machine's 5 slots first (audio/elgate.sh, shared with the film agents' voice, music and effect calls):
// on this machine the limit is never hit; the 429 retry stays as the backstop for requests made from other machines.
type Posted = { status: number; headers: string; error?: string; api_s?: number; total_s?: number; retries_429?: number };
async function post(path: string, body: unknown, outFile: string): Promise<Posted> {
  const t0 = Date.now(); let n = 0;
  let r = await post1(path, body, outFile);
  for (let i = 0; i < 60 && r.status === 429; i++) { n++; await new Promise((ok) => setTimeout(ok, 6000 + Math.random() * 12000)); r = await post1(path, body, outFile); }
  return { ...r, total_s: Math.round((Date.now() - t0) / 100) / 10, retries_429: n };
}
async function post1(path: string, body: unknown, outFile: string): Promise<Posted> {
  ensure(`${AUDIO}/tmp`);
  const id = Math.random().toString(36).slice(2);
  const bodyFile = `${AUDIO}/tmp/${id}.json`, hdrFile = `${AUDIO}/tmp/${id}.hdr`, tmpOut = `${outFile}.part`;
  writeFileSync(bodyFile, JSON.stringify(body));
  const script = 'curl -sS -m 600 -o "$GL_OUT" -D "$GL_HDR" -w "%{time_total} %{http_code}" -X POST "$GL_URL" -H "xi-api-key: $ELEVENLABS_API_KEY" -H "Content-Type: application/json" --data-binary @"$GL_BODY"';
  const env = { GL_OUT: tmpOut, GL_HDR: hdrFile, GL_URL: API + path, GL_BODY: bodyFile };
  const cmd = process.env.ELEVENLABS_API_KEY ? gated(["sh", "-c", script]) : ["hsec", "exec", "--only", "ELEVENLABS_API_KEY", "--", ...gated(["sh", "-c", script])];   // the slot is held by the curl alone
  const r = await sh(cmd, { env });
  const status = parseInt(r.out.trim().slice(-3)) || 0, api_s = parseFloat(r.out.trim().split(" ")[0]) || undefined;
  const headers = exists(hdrFile) ? readFileSync(hdrFile, "utf8") : "";
  try { unlinkSync(bodyFile); unlinkSync(hdrFile); } catch {}
  if (status !== 200) {
    let error = r.err;
    try { error = readFileSync(tmpOut, "utf8").slice(0, 600); unlinkSync(tmpOut); } catch {}
    return { status, headers, error, api_s };
  }
  renameSync(tmpOut, outFile);
  return { status, headers, api_s };
}

const hdr = (h: string, name: string) => (h.match(new RegExp(`^${name}:\\s*(.+)$`, "im")) || [])[1]?.trim();

export async function elMusic(body: Record<string, unknown>, outFile: string, format = "pcm_48000") {
  const r = await post(`/v1/music?output_format=${format}`, body, outFile);
  ledger({ kind: "music", model: body.model_id, ms: body.music_length_ms, status: r.status, api_s: r.api_s, total_s: r.total_s, retries_429: r.retries_429 || undefined, slug: process.env.GL_EL_TAG, song_id: hdr(r.headers, "song-id"), cost: hdr(r.headers, "character-cost"), out: outFile, error: r.error });
  if (r.status !== 200) throw new Error(`ElevenLabs music ${r.status}: ${r.error}`);
  return { song_id: hdr(r.headers, "song-id"), headers: r.headers };
}

export async function elSfx(body: Record<string, unknown>, outFile: string, format = "pcm_48000") {
  const r = await post(`/v1/sound-generation?output_format=${format}`, body, outFile);
  ledger({ kind: "sfx", text: body.text, seconds: body.duration_seconds, status: r.status, api_s: r.api_s, total_s: r.total_s, retries_429: r.retries_429 || undefined, cost: hdr(r.headers, "character-cost"), out: outFile, error: r.error });
  if (r.status !== 200) throw new Error(`ElevenLabs sfx ${r.status}: ${r.error}`);
  return { headers: r.headers };
}

export async function elUsage(): Promise<{ character_count?: number; character_limit?: number; tier?: string }> {
  const script = 'curl -sS -m 30 "' + API + '/v1/user/subscription" -H "xi-api-key: $ELEVENLABS_API_KEY"';
  const cmd = process.env.ELEVENLABS_API_KEY ? ["sh", "-c", script] : ["hsec", "exec", "--only", "ELEVENLABS_API_KEY", "--", "sh", "-c", script];
  const r = await sh(cmd);
  try { const j = JSON.parse(r.out); return { character_count: j.character_count, character_limit: j.character_limit, tier: j.tier }; } catch { return {}; }
}
