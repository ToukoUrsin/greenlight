import * as THREE from 'three';
import { CSS3DRenderer, CSS3DObject } from 'three/examples/jsm/renderers/CSS3DRenderer.js';
const FOV=40, D0=540/Math.tan(FOV*Math.PI/360), H0=620, OFF=900, UP=new THREE.Vector3(0,1,0);
const V=(x,y,z)=>new THREE.Vector3(x,y,z), clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const ease=p=>p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2, out3=p=>1-Math.pow(1-p,3);
const back=p=>{const c=1.70158;return 1+(c+1)*Math.pow(p-1,3)+c*Math.pow(p-1,2)};
const INK=0x0B0B0C, RED=0xE0352B, GREEN=0x0E9F4F, BG=0xF2F4F7;
let seed=4242; const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
const CAMS={ ready:{c:[-3200,1300,5600],t:[1200,-500,-900]}, night:{c:[0,1750,2500],t:[0,-560,-3300]}, send:{c:[-300,650,2300],t:[300,-350,-2600]}, next:{c:[-1700,7000,600],t:[-1700,7000,-9000]}, close:{c:[-2300,7000,-1400],t:[-2300,7000,-9000]} };

function init(o){
  const beats=o.beats, idx=id=>beats.findIndex(b=>b.id===id);
  const iNight=idx('night'), iSend=idx('send'), iNext=idx('next'), iClose=idx('close');
  const scene=new THREE.Scene(); scene.background=new THREE.Color(BG); scene.fog=new THREE.Fog(BG,5200,32000);
  const cssScene=new THREE.Scene();
  const cam=new THREE.PerspectiveCamera(FOV,16/9,10,120000);
  let gl=null; if(!o.noGL) try{ gl=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'}); gl.setPixelRatio(o.pr||1); gl.setSize(1920,1080,false); o.glEl.appendChild(gl.domElement); }catch(e){ console.warn('no webgl',e); }
  const css=new CSS3DRenderer(); css.setSize(1920,1080); o.cssEl.appendChild(css.domElement);
  scene.add(new THREE.HemisphereLight(0xffffff,0xdde2ea,1.15)); const sun=new THREE.DirectionalLight(0xffffff,1.7); sun.position.set(.5,1,.35); scene.add(sun);

  // ---- track
  const pts=[]; for(let k=-4;k<=34;k++) pts.push(V(2400*Math.sin(k*.5),0,-k*4000));
  const curve=new THREE.CatmullRomCurve3(pts); curve.arcLengthDivisions=4000; const L=curve.getLength();
  const S0=18000, SP=8000, stOf=i=>(beats[i].id==='close'&&iNext>=0)?iNext:i, sOf=i=>S0+stOf(i)*SP;
  const frame=s=>{ const u=clamp(s/L,.0005,.9995), c=curve.getPointAt(u), T=curve.getTangentAt(u).setY(0).normalize(), n=new THREE.Vector3().crossVectors(T,UP).normalize(); return {c,T,n,o:c.clone().addScaledVector(n,OFF).addScaledVector(UP,H0)} };
  const loc=(f,x,y,z)=>f.o.clone().addScaledVector(f.T,x).addScaledVector(UP,y).addScaledVector(f.n,z);
  const basisQ=f=>new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.T,UP,f.n));

  // ground, grid, hills
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(700000,700000),new THREE.MeshBasicMaterial({color:0xFCFCFD,depthWrite:false})); ground.rotation.x=-Math.PI/2; ground.position.set(0,0,-60000); ground.renderOrder=-2; scene.add(ground);
  const grid=new THREE.GridHelper(260000,325,0xDADEE4,0xE3E6EB); grid.position.set(0,2,-60000); grid.renderOrder=-1; grid.material.depthWrite=false; scene.add(grid);
  const hillG=new THREE.SphereGeometry(1,24,12), hillM=new THREE.MeshLambertMaterial({color:0xEEF0F4});
  for(let i=0;i<26;i++){ const f=frame(4000+i*5200), h=new THREE.Mesh(hillG,hillM), side=i%3===0?1:-1; h.position.copy(f.c).addScaledVector(f.n,side*(17000+rnd()*9000)); h.scale.set(6000+rnd()*5000,1500+rnd()*2200,6000+rnd()*5000); scene.add(h); }
  // rails + sleepers
  const railM=new THREE.MeshLambertMaterial({color:0x70757D});
  for(const sd of [-48,48]){ const a=[]; for(let s=200;s<L-200;s+=160){ const f=frame(s); a.push(f.c.clone().addScaledVector(f.n,sd).setY(9)); } scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(a),a.length*2,6,4),railM)); }
  { const n=Math.floor((L-400)/120), m=new THREE.InstancedMesh(new THREE.BoxGeometry(176,8,36),new THREE.MeshLambertMaterial({color:0xC4C8CF}),n), M=new THREE.Matrix4(), S=V(1,1,1); for(let i=0;i<n;i++){ const f=frame(200+i*120); M.compose(f.c.clone().setY(4),new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.n,UP,f.T.clone().negate())),S); m.setMatrixAt(i,M); } scene.add(m); }
  // trees (far side only, clear of the hall)
  { const sN=S0+iNight*SP, n=1500, m=new THREE.InstancedMesh(new THREE.ConeGeometry(120,460,6),new THREE.MeshLambertMaterial({color:0xDCE1E8,flatShading:true}),n), M=new THREE.Matrix4(), Q=new THREE.Quaternion(); let k=0;
    for(let i=0;i<n*3&&k<n;i++){ const s=1500+rnd()*(L-3000), d=1500+Math.pow(rnd(),1.5)*13000, near=rnd()<.16; if(!near&&Math.abs(s-sN)<4800&&d<8600) continue; const f=frame(s), sc=.6+rnd()*1.1; const p=f.c.clone().addScaledVector(f.n,near?(6800+d):-d); p.y=230*sc; M.compose(p,Q,V(sc,sc,sc)); m.setMatrixAt(k++,M); } m.count=k; scene.add(m); }

  // ---- train
  const CARS=8, CL=620, GAP=38, cars=[];
  { const body=new THREE.BoxGeometry(150,170,CL), mB=new THREE.MeshLambertMaterial({color:0x15161A}), win=new THREE.BoxGeometry(153,44,CL-90), mW=new THREE.MeshBasicMaterial({color:0xFFE7B0}), stripe=new THREE.BoxGeometry(154,10,CL), mR=new THREE.MeshBasicMaterial({color:RED}), under=new THREE.BoxGeometry(120,34,CL-60), mU=new THREE.MeshLambertMaterial({color:0x33363C}), sh=new THREE.PlaneGeometry(230,CL+40), mS=new THREE.MeshBasicMaterial({color:0,transparent:true,opacity:.09,depthWrite:false}), roof=new THREE.BoxGeometry(128,10,CL-30), mT=new THREE.MeshLambertMaterial({color:0xF4F5F7});
    for(let i=0;i<CARS;i++){ const g=new THREE.Group(); const b=new THREE.Mesh(body,mB); b.position.y=125; g.add(b); const w=new THREE.Mesh(win,mW); w.position.y=150; g.add(w); const r=new THREE.Mesh(stripe,mR); r.position.y=84; g.add(r); const u=new THREE.Mesh(under,mU); u.position.y=22; g.add(u); const t=new THREE.Mesh(roof,mT); t.position.y=214; g.add(t); const s=new THREE.Mesh(sh,mS); s.rotation.x=-Math.PI/2; s.position.y=3; g.add(s);
      if(i===0){ const nose=new THREE.Mesh(new THREE.BoxGeometry(152,172,26),mR); nose.position.set(0,125,CL/2+8); g.add(nose); const lamp=new THREE.Mesh(new THREE.SphereGeometry(16,12,8),new THREE.MeshBasicMaterial({color:0xffffff})); lamp.position.set(0,120,CL/2+24); g.add(lamp); }
      scene.add(g); cars.push(g); } }
  const trainS=i=>sOf(i)+1500; let sTrain=trainS(0);
  const placeTrain=()=>{ for(let i=0;i<CARS;i++){ const s=sTrain-i*(CL+GAP)-CL/2, f=frame(s); cars[i].position.copy(f.c); cars[i].lookAt(f.c.clone().add(f.T)); } };

  // ---- the machine hall (night)
  const f2=frame(S0+Math.max(0,iNight)*SP), q2=basisQ(f2), gy=-H0, M4=new THREE.Matrix4();
  const mk=(geo,col,n)=>{ const m=new THREE.InstancedMesh(geo,new THREE.MeshLambertMaterial({color:col}),n); m.frustumCulled=false; scene.add(m); return m };
  const units=[]; // {mesh,i,base,h,delay}
  const cores=mk(new THREE.BoxGeometry(76,76,76),0xffffff,798), cIdle=new THREE.Color(0xE7EAEF), cBusy=new THREE.Color(0x15161A), cHot=new THREE.Color(RED), corePos=[];
  for(let i=0;i<798;i++){ const x=(i%42-20.5)*112, z=-2700-Math.floor(i/42)*112, p=loc(f2,x,gy,z); corePos.push(p); units.push({mesh:cores,i,base:p,h:76,delay:.25+Math.hypot(x,z+3700)/2600*1.5+rnd()*.12}); cores.setColorAt(i,cIdle); }
  const ltx=mk(new THREE.BoxGeometry(140,580,140),0x15161A,12), caps=mk(new THREE.BoxGeometry(146,16,146),RED,12); caps.material=new THREE.MeshBasicMaterial({color:RED});
  for(let i=0;i<12;i++){ const p=loc(f2,(i-5.5)*340,gy,-1950); units.push({mesh:ltx,i,base:p,h:580,delay:.1+i*.05}); units.push({mesh:caps,i,base:p.clone().addScaledVector(UP,580),h:16,delay:.5+i*.05,cap:1}); }
  const gpu=mk(new THREE.BoxGeometry(120,330,120),0x2A2D33,30);
  for(let i=0;i<30;i++){ const p=loc(f2,(i%15-7)*250,gy,-5250-Math.floor(i/15)*300); units.push({mesh:gpu,i,base:p,h:330,delay:1.2+i*.03}); }
  const one=new THREE.Mesh(new THREE.BoxGeometry(140,580,140),new THREE.MeshLambertMaterial({color:0x15161A})); { const f1=frame(S0+SP); one.position.copy(loc(f1,-250,gy+290,-1700)); one.quaternion.copy(basisQ(f1)); }
  const setUnits=t=>{ const S=V(1,1,1); for(const u of units){ const s=t<0?0:(u.cap?(t>u.delay?1:0):out3(clamp((t-u.delay)/.55))); S.set(s?1:0,s,s?1:0); M4.compose(u.base.clone().addScaledVector(UP,u.h/2*s),q2,S); u.mesh.setMatrixAt(u.i,M4); } for(const m of [cores,ltx,caps,gpu]) m.instanceMatrix.needsUpdate=true; };
  setUnits(-1);
  const cards=mk(new THREE.BoxGeometry(104,58,5),INK,170), cardD=[]; for(let i=0;i<170;i++){ const a=corePos[Math.floor(rnd()*798)].clone().addScaledVector(UP,90), b=loc(f2,-2200+rnd()*4000,gy+240,-900); cardD.push({a,b,m:a.clone().add(b).multiplyScalar(.5).addScaledVector(UP,700+rnd()*500),ph:rnd(),per:2.2+rnd()*1.4}); }
  const bez=(a,m,b,p,out)=>out.set(0,0,0).addScaledVector(a,(1-p)*(1-p)).addScaledVector(m,2*p*(1-p)).addScaledVector(b,p*p);
  const anchors={ ltx:loc(f2,-1500,gy+900,-1950), cores:loc(f2,1250,gy+420,-3500), gpu:loc(f2,1700,gy+700,-5400), wall:loc(f2,0,gy+2500,-8200), critic:loc(f2,1900,gy+700,-5400) };

  // ---- the send (arcs from the train)
  const f3=frame(S0+Math.max(0,iSend)*SP), NA=190, arcs=[], lineM=new THREE.LineBasicMaterial({color:RED,transparent:true,opacity:.55}), pinM=new THREE.MeshBasicMaterial({color:RED});
  const src3=loc(f3,1200,gy+250,-900), heads=new THREE.InstancedMesh(new THREE.SphereGeometry(24,10,8),new THREE.MeshBasicMaterial({color:RED}),NA), pins=new THREE.InstancedMesh(new THREE.SphereGeometry(46,14,10),pinM,NA), stems=new THREE.InstancedMesh(new THREE.CylinderGeometry(5,5,190,6),pinM,NA);
  for(const m of [heads,pins,stems]){ m.frustumCulled=false; scene.add(m); }
  for(let i=0;i<NA;i++){ const b=loc(f3,-6800+rnd()*13600,gy,-1900-Math.pow(rnd(),.8)*9800), d=src3.distanceTo(b), m=src3.clone().add(b).multiplyScalar(.5).addScaledVector(UP,d*.36), g=new THREE.BufferGeometry(), P=[]; const t=V(0,0,0); for(let k=0;k<=28;k++){ bez(src3,m,b,k/28,t); P.push(t.x,t.y,t.z); } g.setAttribute('position',new THREE.Float32BufferAttribute(P,3)); g.setDrawRange(0,0); const ln=new THREE.Line(g,lineM); ln.frustumCulled=false; scene.add(ln); arcs.push({ln,m,b,at:.7+5.4*(i/NA)}); }
  const cPin=new THREE.Color(RED), cGrey=new THREE.Color(0xBDC2CA), ZERO=new THREE.Matrix4().makeScale(0,0,0), tmp=V(0,0,0), IQ=new THREE.Quaternion();
  let sendDone=-2; const tmpQ=new THREE.Quaternion(), ZAX=V(0,0,1);
  const setSend=ts=>{ if(ts>14&&sendDone===1) return; if(ts<0&&sendDone===-1) return; sendDone=ts>14?1:(ts<0?-1:0);
    for(let i=0;i<NA;i++){ const a=arcs[i], p=clamp((ts-a.at)/1.1); a.ln.geometry.setDrawRange(0,ts<0?0:Math.floor(p*29));
      if(p>0&&p<1){ bez(src3,a.m,a.b,p,tmp); M4.compose(tmp,IQ,V(1,1,1)); heads.setMatrixAt(i,M4); } else heads.setMatrixAt(i,ZERO);
      const s=ts<0?0:back(clamp((ts-a.at-1.1)/.3)); if(s>0){ M4.compose(a.b.clone().addScaledVector(UP,205),IQ,V(s,s,s)); pins.setMatrixAt(i,M4); M4.compose(a.b.clone().addScaledVector(UP,95),IQ,V(1,s,1)); stems.setMatrixAt(i,M4); } else { pins.setMatrixAt(i,ZERO); stems.setMatrixAt(i,ZERO); } }
    heads.instanceMatrix.needsUpdate=pins.instanceMatrix.needsUpdate=stems.instanceMatrix.needsUpdate=true;
    const f=clamp((ts-o.sendFade)/1.2); lineM.opacity=.55-.47*f; pinM.color.copy(cPin).lerp(cGrey,f); };
  setSend(-1);

  // ---- paid burst
  const iPaid=idx('paid'), f7=frame(S0+Math.max(0,iPaid)*SP), NB=170, burst=new THREE.InstancedMesh(new THREE.BoxGeometry(36,36,36),new THREE.MeshBasicMaterial({color:GREEN}),NB), bV=[], bSrc=loc(f7,900,gy+260,-900); burst.frustumCulled=false; scene.add(burst);
  for(let i=0;i<NB;i++) bV.push(V(0,0,0).addScaledVector(f7.T,(rnd()-.5)*2600).addScaledVector(UP,1100+rnd()*1700).addScaledVector(f7.n,(rnd()-.2)*1500));
  let tPaid=-1; const setBurst=tb=>{ for(let i=0;i<NB;i++){ if(tb<0||tb>4.2){ burst.setMatrixAt(i,ZERO); continue; } const s=clamp(1.3-tb/3.2); tmp.copy(bSrc).addScaledVector(bV[i],tb).addScaledVector(UP,-900*tb*tb); if(tmp.y<gy+H0+20) tmp.y=gy+H0+20; M4.compose(tmp,IQ,V(s,s,s)); burst.setMatrixAt(i,M4); } burst.instanceMatrix.needsUpdate=true; };

  // ---- the globe (next / close)
  const f8=frame(S0+Math.max(0,iNext)*SP), R=3000, GD=window.GLOBE, rig=new THREE.Group(), spin=new THREE.Group(); let land=null, landAng=null, landCol=null;
  rig.position.copy(loc(f8,0,7000,-9000)); rig.quaternion.copy(basisQ(f8)); rig.add(spin); scene.add(rig); spin.rotation.order='XYZ';
  const ll=(lat,lon,r)=>{ const a=lat*Math.PI/180,b=lon*Math.PI/180; return V(r*Math.cos(a)*Math.sin(b),r*Math.sin(a),r*Math.cos(a)*Math.cos(b)) };
  spin.add(new THREE.Mesh(new THREE.SphereGeometry(R*.992,72,48),new THREE.MeshLambertMaterial({color:0xffffff,fog:false})));
  { const c=document.createElement('canvas'); c.width=c.height=64; const x=c.getContext('2d'); x.fillStyle='#fff'; x.beginPath(); x.arc(32,32,28,0,7); x.fill(); const dot=new THREE.CanvasTexture(c);
    const FIN=ll(62.5,25.5,1);
    if(GD&&GD.land){ const n=GD.land.length, P=new Float32Array(n*3); landCol=new Float32Array(n*3); landAng=new Float32Array(n); for(let i=0;i<n;i++){ const v=ll(GD.land[i][0],GD.land[i][1],1); landAng[i]=v.angleTo(FIN); P[i*3]=v.x*R; P[i*3+1]=v.y*R; P[i*3+2]=v.z*R; } const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(P,3)); g.setAttribute('color',new THREE.BufferAttribute(landCol,3)); land=new THREE.Points(g,new THREE.PointsMaterial({size:46,map:dot,alphaTest:.5,vertexColors:true,fog:false})); spin.add(land); }
    const P=GD&&GD.pins||{};
    if(P.mail&&P.mail.length){ const A=[]; for(const p of P.mail){ const v=ll(p[0],p[1],R*1.004); A.push(v.x,v.y,v.z); } const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(A,3)); spin.add(new THREE.Points(g,new THREE.PointsMaterial({size:40,map:dot,alphaTest:.5,color:INK,fog:false}))); }
    const balls=(arr,col,r)=>{ if(!arr||!arr.length) return; const m=new THREE.InstancedMesh(new THREE.SphereGeometry(r,12,10),new THREE.MeshBasicMaterial({color:col,fog:false}),arr.length); arr.forEach((p,i)=>{ M4.compose(ll(p[0],p[1],R*1.012),IQ,V(1,1,1)); m.setMatrixAt(i,M4); }); spin.add(m); };
    balls(P.hi,INK,40); balls(P.orders,GREEN,34);
    if(GD&&GD.route){ const A=GD.route.map(p=>ll(p[0],p[1],R*1.01)); spin.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(A),new THREE.LineBasicMaterial({color:INK,fog:false}))); } }
  const cG=new THREE.Color(0xC7CCD4), cR=new THREE.Color(RED), cK=new THREE.Color(INK);
  const setGlobe=(tk,tc)=>{ const lon=tc>=0?(-14-tc*1.2):(22-Math.min(tk,30)*2.4); spin.rotation.x=.6; spin.rotation.y=-lon*Math.PI/180; if(!land) return; const th=tk<0?0:(.04+tk*.085+(tc>0?tc*.45:0)); for(let i=0;i<landAng.length;i++){ const a=landAng[i], c=a<th?(a>th-.05?cK:cR):cG; landCol[i*3]=c.r; landCol[i*3+1]=c.g; landCol[i*3+2]=c.b; } land.geometry.attributes.color.needsUpdate=true; };

  // ---- poses + DOM objects in the world
  const poses=beats.map((b,i)=>{ const f=frame(sOf(i)), cc=CAMS[b.id]||{}, p=loc(f,...(cc.c||[0,0,D0])), t=loc(f,...(cc.t||[0,0,0])); return {p,q:new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(p,t,UP)),full:!!b.full} });
  beats.forEach((b,i)=>{ const P=poses[i], fwd=V(0,0,-1).applyQuaternion(P.q);
    b.objs=b.els.map(el=>{ const d=el.dataset, w=el.offsetWidth, h=el.offsetHeight, obj=new CSS3DObject(el); let k;
      if(d.w&&anchors[d.w]){ const a=anchors[d.w]; k=a.clone().sub(P.p).dot(fwd)/D0*(+d.s||1); obj.position.copy(a); }
      else { let cx,cy,z; if(d.l){ const a=d.l.split(',').map(Number); cx=a[0]+w/2; cy=a[1]+h/2; z=a[2]||0; } else { const a=(d.p||'960,540,0').split(',').map(Number); cx=a[0]; cy=a[1]; z=a[2]||0; } k=(D0-z)/D0; obj.position.set((cx-960)*k,-(cy-540)*k,-(D0-z)).applyQuaternion(P.q).add(P.p); k*=(+d.s||1); }
      obj.quaternion.copy(P.q); if(d.r){ const a=d.r.split(',').map(Number); obj.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((a[1]||0)*Math.PI/180,a[0]*Math.PI/180,0,'YXZ'))); }
      obj.scale.setScalar(k); obj.visible=false; cssScene.add(obj); return obj; }); });

  // ---- state + loop
  let cur=-1, prev=-1, fl=null, hideAt=0, onT=0, tBeat=0, tNight=-1, tSend=-1, tNext=-1, tClose=-1, last=performance.now();
  function go(i,instant){ if(i===cur||i<0||i>=beats.length) return; const now=performance.now(); if(prev>=0&&prev!==i) beats[prev].objs.forEach(x=>{x.visible=false});
    prev=cur; cur=i; tBeat=now; if(prev>=0){ beats[prev].objs.forEach(x=>x.element.classList.remove('on')); hideAt=now+(instant?0:950); }
    beats[i].objs.forEach(x=>{x.visible=true}); clearTimeout(onT); onT=setTimeout(()=>beats[i].objs.forEach(x=>x.element.classList.add('on')),instant?40:o.onDelay);
    const P=poses[i]; if(instant||prev<0){ cam.position.copy(P.p); cam.quaternion.copy(P.q); fl=null; sTrain=trainS(i); }
    else { const a=cam.position.clone(), dist=a.distanceTo(P.p); fl={t0:now,dur:1350+Math.min(650,dist*.05),a,qa:cam.quaternion.clone(),b:P.p,qb:P.q,sa:sTrain,sb:trainS(i),m:a.clone().add(P.p).multiplyScalar(.5).addScaledVector(UP,200+dist*.06),kick:Math.min(1,dist/7000)}; }
    const t=now/1000; tNight=(iNight>=0&&i>=iNight)?(tNight<0||instant?(instant&&i>iNight?t-20:t+ (instant?0:.9)):tNight):-1; tSend=(iSend>=0&&i>=iSend)?(tSend<0||instant?(i>iSend?t-40:t+(instant?0:1)):tSend):-1; tNext=(iNext>=0&&i>=iNext)?(tNext<0?t+(instant?0:1):tNext):-1; tClose=(i===iClose)?t+.6:-1; tPaid=(i===iPaid)?t+o.paidAt:-1; }
  function tick(now){ requestAnimationFrame(tick); const dt=Math.min(.05,(now-last)/1000); last=now; const t=now/1000; if(cur<0) return;
    if(prev>=0&&prev!==cur&&now>hideAt){ beats[prev].objs.forEach(x=>{x.visible=false}); }
    const P=poses[cur]; let fov=FOV;
    if(fl){ const p=clamp((now-fl.t0)/fl.dur), e=ease(p); bez(fl.a,fl.m,fl.b,e,cam.position); cam.quaternion.slerpQuaternions(fl.qa,fl.qb,e); sTrain=fl.sa+(fl.sb-fl.sa)*e; fov=FOV+13*Math.sin(Math.PI*p)*fl.kick; cam.quaternion.multiply(tmpQ.setFromAxisAngle(ZAX,Math.sin(Math.PI*2*p)*.075*fl.kick)); if(p>=1){ fl=null; tBeat=now; } }
    else if(!o.still){ const tt=(now-tBeat)/1000, k=P.full?0:1; tmp.set(Math.sin(tt*.33)*60*k,Math.sin(tt*.26+1)*24*k,(P.full?0:34)-Math.min(tt,14)*(P.full?2.5:5)).applyQuaternion(P.q); cam.position.copy(P.p).add(tmp); cam.quaternion.copy(P.q); if(iNext>=0&&cur>=iNext) sTrain=Math.min(L-9000,sTrain+dt*1400); }
    if(cam.fov!==fov){ cam.fov=fov; cam.updateProjectionMatrix(); }
    if(gl){ placeTrain();
    const tn=tNight<0?-1:t-tNight; if(tn<4.5||tn<0) setUnits(tn);
    if(tn>1.2&&cur<=iSend+1){ const pb=clamp((tn-1.2)/3)*.86; for(let k=0;k<26;k++){ const i=Math.floor(Math.random()*798), r=Math.random(); cores.setColorAt(i,r<pb?(Math.random()<.05?cHot:cBusy):cIdle); } cores.instanceColor.needsUpdate=true; }
    { const on=cur===iNight&&tn>2; for(let i=0;i<cardD.length;i++){ const c=cardD[i]; if(!on){ cards.setMatrixAt(i,ZERO); continue; } const p=((t/c.per)+c.ph)%1, s=Math.sin(Math.PI*p); bez(c.a,c.m,c.b,p,tmp); M4.compose(tmp,q2,V(s,s,s)); cards.setMatrixAt(i,M4); } cards.instanceMatrix.needsUpdate=true; }
    setSend(tSend<0?-1:t-tSend); setBurst(tPaid<0?-1:t-tPaid);
    if(cur>=iNext-1) setGlobe(tNext<0?-1:Math.max(0,t-tNext),tClose<0?-1:Math.max(0,t-tClose));
    gl.render(scene,cam); } css.render(cssScene,cam); }
  cam.position.copy(poses[0].p); cam.quaternion.copy(poses[0].q); placeTrain(); requestAnimationFrame(tick);
  return { go, setPR:p=>{ if(gl){ gl.setPixelRatio(p); gl.setSize(1920,1080,false); } }, D0 };
}
window.WORLD={init};
