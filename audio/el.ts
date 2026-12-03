// ElevenLabs client: music and sound effects. Every generation is cached in RUNS/audio and logged in RUNS/audio/ledger.jsonl.
// The API key never enters this process unless the caller already exported it: the HTTP call runs inside `hsec exec --only ELEVENLABS_API_KEY`.
import { writeFileSync, readFileSync, renameSync, unlinkSync } from "node:fs";
import { AUDIO, ensure, exists, ledger, sh } from "./paths.ts";

const API = "https://api.elevenlabs.io";

async function post(path: string, body: unknown, outFile: string): Promise<{ status: number; headers: string; error?: string }> {
  ensure(`${AUDIO}/tmp`);
  const id = Math.random().toString(36).slice(2);
  const bodyFile = `${AUDIO}/tmp/${id}.json`, hdrFile = `${AUDIO}/tmp/${id}.hdr`, tmpOut = `${outFile}.part`;
  writeFileSync(bodyFile, JSON.stringify(body));
  const script = 'curl -sS -m 600 -o "$GL_OUT" -D "$GL_HDR" -w "%{http_code}" -X POST "$GL_URL" -H "xi-api-key: $ELEVENLABS_API_KEY" -H "Content-Type: application/json" --data-binary @"$GL_BODY"';
  const env = { GL_OUT: tmpOut, GL_HDR: hdrFile, GL_URL: API + path, GL_BODY: bodyFile };
  const cmd = process.env.ELEVENLABS_API_KEY ? ["sh", "-c", script] : ["hsec", "exec", "--only", "ELEVENLABS_API_KEY", "--", "sh", "-c", script];
  const r = await sh(cmd, { env });
  const status = parseInt(r.out.trim().slice(-3)) || 0;
  const headers = exists(hdrFile) ? readFileSync(hdrFile, "utf8") : "";
  try { unlinkSync(bodyFile); unlinkSync(hdrFile); } catch {}
  if (status !== 200) {
    let error = r.err;
    try { error = readFileSync(tmpOut, "utf8").slice(0, 600); unlinkSync(tmpOut); } catch {}
    return { status, headers, error };
  }
  renameSync(tmpOut, outFile);
  return { status, headers };
}

const hdr = (h: string, name: string) => (h.match(new RegExp(`^${name}:\\s*(.+)$`, "im")) || [])[1]?.trim();

export async function elMusic(body: Record<string, unknown>, outFile: string, format = "pcm_48000") {
  const r = await post(`/v1/music?output_format=${format}`, body, outFile);
  ledger({ kind: "music", model: body.model_id, ms: body.music_length_ms, status: r.status, song_id: hdr(r.headers, "song-id"), cost: hdr(r.headers, "character-cost"), out: outFile, error: r.error });
  if (r.status !== 200) throw new Error(`ElevenLabs music ${r.status}: ${r.error}`);
  return { song_id: hdr(r.headers, "song-id"), headers: r.headers };
}

export async function elSfx(body: Record<string, unknown>, outFile: string, format = "pcm_48000") {
  const r = await post(`/v1/sound-generation?output_format=${format}`, body, outFile);
  ledger({ kind: "sfx", text: body.text, seconds: body.duration_seconds, status: r.status, cost: hdr(r.headers, "character-cost"), out: outFile, error: r.error });
  if (r.status !== 200) throw new Error(`ElevenLabs sfx ${r.status}: ${r.error}`);
  return { headers: r.headers };
}

export async function elUsage(): Promise<{ character_count?: number; character_limit?: number; tier?: string }> {
  const script = 'curl -sS -m 30 "' + API + '/v1/user/subscription" -H "xi-api-key: $ELEVENLABS_API_KEY"';
  const cmd = process.env.ELEVENLABS_API_KEY ? ["sh", "-c", script] : ["hsec", "exec", "--only", "ELEVENLABS_API_KEY", "--", "sh", "-c", script];
  const r = await sh(cmd);
  try { const j = JSON.parse(r.out); return { character_count: j.character_count, character_limit: j.character_limit, tier: j.tier }; } catch { return {}; }
}
