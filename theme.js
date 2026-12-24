/* AniStream dark / light mode */
(function(){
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
