// PostHog for the public pages (project "Tomorrows Studio", EU cloud), sent through this server's own /ingest path (server.ts).
// The same settings as the owner site (frontend/index.html), so one visitor is one person on tomorrowsstudio.com and films.tomorrowsstudio.com.
// The console (/ops) is ours and is not recorded. Add ?internal=1 once in a browser of ours to mark its events internal.
(function(){
if(/^\/ops(\/|$)/.test(location.pathname))return;
!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="capture register register_once register_for_session unregister identify alias group resetGroups reset setPersonProperties setPersonPropertiesForFlags onFeatureFlags onSessionId captureException startSessionRecording stopSessionRecording opt_in_capturing opt_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
  var q=new URLSearchParams(location.search),internal=false;
  try{if(q.get('internal')==='1')localStorage.ts_internal='1';if(q.get('internal')==='0')localStorage.removeItem('ts_internal');internal=localStorage.ts_internal==='1'}catch(e){}
  if(/^(localhost$|127\.|\[::1\])/.test(location.hostname))internal=true;
  var slugOf=function(p){var m=/^\/(v|studio|how)\/([^\/?#]+)/.exec(p||'');if(!m)return null;try{return [m[1],decodeURIComponent(m[2])]}catch(e){return [m[1],m[2]]}};
  posthog.init('phc_tMZxbzFSutxhDUPzCyynfqGLo29edsG66KKhnMEqquZ7',{
    api_host:'/ingest',ui_host:'https://eu.posthog.com',person_profiles:'always',
    capture_pageview:'history_change',capture_pageleave:true,autocapture:true,rageclick:true,
    capture_heatmaps:true,capture_dead_clicks:true,capture_performance:{web_vitals:true,network_timing:true},capture_exceptions:true,
    enable_recording_console_log:true,
    // bots and link scanners are kept and labelled ($browser_type, webdriver), never dropped: we need to tell them from owners
    opt_out_useragent_filter:true,
    // replay shows the page as the visitor saw it; only password fields are hidden
    mask_all_text:false,mask_all_element_attributes:false,disable_session_recording:false,
    session_recording:{maskAllInputs:false,maskInputOptions:{password:true},recordCrossOriginIframes:false},
    before_send:function(ev){if(ev&&ev.properties&&ev.event!=='$snapshot'){var s=slugOf(ev.properties.$pathname||location.pathname);if(s){ev.properties.page_kind=s[0];if(ev.properties.slug==null)ev.properties.slug=s[1]}}return ev},
    loaded:function(ph){ph.register({site:'films',internal:internal,webdriver:!!navigator.webdriver});var s=slugOf(location.pathname);if(s){ph.group('business',s[1]);ph.setPersonProperties({last_slug:s[1]},{first_slug:s[1]})}}
  });
})();
