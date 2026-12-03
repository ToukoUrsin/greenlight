// bun gpu/wan/bench.ts [--url http://x.x.x.x:8000] [--set tests.json] [--quality 720p] [--tag run1] [--lora none] [--seed 11] [--fast true] [--steps N] [--priority low]
// Submits every {name, image, prompt} in the set to one wan-serve endpoint, waits, saves clip + contact sheet into
// RUNS/review/wan-serve/<tag>/ and appends timings to RUNS/review/wan-serve/<tag>/results.jsonl.
import { mkdirSync, appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((a: string[][], v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const RUNS = '/bulk3/runs/arctichack';
const url = args.url ?? 'http://x.x.x.x:8000';
const token = readFileSync(`${RUNS}/env/gpu_token`, 'utf8').trim();
const set: { name: string; image: string; prompt: string; aspect?: string; seconds?: number }[] =
  JSON.parse(readFileSync(args.set ?? new URL('./bench-set.json', import.meta.url).pathname, 'utf8'));
const tag = args.tag ?? new Date().toISOString().slice(11, 16).replace(':', '');
const dir = `${RUNS}/review/wan-serve/${tag}`;
mkdirSync(dir, { recursive: true });
const H = { Authorization: `Bearer ${token}` };
// the server may restart under us (wrapper reload keeps queued jobs): retry network errors for up to 5 min
async function fetchR(u: string, init?: RequestInit): Promise<Response> {
  for (let i = 0; ; i++) {
    try { return await fetch(u, init); } catch (e) { if (i >= 100) throw e; await Bun.sleep(3000); }
  }
}

async function submit(t: (typeof set)[number]) {
  const fd = new FormData();
  fd.append('image', new Blob([readFileSync(t.image)]), basename(t.image));
  fd.append('params', JSON.stringify({
    prompt: t.prompt, seconds: t.seconds ?? 4, aspect: t.aspect ?? '9:16', quality: args.quality ?? '720p',
    lora: args.lora ?? 'none', seed: Number(args.seed ?? 11), fast: args.fast === 'true', ...(args.steps ? { steps: Number(args.steps) } : {}), priority: args.priority ?? 'low',
  }));
  const r = await fetch(`${url}/v1/shots`, { method: 'POST', headers: H, body: fd });
  if (!r.ok) throw new Error(`${t.name}: ${r.status} ${await r.text()}`);
  return (await r.json()).id as string;
}

const ids = [];
for (const t of set) ids.push({ t, id: await submit(t) });
console.log(`queued ${ids.length} shots on ${url}, tag ${tag}`);
for (const { t, id } of ids) {
  let j: any;
  for (;;) {
    j = await (await fetchR(`${url}/v1/shots/${id}`, { headers: H })).json();
    if (j.status === 'done' || j.status === 'failed') break;
    await Bun.sleep(2000);
  }
  if (j.status === 'done') {
    writeFileSync(`${dir}/${t.name}.mp4`, new Uint8Array(await (await fetchR(`${url}${j.file}`, { headers: H })).arrayBuffer()));
    writeFileSync(`${dir}/${t.name}.sheet.jpg`, new Uint8Array(await (await fetchR(`${url}/v1/shots/${id}/sheet.jpg`, { headers: H })).arrayBuffer()));
  }
  const row = { name: t.name, id, status: j.status, gpu_seconds: j.seconds, quality: j.params?.quality, lora: j.params?.lora, fit: j.fit_used, w: j.width, h: j.height, error: j.error };
  appendFileSync(`${dir}/results.jsonl`, JSON.stringify(row) + '\n');
  console.log(JSON.stringify(row));
}
