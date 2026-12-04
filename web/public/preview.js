// Buyer page: events, sound, the format switch and the unlock reveal.
(function(){
var G=window.GL,$=function(s){return document.querySelector(s)};
var q=new URLSearchParams(location.search);
var sess;try{sess=localStorage.gl_s||(localStorage.gl_s=Math.random().toString(36).slice(2)+Date.now().toString(36))}catch(e){sess=Math.random().toString(36).slice(2)}
var isTest=q.get('r')!=='1';var tq='t='+encodeURIComponent(G.t||'');
function ev(type,value){var b=JSON.stringify({slug:G.slug,t:G.t,type:type,value:value,session:sess,at:new Date().toISOString(),test:isTest});
  if(navigator.sendBeacon)navigator.sendBeacon('/api/events',b);else fetch('/api/events',{method:'POST',body:b,keepalive:true});
  // the same event to PostHog (ph.js), under the names the owner site uses (frontend/src/analytics.ts)
  try{if(window.posthog)posthog.capture(PH[type]||type,{slug:G.slug,value:value==null?null:value,pct:type==='progress'?value:undefined,private_link:!isTest,gl_session:sess})}catch(e){}}
var PH={open:'buyer_page_opened',play:'film_play',progress:'film_progress',complete:'film_complete',checkout_start:'buy_clicked',download:'film_downloaded'};
var body=document.body,frame=$('#frame'),wm=$('#wm'),clean=$('#clean'),prog=$('#prog');
var isVid=wm&&wm.tagName==='VIDEO';
var fmt='v',unlock=null;
var active=function(){return body.classList.contains('paid')&&clean.src?clean:wm};
ev('open');
var played=false,marks={},lastT=0;
function onTime(e){var v=e.target;if(v!==active()||!v.duration)return;var p=v.currentTime/v.duration;prog.style.width=(p*100).toFixed(2)+'%';
  [25,50,75].forEach(function(m){if(p*100>=m&&!marks[m]){marks[m]=1;ev('progress',m)}});
  if(v.currentTime<lastT-1&&lastT/v.duration>.9&&!marks.c){marks.c=1;ev('complete')}lastT=v.currentTime;}
if(isVid){wm.addEventListener('playing',function(){if(!played){played=true;ev('play')}});wm.addEventListener('timeupdate',onTime);
  var pr=wm.play();if(pr&&pr.catch)pr.catch(function(){});}
clean.addEventListener('timeupdate',onTime);
function setSound(on){if(!isVid)return;wm.muted=!on;clean.muted=!on;frame.classList.toggle('on',on);var v=active();if(v.paused){var p=v.play();if(p&&p.catch)p.catch(function(){})}}
frame.addEventListener('click',function(){if(!isVid)return;setSound(active().muted)});
// vertical or wide: both previews (and, once paid, both clean films) swap in place
function setFmt(f){if(!G.w||f===fmt)return;fmt=f;var src=G[f];
  document.querySelectorAll('.fmt button').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.f===f))});
  frame.classList.toggle('is-w',f==='w');frame.classList.toggle('is-v',f==='v');marks={};lastT=0;prog.style.width='0';
  if(isVid){wm.poster=src.poster||'';wm.src=src.src;var p=wm.play();if(p&&p.catch)p.catch(function(){})}
  if(unlock&&body.classList.contains('paid')){var s=f==='w'?unlock.stream_wide:unlock.stream;if(s){clean.src=s;var p2=clean.play();if(p2&&p2.catch)p2.catch(function(){})}}}
document.querySelectorAll('.fmt button').forEach(function(b){b.addEventListener('click',function(){setFmt(b.dataset.f)})});
if(isVid&&G.w&&G.w.src)window.addEventListener('load',function(){setTimeout(function(){window.__glWarm=[G.w.src,G.w.poster].map(function(u){return u?fetch(u).then(function(r){return r.blob()}).catch(function(){}):null})},1200)});
document.addEventListener('click',function(e){var a=e.target.closest('a');if(!a)return;
  if(a.dataset.plan){ev('checkout_start',a.dataset.price?Number(a.dataset.price):99);a.href=a.href.split('#')[0]+(a.href.indexOf('?')<0?'?':'&')+'s='+sess;}
  if(a.classList.contains('dl')&&a.getAttribute('href'))ev('download');});
$('#copy').addEventListener('click',function(){navigator.clipboard&&navigator.clipboard.writeText($('#lic').textContent);this.textContent='Copied'});

function fillUnlock(u){unlock=u;$('#lic').textContent=u.license_key||'';
  document.querySelectorAll('.dl').forEach(function(a){var url=u.files[a.dataset.a];if(url){a.href=url;a.hidden=false;a.setAttribute('aria-disabled','false');a.querySelector('.s').textContent='Download';}});
  if(u.files['9:16'])$('#bardl').href=u.files['9:16'];
  $('#paidat').textContent='Paid '+new Date(u.at).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  if(u.receipt_url){$('#receipt').hidden=false;$('#receipt').href=u.receipt_url}
  $('#testpay').hidden=!u.test;}
var revealed=false;
function reveal(animated){return fetch('/api/unlock/'+G.slug+'?'+tq).then(function(r){return r.json()}).then(function(u){
  if(!u.paid)return false;if(u.locked){if(!G.sold)location.replace(location.pathname);return false}fillUnlock(u);if(revealed)return true;revealed=true;body.classList.remove('waiting');
  var stream=fmt==='w'?u.stream_wide:u.stream;
  var finish=function(){body.classList.add('paid');if(isVid&&stream){wm.pause();wm.style.visibility='hidden'}
    if(animated){$('#unl').classList.add('rise');if(matchMedia('(max-width:899px)').matches)setTimeout(function(){$('#unl').scrollIntoView({behavior:'smooth',block:'center'})},900)}};
  if(!stream||!isVid){finish();return true}
  clean.muted=wm.muted;clean.src=stream;
  return new Promise(function(res){var done=false,go=function(){if(done)return;done=true;
    try{clean.currentTime=wm.currentTime}catch(e){}
    var p=clean.play();if(p&&p.catch)p.catch(function(){});
    if(!animated||matchMedia('(prefers-reduced-motion:reduce)').matches){finish();res(true);return}
    var D=1150,E='cubic-bezier(.65,0,.2,1)',sw=$('#sweep'),t0=performance.now();
    (function sync(){if(performance.now()-t0<D+200){if(Math.abs(clean.currentTime-wm.currentTime)>.07)try{clean.currentTime=wm.currentTime+.02}catch(e){}requestAnimationFrame(sync)}})();
    wm.animate([{clipPath:'inset(0 0 0 0)'},{clipPath:'inset(100% 0 0 0)'}],{duration:D,easing:E,fill:'forwards'});
    sw.animate([{top:'0%',opacity:1},{top:'100%',opacity:1,offset:.96},{top:'100%',opacity:0}],{duration:D+60,easing:E,fill:'forwards'});
    setTimeout(function(){finish();res(true)},D*.55);};
    clean.addEventListener('canplay',go,{once:true});setTimeout(go,3500);clean.load();});
});}
if(!G.hasVideo&&!G.paid)setInterval(function(){if(document.hidden)return;fetch('/api/biz/'+G.slug+'?lite=1&'+tq).then(function(r){return r.json()}).then(function(j){if(j&&j.files&&j.files['preview.mp4'])location.reload()}).catch(function(){})},6000);
var back=q.get('paid')==='1'||q.has('checkout_id')||q.has('order_id');
if(G.paid){reveal(back)}
else if(!G.sold){
  if(back)body.classList.add('waiting');
  try{var es=new EventSource('/api/stream?slug='+encodeURIComponent(G.slug)+'&'+tq);es.onmessage=function(m){var d=JSON.parse(m.data);if(d.kind==='paid'){reveal(true)}}}catch(e){}
  var poll=setInterval(function(){if(revealed){clearInterval(poll);return}if(document.hidden)return;reveal(true)},back?1500:4000);
}
// phone: the fixed bar steps aside while the page's own buy button is on screen, so one button shows at a time
var ib=$('.buy .btn');if(ib&&'IntersectionObserver' in window){new IntersectionObserver(function(es){body.classList.toggle('cta-in',es[0].isIntersecting)}).observe(ib)}
// launch price: time left until the code expires
var lf=$('#left');if(lf&&lf.dataset.until){var tick=function(){var ms=Date.parse(lf.dataset.until)-Date.now();if(!(ms>0)){lf.textContent='';return}var h=Math.floor(ms/36e5),m=Math.floor(ms%36e5/6e4);lf.textContent=h+'\u00a0h\u00a0'+(m<10?'0':'')+m+'\u00a0min left. '};tick();setInterval(tick,30000)}
})();
