// ElevenLabs helper for the demo film. Run through hsec so the key never touches the repo:
//   hsec exec --only ELEVENLABS_API_KEY -- bun demo/film/tools/el.ts voices
//   hsec exec --only ELEVENLABS_API_KEY -- bun demo/film/tools/el.ts tts [id ...]        (reads ../vo-lines.json, writes RUNS/demo/vo/<id>.mp3 + words.json)
//   hsec exec --only ELEVENLABS_API_KEY -- bun demo/film/tools/el.ts music               (reads ../music-plan.json, writes RUNS/demo/music/bed.mp3)
//   hsec exec --only ELEVENLABS_API_KEY -- bun demo/film/tools/el.ts sfx [id ...]        (reads ../sfx.json, writes RUNS/demo/sfx/<id>.mp3)
import fs from 'fs'
import { elFetch } from '../../../audio/elgate.ts'   // the machine's 5 ElevenLabs slots (audio/elgate.sh)
const HERE = new URL('..', import.meta.url).pathname
const RD = process.env.GL_DEMO_RUNS || '/bulk3/runs/arctichack/demo'
const key = process.env.ELEVENLABS_API_KEY
if (!key) { console.error('run through: hsec exec --only ELEVENLABS_API_KEY -- bun ...'); process.exit(2) }
const H = { 'xi-api-key': key, 'content-type': 'application/json' }
const [cmd, ...only] = process.argv.slice(2)
const J = (f: string) => JSON.parse(fs.readFileSync(HERE + f, 'utf8'))

if (cmd === 'voices') {
  const d: any = await (await fetch('https://api.elevenlabs.io/v1/voices', { headers: H })).json()
  for (const v of d.voices || []) { const l = v.labels || {}; console.log(v.voice_id, v.name, '|', l.gender, l.age, l.accent, l.descriptive || l.description, l.use_case, v.category) }
}

if (cmd === 'tts') {
  const cfg = J('vo-lines.json')
  const out = RD + '/vo'; fs.mkdirSync(out, { recursive: true })
  const f = out + '/words.json'
  const res: any = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}
  const lines = cfg.lines as { id: string; text: string; speed?: number }[]
  let slots = 3; const gate = async () => { while (slots <= 0) await new Promise((r) => setTimeout(r, 150)); slots-- }
  await Promise.all(lines.map(async (ln, i) => {
    if (only.length && !only.includes(ln.id)) return
    await gate()
    try {
    const body = { text: ln.text, model_id: cfg.model, voice_settings: { ...cfg.voice_settings, speed: ln.speed || cfg.voice_settings.speed || 1.0 },
      previous_text: i > 0 ? lines[i - 1].text : undefined, next_text: i < lines.length - 1 ? lines[i + 1].text : undefined }
    let r: Response | null = null
    for (let n = 0; n < 6; n++) {
      r = await elFetch('https://api.elevenlabs.io/v1/text-to-speech/' + cfg.voice + '/with-timestamps?output_format=mp3_44100_192', { method: 'POST', headers: H, body: JSON.stringify(body) })
      if (r.status !== 429) break
      await new Promise((res) => setTimeout(res, 1500 * (n + 1)))
    }
    if (!r || !r.ok) { console.log(ln.id, r?.status, (await r?.text())?.slice(0, 300)); return }
    const j: any = await r.json()
    fs.writeFileSync(out + '/' + ln.id + '.mp3', Buffer.from(j.audio_base64, 'base64'))
    const a = j.alignment, words: any[] = []; let cur: any = null
    for (let k = 0; k < a.characters.length; k++) {
      const ch = a.characters[k]
      if (/\s/.test(ch)) { if (cur) { words.push(cur); cur = null } continue }
      if (!cur) cur = { text: '', start: a.character_start_times_seconds[k], end: 0 }
      cur.text += ch; cur.end = a.character_end_times_seconds[k]
    }
    if (cur) words.push(cur)
    res[ln.id] = { text: ln.text, voice: cfg.voice, words, dur: a.character_end_times_seconds.at(-1) }
    console.log(ln.id, 'ok', res[ln.id].dur.toFixed(2))
    } finally { slots++ }
  }))
  fs.writeFileSync(f, JSON.stringify(res, null, 1))
}

if (cmd === 'music') {
  const plan = J('music-plan.json')
  const out = RD + '/music'; fs.mkdirSync(out, { recursive: true })
  const name = only[0] || 'bed'
  let r = await elFetch('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_192', { method: 'POST', headers: H, body: JSON.stringify({ composition_plan: plan.composition_plan }) })
  if (!r.ok) {
    console.log('plan failed', r.status, (await r.text()).slice(0, 400), '-> prompt')
    r = await elFetch('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_192', { method: 'POST', headers: H, body: JSON.stringify({ prompt: plan.prompt, music_length_ms: plan.length_ms, force_instrumental: true }) })
    if (!r.ok) { console.log(r.status, (await r.text()).slice(0, 500)); process.exit(1) }
  }
  fs.writeFileSync(out + '/' + name + '.mp3', Buffer.from(await r.arrayBuffer()))
  console.log('ok', out + '/' + name + '.mp3')
}

if (cmd === 'sfx') {
  const list = J('sfx.json') as { id: string; text: string; seconds: number; influence?: number }[]
  const out = RD + '/sfx'; fs.mkdirSync(out, { recursive: true })
  await Promise.all(list.map(async (s) => {
    if (only.length && !only.includes(s.id)) return
    const r = await elFetch('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_192', { method: 'POST', headers: H, body: JSON.stringify({ text: s.text, duration_seconds: s.seconds, prompt_influence: s.influence ?? 0.5 }) })
    if (!r.ok) { console.log(s.id, r.status, (await r.text()).slice(0, 300)); return }
    fs.writeFileSync(out + '/' + s.id + '.mp3', Buffer.from(await r.arrayBuffer()))
    console.log(s.id, 'ok')
  }))
}
