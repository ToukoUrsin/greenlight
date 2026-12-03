#!/usr/bin/env bun
// Greenlight blender lane CLI.
//   bun blender/cli.ts presets
//   bun blender/cli.ts preset NAME [--product bottle] [--palette bg,fg,accent] [--aspect 9:16] [--seconds 4] > scene.json
//   bun blender/cli.ts blockout (--scene scene.json | --preset NAME [--product P] [--palette bg,fg,accent] | --script scene.py) --out DIR
//        [--aspect 9:16|16:9|1:1] [--seconds 4] [--fps 24] [--size WxH] [--depth disparity|linear] [--where 3d|here] [--jobs 6] [--keep-frames] [--blend]
//        [--lens 85] [--add '{"name":"sign","prim":"box","size":[0.3,0.02,0.2],"pos":[0.25,0.3,0],"color":"$fg"}']   (a custom block and the lens, on a preset or a scene.json)
//        [--image PHOTO]  the real product photo stands in for the proxy (cutout as a relief with the true silhouette); adds product_rgba.webm, product.mp4, matte.mp4
//        [--cached]       return at once when DIR already holds a render of exactly this scene and flags (meta.json render_key)
//   bun blender/cli.ts validate scene.json          (one line per problem, exit 1 when it would not render; nothing is rendered)
//   bun blender/cli.ts composite --scene BLOCKOUT_DIR|scene.json --image PHOTO [--out DIR] [--plate LTX.mp4] [--lay stand|flat]
//        label-true pass: the real product alone, with alpha, in the blockout's camera -> product_rgba.webm, product.mp4 + matte.mp4, product0.png, composite.json;
//        with --plate also comp.mp4 = the real product laid over that take
//   bun blender/cli.ts stale [ROOT] [--fix]         (blockout folders under ROOT, default RUNS/biz, whose scene.json changed after the render; --fix re-renders them)
//   bun blender/cli.ts gallery --out ROOT [--product bottle] [--palette bg,fg,accent] [--aspect 9:16] [--only a,b,c] [--parallel 3]
//   bun blender/cli.ts sheet ROOT            (contact sheet over the blockout folders in ROOT -> ROOT/sheet.jpg)
//   bun blender/cli.ts sting --text "Greenlight" [--logo logo.svg|png] --out X.mp4 [--material metal|gold|glass] [--palette bg,accent] [--font FILE.ttf|otf] [--still N]
//   bun blender/cli.ts hero --image PHOTO --out X.mp4 [--style studio-orbit|pedestal-reveal|macro-sweep] [--palette bg,accent] [--samples 16] [--still N] [--force] [--where farm|3d]
//        a photo with people, several subjects or no clear product ends with one line "hero rejected: reason" (exit 1) before any render; --force skips the check
//        hero and sting render Cycles on the farm GPU machine (arctic-cycles, through factory/farm.ts blender --gpu); --where 3d keeps them on arctic-3d
// Renders run on machine arctic-3d (Verda) by default: the box is not for renders. --where here runs Blender + ffmpeg on the current machine
// (for fleet workers and sandboxes; needs blender on PATH or $BLENDER, and ffmpeg).
import { mkdirSync, readFileSync, writeFileSync, appendFileSync, copyFileSync, existsSync, statSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname, join, basename } from 'node:path';

const HERE = dirname(new URL(import.meta.url).pathname);
const RUNS = process.env.GL_RUNS || '/bulk3/runs/arctichack';
const KEY = process.env.GL_SSH_KEY || join(process.env.HOME || '', '.ssh/verda_render_20260922');
type Opts = Record<string, string | boolean>;

function args(argv: string[]) {
  const o: Opts = {}; const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1]; if (v === undefined || v.startsWith('--')) o[k] = true; else { o[k] = v; i++; } }
    else rest.push(a);
  }
  return { o, rest };
}

async function run(cmd: string[], opts: { ok?: boolean } = {}) {
  const p = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0 && !opts.ok) throw new Error(cmd.slice(0, 3).join(' ') + ' failed (' + code + '): ' + stderr.slice(-1500) + stdout.slice(-500));
  return { stdout, stderr, code };
}

function machine(name = 'arctic-3d') {
  try {
    const m = (JSON.parse(readFileSync(join(RUNS, 'gpu/machines.json'), 'utf8')) as any[]).find((x) => x.name === name);
    if (m) return { ip: m.ip as string, usd_per_h: Number(m.usd_per_h) || 0, name };
  } catch {}
  return { ip: 'x.x.x.x', usd_per_h: 2.545, name };
}
const sshOpts = ['-i', KEY, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=10', '-o', 'ControlMaster=auto', '-o', 'ControlPath=/tmp/gl-3d-%r@%h', '-o', 'ControlPersist=600'];
const rsh = 'ssh ' + sshOpts.join(' ');
const ssh = (host: string, command: string, ok = false) => run(['ssh', ...sshOpts, host, command], { ok });
const rsync = (a: string[]) => run(['rsync', '-az', '-e', rsh, ...a]);
const q = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'";
const PRESETS_PY = join(HERE, 'blockout/presets.py');
const sha1 = (s: string | Buffer) => createHash('sha1').update(s).digest('hex');
// the one line a caller should see: "blockout failed: reason" / "hero rejected: reason" from the job, not a traceback
function clearError(e: any, what: string) {
  const s = String(e?.message || e);
  const m = s.match(/(blockout failed|hero rejected|sting failed|photo rejected): [^\n]*/g);
  return new Error(m ? m[m.length - 1] : what + ' failed: ' + s.replace(/\s+/g, ' ').slice(-400));
}

export async function validate(path: string) {
  const r = await run(['python3', '-I', join(HERE, 'blockout/validate.py'), resolve(path), '--json'], { ok: true });
  try { return JSON.parse(r.stdout.trim().split('\n').pop()!) as { ok: boolean; errors: string[]; warnings: string[]; info: string }; }
  catch { return { ok: false, errors: ['validator crashed: ' + (r.stderr || r.stdout).slice(-300)], warnings: [], info: 'none' }; }
}

async function presetJson(name: string, o: Opts) {
  const a = ['python3', '-I', PRESETS_PY, name, '--product', String(o.product || 'bottle'), '--aspect', String(o.aspect || '9:16'), '--seconds', String(o.seconds || 4), '--fps', String(o.fps || 24)];
  if (o.palette) a.push('--palette', String(o.palette));
  return (await run(a)).stdout;
}

// --lens N and --add '{"name":"sign","prim":"box","size":[0.3,0.02,0.2],"pos":[0.25,0.3,0]}' (or a JSON list) on top of a preset or a scene.json
function tweak(json: string, o: Opts) {
  if (!o.lens && typeof o.add !== 'string') return json;
  const s = JSON.parse(json);
  if (o.lens && s.camera) { s.camera.lens = Number(o.lens); for (const k of ['from', 'to']) if (s.camera[k]) delete s.camera[k].lens; }
  if (typeof o.add === 'string') { const a = JSON.parse(o.add); for (const x of Array.isArray(a) ? a : [a]) s.objects.push({ role: 'prop', color: '$bg>$fg@0.5', pos: [0, 0, 0], ...x }); }
  return JSON.stringify(s, null, 1);
}

// The director's first scene shape ({set{preset,color}, product{proxy,size_cm,at,color,note}, props[{shape,size_cm,at,color,stands_for}], camera{move,from,to,look_at,lens_mm}}).
// size_cm is [width, depth, height] in cm, at is the CENTRE in metres. With camera.from/to it is built as written (its own set, sizes, places and camera);
// without them it is built on the nearest preset and props are moved clear of the product.
const PRIM_NAMES = ['box', 'cylinder', 'cone', 'sphere', 'plane', 'wedge', 'bottle', 'can', 'jar', 'cup', 'plate', 'tube', 'bag', 'pbox'];
const num3 = (v: any, dflt = [0, 0, 0]) => (Array.isArray(v) ? v.map(Number).filter((x) => Number.isFinite(x)) : []).concat(dflt).slice(0, 3);
const isHex = (c: any) => /^#[0-9a-f]{6}$/i.test(String(c || ''));
function directorObject(p: any, name: string, role: string, fallbackColor: string) {
  const sz = num3(p.size_cm, [10, 10, 10]).map((x) => Math.max(0.01, (x || 10) / 100));
  const at = num3(p.at);
  const words = String(p.note || p.stands_for || '').toLowerCase();
  let prim = String(p.shape || p.proxy || 'box');
  if (prim === 'plane') prim = 'box';                                              // the director's planes stand upright too (windows, walls): a thin box does both
  if (!PRIM_NAMES.includes(prim)) prim = /sphere|ball|heap|mound|dome|bun|loaf|dough/.test(words) ? 'sphere' : /round|tray|plate|disc|circle|cup|bowl|mug/.test(words) ? 'cylinder' : 'box';
  const o: any = { name, prim, size: sz, pos: [at[0], at[1], Math.max(0, at[2] - sz[2] / 2)], color: isHex(p.color) ? p.color : fallbackColor, role };
  if (prim === 'sphere' && at[2] < sz[2] / 2 - 0.005) o.pos[2] = Math.max(-sz[2] / 2, at[2] - sz[2] / 2);   // a heap: a sphere sunk into the surface, as its centre says
  return o;
}
async function fromDirector(d: any, o: Opts) {
  const names = (JSON.parse((await run(['python3', '-I', PRESETS_PY, '--list'])).stdout) as any[]).map((p) => p.name as string);
  const byMove: Record<string, string> = { 'push-in': 'tabletop-push-in', orbit: 'pedestal-orbit', dolly: 'lineup-dolly', crane: 'hero-low-crane', 'macro-sweep': 'macro-sweep', macro: 'macro-sweep', 'top-down': 'topdown-unboxing' };
  const want = [d.set?.preset, d.preset, d.name].map(String).find((n) => names.includes(n));
  const preset = want || byMove[String(d.camera?.move || '')] || 'tabletop-push-in';
  const pal = d.palette && !Array.isArray(d.palette) ? [d.palette.bg, d.palette.fg, d.palette.accent] : d.palette || d.look?.palette
    || (isHex(d.set?.color) && isHex(d.product?.color) ? [d.set.color, '#26221f', d.product.color] : null);
  const palette = Array.isArray(pal) && pal.every(isHex) ? pal : null;
  const shape = { seconds: Number(o.seconds || d.seconds || 4), fps: Number(o.fps || d.fps || 24), aspect: String(o.aspect || d.aspect || '9:16') };
  const cam = d.camera || {};
  const exact = Array.isArray(cam.from) && Array.isArray(cam.to) && cam.from.length === 3 && cam.to.length === 3 && Array.isArray(d.product?.size_cm);
  if (exact) {
    const prod = directorObject(d.product, 'product', 'product', '$accent');
    prod.color2 = '$accent>$fg@0.35';
    const props = (d.props || []).map((p: any, i: number) => directorObject(p, 'prop_' + String(p.stands_for || p.shape || i).toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 28) + '_' + i, 'prop', '$bg>$fg@0.5'));
    const all = [prod, ...props];
    const reach = Math.max(4, ...all.map((x: any) => Math.max(Math.abs(x.pos[0]) + x.size[0], Math.abs(x.pos[1]) + x.size[1])), ...num3(cam.from).slice(0, 2).map(Math.abs)) * 2 + 4;
    const backY = Math.max(1.6, ...all.map((x: any) => x.pos[1] + x.size[1] / 2 + 0.6));
    const hasFloor = props.some((x: any) => x.size[2] <= 0.03 && x.size[0] >= 2 && x.size[1] >= 2);
    const hasWall = props.some((x: any) => x.size[1] <= 0.06 && x.size[0] >= 2 && x.size[2] >= 1.2);
    const set: any[] = [];
    if (!hasFloor) set.push({ name: 'floor', prim: 'plane', size: [reach, reach], pos: [0, 0, 0], color: '$bg*0.82', role: 'set' });
    if (!hasWall) set.push({ name: 'wall', prim: 'box', size: [reach, 0.1, Math.max(4, num3(cam.from)[2] * 2 + 2)], pos: [0, backY, 0], color: '$bg', role: 'set' });
    const s: any = { name: 'director-' + (d.set?.preset || 'scene'), product: prod.prim, ...shape, objects: [...set, ...props, prod],
      camera: { rig: 'dolly', from: { pos: num3(cam.from) }, to: { pos: num3(cam.to) }, look_at: Array.isArray(cam.look_at) ? num3(cam.look_at) : 'product', lens: Number(cam.lens_mm) || 50, ease: 'ease-in-out' },
      light: { dir: [-55, 45] }, translated_from: 'director scene shape, built as written (sizes, places and camera from the file)' };
    if (palette) s.palette = { bg: palette[0], fg: palette[1], accent: palette[2] };
    return JSON.stringify(s, null, 1);
  }
  const s = JSON.parse(await presetJson(preset, { ...o, product: String(PRIM_NAMES.includes(d.product?.proxy) ? d.product.proxy : o.product || 'box'), palette: palette ? palette.join(',') : o.palette || '',
    seconds: String(shape.seconds), fps: String(shape.fps), aspect: shape.aspect }));
  const prod = s.objects.find((x: any) => x.role === 'product');
  const moved: string[] = [];
  (d.props || []).forEach((p: any, i: number) => {
    const at = num3(p.at); const far = at.some((x) => Math.abs(x) > 3);            // somebody wrote centimetres
    const ob = directorObject({ ...p, at: far ? at.map((x) => x / 100) : at }, 'prop_' + String(p.stands_for || p.shape || i).toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 28) + '_' + i, 'prop', '$bg>$fg@0.5');
    if (prod && ob.size[2] > 0.03) {                                               // a prop that stands in the product (not a tray or saucer under it) is moved sideways until it is clear
      const gapX = (ob.size[0] + prod.size[0]) / 2 + 0.02 - Math.abs(ob.pos[0] - prod.pos[0]);
      const gapY = (ob.size[1] + prod.size[1]) / 2 + 0.02 - Math.abs(ob.pos[1] - prod.pos[1]);
      if (gapX > 0 && gapY > 0) { ob.pos[0] += (ob.pos[0] >= prod.pos[0] ? 1 : -1) * gapX; moved.push(ob.name); }
    }
    s.objects.push(ob);
  });
  if (cam.lens_mm) s.camera.lens = Number(cam.lens_mm);
  s.translated_from = 'director scene shape, preset ' + preset + (moved.length ? '; moved clear of the product: ' + moved.join(', ') : '');
  return JSON.stringify(s, null, 1);
}

function usage(kind: string, seconds: number, m: { name: string; usd_per_h: number }, extra: Record<string, unknown> = {}) {
  try {
    mkdirSync(join(RUNS, 'gpu'), { recursive: true });
    appendFileSync(join(RUNS, 'gpu/usage.jsonl'), JSON.stringify({ at: new Date().toISOString(), lane: 'blender', machine: m.name, kind, seconds: +seconds.toFixed(2), usd: +((seconds / 3600) * m.usd_per_h).toFixed(5), ...extra }) + '\n');
  } catch {}
}

let synced: Promise<unknown> | null = null;
function sync(host: string) {
  if (!synced) synced = Promise.all([rsync(['--delete', '--exclude=__pycache__', join(HERE, 'blockout') + '/', host + ':/workspace/gl/blockout/']),
    rsync(['--delete', '--exclude=__pycache__', join(HERE, 'kit') + '/', host + ':/workspace/gl/kit/'])]);
  return synced;
}

function jobFlags(o: Opts) {
  const f: string[] = [];
  for (const k of ['aspect', 'seconds', 'fps', 'size', 'depth', 'depth-engine', 'jobs', 'threads', 'passes', 'lay', 'yaw-clamp']) if (typeof o[k] === 'string') f.push('--' + k, String(o[k]));
  if (o.force) f.push('--guard', 'off');
  if (o['keep-frames']) f.push('--keep-frames');
  if (o.blend) f.push('--save-blend');
  return f;
}

export async function blockout(o: Opts) {
  if (!o.out) throw new Error('--out DIR is required');
  const out = resolve(String(o.out));
  mkdirSync(out, { recursive: true });
  const t0 = Date.now();
  let srcFlag: string, srcFile: string;
  if (o.script) { srcFlag = '--script'; srcFile = resolve(String(o.script)); }
  else {
    srcFlag = '--scene'; srcFile = join(out, 'scene.json');
    if (o.preset) writeFileSync(srcFile, tweak(await presetJson(String(o.preset), o), o));
    else if (o.scene) {
      const raw = readFileSync(resolve(String(o.scene)), 'utf8'); let d: any = null; try { d = JSON.parse(raw); } catch {}
      if (d && !Array.isArray(d.objects)) writeFileSync(srcFile, tweak(await fromDirector(d, o), o));          // not this lane's schema: translate
      else if (o.lens || o.add) writeFileSync(srcFile, tweak(raw, o));
      else if (resolve(String(o.scene)) !== srcFile) copyFileSync(resolve(String(o.scene)), srcFile);
    }
    else throw new Error('give --scene scene.json, --preset NAME or --script scene.py');
  }
  const flags = jobFlags(o);
  const image = typeof o.image === 'string' ? resolve(o.image) : typeof o.real === 'string' ? resolve(o.real) : '';
  const plate = typeof o.plate === 'string' ? resolve(o.plate) : '';
  for (const [n, f] of [['--image', image], ['--plate', plate]]) if (f && !existsSync(f)) throw new Error('blockout failed: ' + n + ' ' + f + ' does not exist');
  const only = typeof o.passes === 'string' && !String(o.passes).split(',').includes('beauty');      // composite: product pass only
  const metaFile = join(out, only ? 'composite.json' : 'meta.json');
  let scene_sha = '';
  if (!o.script) {
    const v = await validate(srcFile);
    if (!v.ok) throw new Error('blockout failed: scene.json invalid: ' + v.errors.slice(0, 4).join(' | ') + (v.errors.length > 4 ? ' | and ' + (v.errors.length - 4) + ' more' : ''));
  }
  scene_sha = sha1(readFileSync(srcFile));
  const render_key = sha1([scene_sha, ...flags.filter((x, i) => !['--jobs', '--threads'].includes(x) && !['--jobs', '--threads'].includes(flags[i - 1])),
    image ? sha1(readFileSync(image)) : '', plate ? statSync(plate).size + ':' + statSync(plate).mtimeMs : ''].join('|'));
  if (o.cached) {
    try {
      const m = JSON.parse(readFileSync(metaFile, 'utf8'));
      if (m.render_key === render_key && existsSync(join(out, only ? 'product_rgba.webm' : 'blockout.mp4')))
        return { out, cached: true, blockout: join(out, 'blockout.mp4'), depth: join(out, 'depth.mp4'), edges: join(out, 'edges.mp4'), frame0: join(out, 'frame0.png'), meta: metaFile,
          name: m.name, frames: m.frames, fps: m.fps, width: m.width, height: m.height, first_visible_f: m.first_visible_f, i2v_ok: m.i2v_ok, timings: { ...m.timings, wall_s: 0 } };
    } catch {}
  }
  let result: any;
  if (o.where === 'here') {
    try {
      const r = await run(['python3', join(HERE, 'blockout/job.py'), srcFlag, srcFile, '--out', out, ...flags, ...(image ? ['--real', image] : []), ...(plate ? ['--plate', plate] : [])]);
      result = JSON.parse(r.stdout.trim().split('\n').pop()!);
    } catch (e) { throw clearError(e, 'blockout'); }
  } else {
    const m = machine(); const host = 'root@' + m.ip;
    await sync(host);
    const id = 'bo-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
    const rdir = '/workspace/jobs/' + id;
    const rsrc = rdir + '/' + (o.script ? basename(srcFile) : 'scene.json');
    await ssh(host, 'mkdir -p ' + rdir);
    await rsync([srcFile, host + ':' + rsrc]);
    const extra: string[] = [];
    if (image) { const ri = rdir + '/photo' + (image.match(/\.[a-zA-Z0-9]+$/)?.[0] || '.jpg'); await rsync([image, host + ':' + ri]); extra.push('--real', ri); }
    if (plate) { const rp = rdir + '/plate' + (plate.match(/\.[a-zA-Z0-9]+$/)?.[0] || '.mp4'); await rsync([plate, host + ':' + rp]); extra.push('--plate', rp); }
    try {
      const r = await ssh(host, ['python3', '/workspace/gl/blockout/job.py', srcFlag, rsrc, '--out', rdir, ...flags, ...extra].map(q).join(' '));
      result = JSON.parse(r.stdout.trim().split('\n').pop()!);
    } catch (e) {
      await rsync(['--include=blender.log', '--exclude=*', host + ':' + rdir + '/', out + '/']).catch(() => {});
      if (!o['keep-remote']) await ssh(host, 'rm -rf ' + rdir, true);
      throw clearError(e, 'blockout');
    }
    await rsync(['--exclude=photo.*', '--exclude=plate.*', ...(only ? ['--exclude=scene.json'] : []), host + ':' + rdir + '/', out + '/']);
    if (!o['keep-remote']) await ssh(host, 'rm -rf ' + rdir, true);
    usage(only ? 'composite' : image ? 'blockout+real' : 'blockout', (Date.now() - t0) / 1000, m, { name: result.name, frames: result.frames, out, ...(o.slug ? { slug: String(o.slug) } : {}), ...(o.shot ? { shot: String(o.shot) } : {}) });
  }
  const wall = (Date.now() - t0) / 1000;
  try {
    const meta = JSON.parse(readFileSync(metaFile, 'utf8'));
    meta.timings.wall_s = +wall.toFixed(2); meta.out = out; meta.scene_sha = scene_sha; meta.render_key = render_key;
    if (image) meta.real_image = image;
    if (plate) meta.plate = plate;
    writeFileSync(metaFile, JSON.stringify(meta, null, 1));
  } catch {}
  const real = image ? { product_rgba: join(out, 'product_rgba.webm'), product: join(out, 'product.mp4'), matte: join(out, 'matte.mp4'), product0: join(out, 'product0.png'),
    cutout: join(out, 'prep/cutout.png'), ...(plate ? { comp: join(out, 'comp.mp4') } : {}) } : {};
  if (only) return { out, ...real, meta: metaFile, frames: result.frames, fps: result.fps, width: result.width, height: result.height, warnings: result.warnings || [], timings: { ...result.timings, wall_s: +wall.toFixed(2) } };
  return { out, blockout: join(out, 'blockout.mp4'), depth: join(out, 'depth.mp4'), edges: join(out, 'edges.mp4'), frame0: join(out, 'frame0.png'), meta: metaFile, ...real,
    name: result.name, frames: result.frames, fps: result.fps, width: result.width, height: result.height, first_visible_f: result.first_visible_f, i2v_ok: result.i2v_ok,
    warnings: result.warnings || [], scene_sha, timings: { ...result.timings, wall_s: +wall.toFixed(2) } };
}

// composite: the label-true pass. The real product (cutout of PHOTO) alone with alpha in the camera of a blockout, for laying over the LTX take of that blockout.
export async function composite(o: Opts) {
  if (!o.scene || !o.image) throw new Error('composite needs --scene BLOCKOUT_DIR|scene.json --image PHOTO [--out DIR] [--plate TAKE.mp4]');
  let scene = resolve(String(o.scene)); let dir = dirname(scene);
  if (existsSync(scene) && statSync(scene).isDirectory()) { dir = scene; scene = join(dir, 'scene.json'); }
  if (!existsSync(scene)) throw new Error('blockout failed: no scene.json at ' + scene);
  const out = resolve(String(o.out || dir));
  const f: Opts = { ...o, scene, out, passes: 'product' };
  try {                                                  // same frames, fps and size as the blockout that was rendered from this scene
    const m = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
    if (!o.seconds) f.seconds = String(m.seconds); if (!o.fps) f.fps = String(m.fps); if (!o.size && !o.aspect) f.size = m.width + 'x' + m.height;
  } catch {}
  if (typeof o.plate === 'string' && !o.size) {          // render at the take's own size when it has the same shape
    const pr = await run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', resolve(o.plate)], { ok: true });
    const [pw, ph] = pr.stdout.trim().split(',').map(Number);
    const [bw, bh] = String(f.size || '').split('x').map(Number);
    if (pw && ph && (!bw || Math.abs(pw / ph - bw / bh) < 0.02) && pw * ph <= 1920 * 1080 * 1.01) f.size = pw + 'x' + ph;
  }
  if (resolve(scene) !== join(out, 'scene.json') && out !== dir) { mkdirSync(out, { recursive: true }); }
  return blockout(f);
}

// stale: blockout folders whose scene.json no longer matches the render next to it
export async function stale(root: string, o: Opts) {
  const found: any[] = [];
  const walk = (d: string, depth: number) => {
    let names: string[] = []; try { names = readdirSync(d); } catch { return; }
    if (names.includes('scene.json') && (names.includes('blockout.mp4') || names.includes('meta.json'))) {
      try {
        const sha = sha1(readFileSync(join(d, 'scene.json'))); let m: any = {}; try { m = JSON.parse(readFileSync(join(d, 'meta.json'), 'utf8')); } catch {}
        const hasMp4 = names.includes('blockout.mp4');
        const why = !hasMp4 ? 'no blockout.mp4' : m.scene_sha ? (m.scene_sha !== sha ? 'scene.json changed since the render (sha differs)' : '')
          : statSync(join(d, 'scene.json')).mtimeMs > statSync(join(d, 'blockout.mp4')).mtimeMs + 1000 ? 'scene.json is newer than blockout.mp4 (render has no scene_sha)' : '';
        if (why) found.push({ dir: d, why, seconds: m.seconds, fps: m.fps, size: m.width ? m.width + 'x' + m.height : undefined });
      } catch {}
      return;
    }
    if (depth < 4) for (const n of names) if (!n.startsWith('.') && !['assets', 'shots', 'studio', 'node_modules', 'frames'].includes(n)) { const p = join(d, n); try { if (statSync(p).isDirectory()) walk(p, depth + 1); } catch {} }
  };
  walk(resolve(root), 0);
  if (o.fix) for (const s of found) {
    try { const r = await blockout({ scene: join(s.dir, 'scene.json'), out: s.dir, ...(s.seconds ? { seconds: String(s.seconds) } : {}), ...(s.fps ? { fps: String(s.fps) } : {}), ...(s.size ? { size: s.size } : {}) }); s.fixed = true; s.wall_s = r.timings.wall_s; }
    catch (e: any) { s.fixed = false; s.error = String(e?.message || e).slice(0, 300); }
  }
  return found;
}

function syncKit(host: string) { return sync(host); }

// ---- Cycles on the farm's GPU machine (arctic-cycles, through factory/farm.ts blender --gpu): arctic-3d's GPU is shared with other lanes' models,
// and a Cycles shot there took 3 to 17 minutes. The farm call ships the kit and the job folder, queues for a GPU slot and brings the frames back.
const FARM_TS = join(HERE, '../factory/farm.ts');
function cyclesWhere(o: Opts) {
  const w = String(o.where || process.env.GL_BLENDER_CYCLES || 'farm');
  return w === 'farm' && existsSync(FARM_TS) ? 'farm' : '3d';
}
async function farmBlender(script: string, args: string[]) {
  // farm.ts sends a job to the CPU farm when its GPU route fails (a Cycles frame there is 15 times slower): stop at that line and try the GPU again
  for (let attempt = 0; attempt < 3; attempt++) {
    const p = Bun.spawn(['bun', FARM_TS, 'blender', '--gpu', '--in', join(HERE, 'blockout') + '/', '--', '-b', '--factory-startup', '-noaudio', '--python-exit-code', '1', '-P', script, '--', ...args], { stdout: 'pipe', stderr: 'pipe' });
    let err = '', fell = false; const dec = new TextDecoder();
    const watch = (async () => { for await (const ch of p.stderr as any) { err += dec.decode(ch); if (!fell && err.includes('GPU route unavailable')) { fell = true; p.kill(); } } })().catch(() => {});
    const [stdout, code] = await Promise.all([new Response(p.stdout).text(), p.exited]); await watch;
    if (fell) { await Bun.sleep(2000 + attempt * 3000); continue; }
    const all = stdout + err; let farm: any = {};
    try { farm = JSON.parse((all.match(/^FARM (\{.*\})$/m) || [])[1] || '{}'); } catch {}
    return { ok: code === 0, log: all, machine: String(farm.machine || ''), queue_s: Number(farm.queue_seconds) || 0 };
  }
  return { ok: false, log: 'FARM_GPU_DOWN: the farm GPU machine did not take the job in 3 tries', machine: '', queue_s: 0 };
}
// frame ranges side by side on the farm GPU, each into its own folder, then gathered into keep/frames; missing frames are rendered once more
async function farmFrames(script: string, base: string[], keep: string, n: number, procs: number, done: string, what: string) {
  const fdir = join(keep, 'frames'); rmSync(fdir, { recursive: true, force: true }); mkdirSync(fdir, { recursive: true });
  const have = () => { let c = 0; for (let f = 1; f <= n; f++) if (existsSync(join(fdir, String(f).padStart(4, '0') + '.png'))) c++; return c; };
  let machineName = '', queue = 0, lastLog = '';
  const work = keep.replace(/\/$/, '') + '.work'; rmSync(work, { recursive: true, force: true });
  const per = Math.ceil(n / Math.max(1, procs)); const ranges: [number, number, string][] = [];
  for (let s = 1, i = 0; s <= n; s += per, i++) ranges.push([s, Math.min(n, s + per - 1), String(i)]);
  for (const [, , tag] of [...ranges, [0, 0, 'x'] as [number, number, string]]) mkdirSync(join(work, 'r' + tag), { recursive: true });
  const part = async (a: number, b: number, tag: string) => {
    const rd = join(work, 'r' + tag);
    const r = await farmBlender(script, [...base, '--out', rd, '--frames', a + '-' + b]);
    if (r.log.includes('FARM_GPU_DOWN')) lastLog = r.log;
    machineName = r.machine || machineName; queue = Math.max(queue, r.queue_s); if (!r.ok || !r.log.includes(done)) lastLog = r.log;
    try { for (const f of readdirSync(join(rd, 'frames'))) renameSync(join(rd, 'frames', f), join(fdir, f)); } catch {}
    for (const j of ['hero_blender.json', 'sting_blender.json']) if (existsSync(join(rd, j))) copyFileSync(join(rd, j), join(keep, j));
  };
  await Promise.all(ranges.map(([a, b, tag]) => part(a, b, tag)));
  if (have() < n) { const miss: number[] = []; for (let f = 1; f <= n; f++) if (!existsSync(join(fdir, String(f).padStart(4, '0') + '.png'))) miss.push(f); await part(miss[0], miss[miss.length - 1], 'x'); }
  rmSync(work, { recursive: true, force: true });
  if (have() < n) {
    writeFileSync(join(keep, 'blender.log'), lastLog.slice(-20000));
    if (lastLog.includes('FARM_GPU_DOWN')) throw new Error('FARM_GPU_DOWN');
    const line = lastLog.split('\n').reverse().find((l) => /error|Error|memory/.test(l) && !/HIPEW|oneAPI/.test(l)) || 'Blender stopped without a result';
    throw new Error(what + ': ' + line.trim().slice(0, 300));
  }
  return { machine: machineName || 'arctic-cycles', queue_s: queue };
}
async function farmEncode(keep: string, fps: string, outName: string) {
  const r = await run(['bun', FARM_TS, 'ffmpeg', '--', '-y', '-loglevel', 'error', '-framerate', fps, '-start_number', '1', '-i', join(keep, 'frames', '%04d.png'), '-c:v', 'libx264', '-preset', 'medium', '-crf', '14',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', fps, join(keep, outName)], { ok: true });
  if (r.code !== 0 || !existsSync(join(keep, outName))) throw new Error('encode failed: ' + (r.stderr + r.stdout).replace(/\s+/g, ' ').slice(-300));
}
const pad4 = (f: number) => String(f).padStart(4, '0') + '.png';

// hero: the real product photo as a relief in a studio, Cycles on the A100. --out X.mp4 (a folder X.hero/ next to it keeps poster.png, cutout.png, meta.json)
export async function hero(o: Opts) {
  if (!o.image || !o.out) throw new Error('hero needs --image PHOTO --out X.mp4');
  const outFile = resolve(String(o.out)); const keep = outFile.replace(/\.mp4$/, '') + '.hero';
  mkdirSync(keep, { recursive: true });
  const t0 = Date.now(); const m = machine(); const host = 'root@' + m.ip;
  await syncKit(host);
  const rdir = '/workspace/jobs/hero-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  const img = resolve(String(o.image)); const rimg = rdir + '/photo' + (img.match(/\.[a-zA-Z0-9]+$/)?.[0] || '.jpg');
  await ssh(host, 'mkdir -p ' + rdir);
  await rsync([img, host + ':' + rimg]);
  if (cyclesWhere(o) === 'farm') {
    try {
      // 1. cutout + depth + guard on arctic-3d (warm model server, 1 to 2 s); 2. Cycles on the farm GPU; 3. encode on the farm
      const guard = o.force ? 'off' : 'product';
      const pr = await ssh(host, ['python3', '/workspace/gl/kit/prep.py', '--image', rimg, '--out', rdir + '/o', '--guard', guard].map(q).join(' '), true);
      if (pr.code !== 0) {
        const line = (pr.stdout + pr.stderr).split('\n').reverse().find((l) => l.startsWith('PREP_ERROR:'));
        throw new Error('hero rejected: ' + (line ? line.slice(11).trim() : (pr.stdout + pr.stderr).replace(/\s+/g, ' ').slice(-300)));
      }
      await rsync([host + ':' + rdir + '/o/', keep + '/']);
      const pin = keep + '.prep'; rmSync(pin, { recursive: true, force: true }); mkdirSync(pin, { recursive: true });
      for (const x of ['cutout.png', 'depth.png', 'prep.json']) if (existsSync(join(keep, x))) copyFileSync(join(keep, x), join(pin, x));
      const t1 = Date.now();
      const seconds = String(o.seconds || 3), fps = String(o.fps || 30); const n = Math.round(Number(seconds) * Number(fps));
      const base = ['--prep', pin, '--style', String(o.style || 'studio-orbit'), '--seconds', seconds, '--fps', fps, '--size', String(o.size || '1080x1920'), '--samples', String(o.samples || 16)];
      for (const k of ['palette', 'depth-scale', 'light']) if (typeof o[k] === 'string') base.push('--' + k, String(o[k]));
      const script = join(HERE, 'kit/hero.py');
      let fm = { machine: 'arctic-cycles', queue_s: 0 };
      if (o.still) {
        const r = await farmBlender(script, [...base, '--out', keep, '--still', String(o.still)]);
        if (r.log.includes('FARM_GPU_DOWN')) throw new Error('FARM_GPU_DOWN'); if (!r.ok || !r.log.includes('HERO_DONE')) { writeFileSync(join(keep, 'blender.log'), r.log.slice(-20000)); throw new Error('hero rejected: render failed: ' + (r.log.split('\n').reverse().find((l) => /Error|error/.test(l) && !/HIPEW|oneAPI/.test(l)) || 'Blender stopped without a result').trim().slice(0, 300)); }
        fm.machine = r.machine || fm.machine;
      } else fm = await farmFrames(script, base, keep, n, Number(o.procs || 4), 'HERO_DONE', 'hero rejected: render failed');
      const t2 = Date.now();
      const meta = JSON.parse(readFileSync(join(keep, 'hero_blender.json'), 'utf8')); meta.prep = JSON.parse(readFileSync(join(keep, 'prep.json'), 'utf8'));
      if (!o.still) {
        await farmEncode(keep, fps, 'hero.mp4');
        copyFileSync(join(keep, 'frames', pad4(Math.floor((n * 2) / 3))), join(keep, 'poster.png')); copyFileSync(join(keep, 'frames', pad4(1)), join(keep, 'first.png')); copyFileSync(join(keep, 'frames', pad4(n)), join(keep, 'last.png'));
        if (!o['keep-frames']) rmSync(join(keep, 'frames'), { recursive: true, force: true });
        copyFileSync(join(keep, 'hero.mp4'), outFile);
      }
      try { rmSync(join(keep, 'depth.png'), { force: true }); rmSync(pin, { recursive: true, force: true }); } catch {}
      if (!o['keep-remote']) await ssh(host, 'rm -rf ' + rdir, true);
      const wall = (Date.now() - t0) / 1000; const mc = machine(fm.machine);
      meta.timings = { prep_s: +((t1 - t0) / 1000).toFixed(2), render_s: +((t2 - t1) / 1000).toFixed(2), encode_s: +((Date.now() - t2) / 1000).toFixed(2), total_s: +wall.toFixed(2), queued_s: fm.queue_s }; meta.render_machine = fm.machine;
      writeFileSync(join(keep, 'meta.json'), JSON.stringify(meta, null, 1));
      usage('hero', wall, mc, { style: meta.style, out: outFile, prep_on: m.name });
      return { out: o.still ? join(keep, 'still_' + String(o.still).padStart(4, '0') + '.png') : outFile, style: meta.style, mode: meta.mode, device: meta.device, machine: fm.machine, timings: meta.timings, folder: keep, poster: join(keep, 'poster.png'), wall_s: +wall.toFixed(1), usd: +((wall / 3600) * mc.usd_per_h).toFixed(4) };
    } catch (e) { if (!String((e as any)?.message || e).includes('FARM_GPU_DOWN')) { if (!o['keep-remote']) await ssh(host, 'rm -rf ' + rdir, true); throw clearError(e, 'hero'); } }   // farm GPU down: render on arctic-3d, below
  }
  const f = ['python3', '/workspace/gl/kit/hero_job.py', '--image', rimg, '--out', rdir + '/o', '--style', String(o.style || 'studio-orbit')];
  for (const k of ['palette', 'seconds', 'fps', 'size', 'samples', 'still', 'depth-scale', 'light', 'procs']) if (typeof o[k] === 'string') f.push('--' + k, String(o[k]));
  if (o.force) f.push('--guard', 'off');
  let result: any;
  try { const r = await ssh(host, f.map(q).join(' ')); result = JSON.parse(r.stdout.trim().split('\n').pop()!); }
  catch (e) { if (!o['keep-remote']) await ssh(host, 'rm -rf ' + rdir, true); throw clearError(e, 'hero'); }
  await rsync(['--exclude=frames', '--exclude=depth.png', host + ':' + rdir + '/o/', keep + '/']);
  if (!o['keep-remote']) await ssh(host, 'rm -rf ' + rdir, true);
  if (!o.still) copyFileSync(join(keep, 'hero.mp4'), outFile);
  const wall = (Date.now() - t0) / 1000;
  usage('hero', wall, m, { style: result.style, out: outFile });
  return { ...result, out: o.still ? join(keep, 'still_' + String(o.still).padStart(4, '0') + '.png') : outFile, folder: keep, poster: join(keep, 'poster.png'), wall_s: +wall.toFixed(1), usd: +((wall / 3600) * m.usd_per_h).toFixed(4) };
}

// sting: extruded wordmark and / or logo in metal, gold or glass. --out X.mp4 (X.sting/ keeps first.png, mid.png, poster.png, meta.json)
export async function sting(o: Opts) {
  if ((!o.text && !o.logo) || !o.out) throw new Error('sting needs --text "..." and / or --logo FILE, and --out X.mp4');
  const outFile = resolve(String(o.out)); const keep = outFile.replace(/\.mp4$/, '') + '.sting';
  mkdirSync(keep, { recursive: true });
  const t0 = Date.now();
  if (cyclesWhere(o) === 'farm') {
    try {
      const seconds = String(o.seconds || 2), fps = String(o.fps || 30); const n = Math.round(Number(seconds) * Number(fps));
      const base = ['--text', String(o.text || ''), '--material', String(o.material || 'metal'), '--seconds', seconds, '--fps', fps, '--size', String(o.size || '1080x1920'), '--samples', String(o.samples || 48)];
      for (const k of ['logo', 'font']) if (typeof o[k] === 'string') { const p = resolve(String(o[k])); if (!existsSync(p)) throw new Error('sting failed: --' + k + ' ' + p + ' does not exist'); base.push('--' + k, p); }
      for (const k of ['palette', 'sweep', 'view', 'exposure']) if (typeof o[k] === 'string') base.push('--' + k, String(o[k]));
      const script = join(HERE, 'kit/sting.py');
      let fm = { machine: 'arctic-cycles', queue_s: 0 };
      if (o.still) {
        const r = await farmBlender(script, [...base, '--out', keep, '--still', String(o.still)]);
        if (r.log.includes('FARM_GPU_DOWN')) throw new Error('FARM_GPU_DOWN'); if (!r.ok || !r.log.includes('STING_DONE')) { writeFileSync(join(keep, 'blender.log'), r.log.slice(-20000)); throw new Error('sting failed: ' + (r.log.split('\n').reverse().find((l) => /Error|error/.test(l) && !/HIPEW|oneAPI/.test(l)) || 'Blender stopped without a result').trim().slice(0, 300)); }
        fm.machine = r.machine || fm.machine;
      } else fm = await farmFrames(script, base, keep, n, Number(o.procs || 4), 'STING_DONE', 'sting failed');
      const t1 = Date.now();
      const meta = JSON.parse(readFileSync(join(keep, 'sting_blender.json'), 'utf8'));
      if (!o.still) {
        await farmEncode(keep, fps, 'sting.mp4');
        copyFileSync(join(keep, 'frames', pad4(1)), join(keep, 'first.png')); copyFileSync(join(keep, 'frames', pad4(Math.floor(n / 2))), join(keep, 'mid.png')); copyFileSync(join(keep, 'frames', pad4(n)), join(keep, 'poster.png'));
        rmSync(join(keep, 'frames'), { recursive: true, force: true });
        copyFileSync(join(keep, 'sting.mp4'), outFile);
      }
      const wall = (Date.now() - t0) / 1000; const mc = machine(fm.machine);
      meta.timings = { render_s: +((t1 - t0) / 1000).toFixed(2), encode_s: +((Date.now() - t1) / 1000).toFixed(2), total_s: +wall.toFixed(2), queued_s: fm.queue_s }; meta.render_machine = fm.machine;
      writeFileSync(join(keep, 'meta.json'), JSON.stringify(meta, null, 1));
      usage('sting', wall, mc, { out: outFile });
      return { out: o.still ? join(keep, 'still_' + String(o.still).padStart(4, '0') + '.png') : outFile, material: meta.material, device: meta.device, machine: fm.machine, timings: meta.timings, folder: keep, poster: join(keep, 'poster.png'), wall_s: +wall.toFixed(1), usd: +((wall / 3600) * mc.usd_per_h).toFixed(4) };
    } catch (e) { if (!String((e as any)?.message || e).includes('FARM_GPU_DOWN')) throw clearError(e, 'sting'); }   // farm GPU down: render on arctic-3d, below
  }
  const m = machine(); const host = 'root@' + m.ip;
  await syncKit(host);
  const rdir = '/workspace/jobs/sting-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  await ssh(host, 'mkdir -p ' + rdir);
  const f = ['python3', '/workspace/gl/kit/sting_job.py', '--text', String(o.text || ''), '--out', rdir + '/o'];
  if (typeof o.logo === 'string') { const lg = resolve(o.logo); const rl = rdir + '/logo' + (lg.match(/\.[a-zA-Z0-9]+$/)?.[0] || '.png'); await rsync([lg, host + ':' + rl]); f.push('--logo', rl); }
  if (typeof o.font === 'string') { const ft = resolve(o.font); const rf = rdir + '/font' + (ft.match(/\.[a-zA-Z0-9]+$/)?.[0] || '.ttf'); await rsync([ft, host + ':' + rf]); f.push('--font', rf); }
  for (const k of ['material', 'palette', 'seconds', 'fps', 'size', 'samples', 'still', 'procs', 'sweep', 'view', 'exposure']) if (typeof o[k] === 'string') f.push('--' + k, String(o[k]));
  const r = await ssh(host, f.map(q).join(' '));
  const result = JSON.parse(r.stdout.trim().split('\n').pop()!);
  await rsync(['--exclude=frames', host + ':' + rdir + '/o/', keep + '/']);
  if (!o['keep-remote']) await ssh(host, 'rm -rf ' + rdir, true);
  if (!o.still) copyFileSync(join(keep, 'sting.mp4'), outFile);
  const wall = (Date.now() - t0) / 1000;
  usage('sting', wall, m, { out: outFile });
  return { ...result, out: o.still ? join(keep, 'still_' + String(o.still).padStart(4, '0') + '.png') : outFile, folder: keep, poster: join(keep, 'poster.png'), wall_s: +wall.toFixed(1), usd: +((wall / 3600) * m.usd_per_h).toFixed(4) };
}

async function sheet(root: string, o: Opts) {      // drawn with ffmpeg on arctic-3d
  const m = machine(); const host = 'root@' + m.ip; const rroot = '/workspace/jobs/sheet-' + Date.now().toString(36);
  await sync(host);
  const inc = ['*/', 'frame0.png', 'frame_mid.png', 'frame_last.png', 'edges0.png', 'depth0.png', 'meta.json', 'order.json'].map((x) => '--include=' + x);
  await rsync([...inc, '--exclude=*', root + '/', host + ':' + rroot + '/']);
  const sh = await ssh(host, 'python3 /workspace/gl/blockout/sheet.py ' + rroot + ' --out ' + rroot + '/sheet.jpg --cols ' + (o.cols || 3), true);
  if (sh.code === 0) await rsync([host + ':' + rroot + '/sheet.jpg', join(root, 'sheet.jpg')]);
  await ssh(host, 'rm -rf ' + rroot, true);
  return sh.code === 0 ? join(root, 'sheet.jpg') : 'sheet failed: ' + (sh.stderr + sh.stdout).slice(-600);
}

async function gallery(o: Opts) {
  if (!o.out) throw new Error('--out ROOT is required');
  const root = resolve(String(o.out)); mkdirSync(root, { recursive: true });
  let names = (JSON.parse((await run(['python3', '-I', PRESETS_PY, '--list'])).stdout) as any[]).map((p) => p.name as string);
  if (typeof o.only === 'string') names = names.filter((n) => String(o.only).split(',').includes(n));
  const t0 = Date.now(); const results: any[] = []; const queue = [...names];
  const par = Number(o.parallel || 3);
  await Promise.all(Array.from({ length: par }, async () => {
    for (;;) { const n = queue.shift(); if (!n) return;
      try { results.push(await blockout({ ...o, preset: n, out: join(root, n), jobs: String(o.jobs || 6), threads: String(o.threads || 2) })); } catch (e) { results.push({ name: n, error: String(e).slice(0, 600) }); } }
  }));
  writeFileSync(join(root, 'order.json'), JSON.stringify(names));
  const sheetFile = await sheet(root, o);
  return { root, sheet: sheetFile, wall_s: +((Date.now() - t0) / 1000).toFixed(1), shots: results.map((r) => ({ name: r.name, total_s: r.timings?.total_s, wall_s: r.timings?.wall_s, error: r.error })) };
}

if (import.meta.main) {
  const { o, rest } = args(process.argv.slice(2));
  const cmd = rest[0];
  try {
    if (cmd === 'presets') console.log((await run(['python3', '-I', PRESETS_PY, '--list'])).stdout);
    else if (cmd === 'preset') process.stdout.write(tweak(await presetJson(rest[1], o), o));
    else if (cmd === 'blockout') console.log(JSON.stringify(await blockout(o), null, 1));
    else if (cmd === 'composite') console.log(JSON.stringify(await composite(o), null, 1));
    else if (cmd === 'validate') {
      const f = rest[1] || (typeof o.scene === 'string' ? o.scene : '');
      if (!f) { console.error('usage: bun blender/cli.ts validate scene.json'); process.exit(2); }
      const v = await validate(f);
      for (const e of v.errors) console.log('error: ' + e);
      for (const w of v.warnings) console.log('warning: ' + w);
      console.log((v.ok ? 'ok: ' : 'invalid: ' + v.errors.length + ' error' + (v.errors.length === 1 ? '' : 's') + '; ') + v.info);
      process.exit(v.ok ? 0 : 1);
    }
    else if (cmd === 'stale') { const s = await stale(rest[1] || join(RUNS, 'biz'), o); console.log(JSON.stringify(s, null, 1)); }
    else if (cmd === 'hero') console.log(JSON.stringify(await hero(o), null, 1));
    else if (cmd === 'sting') console.log(JSON.stringify(await sting(o), null, 1));
    else if (cmd === 'gallery') console.log(JSON.stringify(await gallery(o), null, 1));
    else if (cmd === 'sheet') console.log(await sheet(resolve(String(o.dir || rest[1])), o));
    else { console.log(readFileSync(new URL(import.meta.url).pathname, 'utf8').split('\n').slice(1, 21).join('\n')); process.exit(cmd ? 1 : 0); }
  } catch (e: any) { console.error(String(e?.message || e).trim().split('\n').pop()); process.exit(1); }
}
