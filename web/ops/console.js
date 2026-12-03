// Greenlight operator console. One reducer (apply) feeds four views, live through SSE or replayed from the recorded feed.
(function(){
var Q=new URLSearchParams(location.search),$=function(s,r){return (r||document).querySelector(s)},$$=function(s,r){return Array.from((r||document).querySelectorAll(s))};
var esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
var host=function(u){try{return new URL(u).hostname.replace(/^www\./,'')}catch(e){return ''}};
var REPLAY=Number(Q.get('replay')||0),vnow=null;
var now=function(){return vnow||Date.now()};
var S={orders:[],loss:{},biz:{},order:[],fleet:null,learn:null,events:[],sel:{hunt:Q.get('slug'),factory:Q.get('slug')},pin:{hunt:!!Q.get('slug'),factory:!!Q.get('slug')},heroShot:null,view:Q.get('view')||(location.hash||'#hunt').slice(1)};
var STAGES=['dossier','storyboard','shots','edit','published'];
function B(slug){if(!S.biz[slug]){S.biz[slug]={slug:slug,files:{},seen:now()};S.order.push(slug)}return S.biz[slug]}
var M=function(b,p){var f=b.files[p];return f?'/m/'+b.slug+'/'+p+'?v='+f.v:''};
var dirty={};function mark(){for(var i=0;i<arguments.length;i++)dirty[arguments[i]]=1;if(!mark.q){mark.q=1;requestAnimationFrame(flush)}}
function flush(){mark.q=0;var d=dirty;dirty={};if(d.counts)rCounts();if(d.found)rFound();if(d.dossier)rDossier();if(d.jobs)rJobs();if(d.stage)rStage();if(d.fleet)rFleet();if(d.wall)rWall();if(d.learn)rLearn()}

// ---------- reducer ----------
function apply(r,live){var b;switch(r.kind){
 case 'dossier':b=B(r.slug);var isNew=!b.dossier;b.dossier=r.data;b.standin=!!r.data.standin||b.standin;if(live){b.fresh=performance.now();var cur=S.biz[S.sel.hunt];
     // the panel follows the hunt, but only to dossiers worth reading (2+ review quotes, 2+ snapshots), and holds each for a few seconds
     if(!S.pin.hunt&&!isSponsor(b)&&(!cur||!cur.dossier||(rich(r.data)&&(!rich(cur.dossier)||performance.now()-huntSelAt>6000)))){if(S.sel.hunt!==r.slug){S.sel.hunt=r.slug;huntSelAt=performance.now()}}}
   else if(!S.sel.hunt&&!isSponsor(b))S.sel.hunt=r.slug;if(!isSponsor(b))pinFor(b,live&&isNew);mark('found','dossier','counts','jobs','learn');break;
 case 'storyboard':b=B(r.slug);b.storyboard=r.data;mark('stage','jobs');break;
 case 'status':b=B(r.slug);b.status=r.data;b.touched=r.at||now();if(live&&!S.pin.factory&&!isSponsor(b)&&b.dossier&&(r.data.stage==='shots'||r.data.stage==='edit')&&performance.now()-facSelAt>9000){var fc=S.biz[S.sel.factory];if(S.sel.factory!==r.slug&&(!fc||!hasPair(fc)||hasPair(b))){S.sel.factory=r.slug;facSelAt=performance.now();S.heroShot=null;mark('stage')}}mark('jobs','counts','learn');break;
 case 'file':if(r.slug&&r.slug[0]==='_'){mark('learn');break}b=B(r.slug);b.files[r.data.path]={size:r.data.size,v:r.data.v,at:r.at||now(),live:live};b.touched=r.at||now();
   if(/^(shots|blockout|audio)\//.test(r.data.path)||r.data.path==='peaks.json'){if(S.sel.factory===r.slug)mark('stage')}
   if(/^(tile|preview)\.mp4$|^poster/.test(r.data.path))mark('wall','counts');if(/^thumbs\//.test(r.data.path)&&S.sel.hunt===r.slug)mark('dossier');mark('jobs');break;
 case 'paid':b=B(r.slug);if(r.data&&r.data.aspects)break;b.paid={test:r.data.test,at:r.at};mark('wall','counts','learn');break;
 case 'event':S.events.push(r.data);if(S.events.length>4000)S.events.shift();mark('learn');break;
 case 'unpaid':b=S.biz[r.slug];if(b){b.paid=null;mark('wall','counts','learn')}break;
 case 'monitor':if(live&&r.data&&(r.data.title||r.data.url))toast('Keenable monitor: <b>'+esc(r.data.title||hostOf(r.data.url))+'</b>'+(r.data.topic?' · '+esc(r.data.topic):''));break;
 case 'fleet':S.fleet=r.data;mark('fleet');break;
 case 'learn':S.learn=r.data;mark('learn');break;
 case 'order':var od=r.data||{};S.orders=S.orders.filter(function(o){return o.id!==od.id});if(!od.gone){S.orders.unshift(od);if(live&&od.status==='queued')toast('An agent ordered an ad for <b>'+esc(hostOf(od.url))+'</b> over the API and paid with a CREEM credit'+(od.sandbox?' <span class="flag">CREEM sandbox</span>':''))}mark('jobs');break;
 case 'gone':if(S.biz[r.slug]){var m=S.biz[r.slug].marker;if(m)m.remove();delete S.biz[r.slug];S.order=S.order.filter(function(x){return x!==r.slug});var t=$('.tile[data-slug="'+r.slug+'"]');if(t)t.remove();mark('found','dossier','jobs','stage','wall','counts','learn')}break;
}}
var list=function(){return S.order.map(function(s){return S.biz[s]})};
var real=function(){var l=list();var r=l.filter(function(b){return !b.standin});return r.length?r:l};
var published=function(b){return !!b.files['preview.mp4']};
// Sponsor ads (kind tech) live on the Wall only: out of Hunt, the counts, the Factory list and the funnel.
var isSponsor=function(b){var d=b.dossier;return !!d&&(d.kind==='tech'||d.segment==='tech-launch')};
var smb=function(){return real().filter(function(b){return !isSponsor(b)})};
var goodQ=function(d){return (d.reviews||[]).filter(function(r){return r.quote&&r.quote.length>30})};
var rich=function(d){return !!d&&goodQ(d).length>=2&&(d.history||[]).length>=2};
var richness=function(d){var ads=(d.competitor_ads||[]).reduce(function(a,x){return Math.max(a,x.days_running||0)},0);return (rich(d)?1000:0)+(ads>=200?300:0)+Math.min(goodQ(d).length,5)*20+Math.min((d.history||[]).length,5)*20+((d.signals&&d.signals.score)||0)};
var huntSelAt=0,facSelAt=0;
function hasPair(b){return Object.keys(b.files).some(function(k){var m=/^shots\/(.+)\.blockout-ltx\.mp4$/.exec(k);return m&&(b.files['blockout/'+m[1]+'/blockout.mp4']||b.files['blockout/'+m[1]+'.mp4'])})}

// ---------- top bar ----------
function rCounts(){var l=smb().filter(function(b){return b.dossier});var prod=l.filter(isLive).length;
 var ads=l.filter(published).length,paid=l.filter(function(b){return b.paid}).length,tp=l.filter(function(b){return b.paid&&b.paid.test}).length;
 $('#counts').innerHTML='<span>Found<b>'+l.length+'</b></span><span>In production<b>'+prod+'</b></span><span>Ads finished<b>'+ads+'</b></span><span class="'+(paid?'go':'')+'">Greenlit<b>'+paid+'</b>'+(tp?'<em class="flag">'+(tp===paid?'test payments':tp+' test')+'</em>':'')+'</span>';}
function tick(){var d=new Date(now());$('#clock').textContent=d.toLocaleTimeString('en-GB',{timeZone:'Europe/Helsinki'})+' EET';
 $$('.job .t[data-s]').forEach(function(e){e.textContent=clock((now()-Number(e.dataset.s))/1000)});}
var clock=function(s){s=Math.max(0,Math.round(s));return Math.floor(s/60)+':'+('0'+s%60).slice(-2)};
function setView(v){if(['hunt','factory','wall','learning'].indexOf(v)<0)v='hunt';S.view=v;$$('.view').forEach(function(e){e.classList.toggle('on',e.id==='v-'+v)});$$('#tabs button').forEach(function(e){e.classList.toggle('on',e.dataset.view===v)});
 if(!REPLAY&&!Q.get('view'))history.replaceState(null,'','#'+v);if(v==='hunt'&&map)setTimeout(function(){map.resize()},0);if(v==='wall'){layoutWall();pumpWall()}else stopWall();mark('found','dossier','jobs','stage','fleet','wall','learn');}
$('#tabs').addEventListener('click',function(e){var b=e.target.closest('button');if(b)setView(b.dataset.view)});
addEventListener('keydown',function(e){if(e.target.tagName==='INPUT')return;var i='1234'.indexOf(e.key);if(i>=0)setView(['hunt','factory','wall','learning'][i]);if(e.key==='Escape')closePlayer();if((e.key==='s'||e.key==='S')&&S.view==='wall')spot()});

// ---------- Hunt ----------
var map=null,mapReady=false,pendingPins=[];
function initMap(){if(!window.maplibregl)return;var T='https://tiles.openfreemap.org/';
 var road=function(id,cls,w,col,minz){return {id:id,type:'line',source:'o','source-layer':'transportation',minzoom:minz||0,filter:['in','class'].concat(cls),paint:{'line-color':col,'line-width':['interpolate',['exponential',1.6],['zoom'],10,w*.5,14,w*2,17,w*8]},layout:{'line-cap':'round','line-join':'round'}}};
 try{map=new maplibregl.Map({container:'map',center:[24.94,60.18],zoom:11.7,attributionControl:{compact:false},fadeDuration:0,style:{version:8,glyphs:T+'fonts/{fontstack}/{range}.pbf',sources:{o:{type:'vector',url:T+'planet',attribution:'OpenFreeMap © OpenMapTiles, data © OpenStreetMap'}},layers:[
  {id:'bg',type:'background',paint:{'background-color':'#141917'}},
  {id:'park',type:'fill',source:'o','source-layer':'landcover',filter:['in','class','wood','grass'],paint:{'fill-color':'#151C18'}},
  {id:'water',type:'fill',source:'o','source-layer':'water',paint:{'fill-color':'#080A09'}},
  {id:'bld',type:'fill',source:'o','source-layer':'building',minzoom:13,paint:{'fill-color':'#1B211E','fill-opacity':['interpolate',['linear'],['zoom'],13,0,14.5,1]}},
  road('r3',['minor','service'],.5,'#242B27',12),road('r2',['tertiary','secondary'],.9,'#2E3732'),road('r1',['primary','trunk','motorway'],1.3,'#3D4842'),
  {id:'rail',type:'line',source:'o','source-layer':'transportation',filter:['==','class','rail'],paint:{'line-color':'#2A322D','line-width':1,'line-dasharray':[3,3]}},
  {id:'pl',type:'symbol',source:'o','source-layer':'place',filter:['in','class','suburb','neighbourhood','quarter','island'],minzoom:11,layout:{'text-field':['coalesce',['get','name:latin'],['get','name']],'text-font':['Noto Sans Regular'],'text-size':10.5,'text-transform':'uppercase','text-letter-spacing':.14,'text-max-width':7},paint:{'text-color':'#737A74','text-halo-color':'#0B0D0C','text-halo-width':1.2}}
 ]}});
 map.dragRotate.disable();map.setPadding({left:340,right:620,top:0,bottom:0});
 map.on('load',function(){mapReady=true;pendingPins.forEach(function(p){addPin(p[0],p[1])});pendingPins=[]});
 map.on('error',function(){});}catch(e){map=null}}
function pinFor(b,drop){var d=b.dossier;if(!d||d.lat==null||d.lon==null)return;if(b.marker){b.marker.setLngLat([d.lon,d.lat]);return}if(!map)return;if(!mapReady){pendingPins.push([b,drop]);return}addPin(b,drop)}
var pinStagger=0;
function addPin(b,drop){if(b.marker||!S.biz[b.slug])return;var d=b.dossier,el=document.createElement('div');el.className='pin';el.title=d.name;
 var go=function(){el.classList.add('drop')};if(drop)go();else{el.style.opacity=0;setTimeout(function(){el.style.opacity='';go()},120+(pinStagger++)*70)}
 el.addEventListener('click',function(){S.sel.hunt=b.slug;S.pin.hunt=true;mark('found','dossier')});
 b.marker=new maplibregl.Marker({element:el}).setLngLat([d.lon,d.lat]).addTo(map);b.pinEl=el;}
function rFound(){var l=smb().filter(function(b){return b.dossier}).slice().reverse();
 $('#found').innerHTML='<div class="sec-h"><span class="lbl">Found by the hunter <b>'+l.length+'</b></span><span class="lbl">score</span></div><ol>'+l.map(function(b){var d=b.dossier;return '<li data-slug="'+esc(b.slug)+'" class="'+(S.sel.hunt===b.slug?'on':'')+(b.fresh&&performance.now()-b.fresh<1500?' new':'')+'"><i></i><div><div class="n">'+esc(d.name)+(b.standin?' <span class="flag">stand-in</span>':'')+'</div><div class="s">'+esc(d.segment||'')+(d.city?' · '+esc(d.city):'')+'</div></div><span class="sc">'+esc(d.signals&&d.signals.score!=null?d.signals.score:'')+'</span></li>'}).join('')+'</ol>'+(l.length?'':'<p class="empty" style="padding:0 20px">Nothing found yet. Pins drop here as the hunter finishes each dossier.</p>');
 list().forEach(function(b){if(b.pinEl){var on=S.sel.hunt===b.slug;b.pinEl.classList.toggle('on',on);b.pinEl.parentNode&&(b.pinEl.style.zIndex=on?5:1);var lab=b.pinEl.querySelector('.pinlab');if(on&&!lab){lab=document.createElement('span');lab.className='pinlab';lab.textContent=b.dossier.name;b.pinEl.appendChild(lab)}else if(!on&&lab)lab.remove()}});}
$('#found').addEventListener('click',function(e){var li=e.target.closest('li');if(li){S.sel.hunt=li.dataset.slug;S.pin.hunt=true;var b=S.biz[li.dataset.slug];if(b&&b.fresh)b.fresh=0;mark('found','dossier');fly(b)}});
function fly(b){if(map&&b&&b.dossier&&b.dossier.lat!=null)map.easeTo({center:[b.dossier.lon,b.dossier.lat],zoom:Math.max(map.getZoom(),12.6),duration:900})}
function fitPins(){if(!map)return;var pts=list().filter(function(b){var d=b.dossier;return d&&d.lat>60.05&&d.lat<60.42&&d.lon>24.5&&d.lon<25.35});if(pts.length<2)return;var bb=new maplibregl.LngLatBounds();pts.forEach(function(b){bb.extend([b.dossier.lon,b.dossier.lat])});map.fitBounds(bb,{padding:{left:90,right:90,top:90,bottom:90},maxZoom:12.6,duration:0})}
var dSig='';
function rdAt(d){return d&&d.created_at?'at '+new Date(d.created_at).toLocaleTimeString('en-GB',{timeZone:'Europe/Helsinki',hour:'2-digit',minute:'2-digit'}):'today'}
function rDossier(){var b=S.biz[S.sel.hunt],el=$('#dossier');if(!b||!b.dossier){el.innerHTML='<p class="empty">Pick a business to read its dossier.</p>';dSig='';return}
 var d=b.dossier,sig=b.slug+'|'+(d.created_at||'')+'|'+(d.reviews||[]).length+'|'+(d.history||[]).length+'|'+Object.keys(b.files).filter(function(k){return /^thumbs/.test(k)}).length;if(sig===dSig)return;var fresh=dSig.split('|')[0]!==b.slug||b.fresh&&performance.now()-b.fresh<2500;dSig=sig;
 var i=0,I=function(){return ' style="--i:'+(i++)+'"'},h='';
 var revs=goodQ(d).slice().sort(function(a,c){return (c.ad_safe?1:0)-(a.ad_safe?1:0)}).slice(0,3);
 var ads=(d.competitor_ads||[]).slice().sort(function(a,c){return (c.days_running||0)-(a.days_running||0)}).slice(0,3);
 var hist=(d.history||[]).slice().sort(function(a,c){return a.as_of<c.as_of?-1:1});if(hist.length>5){var st=(hist.length-1)/4;hist=[0,1,2,3,4].map(function(k){return hist[Math.round(k*st)]})}
 var own=d.own_ads||{},sg=d.signals||{};
 h+='<div class="d-head"'+I()+'><div><h2>'+esc(d.name)+'</h2><p class="one">'+esc(d.one_liner||'')+'</p><div class="meta"><a class="host" href="'+esc(d.url)+'" target="_blank" rel="noopener">'+esc(host(d.url))+'</a><span class="host">'+esc(d.segment||'')+'</span>'+(d.city?'<span class="host">'+esc(d.city)+'</span>':'')+(b.standin?'<span class="flag">stand-in test data</span>':'')+'</div></div>'+(sg.score!=null?'<div class="d-score"><b>'+esc(sg.score)+'</b><span class="lbl">likely to buy</span></div>':'')+'</div>';
 if(own.running!=null)h+='<div class="d-sec d-stat"'+I()+'><b>'+esc(own.running)+'</b><p>'+(own.has_video_ads?'ads running, some with video':'video ads running')+'<br><a class="host" href="'+esc(own.source_url||'#')+'" target="_blank" rel="noopener">Meta Ad Library, read '+rdAt(d)+'</a></p></div>';
 if(revs.length)h+='<div class="d-sec"'+I()+'><div class="sec-h"><span class="lbl">What customers say'+(sg.review_count?' <b>'+esc(sg.review_count)+' reviews'+(sg.rating?', '+esc(sg.rating)+'/5':'')+'</b>':'')+'</span></div><div class="d-q">'+revs.map(function(r){return '<div><blockquote>'+esc(r.quote)+'</blockquote><div class="src">'+(r.author?'<span>'+esc(r.author)+'</span>':'')+'<a class="host" href="'+esc(r.source_url)+'" target="_blank" rel="noopener">'+esc(host(r.source_url)||r.source)+'</a></div></div>'}).join('')+'</div></div>';
 if(ads.length)h+='<div class="d-sec"'+I()+'><div class="sec-h"><span class="lbl">Competitor ads that keep running</span></div><ul class="d-ads">'+ads.map(function(a){var th=a.image?'thumbs/'+String(a.image).split('/').pop().replace(/\.\w+$/,'')+'.jpg':'';return '<li'+(th&&b.files[th]?' class="cr"':'')+'><b>'+(a.days_running!=null?esc(a.days_running)+' days':'running')+'</b><span><a class="adv" href="'+esc(a.source_url||'#')+'" target="_blank" rel="noopener">'+esc(a.advertiser)+'</a>'+(a.text?': '+esc(a.text):a.sells?' · '+esc(a.sells):'')+(a.format?' · '+esc(a.format):'')+'</span>'+(th&&b.files[th]?'<img src="'+M(b,th)+'" alt="">':'')+'</li>'}).join('')+'</ul></div>';
 if(hist.length)h+='<div class="d-sec"'+I()+'><div class="sec-h"><span class="lbl">Time Machine: their homepage over the years</span></div><ol class="tm">'+hist.map(function(x){return '<li><b>'+esc(String(x.as_of).slice(0,4))+'</b><span>'+esc(x.headline||x.note||'')+'</span></li>'}).join('')+'</ol></div>';
 var ph=Object.keys(b.files).filter(function(k){return /^thumbs\/.*\.jpg$/.test(k)&&!/screenshot|compad/.test(k)}).slice(0,5);
 if(ph.length)h+='<div class="d-sec"'+I()+'><div class="sec-h"><span class="lbl">Their own photos, the raw material</span></div><div class="d-ph">'+ph.map(function(p){return '<img src="'+M(b,p)+'" alt="">'}).join('')+'</div></div>';
 if(sg.why&&sg.why.length)h+='<div class="d-sec"'+I()+'><div class="sec-h"><span class="lbl">Why they might buy</span></div><ul class="d-ads">'+sg.why.slice(0,4).map(function(w){return '<li style="grid-template-columns:1fr"><span style="white-space:normal">'+esc(w)+'</span></li>'}).join('')+'</ul></div>';
 var k=d.keenable||{};h+='<div class="d-foot"'+I()+'><span>Keenable <b>'+esc(k.calls||0)+' calls</b></span>'+(k.seconds?'<span><b>'+esc(Math.round(k.seconds))+' s</b> to read</span>':'')+(k.cost_usd!=null?'<span><b>$'+esc(Number(k.cost_usd).toFixed(3))+'</b></span>':'')+'<span>'+esc((k.features||[]).join(', '))+'</span><span><b>'+(d.evidence||[]).length+'</b> sources kept</span></div>';
 el.classList.remove('fill');el.innerHTML=h;el.scrollTop=0;if(fresh){void el.offsetWidth;el.classList.add('fill')}
 }

// ---------- Factory ----------
function stageIdx(b){var st=b.status&&b.status.stage;if(published(b)&&(!st||st==='published'))return 5;if(!st||st==='queued')return b.storyboard?2:b.dossier?1:0;if(st==='failed')return -1;return STAGES.indexOf(st)+(st==='published'?1:0)}
function hostOf(u){try{return new URL(u).hostname.replace(/^www\./,'')}catch(e){return String(u||'')}}
var toastT=0;function toast(html){var t=$('#toast');if(!t){t=document.createElement('div');t.id='toast';document.body.appendChild(t)}t.innerHTML='<i></i><span>'+html+'</span>';t.classList.remove('on');void t.offsetWidth;t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(function(){t.classList.remove('on')},7000)}
function ordersHtml(){if(!S.orders.length)return '';return '<div class="ords"><div class="sec-h"><span class="lbl">Ordered by agents over the API <b>'+S.orders.length+'</b></span></div>'+S.orders.slice(0,4).map(function(o){var b=o.slug&&S.biz[o.slug];return '<div class="ord"><span class="n">'+esc(b&&b.dossier?b.dossier.name:hostOf(o.url))+'</span><span class="st">'+esc(o.status||'')+'</span><span class="s">'+esc(o.agent||'agent')+' · 1 CREEM credit'+(o.sandbox?' (sandbox)':'')+'</span></div>'}).join('')+'</div>'}
function rJobs(){var l=smb().filter(function(b){return b.dossier});
 l.sort(function(a,c){var la=isLive(a),lc=isLive(c);if(la!==lc)return la?-1:1;return (c.touched||c.seen)-(a.touched||a.seen)});
 if(!S.sel.factory&&l.length){var hasShots=function(b){return Object.keys(b.files).some(function(k){return /^shots\//.test(k)})};S.sel.factory=(l.filter(function(b){return b.storyboard&&hasPair(b)&&published(b)})[0]||l.filter(function(b){return b.storyboard&&hasPair(b)})[0]||l.filter(function(b){return b.storyboard&&hasShots(b)})[0]||l.filter(function(b){return b.storyboard})[0]||l[0]).slug;mark('stage')}
 var nlive=l.filter(isLive).length;
 $('#jobs').innerHTML=ordersHtml()+'<div class="sec-h"><span class="lbl">Ads in production <b>'+nlive+'</b></span><span class="lbl">clock</span></div>'+l.map(function(b){var st=b.status||{},i=stageIdx(b),live=isLive(b),name=b.dossier?b.dossier.name:b.slug;
  var total=Object.keys(st.timings_s||{}).reduce(function(a,k){return a+(+st.timings_s[k]||0)},0),started=st.started_at?Date.parse(st.started_at):0;
  var t=live&&started?'<span class="t" data-s="'+started+'">'+clock((now()-started)/1000)+'</span>':'<span class="t">'+(total?clock(total):started&&st.updated_at?clock((Date.parse(st.updated_at)-started)/1000):'')+'</span>';
  var cost=Object.keys(st.costs_usd||{}).reduce(function(a,k){return a+(+st.costs_usd[k]||0)},0);
  return '<div class="job'+(S.sel.factory===b.slug?' on':'')+(live?' live':'')+'" data-slug="'+esc(b.slug)+'"><span class="n">'+esc(name)+(b.standin?' <span class="flag">stand-in</span>':'')+'</span>'+t+'<span class="track">'+STAGES.map(function(s,k){return '<i class="'+(i<0&&k===0?'f':k<i?'d':k===i&&live?'c':'')+'"></i>'}).join('')+'</span><span class="s"><span>'+esc(i<0?'failed'+(st.error?': '+String(st.error).slice(0,40):''):i>=5?'published':(st.substage||st.stage||(b.storyboard?'storyboard ready':'dossier ready')))+(st.shots_total?' · shots '+(st.shots_done||0)+'/'+st.shots_total:'')+'</span><span>'+(cost?'$'+cost.toFixed(2):'')+'</span></span></div>'}).join('')+(l.length?'':'<p class="empty" style="padding:0 20px">No jobs yet.</p>');}
function isLive(b){var st=b.status&&b.status.stage;return !!st&&st!=='published'&&st!=='failed'&&st!=='queued'&&!(published(b)&&st==='edit'&&false)}
$('#jobs').addEventListener('click',function(e){var j=e.target.closest('.job');if(j){S.sel.factory=j.dataset.slug;S.pin.factory=true;S.heroShot=null;mark('jobs','stage')}});
var stSig='',aux={};
function loadAux(b,p){var k=b.slug+'/'+p+'/'+(b.files[p]?b.files[p].v:0);if(aux[k]!==undefined)return aux[k];if(!b.files[p])return null;aux[k]=null;fetch(M(b,p)).then(function(r){return r.json()}).then(function(j){aux[k]=j;stSig='';mark('stage')}).catch(function(){});return null}
function rStage(){var b=S.biz[S.sel.factory],el=$('#stage');if(!b){el.innerHTML='<p class="empty">Jobs appear here when the pipeline starts an ad.</p>';stSig='';return}
 var sb=b.storyboard||{},shots=sb.shots||[],d=b.dossier||{};
 var music=loadAux(b,'audio/music.json'),grid=loadAux(b,'audio/grid.json'),mix=loadAux(b,'audio/mix.json'),peaks=loadAux(b,'peaks.json');
 var fileOf=function(s){return b.files['shots/'+s.id+'.mp4']?'shots/'+s.id+'.mp4':null},blockOf=function(s){return b.files['blockout/'+s.id+'/blockout.mp4']?'blockout/'+s.id+'/blockout.mp4':b.files['blockout/'+s.id+'.mp4']?'blockout/'+s.id+'.mp4':null};
 // The wipe needs the take LTX made from that very blockout (shots/<id>.blockout-ltx.mp4): the board may have moved the shot to another route since.
 var ltxOf=function(s){var p='shots/'+s.id+'.blockout-ltx.mp4';return b.files[p]?p:null};
 var pairOf=function(s){var k=blockOf(s);if(!k)return null;var f=ltxOf(s)||(s.type==='blockout'&&s.engine!=='remotion'?fileOf(s):null);return f?[k,f]:null};
 var pairs=shots.filter(pairOf);
 var hero=shots.filter(function(s){return s.id===S.heroShot})[0]||pairs[0]||shots.filter(blockOf)[0]||shots.filter(fileOf).slice(-1)[0]||null;var hp=hero&&pairOf(hero);
 var sig=[b.slug,hero&&hero.id,shots.map(function(s){var f=fileOf(s),k=blockOf(s),x=ltxOf(s);return s.id+(f?b.files[f].v:'')+(k?b.files[k].v:'')+(x?b.files[x].v:'')}).join(','),!!music,!!grid,!!peaks,!!mix,(sb.why||[]).length,b.files['preview.mp4']?b.files['preview.mp4'].v:0,b.files['poster.jpg']?1:0].join('|');
 if(sig===stSig)return;var prevSlug=stSig.split('|')[0];stSig=sig;
 var h='<div class="st-top">';
 // hero wipe
 h+='<div class="wipe" id="wipe">';
 if(hp)h+='<video class="b" muted loop playsinline autoplay src="'+M(b,hp[1])+'"></video><video class="a" muted loop playsinline autoplay src="'+M(b,hp[0])+'"></video><i class="wl"></i><span class="tag l">Blender blockout</span><span class="tag r">LTX on Verda · same camera</span>';
 else if(hero&&blockOf(hero))h+='<video class="b" muted loop playsinline autoplay src="'+M(b,blockOf(hero))+'"></video><span class="tag l">Blender blockout</span><span class="tag r" style="color:var(--paper-2)">waiting for LTX</span>';
 else if(hero&&fileOf(hero))h+='<video class="b" muted loop playsinline autoplay src="'+M(b,fileOf(hero))+'"></video><span class="tag r">'+esc(hero.id)+' · '+esc(hero.engine||hero.type)+'</span>';
 else if(b.files['preview.mp4'])h+='<video class="b" muted loop playsinline autoplay src="'+M(b,'preview.mp4')+'" poster="'+M(b,'poster.jpg')+'"></video><span class="tag r">finished ad</span>';
 else h+='<div class="none"><span class="lbl">Shots land here as they render</span></div>';
 h+='</div>';
 // info
 var st=b.status||{},cost=Object.keys(st.costs_usd||{}).reduce(function(a,k){return a+(+st.costs_usd[k]||0)},0),total=Object.keys(st.timings_s||{}).reduce(function(a,k){return a+(+st.timings_s[k]||0)},0);
 h+='<div class="st-info"><div><span class="lbl">'+esc(d.segment||'')+(b.standin?' · <span style="color:var(--warn)">stand-in test data</span>':'')+'</span><h2 style="margin-top:8px">'+esc(d.name||b.slug)+'</h2></div>';
 if(sb.hook)h+='<p class="hook">'+esc(sb.hook)+'</p>';
 if(sb.concept)h+='<p class="concept">'+esc(sb.concept)+'</p>';
 h+='<div class="chips">'+(sb.duration_s?'<span><b>'+esc(sb.duration_s)+' s</b> 9:16</span>':'')+(shots.length?'<span><b>'+shots.filter(fileOf).length+'/'+shots.length+'</b> shots rendered</span>':'')+(sb.model&&sb.model.video?'<span>model <b>'+esc(sb.model.video)+'</b></span>':'')+(sb.model&&sb.model.lora&&sb.model.lora!=='none'?'<span>LoRA <b>'+esc(sb.model.lora)+'</b></span>':'')+(total?'<span>made in <b>'+clock(total)+'</b></span>':'')+(cost?'<span>cost <b>$'+cost.toFixed(2)+'</b></span>':'')+(published(b)?'<a class="host" href="/v/'+esc(b.slug)+'" target="_blank" style="color:var(--go)">open the buyer page</a>':'')+'</div>';
 if((sb.why||[]).length){var evs={};(d.evidence||[]).forEach(function(e){evs[e.id]=e});
  var dropT=music&&music.drop_s!=null?music.drop_s:grid&&grid.drop_s!=null?grid.drop_s:null;
  var agrees=function(w){if(dropT==null)return true;var m=/(\d+(?:\.\d+)?) ?s\)?[^.]{0,40}\bdrop\b|\bdrop\b[^.]{0,40}?(\d+(?:\.\d+)?) ?s\b/i.exec(w.decision||'');return !m||Math.abs(Number(m[1]||m[2])-dropT)<=.3};
  var srcOf=function(w){var id=String(w.evidence_id||''),e=evs[id];if(e)return '<a class="host" href="'+esc(e.source_url)+'" target="_blank" rel="noopener">'+esc(host(e.source_url)||e.source)+'</a>';
   if(id.indexOf('img:')===0){var base=id.split('/').pop().replace(/\.\w+$/,''),t=['thumbs/'+base+'.jpg','thumbs/'+base+'.png'].filter(function(p){return b.files[p]})[0];return '<span class="host ph">'+(t?'<img src="'+M(b,t)+'" alt="">':'')+(/logo/.test(base)?'their logo':'their photo')+'</span>'}
   return '<span class="host">'+esc(id)+'</span>'};
  var wl=sb.why.filter(agrees).filter(function(w){return !/^Shot s\d+:/.test(w.decision||'')});if(wl.length<3)wl=sb.why.filter(agrees);
  h+='<div><div class="sec-h" style="margin-bottom:4px"><span class="lbl">Every decision points at evidence</span></div><ul class="whyl">'+wl.slice(0,6).map(function(w){return '<li><span>'+esc(w.decision)+'</span>'+srcOf(w)+'</li>'}).join('')+'</ul></div>';}
 else if(!b.storyboard)h+='<p class="empty">The director has not written this storyboard yet.</p>';
 h+='</div></div>';
 // shots strip
 h+='<div class="shots">'+shots.map(function(s){var f=fileOf(s),k=blockOf(s),src=f||k,isNew=src&&b.files[src].live&&now()-b.files[src].at<4000;
  return '<div class="shot'+(hero&&hero.id===s.id?' on':'')+(pairOf(s)?' pr':'')+'" data-id="'+esc(s.id)+'"><div class="f'+(isNew?' in':'')+'">'+(src?'<video muted loop playsinline autoplay preload="metadata" src="'+M(b,src)+'"'+(!f?' style="filter:saturate(.4)"':'')+'></video>':'<div class="ph">'+esc(s.type)+(s.overlay&&s.overlay.text?'<br>'+esc(String(s.overlay.text).slice(0,40)):'')+'</div>')+'</div><div class="m"><b>'+esc(s.id)+'</b> · '+esc(Number(s.dur).toFixed(1))+' s<br>'+esc(s.engine||s.type)+'</div></div>'}).join('')+'</div>';
 // waveform
 h+=wave(b,sb,music,grid,mix,peaks);
 el.innerHTML=h;startWipe();}
$('#stage').addEventListener('click',function(e){var s=e.target.closest('.shot');if(s){S.heroShot=s.dataset.id;stSig='';mark('stage')}});
function wave(b,sb,music,grid,mix,peaks){var dur=(music&&music.duration_s)||(grid&&grid.duration_s)||(peaks&&peaks.duration)||sb.duration_s;if(!dur)return '<div class="wave"><div class="cap"><span>Music and cut grid appear here once the audio lane has scored this ad.</span></div></div>';
 var W=1000,H=92,en=(music&&music.energy)||(peaks&&peaks.peaks)||[],beats=(music&&music.beats)||(grid&&grid.beats)||[],down=(music&&music.downbeats)||(grid&&grid.downbeats)||[];
 var cuts=(mix&&mix.cuts)||(grid&&grid.cuts)||(sb.shots||[]).map(function(s){return {t:s.t0}});var drop=(music&&(music.drop_s!=null?music.drop_s:music.drop&&music.drop.drop_s));if(drop==null)drop=(grid&&grid.drop_s)!=null?grid.drop_s:(sb.music&&sb.music.drop_s);
 var X=function(t){return (t/dur*W).toFixed(1)},mx=Math.max.apply(null,en.concat([.0001])),n=Math.min(en.length,250),step=en.length/n,g='';
 for(var i=0;i<n;i++){var v=0;for(var k=Math.floor(i*step);k<Math.floor((i+1)*step);k++)v=Math.max(v,en[k]||0);var hh=Math.max(1.5,v/mx*(H-26)),t=(i+.5)/n*dur;g+='<rect x="'+(i/n*W+.6).toFixed(1)+'" y="'+((H+10-hh)/2).toFixed(1)+'" width="'+(W/n-1.2).toFixed(1)+'" height="'+hh.toFixed(1)+'" fill="'+(drop!=null&&t>=drop?'#A9ADA6':'#4A514C')+'"/>'}
 beats.forEach(function(t){g+='<line x1="'+X(t)+'" x2="'+X(t)+'" y1="'+(H-6)+'" y2="'+H+'" stroke="#737A74" stroke-width="1"/>'});
 down.forEach(function(t){g+='<line x1="'+X(t)+'" x2="'+X(t)+'" y1="'+(H-11)+'" y2="'+H+'" stroke="#A9ADA6" stroke-width="1.2"/>'});
 cuts.forEach(function(c,i){var t=c.t!=null?c.t:c.t0!=null?c.t0:c;if(typeof t!=='number')return;g+='<line x1="'+X(t)+'" x2="'+X(t)+'" y1="10" y2="'+(H-12)+'" stroke="#F3F1EA" stroke-width="1.4"/><text x="'+(Number(X(t))+5)+'" y="9" font-family="IBM Plex Mono" font-size="9.5" fill="#A9ADA6">'+(i+1)+'</text>'});
 if(drop!=null)g+='<line x1="'+X(drop)+'" x2="'+X(drop)+'" y1="0" y2="'+H+'" stroke="#2BE47A" stroke-width="2"/><circle cx="'+X(drop)+'" cy="3" r="3.5" fill="#2BE47A"/>';
 var errs=cuts.map(function(c){return Math.abs(c.err_ms||0)}),onb=cuts.filter(function(c){return c.err_ms!=null}).length;
 return '<div class="wave"><div class="cap"><span>'+(music&&music.generated?'Music by '+esc(music.generated.provider||'ElevenLabs')+' · ':'')+((music&&music.bpm)||(grid&&grid.bpm)?'<b>'+esc((music&&music.bpm)||grid.bpm)+' BPM</b> · ':'')+(beats.length?'<b>'+beats.length+'</b> beats found'+((music&&music.analyzer)?' by '+esc(music.analyzer==='allin1'?'All-In-One':music.analyzer):''):'cut plan from the storyboard, music not scored yet')+(onb?' · <b>'+cuts.length+' cuts</b> on the grid, worst miss <b>'+Math.max.apply(null,errs)+' ms</b>':' · <b>'+cuts.length+'</b> cuts')+'</span>'+(drop!=null?'<span class="g">the reveal lands on the drop at '+Number(drop).toFixed(2)+' s</span>':'')+'</div><svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none">'+g+'</svg></div>';}
var wipeRaf=0;
function startWipe(){cancelAnimationFrame(wipeRaf);var w=$('#wipe');if(!w)return;var a=$('.a',w),bv=$('.b',w);if(!a||!bv)return;var hover=null,t0=performance.now(),last=0;
 w.onmousemove=function(e){var r=w.getBoundingClientRect();hover=(e.clientX-r.left)/r.width*100};w.onmouseleave=function(){hover=null;t0=performance.now()};
 (function loop(t){if(!document.body.contains(w))return;var x=hover!=null?hover:50-46*Math.cos((t-t0)/1000*Math.PI/2.6);w.style.setProperty('--x',x.toFixed(2)+'%');
  if(t-last>400){last=t;if(a.readyState>1&&bv.readyState>1&&Math.abs(a.currentTime-bv.currentTime)>.09)try{a.currentTime=bv.currentTime}catch(e){}}
  wipeRaf=requestAnimationFrame(loop)})(performance.now());}
function rFleet(){var f=S.fleet,el=$('#fleet');var l=list(),nshots=0;l.forEach(function(b){Object.keys(b.files).forEach(function(k){if(/^shots\//.test(k))nshots++})});
 var h='';var ms=(f&&f.machines)||[];var busy=ms.filter(function(m){return m.util>=5}).length,cost=ms.reduce(function(a,m){return a+(m.up===false?0:(+m.usd_per_h||0))},0);
 h+='<div class="tot"><div><b>'+ms.length+'</b><span class="lbl">Verda GPUs</span></div><div><b>'+busy+'</b><span class="lbl">working now</span></div><div><b>'+nshots+'</b><span class="lbl">shots rendered</span></div><div><b>'+(cost?'$'+cost.toFixed(2):'')+'</b><span class="lbl">per hour, all on</span></div></div>';
 var groups=[['generate','Generating'],['fine-tune','Fine-tuning'],['3d','3D and audio']];var seen={};
 groups.forEach(function(g){var mm=ms.filter(function(m){var r=String(m.role||'').toLowerCase();var hit=g[0]==='3d'?/3d|blender|audio/.test(r):r.indexOf(g[0])===0||(g[0]==='fine-tune'&&/train|tun/.test(r));if(hit)seen[m.name]=1;return hit});if(!mm.length)return;
  h+='<div class="grp"><div class="lbl"><span>'+g[1]+'</span><span>'+mm.length+'</span></div>'+mm.map(mach).join('')+'</div>'});
 var rest=ms.filter(function(m){return !seen[m.name]});if(rest.length)h+='<div class="grp"><div class="lbl"><span>Other</span></div>'+rest.map(mach).join('')+'</div>';
 var q=f&&f.queue;if(q&&ms.length)h+='<div class="grp"><div class="lbl"><span>Render queue on the box</span><span>'+esc(q.slots||'')+' slots</span></div><div class="chips" style="margin-top:8px"><span><b>'+(q.running||0)+'</b> running</span><span><b>'+(q.queued||0)+'</b> waiting</span><span><b>'+(q.done||0)+'</b> done</span>'+(q.failed?'<span><b>'+esc(q.failed)+'</b> failed</span>':'')+'</div></div>';
 if(!ms.length)h+='<p class="empty">No fleet reading yet. Meters show live GPU use once the fleet reporter is running.</p>';
 else if(f.at)h+='<div class="lbl" style="margin-top:4px">nvidia-smi, read '+Math.max(0,Math.round((now()-f.at)/1000))+' s ago</div>';
 el.innerHTML=h;}
function mach(m){var u=m.util==null?null:Math.round(m.util);return '<div class="mach'+(u>=5?' busy':'')+'"><div><span class="n">'+esc(m.name)+'</span> <span class="g">'+esc(m.gpu||'')+'</span></div><span class="u">'+(m.up===false?'offline':u==null?'no reading':u+'%')+'</span><span class="meter"><i style="width:'+(u||0)+'%"></i></span><span class="v"><span>'+(m.mem_total?(m.mem_used/1024).toFixed(0)+' / '+(m.mem_total/1024).toFixed(0)+' GB':'')+(m.power_w?' · '+Math.round(m.power_w)+' W':'')+'</span><span>'+esc(m.task||m.lane||'')+'</span></span></div>'}

// ---------- Wall ----------
var CAP=Number(Q.get('decoders')||48),wallTimer=0;
var FILL=Number(Q.get('fill')||0); // layout test only: repeats the real tiles up to N and says so in the footer
function wallList(){var l=real().filter(function(b){return published(b)&&b.dossier});
 // sponsors first (row one), then the hero ads, then the rest in the order they were finished
 l=l.filter(isSponsor).concat(l.filter(function(b){return !isSponsor(b)}));
 if(FILL>l.length&&l.length){var o=[];for(var i=0;i<FILL;i++){var b=l[i%l.length];o.push(i<l.length?b:{slug:b.slug,_k:b.slug+'#'+i,files:b.files,dossier:b.dossier,standin:b.standin,paid:b.paid})}return o}return l}
function adStats(){var n=0,t=0,tn=0,c=0,cn=0;smb().forEach(function(b){if(!published(b))return;n++;var st=b.status||{};var s=Object.keys(st.timings_s||{}).reduce(function(a,k){return a+(+st.timings_s[k]||0)},0),u=Object.keys(st.costs_usd||{}).reduce(function(a,k){return a+(+st.costs_usd[k]||0)},0);if(s>0){t+=s;tn++}if(u>0){c+=u;cn++}});return {n:n,sec:tn?t/tn:0,usd:cn?c/cn:0,measured:tn}}
function rWall(){var g=$('#wall'),l=wallList();var have={};$$('.tile:not(.stat)',g).forEach(function(t){have[t.dataset.slug]=t});var firstSp=true,stat=$('.tile.stat',g);
 l.forEach(function(b){var key=b._k||b.slug,t=have[key];var poster=M(b,'poster-s.jpg')||M(b,'poster.jpg');if(!t){t=document.createElement('a');t.className='tile'+(b.files['preview.mp4'].live?' new':'');t.dataset.slug=key;t.innerHTML='<img alt="" loading="lazy"><video muted loop playsinline preload="none"></video>'+(b.standin?'<span class="flag">stand-in</span>':'')+'<span class="nm"></span>';g.insertBefore(t,stat)}
  delete have[key];var sp=isSponsor(b);t.classList.toggle('sp',sp);var tg=$('.sptag',t);if(sp&&firstSp&&!b._k){if(!tg){tg=document.createElement('span');tg.className='sptag';tg.textContent='made for tonight\u2019s sponsors';t.appendChild(tg)}firstSp=false}else if(tg)tg.remove();
  var img=$('img',t);if(poster&&img.getAttribute('src')!==poster)img.src=poster;t._b=b;
  $('.nm',t).textContent=b.dossier.name;t.classList.toggle('paid',!!b.paid)});
 Object.keys(have).forEach(function(k){have[k].remove()});
 // keep DOM order = list order, so the layout can place sponsors in row one
 l.forEach(function(b){var t=$('.tile[data-slug="'+(b._k||b.slug)+'"]',g);if(t)g.insertBefore(t,stat)});
 var e=$('.wall-empty');if(!l.length){if(!e){e=document.createElement('div');e.className='wall-empty';e.innerHTML='<h2>The wall is empty</h2><p class="empty" style="max-width:none">Every finished ad plays here, all at once.</p>';$('#v-wall').appendChild(e)}}else if(e)e.remove();
 var nsp=l.filter(function(b){return isSponsor(b)&&!b._k}).length,nb=l.filter(function(b){return !b._k&&!isSponsor(b)}).length;
 $('#wallfoot').textContent=l.length?(nb===1?'1 ad for a real business that never asked':nb+' ads, each for a real business that never asked')+(nsp?' · '+nsp+' for tonight\u2019s sponsors':'')+(l.some(function(b){return b.standin})?' · stand-in data shown':''):'';if(FILL&&l.some(function(b){return b._k}))$('#wallfoot').textContent='layout test: '+l.length+' tiles, real ads repeated';
 layoutWall();if(S.view==='wall')pumpWall();}
// Mosaic: a grid of 9:16 cells that fills the frame for any count. Spare cells become a few double-size tiles; what is left over holds the day's numbers.
function packWall(r,c,n,ns,k){var occ=[],pos=[],i;for(i=0;i<r*c;i++)occ.push(0);
 var fits=function(x,y,w,h){if(x+w>c||y+h>r)return false;for(var yy=y;yy<y+h;yy++)for(var xx=x;xx<x+w;xx++)if(occ[yy*c+xx])return false;return true};
 var put=function(w,h,x0){for(var y=0;y<r;y++)for(var x=(y===0&&x0)||0;x<c;x++)if(fits(x,y,w,h)){for(var yy=y;yy<y+h;yy++)for(var xx=x;xx<x+w;xx++)occ[yy*c+xx]=1;return {x:x,y:y,w:w,h:h}}return null};
 var bigs=0;for(i=0;i<n;i++){var big=i>=ns&&bigs<k,p=null;if(big){p=put(2,2,i===ns?ns:0);if(p)bigs++}if(!p)p=put(1,1);if(!p)return null;pos.push(p)}
 var free=[];for(i=0;i<r*c;i++)if(!occ[i])free.push(i);return {pos:pos,free:free,bigs:bigs}}
function layoutWall(){var g=$('#wall'),tiles=$$('.tile:not(.stat)',g),n=tiles.length,stat=$('.tile.stat',g);if(!n){if(stat)stat.remove();return}
 var G=6,W=g.clientWidth-12,H=g.clientHeight-12,ns=tiles.filter(function(t){return t.classList.contains('sp')}).length,best=null;if(W<50||H<50)return;
 for(var r=1;r<=9;r++)for(var cc=1;cc<=28;cc++){var cw=(W-(cc-1)*G)/cc,ch=(H-(r-1)*G)/r,a=cw/ch;if(a<.47||a>.66||r*cc<n)continue;
  for(var k=0;k<=(r>=2?Math.min(6,n-ns):0);k++){var pl=packWall(r,cc,n,ns,k);if(!pl||pl.bigs!==k)continue;var em=pl.free.length;
   var sc=(em>3?em*400:em*30)+Math.abs(a-.5625)*900+k*6+r*4;if(!best||sc<best.sc)best={sc:sc,r:r,c:cc,cw:cw,ch:ch,pl:pl}}}
 if(!best){var bw=null;for(var c2=1;c2<=30;c2++){var r2=Math.ceil(n/c2),w2=Math.min((W-(c2-1)*G)/c2,((H-(r2-1)*G)/r2)*9/16);if(!bw||w2>bw.w)bw={w:w2,c:c2}}
  g.style.gridTemplateColumns='repeat('+bw.c+','+Math.floor(bw.w)+'px)';g.style.gridAutoRows=Math.floor(bw.w*16/9)+'px';tiles.forEach(function(t){t.style.gridColumn=t.style.gridRow='';t.classList.remove('big');var v=$('video',t),src=t._b&&M(t._b,'tile.mp4');if(v&&src&&v.dataset.src!==src){v.dataset.src=src;if(v.classList.contains('go')){v.src=src;v.play().catch(function(){})}}});if(stat)stat.remove();return}
 g.style.gridTemplateColumns='repeat('+best.c+','+best.cw.toFixed(2)+'px)';g.style.gridTemplateRows='repeat('+best.r+','+best.ch.toFixed(2)+'px)';g.style.gridAutoRows='';
 tiles.forEach(function(t,i){var p=best.pl.pos[i];t.style.gridColumn=(p.x+1)+' / span '+p.w;t.style.gridRow=(p.y+1)+' / span '+p.h;var big=p.w>1;if(t.classList.contains('big')!==big){t.classList.toggle('big',big);var v=$('video',t);if(v){v.dataset.src='';}}
  var b=t._b,v=$('video',t);if(b&&v){var src=M(b,'tile.mp4')||M(b,'preview.mp4');if(src&&v.dataset.src!==src){v.dataset.src=src;if(v.classList.contains('go')){v.src=src;v.play().catch(function(){})}}}});
 // the spare cells at the end of the last row hold the measured numbers
 var fr=best.pl.free,last=fr.filter(function(i){return Math.floor(i/best.c)===best.r-1});var run=[];for(var j=last.length-1;j>=0;j--){if(!run.length||run[0]===last[j]+1)run.unshift(last[j]);else break}
 if(run.length&&run[run.length-1]===best.r*best.c-1&&!FILL){if(!stat){stat=document.createElement('div');stat.className='tile stat';g.appendChild(stat)}var s=adStats();
  stat.style.gridColumn=(run[0]%best.c+1)+' / span '+run.length;stat.style.gridRow=best.r+' / span 1';
  stat.innerHTML='<b>'+s.n+'</b><span>ads finished today</span>'+(s.measured?'<span class="m">'+(s.sec?clock(s.sec)+' min':'')+(s.usd?' · $'+s.usd.toFixed(2):'')+'<br>each, measured over '+s.measured+'</span>':'')}
 else if(stat)stat.remove();}
addEventListener('resize',layoutWall);
function pumpWall(){clearTimeout(wallTimer);var vs=$$('#wall .tile video'),playing=vs.filter(function(v){return v.classList.contains('go')}).length,started=0;
 for(var i=0;i<vs.length&&playing<CAP&&started<4;i++){var v=vs[i];if(!v.classList.contains('go')&&v.dataset.src){v.src=v.dataset.src;v.classList.add('go');v.play().catch(function(){});playing++;started++}}
 if(started)wallTimer=setTimeout(pumpWall,140);}
function stopWall(){clearTimeout(wallTimer);$$('#wall .tile video.go').forEach(function(v){v.pause();v.removeAttribute('src');v.load();v.classList.remove('go')})}
$('#wall').addEventListener('click',function(e){var t=e.target.closest('.tile');if(t&&t.dataset.slug)openPlayer(t.dataset.slug.split('#')[0])});
// "It also made one for every sponsor in this room": key S (or &spot=sponsors) dims everything but the sponsor ads
function spot(on){$('#wall').classList.toggle('spot',on==null?!$('#wall').classList.contains('spot'):on)}
if(Q.get('spot'))setTimeout(function(){spot(true)},Number(Q.get('spotafter')||0)*1000);
function openPlayer(slug){var b=S.biz[slug];if(!b)return;var p=$('#player'),d=b.dossier||{};p.hidden=false;p.innerHTML='<button class="x">Close · Esc</button><video controls autoplay loop playsinline src="'+M(b,'preview.mp4')+'" poster="'+M(b,'poster.jpg')+'"></video><div><span class="lbl">'+esc(d.segment||'')+(d.city?' · '+esc(d.city):'')+'</span><h2 style="margin-top:10px">'+esc(d.name||slug)+'</h2><p>'+esc(d.one_liner||'')+'</p><a class="btn" href="/v/'+esc(slug)+'" target="_blank"><i></i>Open the buyer page</a></div>';
 p.onclick=function(e){if(e.target===p||e.target.classList.contains('x'))closePlayer()}}
function closePlayer(){var p=$('#player');if(p.hidden)return;p.hidden=true;p.innerHTML=''}

// ---------- Learning ----------
function rng(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;var t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296}}
function betaDraw(a,b,r){var n=a+b-1,u=[];for(var i=0;i<n;i++)u.push(r());u.sort(function(x,y){return x-y});return u[a-1]}
function funnel(){var seg={},ev={};S.events.forEach(function(e){var x=ev[e.slug]||(ev[e.slug]={});x[e.type]=Math.max(x[e.type]||0,e.value||1)});
 smb().forEach(function(b){if(!b.dossier)return;var k=b.dossier.segment||'unknown',s=seg[k]||(seg[k]={segment:k,found:0,sent:0,opened:0,watched:0,checkout:0,paid:0}),e=ev[b.slug]||{};s.found++;if(published(b))s.sent++;if(e.open)s.opened++;if(e.complete||(e.progress||0)>=75)s.watched++;if(e.checkout_start)s.checkout++;if(b.paid)s.paid++});
 return Object.keys(seg).map(function(k){return seg[k]}).sort(function(a,c){return c.paid-a.paid||c.sent-a.sent||c.found-a.found})}
var lSig='';
function progressCard(P){if(!P||!P.timings)return '<p class="empty">No training round has finished yet. The comparison video and loss curve land here when the first LoRA is trained.</p>';
 var T=P.timings,g=T.generate||{},ta=T.train_a||{},tb=T.train_b||{},hm=function(t){return new Date(t).toLocaleTimeString('en-GB',{timeZone:'Europe/Helsinki',hour:'2-digit',minute:'2-digit'})};
 var el=ta.started_at?Math.max(0,(now()-Date.parse(ta.started_at))/60000):0,done=ta.finished_at||ta.train_s||ta.wall_s;
 var row=function(n,t,d){return '<li class="'+(d==null?'p':d?'d':'c')+'"><i></i><div><b>'+n+'</b><span>'+t+'</span></div></li>'};
 return '<div class="round"><div class="rh"><b>'+esc(P.lora||'gl-ltx-v1')+'</b><span class="chips"><span>'+esc(P.base||'LTX-2.3')+'</span><span>'+esc(P.round||'round 1')+(done?'':' · in progress')+'</span></span></div><ol class="steps">'
  +(g.clips?row(esc(g.clips)+' candidate clips','generated by the base model on Verda from real product photos',1):'')
  +(P.kept?row(esc(P.kept)+' kept',(P.judged?'of '+esc(P.judged)+' judged blind':'judged blind')+(P.kept_mean&&P.all_mean?', mean score '+Number(P.kept_mean).toFixed(2)+' against '+Number(P.all_mean).toFixed(2)+' for all':''),1):'')
  +(ta.machine?row('Fine-tune on '+esc(ta.machine),esc(ta.steps||'')+' steps on '+esc(ta.clips||'')+' clips, started '+hm(ta.started_at)+' EET'+(done?'':', '+Math.round(el)+' min in'),done):'')
  +(tb.machine?row('Control on '+esc(tb.machine),'same steps on randomly picked clips, so the picking itself is tested',tb.finished_at||tb.train_s||tb.wall_s):'')
  +row('Held-out check','base model against the fine-tune on photos neither has seen, same seeds'+(T.eval0&&T.eval0.gpu_s?'; base side rendered in '+Math.round(T.eval0.gpu_s)+' GPU seconds':''),null)
  +'</ol><p class="empty" style="max-width:none;margin-top:14px">The side-by-side video and the loss curve land here when the round finishes.</p></div>'}
function rLearn(){if(S.view!=='learning')return;var F=funnel(),L=S.learn||{},el=$('#learn');
 var sig=JSON.stringify(F)+'|'+(L.updated_at||'')+'|'+S.events.length;if(sig===lSig)return;lSig=sig;
 var mx=Math.max.apply(null,F.map(function(s){return s.found}).concat([1]));var allTest=S.events.every(function(e){return e.test});
 var cell=function(v,cls){return '<td><div class="cell '+(v?'':'z ')+(cls||'')+'"><span>'+v+'</span><i style="width:'+(v/mx*100).toFixed(1)+'%"></i></div></td>'};
 var h='<section><h2>Who opens, who watches, who pays</h2><p class="sub">One row per segment. Each count is a business, taken from the events its preview page sent.'+(S.events.length&&allTest?' <span class="flag">test traffic: nothing was sent to businesses today</span>':'')+'</p>';
 h+=F.length?'<table class="fun"><thead><tr><th>Segment</th><th>Found</th><th>Ad made</th><th>Opened</th><th>Watched</th><th>Checkout</th><th>Paid</th></tr></thead><tbody>'+F.slice(0,12).map(function(s){return '<tr><td class="seg">'+esc(s.segment)+'</td>'+cell(s.found)+cell(s.sent)+cell(s.opened)+cell(s.watched)+cell(s.checkout)+cell(s.paid,'pd')+'</tr>'}).join('')+'</tbody></table>':'<p class="empty">No businesses yet.</p>';
 var recent=S.events.slice(-6).reverse();h+='<div class="evlog">'+recent.map(function(e){var b=S.biz[e.slug];return '<div>'+esc(String(e.at).slice(11,19))+' <b>'+esc(b&&b.dossier?b.dossier.name:e.slug)+'</b> <span class="'+(e.type==='paid'?'p':'')+'">'+esc(e.type)+(e.value!=null?' '+esc(e.value):'')+'</span>'+(e.test?' · test':'')+'</div>'}).join('')+'</div></section>';
 // bandit
 var arms=L.arms,hooks=arms&&arms.hooks,armsAt=arms&&arms.updated_at;if(typeof arms==='string')arms=null;if(arms&&arms.segments)arms=arms.segments;if(arms&&!Array.isArray(arms))arms=Object.keys(arms).map(function(k){var a=arms[k];a.segment=a.segment||k;return a});
 if(arms)arms=arms.filter(function(a){return (a.segment||a.arm)!=='tech-launch'});
 // The learn lane's arms are shown when they agree with the payments in the table on the left; if they are older than the last payment the same Thompson draw is run here, and the screen says so.
 var fp={};F.forEach(function(s){fp[s.segment]=s});var agree=!!arms&&arms.length>0&&arms.every(function(a){var s=fp[a.segment||a.arm];return (a.paid||0)===((s&&s.paid)||0)})&&F.every(function(s){return !s.paid||arms.some(function(a){return (a.segment||a.arm)===s.segment})});
 var own=!agree,stale=own&&!!arms&&arms.length>0;
 if(own){var R=rng(7),N=800,wins={};arms=F.map(function(s){return {segment:s.segment,a:1+s.paid,b:9+Math.max(0,s.sent-s.paid),sent:s.sent,paid:s.paid,draws:[]}});for(var i=0;i<N;i++){var bi=-1,bv=-1;arms.forEach(function(a,k){var v=betaDraw(a.a,a.b,R);a.draws.push(v);if(v>bv){bv=v;bi=k}});if(bi>=0)wins[bi]=(wins[bi]||0)+1}
  arms.forEach(function(a,k){a.draws.sort(function(x,y){return x-y});a.lo=a.draws[Math.floor(N*.05)];a.hi=a.draws[Math.floor(N*.95)];a.mean=a.a/(a.a+a.b);a.share=(wins[k]||0)/N})}
 else arms=arms.map(function(a){var al=a.alpha!=null?a.alpha:a.a,be=a.beta!=null?a.beta:a.b,mean=a.mean!=null?a.mean:a.posterior_mean!=null?a.posterior_mean:(al/(al+be));var p=a.posterior||{};if(p.paid_per_sent){p={lo:p.paid_per_sent.p05,hi:p.paid_per_sent.p95};mean=a.posterior.paid_per_sent.mean}var sd=al&&be?Math.sqrt(al*be/((al+be)*(al+be)*(al+be+1))):0;return {segment:a.segment||a.arm,sent:a.sent,paid:a.paid,mean:mean,lo:a.lo!=null?a.lo:p.lo!=null?p.lo:Math.max(0,mean-1.64*sd),hi:a.hi!=null?a.hi:p.hi!=null?p.hi:Math.min(1,mean+1.64*sd),share:a.share!=null?a.share:a.next_share!=null?a.next_share:a.budget_share!=null?a.budget_share:a.next_budget_share||0}});
 var tot=arms.reduce(function(a,x){return a+(x.share||0)},0);if(tot>0)arms.forEach(function(a){a.share=a.share/tot});var even=arms.length?1/arms.length:0;
 arms.sort(function(a,c){return c.share-a.share});var top=arms[0];var hm=function(t){return new Date(t).toLocaleTimeString('en-GB',{timeZone:'Europe/Helsinki',hour:'2-digit',minute:'2-digit'})+' EET'};var sc=Math.max.apply(null,arms.map(function(a){return a.hi}).concat([.05]));sc=Math.min(1,Math.ceil(sc*10)/10);
 h+='<section><h2>Where the next hunt goes</h2><p class="sub">Thompson sampling over segments. The bar is the 90% range of each segment\'s pay rate, the tick its mean; the number is its share of the next hunting budget, the small figure how far that has moved from an even split.'+(own?' <span class="flag wrap">'+(stale?'computed here'+(allTest?', on test traffic':'')+' · the learn lane\'s arms.json ('+hm(armsAt||L.updated_at)+') is older than the last payment':'computed here on the events to the left, prior 1 sale in 10'+(allTest?' · test traffic':''))+'</span>':armsAt?' <span class="flag">learn/bandit.ts, updated '+hm(armsAt)+(allTest?', on test traffic':'')+'</span>':'')+'</p>';
 h+=arms.length?'<div class="split">'+arms.map(function(a){return '<i class="'+(a===top&&a.share>0?'top':'')+'" style="flex-grow:'+Math.max(.004,a.share).toFixed(3)+'" title="'+esc(a.segment)+'"></i>'}).join('')+'</div><div class="lbl" style="margin-bottom:14px">next budget split</div>'+arms.slice(0,12).map(function(a){var dl=Math.round((a.share-even)*100);return '<div class="arm'+(a===top&&a.share>0?' top':'')+(a.sent?' tried':'')+'"><span class="n">'+esc(a.segment)+(a.sent!=null?'<small>'+(a.sent?(a.paid||0)+' paid of '+a.sent+' made':'not tried yet')+'</small>':'')+'</span><span class="ci"><i style="left:'+(a.lo/sc*100).toFixed(1)+'%;width:'+Math.max(.5,(a.hi-a.lo)/sc*100).toFixed(1)+'%"></i><b style="left:'+(a.mean/sc*100).toFixed(1)+'%"></b></span><span class="sh">'+Math.round(a.share*100)+'%<small class="'+(dl>0?'up':dl<0?'dn':'')+'">'+(dl>0?'+'+dl:dl<0?'\u2212'+Math.abs(dl):'\u00b10')+'</small></span></div>'}).join('')+'<div class="axis"><span>0%</span><span>pay rate</span><span>'+Math.round(sc*100)+'%</span></div>':'<p class="empty">Arms appear once ads exist.</p>';
 if(hooks&&hooks.length)h+='<div class="lbl" style="margin:28px 0 10px">Same question, by opening hook</div>'+hooks.slice(0,6).map(function(a){return '<div class="arm"><span class="n">'+esc(a.arm||a.hook)+'</span><span class="ci"><i style="left:0;width:'+Math.max(.5,(a.share||0)*100).toFixed(1)+'%"></i></span><span class="sh">'+Math.round((a.share||0)*100)+'%</span></div>'}).join('');
 h+='</section>';
 // lora rounds: learn lane posts {models:[{model,base,lora,rounds:[...]}]}; media paths are box paths under RUNS/learn/, mirrored at /m/_learn/
 var lm=function(p){p=String(p||'');var i=p.indexOf('/learn/');return p?'/m/_learn/'+(i>=0?p.slice(i+7):p.split('/').pop()):''};
 if(L.summary&&typeof L.summary==='object'){var SM=L.summary;L={arms:L.arms,progress:L.progress,updated_at:L.updated_at,models:SM.models||L.models,rounds:SM.rounds||L.rounds,score_source:SM.score_source||L.score_source}}
 var rounds=[];(L.models||[]).forEach(function(m){(m.rounds||[]).forEach(function(r){var o={};for(var k in r)o[k]=r[k];o.base=m.base||m.model;o.lora=m.lora;o.trainer=m.trainer;rounds.push(o)})});
 if(!rounds.length){var rr=L.rounds||[];if(!Array.isArray(rr))rr=Object.keys(rr).map(function(k){var r=rr[k];r.round=r.round||k;return r});rounds=rr}
 var num=function(v,d){return v==null||isNaN(v)?'':Number(v).toFixed(d==null?1:d)};
 h+='<section><h2>Clips that sell become training data</h2><p class="sub">Each round picks the best clips, fine-tunes the video model on them on Verda, and checks the new model on photos it has never seen. '+(L.score_source==='judge-standin'||!L.score_source?'<span class="flag">round 1 picks by a blind judge, not by sales</span>':'')+'</p>';
 h+=rounds.length?rounds.slice(-2).map(function(r){var svg='',lu=lm(r.loss_json||r.loss_curve_json),lc=lu&&S.loss[lu];
   if(lu&&lc===undefined){S.loss[lu]=null;fetch(lu).then(function(x){return x.ok?x.json():null}).then(function(j){S.loss[lu]=j||false;lSig='';mark('learn')}).catch(function(){S.loss[lu]=false})}
   if(lc&&lc.loss&&lc.loss.length>1){var st=lc.step||lc.loss.map(function(_,i){return i}),ys=lc.ema&&lc.ema.length===lc.loss.length?lc.ema:lc.loss,x0=st[0],x1=st[st.length-1],y0=Math.min.apply(null,ys),y1=Math.max.apply(null,lc.loss.slice().sort(function(a,b){return a-b}).slice(0,Math.ceil(lc.loss.length*.98)));
    var pt=function(arr){var o=[],n=arr.length,stp=Math.max(1,Math.floor(n/500));for(var i=0;i<n;i+=stp)o.push(((st[i]-x0)/(x1-x0||1)*1000).toFixed(1)+','+Math.max(4,110-(arr[i]-y0)/(y1-y0||1)*100).toFixed(1));return o.join(' ')};
    svg='<svg viewBox="0 0 1000 120" preserveAspectRatio="none"><line x1="0" x2="1000" y1="110" y2="110" stroke="#262B28"/><polyline points="'+pt(lc.loss)+'" fill="none" stroke="#3A423D" stroke-width="1" vector-effect="non-scaling-stroke"/><polyline points="'+pt(ys)+'" fill="none" stroke="#2BE47A" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div class="chips" style="justify-content:space-between"><span>training loss <b>'+ys[0].toFixed(3)+'</b> at step '+x0+'</span><span><b>'+ys[ys.length-1].toFixed(3)+'</b> at step '+x1+'</span></div>'}
   var cmp=lm(r.comparison_video||r.compare||r.compare_video),jd=r.judge_detail||{};
   var judge=r.judge_before!=null&&r.judge_after!=null?'<div class="jb"><div><span class="lbl">base model</span><b>'+num(r.judge_before,2)+'</b></div><div class="arrow"></div><div class="'+(r.judge_after>r.judge_before?'up':'')+'"><span class="lbl">our fine-tune</span><b>'+num(r.judge_after,2)+'</b></div><p>Judge score on '+esc(r.n_eval||'')+' held-out clips, same photos and seeds.'+(jd.better!=null?' Better on <b>'+esc(jd.better)+'</b>, worse on <b>'+esc(jd.worse)+'</b>'+(jd.same?', same on <b>'+esc(jd.same)+'</b>':'')+'.':'')+(r.control&&r.control.judge_after!=null?' A control trained on randomly picked clips scores <b>'+num(r.control.judge_after,2)+'</b>.':'')+'</p></div>':'';
   return '<div class="round"><div class="rh"><b>'+esc(r.lora||r.name||'round')+'</b><span class="chips"><span>'+esc(r.base||'')+'</span><span>'+esc(r.round||'')+'</span></span></div><div class="chips">'+(r.dataset_size!=null?'<span><b>'+esc(r.dataset_size)+'</b> clips kept'+(r.candidates?' of '+esc(r.candidates):'')+'</span>':'')+(r.steps!=null?'<span><b>'+esc(r.steps)+'</b> steps</span>':'')+(r.minutes!=null?'<span>fine-tuned in <b>'+num(r.minutes)+' min</b></span>':'')+(r.machine?'<span>'+esc(r.machine)+(r.gpu?' '+esc(r.gpu):'')+'</span>':'')+(r.cost_usd!=null?'<span><b>$'+num(r.cost_usd,2)+'</b></span>':'')+'</div>'+(cmp?'<video muted loop playsinline autoplay src="'+esc(cmp)+'"></video><div class="chips" style="justify-content:space-between;margin-top:6px"><span>left: base model</span><span>right: fine-tuned on our picks</span></div>':'')+judge+svg+'</div>'}).join(''):progressCard(L.progress);
 h+='</section>';el.innerHTML=h;}

// ---------- replay ----------
// The recording is the feed as the site received it. Three things are tidied for playback, none invented:
// test orders for example.com are left out; each dossier appears once, at the time the hunter wrote it (dossier.created_at)
// and not when a sync push happened to deliver it; and stretches where nothing happens are cut to GAP seconds.
function prepReplay(rows){var GAP=Number(Q.get('gap')||1.6)*1000*REPLAY;
 rows=rows.filter(function(r){return !(r.kind==='order'&&/example\.com/.test((r.data&&r.data.url)||''))});
 var lastD={},firstAt={};rows.forEach(function(r){if(r.kind==='dossier'){lastD[r.slug]=r.data;if(firstAt[r.slug]==null)firstAt[r.slug]=r.at}});
 var out=rows.filter(function(r){return r.kind!=='dossier'});
 Object.keys(lastD).forEach(function(s){var d=lastD[s],t=Date.parse(d.created_at||'');if(!t||t>firstAt[s])t=firstAt[s];out.push({id:0,at:t,kind:'dossier',slug:s,data:d})});
 out.sort(function(a,c){return a.at-c.at||a.id-c.id});
 // what counts as something happening depends on the view being filmed
 var v=Q.get('view'),act=v==='hunt'?{dossier:1}:v==='factory'?{status:1,storyboard:1,file:1,order:1}:{dossier:1,status:1,storyboard:1,file:1,order:1,paid:1,learn:1};
 var la=out.length?out[0].at:0,lr=0;out.forEach(function(r){r.rt=lr+Math.min(r.at-la,GAP);var d=r.data||{};if(act[r.kind]&&!(r.kind==='dossier'&&(d.kind==='tech'||d.segment==='tech-launch'))){la=r.at;lr=r.rt}});
 return out}

// ---------- boot ----------
function boot(){initMap();setView(S.view);setInterval(tick,1000);tick();setInterval(function(){if(S.view==='factory')mark('fleet')},5000);
 if(REPLAY){$('#mode').textContent='';var tag=$('#replaytag');tag.hidden=false;tag.textContent='loading the recording';
  fetch('/api/feed?from='+(Q.get('from')||0)+'&to='+(Q.get('to')||9e15)).then(function(r){return r.json()}).then(function(j){var rows=prepReplay(j.rows);if(!rows.length){tag.textContent='nothing recorded yet';return}
   var t0=rows[0].at,start=performance.now(),i=0;tag.textContent='replay of a real run, '+REPLAY+'x, idle time skipped · recorded '+new Date(t0).toLocaleString('en-GB',{timeZone:'Europe/Helsinki',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' EET';
   (function step(){var pos=(performance.now()-start)*REPLAY,n=0;while(i<rows.length&&rows[i].rt<=pos&&n<60){vnow=rows[i].at;apply(rows[i++],true);n++}
    if(i>0)vnow=Math.min(i<rows.length?rows[i].at:Infinity,rows[i-1].at+Math.max(0,pos-rows[i-1].rt));else vnow=t0;
    if(i<rows.length)requestAnimationFrame(step);else{tag.textContent+=' · end of recording'}})();});
  return}
 Promise.all([fetch('/api/state').then(function(r){return r.json()}),fetch('/api/events?since=0&limit=5000').then(function(r){return r.json()})]).then(function(a){var st=a[0];
  st.biz.forEach(function(x){var b=B(x.slug);b.standin=x.standin;b.files=x.files||{};if(x.paid)b.paid=x.paid;if(x.status)b.status=x.status;if(x.storyboard)b.storyboard=x.storyboard;b.seen=Date.parse(x.created_at)||now();b.touched=x.status&&x.status.updated_at?Date.parse(x.status.updated_at):b.seen;if(x.dossier){b.dossier=x.dossier;pinFor(b,false)}});
  if(!S.sel.hunt){var withD=smb().filter(function(b){return b.dossier}).sort(function(a,c){return richness(c.dossier)-richness(a.dossier)});if(withD.length)S.sel.hunt=withD[0].slug}
  S.fleet=st.fleet;S.learn=st.learn;S.orders=(st.orders||[]).filter(function(o){return o.payment_state==='paid'});if(map){if(mapReady)fitPins();else map.on('load',fitPins)}S.events=a[1].events||[];mark('counts','found','dossier','jobs','stage','fleet','wall','learn');
  var es=new EventSource('/api/stream');es.onmessage=function(m){try{apply(JSON.parse(m.data),true)}catch(e){console.error(e)}};
  es.onopen=function(){$('#mode').textContent='live';$('#mode').style.color='var(--go)'};es.onerror=function(){$('#mode').textContent='reconnecting';$('#mode').style.color=''};});}
boot();
})();
