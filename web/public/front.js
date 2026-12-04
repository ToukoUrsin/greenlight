// Front page reel: films play while in view; wide on a desktop, vertical on a phone; a tap turns one film's sound on.
(function(){
var figs=[].slice.call(document.querySelectorAll('.film'));if(!figs.length)return;
var wideOK=window.matchMedia('(min-width:900px)');
function pick(f){var v=f.querySelector('video'),w=wideOK.matches&&v.dataset.w;var src=w?v.dataset.w:v.dataset.v,po=w?(v.dataset.wp||''):(v.dataset.vp||'');
  f.classList.toggle('show-w',!!w);if(v.dataset.cur!==src){v.dataset.cur=src;if(po)v.poster=po;if(v.src||wideOK.matches||f.classList.contains('vis')){if(wideOK.matches)v.preload='auto';v.src=src;if(f.classList.contains('vis'))play(v)}}}
function play(v){if(!v.src)v.src=v.dataset.cur;var p=v.play();if(p&&p.catch)p.catch(function(){})}
// on the six-column desktop grid, end on a full row: leave out the last vertical films that would sit alone
function fit(){var six=wideOK.matches&&document.body.classList.contains('any-w');figs.forEach(function(f){f.classList.remove('trim')});if(!six)return;
  var cells=figs.reduce(function(n,f){return n+(f.classList.contains('show-w')?(f.classList.contains('lead')?6:3):1)},0);
  for(var i=figs.length-1;i>0&&cells%6;i--){if(!figs[i].classList.contains('show-w')){figs[i].classList.add('trim');cells--}}
  // a wide film left alone on the last row goes too
  for(var j=figs.length-1;j>0&&cells%6===3;j--){if(figs[j].classList.contains('show-w')&&!figs[j].classList.contains('lead')&&!figs[j].classList.contains('trim')){figs[j].classList.add('trim');cells-=3}}}
figs.forEach(pick);fit();
var mq=function(){figs.forEach(pick);fit()};if(wideOK.addEventListener)wideOK.addEventListener('change',mq);
function vis(f,on){f.classList.toggle('vis',on);var v=f.querySelector('video');if(on)play(v);else{v.pause();if(!v.muted){v.muted=true;f.classList.remove('on')}}}
if('IntersectionObserver' in window){var io=new IntersectionObserver(function(es){es.forEach(function(e){vis(e.target,e.intersectionRatio>=.4)})},{threshold:[0,.4,1]});figs.forEach(function(f){io.observe(f)})}
else figs.forEach(function(f){vis(f,true)});
figs.forEach(function(f){f.querySelector('.fr').addEventListener('click',function(){var v=f.querySelector('video'),on=v.muted;
  figs.forEach(function(g){var x=g.querySelector('video');x.muted=true;g.classList.remove('on')});
  if(on){v.muted=false;f.classList.add('on');try{v.currentTime=0}catch(e){}play(v)}})});
})();
