/* AniStream Hindi — Dynamic Island Camera-Area App Download Popup
 * Auto-fetches the latest APK release from m9059248-debug/AniStream-App.
 * Dismiss state is tracked per version so new releases automatically reappear.
 */
(function () {
  'use strict';

  // Skip on download page, owner admin panel, raw player iframe, or inside the native app WebView.
  var path = (window.location.pathname || '/').toLowerCase();
  if (
    path === '/download' ||
    path === '/download/' ||
    path.endsWith('/download.html') ||
    path.endsWith('/admin.html') ||
    path === '/admin' ||
    path === '/watch' ||
    path === '/watch/' ||
    path.endsWith('/watch.html') ||
    path.endsWith('/player.html') ||
    /AniStreamApp/i.test(navigator.userAgent || '')
  ) {
    return;
  }

  // Avoid duplicate mount.
  if (document.getElementById('asi-island-root')) return;

  var GITHUB_REPO = 'm9059248-debug/AniStream-App';
  var API_URL = 'https://api.github.com/repos/' + GITHUB_REPO + '/releases/latest';
  var RELEASES_URL = 'https://github.com/' + GITHUB_REPO + '/releases/latest';
  var DOWNLOAD_PAGE_URL = '/download.html';
  var ICON_URL = '/app-icon.png';

  var CACHE_KEY = 'anistream-app-latest-release-v1';
  var CACHE_TTL_MS = 15 * 60 * 1000;
  var DISMISS_KEY = 'anistream-island-dismissed-version';

  var FALLBACK = {
    version: '3.5.0',
    tagName: 'v3.5.0',
    title: 'AniStream v3.5.0',
    apkUrl: 'https://github.com/' + GITHUB_REPO + '/releases/download/v3.5.0/AniStream-v3.5.0.apk',
    apkName: 'AniStream-v3.5.0.apk',
    apkSize: 53514022,
    releaseUrl: RELEASES_URL,
    publishedAt: '',
    summary: 'Ad-free Hindi anime streaming · Auto updates · Multi-audio player'
  };

  function safeGetStorage(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }

  function safeSetStorage(key, val) {
    try { window.localStorage.setItem(key, val); } catch (e) {}
  }

  function safeRemoveStorage(key) {
    try { window.localStorage.removeItem(key); } catch (e) {}
  }

  function formatBytes(bytes) {
    var n = Number(bytes) || 0;
    if (n <= 0) return '';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function normalizeVersion(tag) {
    return String(tag || '').trim().replace(/^[vV]/, '');
  }

  function compareVersions(a, b) {
    function parts(v) {
      return normalizeVersion(v).split('+')[0].split('-')[0].split('.').map(function (p) {
        var n = parseInt(p, 10);
        return isNaN(n) ? 0 : n;
      });
    }
    var pa = parts(a);
    var pb = parts(b);
    for (var i = 0; i < 3; i++) {
      var av = pa[i] || 0;
      var bv = pb[i] || 0;
      if (av !== bv) return av > bv ? 1 : -1;
    }
    return 0;
  }

  function extractSummary(body) {
    if (!body) return FALLBACK.summary;
    var lines = String(body).split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (/^[-*•]/.test(line)) {
        line = line.replace(/^[-*•]\s*/, '').trim();
        if (line.length >= 10) {
          return line.length > 78 ? line.slice(0, 75).trim() + '…' : line;
        }
      }
    }
    return FALLBACK.summary;
  }

  function parseRelease(json) {
    if (!json || typeof json !== 'object') return null;
    var tagName = String(json.tag_name || '').trim();
    if (!tagName) return null;

    var version = normalizeVersion(tagName);
    var releaseUrl = String(json.html_url || RELEASES_URL).trim();
    var apkUrl = '';
    var apkName = 'AniStream-' + tagName + '.apk';
    var apkSize = 0;

    if (Array.isArray(json.assets)) {
      for (var i = 0; i < json.assets.length; i++) {
        var asset = json.assets[i];
        if (!asset || typeof asset !== 'object') continue;
        var name = String(asset.name || '');
        var url = String(asset.browser_download_url || '').trim();
        if (name.toLowerCase().endsWith('.apk') && url) {
          apkUrl = url;
          apkName = name;
          apkSize = Number(asset.size) || 0;
          break;
        }
      }
    }

    return {
      version: version,
      tagName: tagName,
      title: String(json.name || ('AniStream ' + tagName)).trim(),
      apkUrl: apkUrl || releaseUrl,
      apkName: apkName,
      apkSize: apkSize,
      releaseUrl: releaseUrl,
      publishedAt: String(json.published_at || ''),
      summary: extractSummary(json.body)
    };
  }

  function readCachedRelease() {
    var raw = safeGetStorage(CACHE_KEY);
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (parsed && parsed.data && parsed.data.tagName) {
        return {
          data: parsed.data,
          fresh: (Date.now() - (Number(parsed.ts) || 0)) < CACHE_TTL_MS
        };
      }
    } catch (e) {}
    return null;
  }

  function writeCachedRelease(data) {
    safeSetStorage(CACHE_KEY, JSON.stringify({ ts: Date.now(), data: data }));
  }

  function isDismissed(version) {
    var dismissed = safeGetStorage(DISMISS_KEY);
    if (!dismissed) return false;
    // Show again automatically if a newer version is released.
    return compareVersions(version, dismissed) <= 0;
  }

  function injectStyles() {
    if (document.getElementById('asi-island-styles')) return;
    var style = document.createElement('style');
    style.id = 'asi-island-styles';
    style.textContent = [
      ':root { --asi-top-offset: 0px; }',
      'html.asi-island-open body { padding-top: var(--asi-top-offset) !important; transition: padding-top .28s cubic-bezier(.22,1,.36,1); }',
      'html.asi-island-open body > header, html.asi-island-open body > .topbar { top: var(--asi-top-offset) !important; transition: top .28s cubic-bezier(.22,1,.36,1); }',
      'html.asi-island-open { scroll-padding-top: calc(75px + var(--asi-top-offset)) !important; }',

      /* Top-center camera zone wrapper */
      '#asi-island-root {',
      '  position: fixed !important;',
      '  top: calc(env(safe-area-inset-top, 0px) + 6px) !important;',
      '  left: 50% !important;',
      '  transform: translate3d(-50%, -18px, 0) scale(0.72) !important;',
      '  opacity: 0 !important;',
      '  z-index: 2147483000 !important;',
      '  width: auto !important;',
      '  max-width: calc(100vw - 16px) !important;',
      '  font-family: "Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, sans-serif !important;',
      '  pointer-events: none !important;',
      '  transition: transform .42s cubic-bezier(.2,1.25,.35,1), opacity .28s ease !important;',
      '  -webkit-font-smoothing: antialiased !important;',
      '  box-sizing: border-box !important;',
      '}',
      '#asi-island-root.asi-visible {',
      '  transform: translate3d(-50%, 0, 0) scale(1) !important;',
      '  opacity: 1 !important;',
      '  pointer-events: auto !important;',
      '}',
      '#asi-island-root.asi-hiding {',
      '  transform: translate3d(-50%, -22px, 0) scale(0.58) !important;',
      '  opacity: 0 !important;',
      '  pointer-events: none !important;',
      '  transition: transform .26s cubic-bezier(.4,0,1,1), opacity .2s ease !important;',
      '}',

      /* Keep the Dynamic Island authentically obsidian pitch-black even in Light mode */
      'html.light #asi-island-root { filter: invert(1) hue-rotate(180deg) !important; }',
      'html.light #asi-island-root img { filter: none !important; }',

      '#asi-island-root *, #asi-island-root *::before, #asi-island-root *::after {',
      '  box-sizing: border-box !important;',
      '}',

      /* Backdrop when expanded so tap-outside collapses cleanly */
      '#asi-island-backdrop {',
      '  position: fixed !important;',
      '  inset: 0 !important;',
      '  z-index: 2147482999 !important;',
      '  background: rgba(0, 0, 0, 0.28) !important;',
      '  opacity: 0 !important;',
      '  pointer-events: none !important;',
      '  transition: opacity .24s ease !important;',
      '}',
      '#asi-island-backdrop.asi-open {',
      '  opacity: 1 !important;',
      '  pointer-events: auto !important;',
      '}',

      /* Main obsidian Dynamic Island capsule */
      '#asi-island-pill {',
      '  position: relative !important;',
      '  background: #07080c !important;',
      '  background-image: linear-gradient(180deg, rgba(255,255,255,.075) 0%, rgba(255,255,255,.01) 42%, rgba(0,0,0,0) 100%) !important;',
      '  border: 1px solid rgba(255,255,255,.15) !important;',
      '  border-radius: 9999px !important;',
      '  box-shadow: 0 10px 28px rgba(0,0,0,.62), 0 0 0 1px rgba(255,0,60,.18), inset 0 1px 0 rgba(255,255,255,.18) !important;',
      '  color: #f5f6fa !important;',
      '  overflow: hidden !important;',
      '  transition: border-radius .34s cubic-bezier(.22,1,.36,1), width .34s cubic-bezier(.22,1,.36,1), box-shadow .3s ease !important;',
      '}',
      '#asi-island-root.asi-expanded #asi-island-pill {',
      '  border-radius: 26px !important;',
      '  width: min(calc(100vw - 20px), 372px) !important;',
      '  box-shadow: 0 20px 52px rgba(0,0,0,.78), 0 0 0 1px rgba(255,0,60,.34), 0 0 26px rgba(255,0,60,.16), inset 0 1px 0 rgba(255,255,255,.2) !important;',
      '}',

      /* Subtle camera-lens gloss dot at the very top center when expanded */
      '#asi-camera-notch {',
      '  display: none !important;',
      '  position: absolute !important;',
      '  top: 7px !important;',
      '  left: 50% !important;',
      '  transform: translateX(-50%) !important;',
      '  width: 34px !important;',
      '  height: 4px !important;',
      '  border-radius: 9999px !important;',
      '  background: rgba(255,255,255,.18) !important;',
      '}',
      '#asi-island-root.asi-expanded #asi-camera-notch { display: block !important; }',

      /* Compact row */
      '#asi-compact {',
      '  display: flex !important;',
      '  align-items: center !important;',
      '  gap: 8px !important;',
      '  height: 36px !important;',
      '  padding: 0 5px 0 6px !important;',
      '  white-space: nowrap !important;',
      '}',
      '#asi-island-root.asi-expanded #asi-compact { display: none !important; }',

      '#asi-compact-toggle {',
      '  display: inline-flex !important;',
      '  align-items: center !important;',
      '  gap: 7px !important;',
      '  background: transparent !important;',
      '  background-image: none !important;',
      '  border: 0 !important;',
      '  box-shadow: none !important;',
      '  padding: 2px 2px 2px 0 !important;',
      '  margin: 0 !important;',
      '  color: #f5f6fa !important;',
      '  cursor: pointer !important;',
      '  text-align: left !important;',
      '  border-radius: 9999px !important;',
      '  -webkit-tap-highlight-color: transparent !important;',
      '}',
      '.asi-icon-wrap {',
      '  position: relative !important;',
      '  width: 24px !important;',
      '  height: 24px !important;',
      '  flex-shrink: 0 !important;',
      '  display: inline-flex !important;',
      '  align-items: center !important;',
      '  justify-content: center !important;',
      '}',
      '.asi-icon-wrap img {',
      '  width: 24px !important;',
      '  height: 24px !important;',
      '  border-radius: 7px !important;',
      '  object-fit: cover !important;',
      '  display: block !important;',
      '  box-shadow: 0 2px 6px rgba(0,0,0,.45) !important;',
      '}',
      '.asi-live-dot {',
      '  position: absolute !important;',
      '  right: -2px !important;',
      '  bottom: -1px !important;',
      '  width: 8px !important;',
      '  height: 8px !important;',
      '  border-radius: 50% !important;',
      '  background: #ff003c !important;',
      '  border: 1.5px solid #07080c !important;',
      '  box-shadow: 0 0 8px rgba(255,0,60,.85) !important;',
      '  animation: asi-pulse 2s ease-in-out infinite !important;',
      '}',
      '@keyframes asi-pulse {',
      '  0%, 100% { transform: scale(1); opacity: 1; }',
      '  50% { transform: scale(1.22); opacity: .72; }',
      '}',
      '.asi-compact-title {',
      '  font-size: 12px !important;',
      '  font-weight: 800 !important;',
      '  letter-spacing: -.01em !important;',
      '  color: #ffffff !important;',
      '  line-height: 1 !important;',
      '}',
      '.asi-version-badge {',
      '  display: inline-flex !important;',
      '  align-items: center !important;',
      '  font-size: 10px !important;',
      '  font-weight: 800 !important;',
      '  color: #ff6b8d !important;',
      '  background: rgba(255,0,60,.16) !important;',
      '  border: 1px solid rgba(255,0,60,.36) !important;',
      '  border-radius: 9999px !important;',
      '  padding: 2px 6px !important;',
      '  line-height: 1.15 !important;',
      '  letter-spacing: .01em !important;',
      '}',
      '#asi-compact-dl {',
      '  display: inline-flex !important;',
      '  align-items: center !important;',
      '  gap: 4px !important;',
      '  height: 26px !important;',
      '  padding: 0 10px !important;',
      '  border-radius: 9999px !important;',
      '  background: linear-gradient(135deg, #ff003c 0%, #ff2a5f 100%) !important;',
      '  border: 1px solid rgba(255,130,160,.45) !important;',
      '  color: #ffffff !important;',
      '  font-size: 11px !important;',
      '  font-weight: 800 !important;',
      '  text-decoration: none !important;',
      '  letter-spacing: .01em !important;',
      '  box-shadow: 0 4px 12px rgba(255,0,60,.38) !important;',
      '  flex-shrink: 0 !important;',
      '  transition: transform .15s ease, filter .15s ease !important;',
      '}',
      '#asi-compact-dl:hover { filter: brightness(1.12) !important; transform: translateY(-0.5px) !important; }',
      '#asi-compact-dl:active { transform: scale(0.95) !important; }',
      '#asi-compact-dl svg { width: 12px !important; height: 12px !important; flex-shrink: 0 !important; }',

      '.asi-close-btn {',
      '  width: 24px !important;',
      '  height: 24px !important;',
      '  padding: 0 !important;',
      '  margin: 0 !important;',
      '  flex-shrink: 0 !important;',
      '  display: inline-flex !important;',
      '  align-items: center !important;',
      '  justify-content: center !important;',
      '  border-radius: 50% !important;',
      '  background: rgba(255,255,255,.10) !important;',
      '  background-image: none !important;',
      '  border: 1px solid rgba(255,255,255,.16) !important;',
      '  box-shadow: none !important;',
      '  color: #c8cdd8 !important;',
      '  cursor: pointer !important;',
      '  transition: background .16s ease, color .16s ease, transform .15s ease !important;',
      '  -webkit-tap-highlight-color: transparent !important;',
      '}',
      '.asi-close-btn:hover { background: rgba(255,255,255,.2) !important; color: #fff !important; }',
      '.asi-close-btn:active { transform: scale(0.9) !important; }',
      '.asi-close-btn svg { width: 12px !important; height: 12px !important; }',

      /* Expanded card */
      '#asi-expanded {',
      '  display: none !important;',
      '  padding: 18px 14px 14px !important;',
      '}',
      '#asi-island-root.asi-expanded #asi-expanded { display: block !important; }',

      '.asi-exp-top {',
      '  display: flex !important;',
      '  align-items: center !important;',
      '  gap: 11px !important;',
      '}',
      '.asi-exp-icon {',
      '  position: relative !important;',
      '  width: 44px !important;',
      '  height: 44px !important;',
      '  flex-shrink: 0 !important;',
      '}',
      '.asi-exp-icon img {',
      '  width: 44px !important;',
      '  height: 44px !important;',
      '  border-radius: 12px !important;',
      '  object-fit: cover !important;',
      '  display: block !important;',
      '  box-shadow: 0 6px 18px rgba(0,0,0,.5) !important;',
      '}',
      '.asi-exp-info {',
      '  flex: 1 !important;',
      '  min-width: 0 !important;',
      '}',
      '.asi-exp-title-row {',
      '  display: flex !important;',
      '  align-items: center !important;',
      '  gap: 6px !important;',
      '  flex-wrap: wrap !important;',
      '}',
      '.asi-exp-title {',
      '  font-size: 14px !important;',
      '  font-weight: 800 !important;',
      '  color: #ffffff !important;',
      '  line-height: 1.2 !important;',
      '  letter-spacing: -.015em !important;',
      '}',
      '.asi-exp-meta {',
      '  margin-top: 3px !important;',
      '  font-size: 11px !important;',
      '  font-weight: 600 !important;',
      '  color: #9ba3b4 !important;',
      '  line-height: 1.3 !important;',
      '}',
      '.asi-exp-controls {',
      '  display: flex !important;',
      '  align-items: center !important;',
      '  gap: 5px !important;',
      '  flex-shrink: 0 !important;',
      '  align-self: flex-start !important;',
      '}',

      '.asi-exp-summary {',
      '  margin-top: 10px !important;',
      '  padding: 8px 10px !important;',
      '  border-radius: 12px !important;',
      '  background: rgba(255,255,255,.045) !important;',
      '  border: 1px solid rgba(255,255,255,.08) !important;',
      '  font-size: 11.5px !important;',
      '  font-weight: 500 !important;',
      '  color: #d7dce6 !important;',
      '  line-height: 1.4 !important;',
      '}',

      '.asi-exp-actions {',
      '  display: grid !important;',
      '  grid-template-columns: 1.35fr 1fr !important;',
      '  gap: 8px !important;',
      '  margin-top: 11px !important;',
      '}',
      '.asi-action-primary, .asi-action-secondary {',
      '  display: inline-flex !important;',
      '  align-items: center !important;',
      '  justify-content: center !important;',
      '  gap: 6px !important;',
      '  height: 36px !important;',
      '  padding: 0 12px !important;',
      '  border-radius: 12px !important;',
      '  font-size: 12px !important;',
      '  font-weight: 800 !important;',
      '  text-decoration: none !important;',
      '  white-space: nowrap !important;',
      '  transition: transform .15s ease, filter .15s ease, background .15s ease !important;',
      '}',
      '.asi-action-primary {',
      '  background: linear-gradient(135deg, #ff003c 0%, #ff2a5f 100%) !important;',
      '  border: 1px solid rgba(255,130,160,.45) !important;',
      '  color: #ffffff !important;',
      '  box-shadow: 0 6px 18px rgba(255,0,60,.36) !important;',
      '}',
      '.asi-action-primary:hover { filter: brightness(1.1) !important; transform: translateY(-0.5px) !important; }',
      '.asi-action-secondary {',
      '  background: rgba(255,255,255,.08) !important;',
      '  border: 1px solid rgba(255,255,255,.16) !important;',
      '  color: #f3f5fa !important;',
      '}',
      '.asi-action-secondary:hover { background: rgba(255,255,255,.14) !important; }',
      '.asi-action-primary svg, .asi-action-secondary svg { width: 14px !important; height: 14px !important; flex-shrink: 0 !important; }',

      '.asi-exp-foot {',
      '  margin-top: 8px !important;',
      '  display: flex !important;',
      '  align-items: center !important;',
      '  justify-content: space-between !important;',
      '  font-size: 10px !important;',
      '  font-weight: 600 !important;',
      '  color: #7d8597 !important;',
      '}',

      /* Ultra-narrow phones (<=360px) */
      '@media (max-width: 360px) {',
      '  .asi-compact-title { font-size: 11px !important; }',
      '  #asi-compact { gap: 6px !important; padding: 0 4px 0 5px !important; }',
      '  #asi-compact-dl { padding: 0 8px !important; font-size: 10.5px !important; }',
      '  .asi-exp-actions { grid-template-columns: 1fr !important; }',
      '}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  var DL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>';
  var CLOSE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  var CHEVRON_UP_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
  var ARROW_RIGHT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';

  var state = {
    release: FALLBACK,
    expanded: false,
    mounted: false,
    hidden: false
  };

  var rootEl, backdropEl;

  function setTopOffset(px) {
    document.documentElement.style.setProperty('--asi-top-offset', px + 'px');
    document.documentElement.classList.toggle('asi-island-open', px > 0);
  }

  function updateUI(rel) {
    if (!rootEl || !rel) return;
    state.release = rel;
    var verText = 'v' + normalizeVersion(rel.version || rel.tagName);
    var sizeText = formatBytes(rel.apkSize);

    var cVer = rootEl.querySelector('#asi-compact-ver');
    var eVer = rootEl.querySelector('#asi-exp-ver');
    var cDl = rootEl.querySelector('#asi-compact-dl');
    var eDl = rootEl.querySelector('#asi-exp-dl');
    var eMeta = rootEl.querySelector('#asi-exp-meta');
    var eSum = rootEl.querySelector('#asi-exp-summary');
    var eFootVer = rootEl.querySelector('#asi-exp-foot-ver');

    if (cVer) cVer.textContent = verText;
    if (eVer) eVer.textContent = verText + ' · Latest';
    if (cDl) {
      cDl.href = rel.apkUrl;
      cDl.setAttribute('download', rel.apkName || 'AniStream.apk');
      cDl.setAttribute('aria-label', 'Download AniStream ' + verText + ' APK');
    }
    if (eDl) {
      eDl.href = rel.apkUrl;
      eDl.setAttribute('download', rel.apkName || 'AniStream.apk');
    }
    if (eMeta) {
      eMeta.textContent = 'Android APK' + (sizeText ? ' · ' + sizeText : '') + ' · Ad-Free';
    }
    if (eSum) {
      eSum.textContent = rel.summary || FALLBACK.summary;
    }
    if (eFootVer) {
      eFootVer.textContent = 'Auto-synced · ' + (rel.apkName || ('AniStream-' + verText + '.apk'));
    }
  }

  function setExpanded(open) {
    state.expanded = !!open;
    if (!rootEl) return;
    rootEl.classList.toggle('asi-expanded', state.expanded);
    if (backdropEl) backdropEl.classList.toggle('asi-open', state.expanded);
  }

  function showIsland() {
    if (!rootEl) return;
    state.hidden = false;
    rootEl.classList.remove('asi-hiding');
    setTopOffset(46);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (rootEl && !state.hidden) rootEl.classList.add('asi-visible');
      });
    });
  }

  function dismissIsland() {
    if (!rootEl) return;
    state.hidden = true;
    setExpanded(false);
    safeSetStorage(DISMISS_KEY, normalizeVersion(state.release.version || state.release.tagName));
    rootEl.classList.remove('asi-visible');
    rootEl.classList.add('asi-hiding');
    setTopOffset(0);
    setTimeout(function () {
      if (state.hidden && rootEl) rootEl.style.display = 'none';
    }, 300);
  }

  function mount(initialRelease) {
    if (state.mounted) {
      updateUI(initialRelease);
      return;
    }
    injectStyles();

    backdropEl = document.createElement('div');
    backdropEl.id = 'asi-island-backdrop';
    backdropEl.addEventListener('click', function () { setExpanded(false); });

    rootEl = document.createElement('aside');
    rootEl.id = 'asi-island-root';
    rootEl.setAttribute('role', 'region');
    rootEl.setAttribute('aria-label', 'AniStream App Download');

    rootEl.innerHTML = [
      '<div id="asi-island-pill">',
      '  <div id="asi-camera-notch" aria-hidden="true"></div>',
      '  <div id="asi-compact">',
      '    <button type="button" id="asi-compact-toggle" aria-expanded="false" aria-label="Expand AniStream App popup">',
      '      <span class="asi-icon-wrap">',
      '        <img src="' + ICON_URL + '" alt="AniStream App" width="24" height="24" onerror="this.style.visibility=\'hidden\'">',
      '        <span class="asi-live-dot" aria-hidden="true"></span>',
      '      </span>',
      '      <span class="asi-compact-title">AniStream App</span>',
      '      <span class="asi-version-badge" id="asi-compact-ver">v3.5.0</span>',
      '    </button>',
      '    <a id="asi-compact-dl" href="' + FALLBACK.apkUrl + '" target="_blank" rel="noopener noreferrer" download>',
      '      ' + DL_ICON + '<span>APK</span>',
      '    </a>',
      '    <button type="button" class="asi-close-btn" id="asi-compact-close" aria-label="Close app popup" title="Dismiss">',
      '      ' + CLOSE_ICON,
      '    </button>',
      '  </div>',
      '  <div id="asi-expanded">',
      '    <div class="asi-exp-top">',
      '      <div class="asi-exp-icon">',
      '        <img src="' + ICON_URL + '" alt="AniStream App" width="44" height="44" onerror="this.style.visibility=\'hidden\'">',
      '        <span class="asi-live-dot" aria-hidden="true"></span>',
      '      </div>',
      '      <div class="asi-exp-info">',
      '        <div class="asi-exp-title-row">',
      '          <span class="asi-exp-title">AniStream App</span>',
      '          <span class="asi-version-badge" id="asi-exp-ver">v3.5.0 · Latest</span>',
      '        </div>',
      '        <div class="asi-exp-meta" id="asi-exp-meta">Android APK · Ad-Free</div>',
      '      </div>',
      '      <div class="asi-exp-controls">',
      '        <button type="button" class="asi-close-btn" id="asi-exp-collapse" aria-label="Collapse popup" title="Minimize">',
      '          ' + CHEVRON_UP_ICON,
      '        </button>',
      '        <button type="button" class="asi-close-btn" id="asi-exp-close" aria-label="Close app popup" title="Dismiss">',
      '          ' + CLOSE_ICON,
      '        </button>',
      '      </div>',
      '    </div>',
      '    <div class="asi-exp-summary" id="asi-exp-summary"></div>',
      '    <div class="asi-exp-actions">',
      '      <a class="asi-action-primary" id="asi-exp-dl" href="' + FALLBACK.apkUrl + '" target="_blank" rel="noopener noreferrer" download>',
      '        ' + DL_ICON + '<span>Download APK</span>',
      '      </a>',
      '      <a class="asi-action-secondary" href="' + DOWNLOAD_PAGE_URL + '">',
      '        <span>App Page</span>' + ARROW_RIGHT_ICON,
      '      </a>',
      '    </div>',
      '    <div class="asi-exp-foot">',
      '      <span id="asi-exp-foot-ver">Auto-synced from latest release</span>',
      '      <span>Tap × to hide</span>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('');

    document.body.appendChild(backdropEl);
    document.body.appendChild(rootEl);
    state.mounted = true;

    updateUI(initialRelease);

    var toggleBtn = rootEl.querySelector('#asi-compact-toggle');
    var collapseBtn = rootEl.querySelector('#asi-exp-collapse');
    var compactClose = rootEl.querySelector('#asi-compact-close');
    var expClose = rootEl.querySelector('#asi-exp-close');

    if (toggleBtn) {
      toggleBtn.addEventListener('click', function () {
        setExpanded(!state.expanded);
        toggleBtn.setAttribute('aria-expanded', state.expanded ? 'true' : 'false');
      });
    }
    if (collapseBtn) {
      collapseBtn.addEventListener('click', function () {
        setExpanded(false);
        if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
      });
    }
    if (compactClose) compactClose.addEventListener('click', dismissIsland);
    if (expClose) expClose.addEventListener('click', dismissIsland);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.expanded) setExpanded(false);
    });

    showIsland();
  }

  function fetchLatestRelease(callback) {
    if (typeof window.fetch !== 'function') {
      callback(null);
      return;
    }
    fetch(API_URL, {
      headers: { Accept: 'application/vnd.github+json' }
    })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (json) {
        var parsed = parseRelease(json);
        if (parsed) {
          writeCachedRelease(parsed);
          callback(parsed);
        } else {
          callback(null);
        }
      })
      .catch(function () {
        callback(null);
      });
  }

  function init() {
    var cached = readCachedRelease();
    var initial = (cached && cached.data) ? cached.data : FALLBACK;

    if (!isDismissed(initial.version)) {
      mount(initial);
    }

    // Fetch fresh release info when cache is missing/stale so new versions auto-update immediately.
    if (!cached || !cached.fresh) {
      fetchLatestRelease(function (fresh) {
        if (!fresh) return;
        if (state.mounted) {
          updateUI(fresh);
          // If user dismissed an older version before the fresh fetch resolved, reveal the new version.
          if (state.hidden && !isDismissed(fresh.version)) {
            rootEl.style.display = '';
            showIsland();
          }
        } else if (!isDismissed(fresh.version)) {
          mount(fresh);
        }
      });
    }
  }

  // Expose lightweight debug/control API.
  window.AniStreamIsland = {
    reset: function () {
      safeRemoveStorage(DISMISS_KEY);
      var cached = readCachedRelease();
      var rel = (cached && cached.data) ? cached.data : FALLBACK;
      if (state.mounted && rootEl) {
        rootEl.style.display = '';
        updateUI(rel);
        showIsland();
      } else {
        mount(rel);
      }
    },
    expand: function () { if (state.mounted) setExpanded(true); },
    collapse: function () { if (state.mounted) setExpanded(false); },
    dismiss: dismissIsland,
    getRelease: function () { return state.release; }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
