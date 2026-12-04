// ElevenLabs helper for film2 (copied from demo/film/tools/el.ts, paths made arguments). Key only through hsec:
//   hsec exec --only ELEVENLABS_API_KEY -- bun demo/film2/tools/el.ts tts   CONFIG.json OUTDIR [id ...]   -> OUTDIR/<id>.mp3 + words.json
//   hsec exec --only ELEVENLABS_API_KEY -- bun demo/film2/tools/el.ts music PLAN.json   OUT.mp3
//   hsec exec --only ELEVENLABS_API_KEY -- bun demo/film2/tools/el.ts sfx   SFX.json    OUTDIR [id ...]
import fs from 'fs'
import { elFetch } from '../../../audio/elgate.ts'   // the machine's 5 ElevenLabs slots (audio/elgate.sh)
const key = process.env.ELEVENLABS_API_KEY
if (!key) { console.error('run through: hsec exec --only ELEVENLABS_API_KEY -- bun ...'); process.exit(2) }
const H = { 'xi-api-key': key, 'content-type': 'application/json' }
const [cmd, cfgPath, outArg, ...only] = process.argv.slice(2)
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
let slots = 4; const gate = async () => { while (slots <= 0) await new Promise((r) => setTimeout(r, 120)); slots-- }
const post = async (url: string, body: any) => { let r: Response | null = null
  for (let n = 0; n < 7; n++) { r = await elFetch(url, { method: 'POST', headers: H, body: JSON.stringify(body) }); if (r.status !== 429 && r.status < 500) break; await new Promise((res) => setTimeout(res, 1200 * (n + 1))) }
  return r! }

if (cmd === 'tts') {
  fs.mkdirSync(outArg, { recursive: true })
  const f = outArg + '/words.json'
  const res: any = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}
  const lines = cfg.lines as { id: string; text: string; say?: string; speed?: number; voice?: string; prev?: string; next?: string; seed?: number }[]
  await Promise.all(lines.map(async (ln, i) => {
    if (only.length && !only.includes(ln.id)) return
    await gate()
    try {
      const voice = ln.voice || cfg.voice
      const body: any = { text: ln.say || ln.text, model_id: cfg.model, voice_settings: { ...cfg.voice_settings, speed: ln.speed || cfg.voice_settings.speed || 1.0 },
        previous_text: ln.prev ?? (cfg.context === false ? undefined : i > 0 ? (lines[i - 1].say || lines[i - 1].text) : undefined),
        next_text: ln.next ?? (cfg.context === false ? undefined : i < lines.length - 1 ? (lines[i + 1].say || lines[i + 1].text) : undefined) }
      if (ln.seed != null) body.seed = ln.seed
      const r = await post('https://api.elevenlabs.io/v1/text-to-speech/' + voice + '/with-timestamps?output_format=mp3_44100_192', body)
      if (!r.ok) { console.log(ln.id, r.status, (await r.text()).slice(0, 300)); return }
      const j: any = await r.json()
      fs.writeFileSync(outArg + '/' + ln.id + '.mp3', Buffer.from(j.audio_base64, 'base64'))
      const a = j.alignment, words: any[] = []; let cur: any = null
      for (let k = 0; k < a.characters.length; k++) { const ch = a.characters[k]
        if (/\s/.test(ch)) { if (cur) { words.push(cur); cur = null } continue }
        if (!cur) cur = { text: '', start: a.character_start_times_seconds[k], end: 0 }
        cur.text += ch; cur.end = a.character_end_times_seconds[k] }
      if (cur) words.push(cur)
      res[ln.id] = { text: ln.text, say: ln.say || ln.text, voice, words, dur: a.character_end_times_seconds.at(-1) }
      console.log(ln.id, 'ok', res[ln.id].dur.toFixed(2))
    } finally { slots++ }
  }))
  const prev: any = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}
  fs.writeFileSync(f, JSON.stringify({ ...prev, ...res }, null, 1))
}

if (cmd === 'music') {
  let r = await post('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_192', { composition_plan: cfg.composition_plan })
  if (!r.ok) {
    console.log('plan failed', r.status, (await r.text()).slice(0, 600), '-> prompt')
    r = await post('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_192', { prompt: cfg.prompt, music_length_ms: cfg.length_ms, force_instrumental: true })
    if (!r.ok) { console.log(r.status, (await r.text()).slice(0, 500)); process.exit(1) }
  }
  fs.writeFileSync(outArg, Buffer.from(await r.arrayBuffer()))
  console.log('ok', outArg)
}

if (cmd === 'sfx') {
  fs.mkdirSync(outArg, { recursive: true })
  await Promise.all((cfg as { id: string; text: string; seconds: number; influence?: number }[]).map(async (s) => {
    if (only.length && !only.includes(s.id)) return
    await gate()
    try {
      const r = await post('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_192', { text: s.text, duration_seconds: s.seconds, prompt_influence: s.influence ?? 0.5 })
      if (!r.ok) { console.log(s.id, r.status, (await r.text()).slice(0, 300)); return }
      fs.writeFileSync(outArg + '/' + s.id + '.mp3', Buffer.from(await r.arrayBuffer()))
      console.log(s.id, 'ok')
    } finally { slots++ }
  }))
}
