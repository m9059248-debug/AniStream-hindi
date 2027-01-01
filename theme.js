/* AniStream dark / light mode + clean URL bar */
(function(){
  try{
    var p=location.pathname;
    var clean=/\/index\.html$/i.test(p)
      ?p.replace(/\/index\.html$/i,"/")
      :(/\.html$/i.test(p)&&!/\/google[a-z0-9]+\.html$/i.test(p)?p.replace(/\.html$/i,""):"");
    if(clean&&clean!==p&&window.history&&history.replaceState){
      history.replaceState(null,"",clean+location.search+location.hash);
    }
  }catch(e){}
  var root=document.documentElement, mode="dark";
  try{mode=localStorage.getItem("anistream-theme")||"dark"}catch(e){}
  var css=document.createElement("style");
  css.textContent=
    'html.light{filter:invert(1) hue-rotate(180deg);background:#07080d}'+
    'html.light img,html.light video,html.light iframe,html.light .hero,html.light [style*="url("]{filter:invert(1) hue-rotate(180deg)}'+
    'html.light .hero img,html.light [style*="url("] img,html.light [style*="url("] video{filter:none}'+
    '.theme-btn{width:34px;height:34px;flex-shrink:0;display:inline-grid;place-items:center;margin-right:8px;padding:0;border-radius:50%!important;border:1px solid rgba(255,255,255,.25);background:rgba(255,0,60,.18);color:#fff;font-size:17px;cursor:pointer}';
  root.appendChild(css);
  root.classList.toggle("light",mode==="light");

  document.addEventListener("DOMContentLoaded",function(){
    var badge=document.querySelector(".logo-badge");
    if(!badge)return;
    var logo=badge.closest("a")||badge;
    var btn=document.createElement("button");
    btn.type="button";btn.className="theme-btn";
    function paint(){
      var light=root.classList.contains("light");
      btn.textContent=light?"🌙":"☀️";
      btn.setAttribute("aria-label",light?"Dark mode on karo":"Light mode on karo");
    }
    btn.onclick=function(){
      var light=root.classList.toggle("light");
      try{localStorage.setItem("anistream-theme",light?"light":"dark")}catch(e){}
      paint();
    };
    var box=document.createElement("span");
    box.style.cssText="display:inline-flex;align-items:center";
    logo.before(box);box.append(btn,logo);
    badge.remove();paint();
  });
})();

/* Liquid glass effect: saare buttons aur bars */
(function(){
  var btn=':is(button:not(.hero-dot):not(.asi-close-btn):not([id^="asi-"]),.btn,.nav-links a,.genre-chip,.chip,.share-btn,.download-btn,.open-ext-btn,.telegram-btn,.whatsapp-btn,.join-btn,.watch-btn,.see-all,.profile-nav,.profile-header-btn,.home-btn,.back,.slink)';
  var on=':is(.active,.primary,.btn-primary,.watch-btn,.join-btn,.liked)';
  var bar=':is(header,.topbar,.navbar,.bottom-nav,.tabs,.auth-tabs,.q-tabs,.filter-tabs,.main-nav-tabs,.info-bar,.episode-nav,.search-box,.search-row input)';
  var blur=function(v){return '-webkit-backdrop-filter:'+v+'!important;backdrop-filter:'+v+'!important;'};
  var s=document.createElement('style');
  s.textContent=
    'html body '+btn+'{box-sizing:border-box;max-width:100%;background-color:rgba(255,255,255,.08)!important;background-image:linear-gradient(180deg,rgba(255,255,255,.22),rgba(255,255,255,.04) 48%,rgba(255,255,255,.01))!important;border:1px solid rgba(255,255,255,.22)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.35),inset 0 -1px 0 rgba(255,255,255,.08),0 1px 4px rgba(0,0,0,.25)!important;'+'}'+
    'html body '+btn+on+'{background-color:rgba(255,0,60,.45)!important;border-color:rgba(255,120,150,.55)!important}'+
    'html body '+btn+':hover{filter:brightness(1.18)}'+
    'html body '+bar+'{background-color:rgba(18,20,32,.82)!important;background-image:linear-gradient(180deg,rgba(255,255,255,.10),rgba(255,255,255,.02))!important;border-color:rgba(255,255,255,.16)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 2px 8px rgba(0,0,0,.25)!important;'+blur('blur(6px)')+'}';
  document.documentElement.appendChild(s);
})();

/* Speed: poori site pe blur band, glass ki chamak rehti hai */
(function(){
  var s=document.createElement('style');
  s.textContent='html body :not(#_),html body :not(#_)::before,html body :not(#_)::after{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}';
  document.documentElement.appendChild(s);
})();

/* Dynamic Island camera-area app download popup (auto-syncs latest APK) */
(function(){
  if(document.getElementById('asi-island-loader'))return;
  var sc=document.createElement('script');
  sc.id='asi-island-loader';
  sc.src='/app-island.js';
  sc.defer=true;
  (document.head||document.documentElement).appendChild(sc);
})();

