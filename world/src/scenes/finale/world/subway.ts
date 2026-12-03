// The subway ride from Times Square to the station in orbit: 3.6 s, one fragment shader, no assets.
// A New York tunnel seen from the front of the train, in metres: rails, ties, a row of steel columns, cable runs, lamps, signals,
// one station flashing by (tiles, platform, tubes), tungsten lamps giving way to white ones, one small green signal, the tunnel
// coming apart into stars, and a bloom from the vanishing point that ends as flat white #FFFFFF. The geometry is analytic (planes and periodic boxes); motion blur is
// TAPS camera positions inside the shutter per pixel, so the blur is real and grows with the speed. Deterministic in t.
// Beats of the music (120 BPM) at t = 0.1, 0.6, 1.1, 1.6, 2.1, 2.6, 3.1, 3.6: headlight on, signal passes, into the station,
// out of the station, lamps white, tunnel opens, light at the end, flat white.
export const SUBWAY_S = 3.6

/** the colour of the last frame, the next layer starts from it */
export const SUBWAY_END = '#FFFFFF'

const VERT = `#version 300 es
in vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }
`

const FRAG = String.raw`#version 300 es
precision highp float;
precision highp int;
uniform vec2 uRes;
uniform float uT;
uniform sampler2D uNoise;
out vec4 outColor;
float gArc;   // third-rail arc: a white flash from track level, on two of the beats
float gIn;    // the first tenth of a second: the eye finds the lamps before the headlight comes on

#define TAPS 12
const float TEND = 3.6;
const float V0 = 14.0, ACC = 1.087;
const float WL = -6.6, WR = 2.3, HC = 4.4;      // left wall, right wall, ceiling (metres; rail bed at y = 0, camera on x = 0)
const float CXL = -2.2, CP = 1.524;             // steel column row between the tracks, 5 ft apart
const float ZS0 = 30.0, ZS1 = 62.0;             // the station: entered on the beat at 1.1 s, left on the beat at 1.6 s
const float PX = 1.62, PY = 1.15, SX = 6.4;     // platform edge, platform height, tiled wall
const float PCX = 3.5, PCP = 4.572;             // platform columns
const float BX = 1.82, BY = 0.95;               // the bench wall (emergency walkway) on the right of the tunnel
const float LP = 9.144;                         // tunnel lamp spacing
const float SP = 36.576, SOFF = 13.0;           // signals
const float ZD0 = 225.0, ZD1 = 560.0;           // where the tunnel comes apart
const vec3 GREEN = vec3(0.045, 0.80, 0.24);     // #2BE47A, linear, a touch deeper so it survives the tone curve
const vec3 FLOOD = vec3(1.0);                   // #FFFFFF

float camZ(float t){ t = max(t, 0.0); return V0/ACC*(exp(ACC*t) - 1.0); }
float camV(float t){ return V0*exp(ACC*max(t, 0.0)); }
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float h11(float x){ return fract(sin(x*127.1 + 3.7)*43758.5453); }
float sat(float x){ return clamp(x, 0.0, 1.0); }

float stripe(float x, float per, float duty, float fwx){
  float f = fract(x/per); float w = clamp(fwx/per, 1e-4, 1.0);
  float v = smoothstep(0.0, w, f) - smoothstep(duty, duty + w, f);
  return mix(sat(v), duty, smoothstep(0.25, 0.9, w));
}

bool gone(vec2 cell, float z, float bias){
  if (z < ZD0) return false;
  float op = smoothstep(ZD0, ZD1, z);
  return h21(cell)*(1.0 - bias) + bias < op*1.15;
}
bool inSt(float z){ return z > ZS0 && z < ZS1; }

// a row of box columns: x centre cx, half width hw, period P, depth D along the track
void colRow(vec3 ro, vec3 rd, float cx, float hw, float P, float D, float za, float zb, int myId, inout float best, inout int id, inout vec3 n){
  float sg = sign(cx - ro.x);
  if (rd.x*sg <= 1e-5) return;
  float s1 = (cx - sg*hw - ro.x)/rd.x;
  if (s1 >= best) return;
  float s2 = (cx + sg*hw - ro.x)/rd.x;
  float z1 = ro.z + rd.z*s1, z2 = ro.z + rd.z*s2;
  float k = floor(z1/P);
  float s; vec3 nn; float zc;
  if (z1 - k*P < D) { s = s1; nn = vec3(-sg, 0.0, 0.0); zc = k*P; }
  else { float zf = (k + 1.0)*P; if (zf > z2) return; s = (zf - ro.z)/rd.z; nn = vec3(0.0, 0.0, -1.0); zc = zf; }
  if (zc < za || zc > zb || s >= best) return;
  if (gone(vec2(zc, cx), zc, 0.45)) return;
  best = s; id = myId; n = nn;
}

float trace(vec3 ro, vec3 rd, out int id, out vec3 n){
  float best = 1e5; id = 0; n = vec3(0.0);
  float s; vec3 p;
  if (rd.y < 0.0) {
    s = -ro.y/rd.y; p = ro + rd*s;
    if (p.x > WL) {
      float tx = p.x < -2.2 ? p.x + 4.4 : p.x;
      bool rail = abs(abs(tx) - 0.72) < 0.07;
      if (rail || !gone(vec2(floor(p.z/CP), floor(p.x/1.3) + 7.0), p.z, 0.0)) { best = s; id = 1; n = vec3(0.0, 1.0, 0.0); }
    }
    s = (PY - ro.y)/rd.y;
    if (s > 0.0 && s < best) { p = ro + rd*s; if (p.x > PX && p.x < SX && inSt(p.z)) { best = s; id = 6; n = vec3(0.0, 1.0, 0.0); } }
    s = (BY - ro.y)/rd.y;
    if (s > 0.0 && s < best) { p = ro + rd*s; if (p.x > BX && p.x < WR && !inSt(p.z) && !gone(vec2(floor(p.z/CP), 97.0), p.z, 0.25)) { best = s; id = 12; n = vec3(0.0, 1.0, 0.0); } }
  } else {
    s = (HC - ro.y)/rd.y; p = ro + rd*s;
    float f = fract(p.z/CP);
    if (!gone(vec2(floor(p.z/CP), floor(p.x/1.6) + 31.0), p.z, f < 0.2 ? 0.5 : 0.0)) { best = s; id = 2; n = vec3(0.0, -1.0, 0.0); }
  }
  if (rd.x < 0.0) {
    s = (WL - ro.x)/rd.x;
    if (s < best) { p = ro + rd*s; float f = fract(p.z/CP);
      if (!gone(vec2(floor(p.z/CP), floor(p.y/1.1) + 53.0), p.z, f < 0.16 ? 0.5 : 0.0)) { best = s; id = 3; n = vec3(1.0, 0.0, 0.0); } }
  } else if (rd.x > 0.0) {
    s = (WR - ro.x)/rd.x;
    if (s < best) { p = ro + rd*s; float f = fract(p.z/CP);
      if (!inSt(p.z) && !gone(vec2(floor(p.z/CP), floor(p.y/1.1) + 71.0), p.z, f < 0.16 ? 0.5 : 0.0)) { best = s; id = 4; n = vec3(-1.0, 0.0, 0.0); } }
    s = (PX - ro.x)/rd.x;
    if (s < best) { p = ro + rd*s; if (p.y < PY && inSt(p.z)) { best = s; id = 7; n = vec3(-1.0, 0.0, 0.0); } }
    s = (BX - ro.x)/rd.x;
    if (s < best) { p = ro + rd*s; if (p.y < BY && !inSt(p.z) && !gone(vec2(floor(p.z/CP), 97.0), p.z, 0.25)) { best = s; id = 11; n = vec3(-1.0, 0.0, 0.0); } }
    s = (SX - ro.x)/rd.x;
    if (s < best) { p = ro + rd*s; if (inSt(p.z)) { best = s; id = 5; n = vec3(-1.0, 0.0, 0.0); } }
    s = (ZS1 - ro.z)/rd.z;
    if (s > 0.0 && s < best) { p = ro + rd*s; if (p.x > WR && p.x < SX) { best = s; id = 8; n = vec3(0.0, 0.0, -1.0); } }
    s = (ZS0 - ro.z)/rd.z;
    if (s > 0.0 && s < best) { p = ro + rd*s; if (p.x > PX && p.x < WR && p.y < PY) { best = s; id = 7; n = vec3(0.0, 0.0, -1.0); } }
    colRow(ro, rd, PCX, 0.11, PCP, 0.22, ZS0 + 1.0, ZS1 - 2.0, 10, best, id, n);
  }
  colRow(ro, rd, CXL, 0.15, CP, 0.30, -1e4, 1e5, 9, best, id, n);
  return best;
}

// every lamp is either an old tungsten bulb or a white tube; past the station more and more are white, then all of them
vec3 lampCol(float zl){
  float g = step(h11(zl*0.731 + 1.9), smoothstep(ZS1 - 6.0, ZS1 + 60.0, zl)*1.05);
  vec3 warm = mix(vec3(1.0, 0.66, 0.36), vec3(1.0, 0.86, 0.68), step(0.6, h11(zl)));
  return mix(warm, vec3(0.96, 0.98, 1.0), g);
}
float lampOn(float zl){ return (zl > ZS0 - 4.0 && zl < ZS1 + 2.0) ? 0.0 : 0.55 + 0.6*h11(zl*1.37 + 0.2); }

// light a surface point gets from one lamp row (the two nearest lamps)
vec3 rowLight(vec3 p, vec3 n, vec2 lxy, float zoff, float per, int kind){
  float u = (p.z - zoff)/per; float k0 = floor(u); vec3 acc = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float zl = (k0 + float(i))*per + zoff;
    vec3 L = vec3(lxy, zl) - p; float d2 = dot(L, L);
    float ndl = max(dot(n, L)*inversesqrt(d2), 0.0);
    vec3 c = kind == 1 ? GREEN*0.10 : lampCol(zl);
    float on = kind == 1 ? step(abs(zl - SOFF), 1.0) : lampOn(zl);
    acc += c*on*(0.07 + 0.93*ndl)/(d2 + 0.5);
  }
  return acc;
}

// what the eye sees of one lamp row along a ray: core, halo and a short horizontal flare. bt = metres one blur tap stands for
vec3 rowGlow(vec3 ro, vec3 rd, float sHit, vec2 lxy, float zoff, float per, float bt, int kind, float soft){
  vec2 dxy = lxy - ro.xy;
  float a = dot(rd.xy, rd.xy);
  float sS = dot(dxy, rd.xy)/max(a, 1e-6);
  if (sS <= 0.0) return vec3(0.0);
  float zS = ro.z + rd.z*sS;
  vec2 q = ro.xy + rd.xy*sS - lxy; float dxy2 = dot(q, q);
  float k0 = floor((zS - zoff)/per); vec3 acc = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float zl = (k0 + float(i))*per + zoff;
    float dzc = zl - ro.z;
    if (dzc < 0.15) continue;
    float sl = dzc/rd.z;
    if (sHit < sl - 0.35) continue;
    float dz = zS - zl; dz = sign(dz)*max(abs(dz) - bt*0.5, 0.0);
    float win = smoothstep(per, per*0.3, abs(zS - zl));
    float d2 = dxy2 + dz*dz*a;
    float r0 = kind == 1 ? 0.040 : 0.048;
    float core = exp(-d2/(r0*r0*soft));
    float dim = 1.0/(1.0 + bt*1.1);
    float ang2 = d2/(sl*sl);
    float halo = 0.30*exp(-ang2/(0.00035*soft) - d2/(0.16*soft))/(1.0 + bt*2.2) + 0.045/(1.0 + ang2/(0.0030*soft))*exp(-sl/22.0 - d2/(1.8*soft))/(1.0 + bt*5.0);
    // horizontal flare
    vec2 dl = rd.xy/rd.z - vec2(lxy.x - ro.x, lxy.y - ro.y)/dzc;
    float flare = 0.10*exp(-dl.y*dl.y/0.00002 - sl/30.0)/(1.0 + dl.x*dl.x/0.004);
    vec3 c = kind == 1 ? GREEN*1.1 : lampCol(zl);
    float on = kind == 1 ? step(abs(zl - SOFF), 1.0) : lampOn(zl);
    float fogT = exp(-sl*0.010);
    acc += c*on*(core*8.0*dim + (halo + flare)*win*fogT*(kind == 1 ? 0.3 : 1.0));
    acc += vec3(1.0, 0.98, 0.95)*on*core*core*core*7.0*dim;
  }
  return acc;
}

// the bloom around one fluorescent tube row of the station (a line along the track at x = tx under the roof)
float tubeGlow(vec3 ro, vec3 rd, float sHit, float tx){
  vec2 c = vec2(tx, HC - 0.03);
  float a = dot(rd.xy, rd.xy);
  float sS = dot(c - ro.xy, rd.xy)/max(a, 1e-6);
  if (sS <= 0.0 || sS > sHit + 0.6) return 0.0;
  float zS = ro.z + rd.z*sS;
  float inz = smoothstep(ZS0, ZS0 + 1.5, zS)*smoothstep(ZS1, ZS1 - 1.5, zS);
  vec2 q = ro.xy + rd.xy*sS - c; float d2 = dot(q, q);
  return inz*(0.55*exp(-d2/0.012) + 0.07/(1.0 + d2/0.06))*exp(-sS*0.012);
}

const vec2 LA = vec2(WR - 0.16, 3.05);   // lamps on the right wall
const vec2 LB = vec2(CXL + 0.28, 3.55);  // lamps on the column row
const vec2 LS = vec2(WR - 0.42, 2.25);   // signals, right of the track
const float LAOFF = 2.6, LBOFF = 7.17;

// glazed white wall tile in running bond with the green band
vec3 tileWall(vec2 uv, float fw, float fwz, float lod, out float tid){
  float row = floor(uv.y/0.152);
  float tv = stripe(uv.y, 0.152, 0.93, fw);
  float th = stripe(uv.x + mod(row, 2.0)*0.152, 0.304, 0.965, fwz);
  float n1 = textureLod(uNoise, uv*vec2(0.21, 0.17), lod).r;
  tid = h21(vec2(floor((uv.x + mod(row, 2.0)*0.152)/0.304), row));
  float n2 = textureLod(uNoise, vec2(uv.x*0.5, uv.y*0.04) + 0.11, lod).a;
  vec3 alb = vec3(0.72, 0.72, 0.67)*(0.74 + 0.26*tid)*(0.50 + 0.6*n1)*(0.60 + 0.5*n2);
  alb *= mix(0.36, 1.0, tv*th);
  float band = smoothstep(0.02 + fw, 0.0, abs(uv.y - 3.12) - 0.15);
  float bord = smoothstep(0.02 + fw, 0.0, abs(uv.y - 3.12) - 0.20);
  alb = mix(alb, vec3(0.02, 0.025, 0.02), bord); alb = mix(alb, vec3(0.085, 0.088, 0.095)*(0.7 + 0.5*tid)*mix(0.5, 1.0, tv*th), band);
  alb *= mix(1.0, 0.25, smoothstep(3.55, 3.75, uv.y));
  return alb;
}

vec3 shade(int id, vec3 p, vec3 n, vec3 ro, vec3 rd, float s, float px, float hl, out float refl){
  refl = 0.0;
  float fw = s*px;
  float cosi = max(abs(dot(n, rd)), 0.03);
  float fwz = abs(n.z) > 0.5 ? fw : fw/cosi;
  float lod = log2(max(fwz*38.0, 1.0))*0.5;
  vec3 alb = vec3(0.1); vec3 emi = vec3(0.0); float rl = 0.0; float gloss = 0.0;
  float st = smoothstep(ZS0 - 0.4, ZS0 + 0.4, p.z)*smoothstep(ZS1 + 0.4, ZS1 - 0.4, p.z);
  if (id == 1) {
    float n1 = textureLod(uNoise, p.xz*vec2(0.23, 0.17), lod).r; float n2 = textureLod(uNoise, p.xz*vec2(1.1, 0.7), lod + 1.5).g;
    alb = vec3(0.060, 0.056, 0.050)*(0.45 + 1.1*n1)*(0.7 + 0.6*n2);
    float tx = p.x < -2.2 ? p.x + 4.4 : p.x; float ax = abs(tx);
    float tie = stripe(p.z, 0.62, 0.40, fwz)*step(ax, 1.32);
    alb = mix(alb, vec3(0.115, 0.095, 0.075)*(0.5 + 0.9*n2), tie*0.85);
    float tr = smoothstep(0.34, 0.20, ax); alb *= mix(1.0, 0.42, tr); refl = 0.55*tr*(0.6 + 0.8*n1);
    // third rail under its board, left of the running rails
    float b3 = smoothstep(0.16, 0.12, abs(tx + 1.56)); alb = mix(alb, vec3(0.075, 0.062, 0.048)*(0.5 + 0.8*n2), b3);
    float dr = abs(ax - 0.72);
    alb = mix(alb, vec3(0.030, 0.024, 0.020), smoothstep(0.10 + fw, 0.05, dr)*0.9);     // the rail's foot and its shadow
    rl = sat((0.024 - dr)/fw + 0.5)*min(1.0, 0.048/fw + 0.10)*(p.x < -2.2 ? 0.35 : 1.0);
    // dark strip along the wall foot
    alb *= mix(0.5, 1.0, smoothstep(BX, BX - 0.45, p.x));
  } else if (id == 2) {
    float n1 = textureLod(uNoise, p.xz*vec2(0.19, 0.13), lod).g;
    float beam = stripe(p.z, CP, 0.2, fwz);
    alb = vec3(0.050, 0.050, 0.048)*(0.5 + n1)*mix(0.55, 1.5, beam);
    // long girder over the column row
    alb *= mix(1.0, 1.8, smoothstep(0.22, 0.15, abs(p.x - CXL)));
    alb *= mix(1.0, 0.35, smoothstep(0.05 + fw, 0.03, abs(abs(p.x) - 1.05)));      // conduit runs under the roof
    alb *= mix(1.0, 1.6, smoothstep(0.16, 0.12, abs(p.x + 4.4)));
    if (st > 0.0) {
      alb = mix(alb, vec3(0.20, 0.21, 0.20)*(0.6 + 0.6*n1)*mix(0.45, 1.15, beam), st*step(PX, p.x));
      float tube = (smoothstep(0.11, 0.07, abs(p.x - 2.55)) + smoothstep(0.11, 0.07, abs(p.x - 4.9)))*stripe(p.z + 0.3, 2.6, 0.86, fwz);
      emi += vec3(0.97, 0.99, 1.0)*9.0*tube*st;
    }
  } else if (id == 3 || id == 4) {
    float n1 = textureLod(uNoise, p.zy*vec2(0.13, 0.19), lod).r;
    float n2 = textureLod(uNoise, vec2(p.z*0.42, p.y*0.035) + 0.37, lod).a;
    float n3 = textureLod(uNoise, p.zy*0.83, lod + 1.0).g;
    alb = vec3(0.090, 0.092, 0.088)*(0.30 + 1.0*n1)*(0.40 + 0.9*n2)*(0.70 + 0.6*n3);
    float f = fract(p.z/CP);
    float rib = stripe(p.z, CP, 0.16, fwz);
    alb *= mix(0.80, 1.55, rib);
    alb *= 1.0 - 0.55*smoothstep(0.10, 0.0, abs(f - 0.19))*smoothstep(0.6, 0.1, fwz);   // shadow in the joint
    // cable run and a conduit
    float yb = p.y - 2.52; float cab = 0.0; float hi = 0.0;
    for (int i = 0; i < 3; i++) { float d = abs(yb - float(i)*0.13); cab = max(cab, smoothstep(0.045 + fw, 0.03, d)); hi = max(hi, smoothstep(0.012 + fw, 0.0, abs(yb - float(i)*0.13 - 0.02))); }
    alb = mix(alb, vec3(0.018), cab*0.9); alb += vec3(0.16)*hi*cab;
    float con = smoothstep(0.05 + fw, 0.035, abs(p.y - 1.32)); alb = mix(alb, vec3(0.085, 0.083, 0.08) + vec3(0.13)*smoothstep(0.014 + fw, 0.0, abs(p.y - 1.34)), con*0.7);
    float clamp1 = stripe(p.z + 0.4, CP*2.0, 0.035, fwz)*step(abs(p.y - 2.65), 0.24); alb = mix(alb, vec3(0.11), clamp1*0.6);
    // a second, higher cable pair, a pipe, and the board marks of the concrete
    float cab2 = max(smoothstep(0.04 + fw, 0.025, abs(p.y - 3.52)), smoothstep(0.04 + fw, 0.025, abs(p.y - 3.66)));
    alb = mix(alb, vec3(0.016), cab2*0.9);
    float pipe = smoothstep(0.075 + fw, 0.06, abs(p.y - 1.95)); float ph = smoothstep(0.02 + fw, 0.0, abs(p.y - 1.975));
    alb = mix(alb, vec3(0.050, 0.052, 0.050) + vec3(0.24)*ph, pipe*0.85);
    float form = stripe(p.y + 0.3, 0.92, 0.965, fw); alb *= mix(0.62, 1.0, form);
    alb *= mix(0.42, 1.0, smoothstep(0.2, 1.5, p.y));        // brake dust low on the wall
    alb *= mix(1.0, 0.6, smoothstep(3.6, 4.4, p.y));
    if (id == 3 && st > 0.0) { float tid; vec3 tw = tileWall(p.zy, fw, fwz, lod, tid); alb = mix(alb, tw*mix(0.5, 1.0, smoothstep(1.0, 1.5, p.y)), st); gloss = 0.5*st; }
  } else if (id == 5 || id == 8) {
    vec2 uv = id == 5 ? p.zy : p.xy;
    float tid;
    alb = tileWall(uv, fw, fwz, lod, tid);
    gloss = 0.5;
    if (id == 5) {
      // name tablets: dark mosaic panels in a pale frame (no lettering)
      float tz = mod(uv.x - ZS0 - 4.5, 8.0);
      vec2 d = abs(vec2(tz - 1.5, uv.y - 2.25)) - vec2(1.25, 0.34);
      float tab = smoothstep(fw + 0.01, 0.0, max(d.x, d.y)); float tin = smoothstep(fw + 0.01, 0.0, max(d.x, d.y) + 0.07);
      alb = mix(alb, vec3(0.80, 0.78, 0.70), tab); alb = mix(alb, vec3(0.045, 0.047, 0.052)*(0.6 + 0.8*tid), tin);
    }
    alb *= mix(0.55, 1.0, smoothstep(PY, PY + 0.5, uv.y));
  } else if (id == 6) {
    float n1 = textureLod(uNoise, p.xz*vec2(0.31, 0.23), lod).r; float n2 = textureLod(uNoise, p.xz*0.07, lod).g;
    alb = vec3(0.19, 0.19, 0.18)*(0.50 + 0.7*n1)*(0.6 + 0.6*n2);
    float joint = stripe(p.z, 1.524, 0.985, fwz); alb *= mix(0.6, 1.0, joint);
    float edge = smoothstep(PX + 0.62, PX + 0.58, p.x);
    alb = mix(alb, vec3(0.62, 0.47, 0.10)*(0.45 + 0.8*n1), edge*0.92);     // tactile strip at the edge
    alb = mix(alb, vec3(0.75), smoothstep(PX + 0.06, PX + 0.02, p.x));
    { vec3 r = vec3(rd.x, -rd.y, rd.z); float tc = (HC - PY)/max(r.y, 1e-3); float xc = p.x + r.x*tc; float zc = p.z + r.z*tc;
      float inz = smoothstep(ZS0, ZS0 + 2.0, zc)*smoothstep(ZS1, ZS1 - 2.0, zc);
      float fr = 0.03 + 0.55*pow(1.0 - max(-rd.y, 0.0), 5.0);
      emi += vec3(0.97, 0.99, 1.0)*fr*inz*(exp(-(xc - 2.55)*(xc - 2.55)/0.10) + exp(-(xc - 4.9)*(xc - 4.9)/0.10))*(0.5 + 0.8*n1)*3.2; }
  } else if (id == 7) {
    float n1 = textureLod(uNoise, p.zy*0.3, lod).r;
    alb = vec3(0.07, 0.068, 0.062)*(0.5 + n1);
    alb = mix(alb, vec3(0.45), smoothstep(PY - 0.10, PY - 0.06, p.y));
  } else if (id == 11) {
    float n1 = textureLod(uNoise, p.zy*vec2(0.21, 0.6), lod).r; float n2 = textureLod(uNoise, vec2(p.z*0.5, p.y*0.05), lod).a;
    alb = vec3(0.070, 0.070, 0.066)*(0.4 + n1)*(0.5 + 0.8*n2);
    alb = mix(alb, vec3(0.20, 0.20, 0.19), smoothstep(BY - 0.07 - fw, BY - 0.04, p.y)*0.8);     // worn lip
    alb *= mix(0.45, 1.0, smoothstep(0.0, 0.6, p.y));
  } else if (id == 12) {
    float n1 = textureLod(uNoise, p.xz*vec2(0.9, 0.21), lod).r; float n2 = textureLod(uNoise, p.xz*vec2(0.3, 0.05), lod).g;
    alb = vec3(0.13, 0.13, 0.122)*(0.45 + 0.9*n1)*(0.6 + 0.6*n2);
    alb *= mix(0.55, 1.0, stripe(p.z, CP*2.0, 0.985, fwz));
  } else if (id == 9) {
    float n1 = textureLod(uNoise, vec2(p.z*0.9 + p.x, p.y*0.25), lod).g;
    alb = vec3(0.075, 0.068, 0.060)*(0.40 + 1.0*n1);
    if (abs(n.z) > 0.5) { float u = abs(p.x - CXL)/0.15; alb *= mix(0.30, 1.35, smoothstep(0.55, 0.75, u)); }
    else { float f = fract(p.z/CP)/ (0.30/CP); alb *= 0.8 + 0.5*smoothstep(0.0, 0.2, f)*smoothstep(1.0, 0.8, f); }
    alb *= mix(0.5, 1.0, smoothstep(0.0, 1.2, p.y));
  } else if (id == 10) {
    float n1 = textureLod(uNoise, vec2(p.z*0.9 + p.x, p.y*0.25), lod).g;
    alb = vec3(0.070, 0.072, 0.076)*(0.6 + 0.7*n1);
    if (abs(n.z) > 0.5) { float u = abs(p.x - PCX)/0.11; alb *= mix(0.28, 1.3, smoothstep(0.50, 0.72, u)); }
    else { float f = (p.z - floor(p.z/PCP)*PCP)/0.22; alb *= 0.7 + 0.7*smoothstep(0.0, 0.22, f)*smoothstep(1.0, 0.78, f); }
    alb = mix(alb, vec3(0.012), smoothstep(PY + 0.50, PY + 0.44, p.y));
    // the black sign plate with its white rule (no lettering)
    float plate = smoothstep(0.012, 0.0, abs(p.y - 2.74) - 0.12);
    alb = mix(alb, vec3(0.014), plate); alb = mix(alb, vec3(0.80, 0.79, 0.74), smoothstep(0.010, 0.0, abs(p.y - 2.835) - 0.012));
    gloss = 0.35;
  }
  // light
  vec3 hp = ro + vec3(0.0, -0.95, 0.3);
  vec3 L = hp - p; float d2 = dot(L, L); float d = sqrt(d2); vec3 l = L/d;
  float ndl = max(dot(n, l), 0.0);
  float cone = smoothstep(0.72, 0.985, -l.z);
  vec3 head = vec3(1.0, 0.92, 0.80)*hl*cone*(0.06 + 0.94*ndl)*26.0/(d2*0.20 + d*3.0 + 6.0);
  float dOut = max(max(ZS0 - p.z, p.z - ZS1), 0.0);
  float stl = max(st, 0.55*exp(-dOut/6.0));
  vec3 Ls = normalize(vec3(2.6 - p.x, HC - 0.1 - p.y, 0.0));
  float nls = 0.34 + 0.66*max(dot(n, Ls), 0.0);
  float xf = mix(0.16, 1.0, smoothstep(-7.0, 1.2, p.x));
  vec3 stc = vec3(0.96, 0.98, 1.0)*1.25*stl*nls*xf*mix(0.55, 1.15, smoothstep(0.9, 3.7, p.y + (n.y > 0.5 ? 2.2 : 0.0)));
  vec3 lamps = (rowLight(p, n, LA, LAOFF, LP, 0) + rowLight(p, n, LB, LBOFF, LP, 0))*7.0 + rowLight(p, n, LS, SOFF, SP, 1)*4.0;
  vec3 arc = vec3(0.0);
  if (gArc > 0.001) {
    vec3 La = ro + vec3(-1.56, -1.85, 3.2) - p; float da2 = dot(La, La);
    arc = vec3(0.82, 0.95, 1.0)*gArc*(0.15 + 0.85*max(dot(n, La)*inversesqrt(da2), 0.0))*26.0/(da2 + 1.5);
  }
  vec3 col = alb*(vec3(0.0045) + head + (stc + lamps)*gIn + arc) + emi*gIn;
  if (gloss > 0.0) { // a soft highlight line of the tubes in glazed surfaces
    vec3 r = reflect(rd, n); float hlg = pow(max(dot(r, Ls), 0.0), 24.0);
    col += vec3(0.97, 0.99, 1.0)*hlg*gloss*stl*0.8;
  }
  if (rl > 0.0) {
    vec3 up = vec3(0.0, 1.0, 0.0);
    vec3 lr = (rowLight(p, up, LA, LAOFF, LP, 0) + rowLight(p, up, LB, LBOFF, LP, 0))*13.0 + rowLight(p, up, LS, SOFF, SP, 1)*5.0;
    float wear = 0.55 + 0.6*textureLod(uNoise, vec2(p.z*0.05, p.x), 0.0).r;
    vec3 spec = (vec3(1.0, 0.93, 0.82)*hl*1.7*smoothstep(1.0, 11.0, s)/(1.0 + s*0.05) + (stc*1.3 + lr)*gIn + vec3(0.014)*gIn)*wear;
    col = mix(col, spec, rl);
    refl *= 1.0 - rl;
  }
  return col;
}

// stars: fixed points at first, drawn out a little from the vanishing point as the speed runs away
vec3 stars(vec2 q, float warp){
  float rho = length(q); float th = atan(q.y, q.x);
  vec3 acc = vec3(0.0);
  for (int L = 0; L < 3; L++) {
    float fl = float(L);
    float na = 170.0 + fl*90.0;
    float ci = floor(th/6.2831853*na);
    float cth = (ci + 0.5)/na*6.2831853;
    float h1 = h21(vec2(ci, 3.1 + fl*17.0)), h2 = h21(vec2(ci, 9.7 + fl*5.0)), h3 = h21(vec2(ci, 21.3 + fl));
    float r0 = 0.012 + 1.7*h1*sqrt(h1);                 // more of them near the vanishing point
    float r1 = r0*(1.0 + warp*(0.04 + 0.55*h2*h2));
    float dth = (th - cth)*rho;
    float wdt = 0.00065 + 0.0007*h3*h3;
    float dr = max(max(r0 - rho, rho - r1), 0.0);
    float tr = exp(-(dth*dth + dr*dr)/(wdt*wdt));
    tr *= mix(1.0, 0.25 + 0.75*sat((rho - r0)/max(r1 - r0, 1e-4)), sat(warp*3.0));      // a streak is brightest at its head
    float b = (0.22 + 3.2*h3*h3*h3*h3)/(1.0 + (r1 - r0)/wdt*0.06);
    vec3 tint = mix(vec3(0.84, 0.90, 1.0), vec3(1.0, 0.97, 0.92), h2);
    acc += tint*tr*b;
  }
  return acc;
}

void main(){
  vec2 fc = gl_FragCoord.xy;
  float t = clamp(uT, 0.0, TEND);
  vec2 uv = (fc - 0.5*uRes)/uRes.y;
  float sp = camV(t);
  float k = smoothstep(0.0, TEND, t);
  // the lens opens as the speed comes on
  float foc = mix(1.22, 0.74, smoothstep(0.1, 3.5, t)*smoothstep(0.1, 3.5, t));
  // cab shake, rising with speed; fixed in t
  float sh = 0.0012 + 0.006*k*k;
  vec2 shake = sh*vec2(sin(t*71.0) + 0.6*sin(t*113.0 + 1.3), sin(t*83.0 + 0.7) + 0.6*sin(t*127.0 + 2.1));
  float roll = 0.010*sin(t*2.1 + 0.4) + 0.004*k*sin(t*37.0);
  float cr = cos(roll), sr = sin(roll);
  vec2 ruv = mat2(cr, -sr, sr, cr)*uv + shake + vec2(0.0, -0.035);
  vec3 rd = normalize(vec3(ruv, foc));
  float px = 1.0/(uRes.y*foc);
  // shutter
  float shut = mix(1.0/110.0, 1.0/24.0, pow(smoothstep(0.4, 3.2, t), 1.5));
  float bt = sp*shut/float(TAPS);
  float jit = fract(52.9829189*fract(dot(fc, vec2(0.06711056, 0.00583715))) + t*37.31);
  float lampIn = smoothstep(0.0, 0.10, t);
  float hl = (t < 0.1 ? 0.0 : 1.0 + 1.5*exp(-(t - 0.1)*8.0))*smoothstep(3.5, 2.7, t)*mix(1.0, 0.55, smoothstep(1.6, 2.3, t));
  gArc = 0.0; gIn = lampIn*lampIn;
  { float a1 = t - 0.6, a2 = t - 1.6;
    if (a1 > 0.0) gArc += exp(-a1*26.0)*(0.6 + 0.4*sin(a1*190.0));
    if (a2 > 0.0) gArc += exp(-a2*22.0)*(0.6 + 0.4*sin(a2*170.0)); }
  vec3 acc = vec3(0.0); float sky = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float tt = max(t - shut*(float(i) + jit)/float(TAPS), 0.0);
    float cz = camZ(tt);
    vec3 ro = vec3(0.035*sin(cz*0.09) + 0.02*sin(cz*0.37), 2.02 + 0.018*sin(cz*0.23), cz);
    int id; vec3 n;
    float s = trace(ro, rd, id, n);
    vec3 c = vec3(0.0);
    float T = 0.0;
    if (id > 0) {
      vec3 p = ro + rd*s; float refl;
      c = shade(id, p, n, ro, rd, s, px, hl, refl);
      if (refl > 0.001) {
        vec3 r2 = reflect(rd, n);
        vec3 g = rowGlow(p, r2, 1e5, LA, LAOFF, LP, bt, 0, 9.0) + rowGlow(p, r2, 1e5, LB, LBOFF, LP, bt, 0, 9.0) + rowGlow(p, r2, 1e5, LS, SOFF, SP, bt, 1, 9.0);
        c += g*refl*0.22;
      }
      float dens = 0.0125;
      T = exp(-s*dens);
      float dOut = max(max(ZS0 - (ro.z + 20.0), ro.z - ZS1), 0.0);
      vec3 fogc = vec3(0.012, 0.012, 0.012) + vec3(0.058, 0.060, 0.062)*exp(-dOut/14.0)*0.35;
      c = c*T + fogc*(1.0 - T)*lampIn;
    } else { sky += 1.0; s = 1e5; }
    c += (rowGlow(ro, rd, s, LA, LAOFF, LP, bt, 0, 1.0) + rowGlow(ro, rd, s, LB, LBOFF, LP, bt, 0, 1.0) + rowGlow(ro, rd, s, LS, SOFF, SP, bt, 1, 1.0))*lampIn;
    if (cz < ZS1 + 1.0) c += vec3(0.97, 0.99, 1.0)*(tubeGlow(ro, rd, s, 2.55) + tubeGlow(ro, rd, s, 4.9))*lampIn*1.3;
    acc += c;
  }
  vec3 col = acc/float(TAPS);
  sky /= float(TAPS);
  vec2 q = rd.xy/rd.z;
  float rho = length(q);
  float warp = smoothstep(2.95, 3.6, t); warp = warp*warp*1.5;
  if (sky > 0.0) {
    col += stars(q, warp)*sky*1.6;
    col += vec3(0.016, 0.020, 0.028)*sky*exp(-rho*2.2);     // a little glow so space is not a hole
  }
  // the beats land as light: a short lift in exposure
  float beat = 0.0;
  for (int b = 0; b < 8; b++) { float tb = 0.1 + 0.5*float(b); if (t >= tb) beat += exp(-(t - tb)*11.0); }
  col *= 1.0 + 0.22*beat;
  // the light at the end of the tunnel: a point at the vanishing point that grows into a sun
  float gI = 0.004*exp((t - 3.25)*11.0)*smoothstep(2.3, 2.9, t);
  float G = gI/(rho*rho + 0.0015);
  col += vec3(1.0, 0.99, 0.97)*G + vec3(0.80, 0.88, 1.0)*gI*0.9/(rho + 0.03);
  // grade
  col *= 1.15;
  col = (col*(2.51*col + 0.03))/(col*(2.43*col + 0.59) + 0.14);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0/2.2));
  col *= 1.0 - 0.42*smoothstep(0.35, 1.25, length(uv*vec2(0.72, 1.15)))*smoothstep(3.6, 3.0, t);
  col *= vec3(1.0, 0.992, 0.975);
  float gr = h21(fc + fract(t*91.7)*vec2(311.0, 173.0)) - 0.5;
  col += gr*0.035*(1.0 - 0.5*dot(col, vec3(0.33)));
  col *= smoothstep(0.0, 0.07, t);
  // the light at the end: grows out of the vanishing point, ends as one flat colour
  float amt = 1.0 - exp(-G*0.55);
  float fr = max(t - 3.28, 0.0)/0.32; float R = 2.75*fr*fr;
  amt = max(amt, smoothstep(R + 0.25, R - 0.45, rho)*step(3.28, t));
  col = mix(col, FLOOD, sat(amt));
  if (t >= TEND) col = FLOOD;
  outColor = vec4(col, 1.0);
}
`

/** tiling noise, 256 x 256: r = fbm, g = fbm (other seed), b = white, a = fbm (other seed) */
function noiseTexture(): Uint8Array {
  const N = 256
  let seed = 0x2be47a
  const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const out = new Uint8Array(N * N * 4)
  const fbm = (ch: number) => {
    const acc = new Float32Array(N * N)
    let amp = 0.5, tot = 0
    for (let per = 8; per <= 128; per *= 2) {
      const g = new Float32Array(per * per)
      for (let i = 0; i < g.length; i++) g[i] = rnd()
      const cell = N / per
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fx = x / cell, fy = y / cell
        const x0 = Math.floor(fx), y0 = Math.floor(fy)
        let tx = fx - x0, ty = fy - y0
        tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty)
        const x1 = (x0 + 1) % per, y1 = (y0 + 1) % per
        const a = g[y0 * per + x0], b = g[y0 * per + x1], c = g[y1 * per + x0], d = g[y1 * per + x1]
        acc[y * N + x] += amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty)
      }
      tot += amp; amp *= 0.62
    }
    let lo = 1, hi = 0
    for (let i = 0; i < acc.length; i++) { acc[i] /= tot; if (acc[i] < lo) lo = acc[i]; if (acc[i] > hi) hi = acc[i] }
    for (let i = 0; i < acc.length; i++) out[i * 4 + ch] = Math.round(255 * (acc[i] - lo) / (hi - lo))
  }
  fbm(0); fbm(1); fbm(3)
  for (let i = 0; i < N * N; i++) out[i * 4 + 2] = Math.floor(rnd() * 256)
  return out
}

export class Subway {
  private canvas: HTMLCanvasElement
  private gl: WebGL2RenderingContext | null = null
  private prog: WebGLProgram | null = null
  private vao: WebGLVertexArrayObject | null = null
  private buf: WebGLBuffer | null = null
  private tex: WebGLTexture | null = null
  private uRes: WebGLUniformLocation | null = null
  private uT: WebGLUniformLocation | null = null
  private w = 0
  private h = 0
  private ready = false
  private loading: Promise<void> | null = null
  /** the picture is never drawn with more pixels than this (1920 x 1080); a bigger or denser screen is scaled up by the browser */
  static MAX_PIXELS = 1920 * 1080

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
  }

  load(): Promise<void> {
    if (this.loading) return this.loading
    this.loading = this.build()
    return this.loading
  }

  private async build(): Promise<void> {
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false })
    if (!gl) throw new Error('subway: no WebGL2')
    this.gl = gl
    const par = gl.getExtension('KHR_parallel_shader_compile')
    const mk = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s }
    const vs = mk(gl.VERTEX_SHADER, VERT), fs = mk(gl.FRAGMENT_SHADER, FRAG)
    const prog = gl.createProgram()!
    gl.attachShader(prog, vs); gl.attachShader(prog, fs)
    gl.bindAttribLocation(prog, 0, 'aPos')
    gl.linkProgram(prog)
    if (par) {
      // wait for the driver without blocking the page
      const t0 = performance.now()
      while (!gl.getProgramParameter(prog, par.COMPLETION_STATUS_KHR) && performance.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 8))
    }
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = (gl.getShaderInfoLog(fs) || '') + (gl.getShaderInfoLog(vs) || '') + (gl.getProgramInfoLog(prog) || '')
      throw new Error('subway: shader failed: ' + log.slice(0, 1200))
    }
    gl.deleteShader(vs); gl.deleteShader(fs)
    this.prog = prog
    this.uRes = gl.getUniformLocation(prog, 'uRes')
    this.uT = gl.getUniformLocation(prog, 'uT')
    this.vao = gl.createVertexArray()
    gl.bindVertexArray(this.vao)
    this.buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.tex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseTexture())
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT)
    gl.useProgram(prog)
    gl.uniform1i(gl.getUniformLocation(prog, 'uNoise'), 0)
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND)
    this.ready = true
    if (!this.w) this.resize(this.canvas.clientWidth || 1920, this.canvas.clientHeight || 1080)
    else this.apply()
    // warm up: the heaviest frame once (so the first real frame does not pay for it), then the black first frame
    this.render(1.3)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    this.render(0)
  }

  /** CSS pixels. The drawing buffer is the CSS size (device pixel ratio capped at 1) and never more than MAX_PIXELS */
  resize(w: number, h: number): void {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h))
    const k = Math.min(1, Math.sqrt(Subway.MAX_PIXELS / (w * h)))
    this.w = Math.max(2, Math.round(w * k)); this.h = Math.max(2, Math.round(h * k))
    if (this.ready) this.apply()
  }

  private apply(): void {
    const gl = this.gl
    if (!gl) return
    if (this.canvas.width !== this.w) this.canvas.width = this.w
    if (this.canvas.height !== this.h) this.canvas.height = this.h
    gl.viewport(0, 0, this.w, this.h)
    gl.useProgram(this.prog)
    gl.uniform2f(this.uRes, this.w, this.h)
  }

  /** t seconds in [0, SUBWAY_S]; the same t always gives the same picture */
  render(t: number): void {
    const gl = this.gl
    if (!gl || !this.ready || gl.isContextLost()) return
    t = Math.min(SUBWAY_S, Math.max(0, t))
    gl.useProgram(this.prog)
    gl.bindVertexArray(this.vao)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.uniform1f(this.uT, t)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  dispose(): void {
    const gl = this.gl
    this.ready = false
    if (!gl) return
    if (this.prog) gl.deleteProgram(this.prog)
    if (this.buf) gl.deleteBuffer(this.buf)
    if (this.vao) gl.deleteVertexArray(this.vao)
    if (this.tex) gl.deleteTexture(this.tex)
    this.prog = null; this.buf = null; this.vao = null; this.tex = null
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    this.gl = null
    this.loading = null
  }
}
