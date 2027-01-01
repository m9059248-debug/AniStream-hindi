/* =========================================================
   AniStream Hindi - Shared Auth Security Helpers
   Cloudflare Turnstile + HIBP k-Anonymity Password Check
   + Client-Side Brute-Force Cooldown
   ========================================================= */
(function (global) {
  "use strict";

  const TURNSTILE_SITEKEY = "0x4AAAAAAHMNI9-LURerMB1J";
  const TURNSTILE_SCRIPT_SRC =
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

  let scriptPromise = null;

  function loadTurnstileScript() {
    if (global.turnstile) return Promise.resolve(global.turnstile);
    if (scriptPromise) return scriptPromise;

    scriptPromise = new Promise((resolve) => {
      const existing = document.querySelector(
        'script[src*="challenges.cloudflare.com/turnstile"]'
      );
      const finish = () => resolve(global.turnstile || null);

      if (existing) {
        existing.addEventListener("load", finish, { once: true });
        existing.addEventListener("error", () => resolve(null), { once: true });
        setTimeout(finish, 4000);
        return;
      }

      const script = document.createElement("script");
      script.src = TURNSTILE_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      script.onload = finish;
      script.onerror = () => resolve(null);
      document.head.appendChild(script);
      setTimeout(finish, 5000);
    });

    return scriptPromise;
  }

  function createTurnstileController(containerOrId, options) {
    const opts = options || {};
    let token = "";
    let widgetId = null;
    let rendered = false;
    let loadAttempted = false;

    function resolveContainer() {
      return typeof containerOrId === "string"
        ? document.getElementById(containerOrId)
        : containerOrId;
    }

    async function mount() {
      const container = resolveContainer();
      if (!container) return false;
      if (rendered && widgetId !== null) return true;

      loadAttempted = true;
      const api = await loadTurnstileScript();
      if (!api || typeof api.render !== "function") {
        container.dataset.turnstileUnavailable = "1";
        return false;
      }

      try {
        container.innerHTML = "";
        widgetId = api.render(container, {
          sitekey: TURNSTILE_SITEKEY,
          theme: opts.theme || "auto",
          size: opts.size || "normal",
          callback: function (value) {
            token = value || "";
            if (typeof opts.onToken === "function") opts.onToken(token);
          },
          "expired-callback": function () {
            token = "";
            if (typeof opts.onToken === "function") opts.onToken("");
          },
          "error-callback": function () {
            token = "";
            if (typeof opts.onToken === "function") opts.onToken("");
          },
        });
        rendered = widgetId !== null && widgetId !== undefined;
        return rendered;
      } catch (err) {
        console.warn("Turnstile render warning:", err);
        container.dataset.turnstileUnavailable = "1";
        return false;
      }
    }

    function getToken() {
      return token;
    }

    function isRequiredAndMissing() {
      return rendered && !token;
    }

    function isLoaded() {
      return rendered;
    }

    function reset() {
      token = "";
      if (rendered && widgetId !== null && global.turnstile) {
        try {
          global.turnstile.reset(widgetId);
        } catch (err) {}
      }
    }

    return {
      mount,
      getToken,
      isRequiredAndMissing,
      isLoaded,
      reset,
      wasAttempted: () => loadAttempted,
    };
  }

  /* ---------------------------------------------------------
     Leaked Password Check via HaveIBeenPwned k-Anonymity API
     Only the first 5 SHA-1 hex chars leave the browser.
     --------------------------------------------------------- */
  async function checkLeakedPassword(password) {
    if (!password || !global.crypto?.subtle) {
      return { checked: false, leaked: false, count: 0 };
    }

    try {
      const encoded = new TextEncoder().encode(password);
      const digest = await global.crypto.subtle.digest("SHA-1", encoded);
      const hashHex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase();

      const prefix = hashHex.slice(0, 5);
      const suffix = hashHex.slice(5);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch("https://api.pwnedpasswords.com/range/" + prefix, {
        headers: { "Add-Padding": "true" },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) return { checked: false, leaked: false, count: 0 };

      const text = await res.text();
      const lines = text.split(/\r?\n/);
      for (const line of lines) {
        const parts = line.split(":");
        if (parts[0] && parts[0].trim().toUpperCase() === suffix) {
          const count = parseInt((parts[1] || "0").trim(), 10) || 0;
          if (count > 0) {
            return { checked: true, leaked: true, count };
          }
        }
      }

      return { checked: true, leaked: false, count: 0 };
    } catch (err) {
      // Fail open on network/CORS timeout so legitimate signups are never bricked offline.
      return { checked: false, leaked: false, count: 0 };
    }
  }

  /* ---------------------------------------------------------
     Client-Side Login Rate Limit / Cooldown Guard
     --------------------------------------------------------- */
  function createRateLimiter(storageKey, maxAttempts, baseCooldownSec) {
    const key = "anistream_rl_" + (storageKey || "auth");
    const limit = maxAttempts || 5;
    const baseSec = baseCooldownSec || 60;

    function readState() {
      try {
        const raw = global.localStorage?.getItem(key);
        if (!raw) return { failures: 0, lockedUntil: 0, strikes: 0 };
        const parsed = JSON.parse(raw);
        return {
          failures: Number(parsed.failures) || 0,
          lockedUntil: Number(parsed.lockedUntil) || 0,
          strikes: Number(parsed.strikes) || 0,
        };
      } catch (e) {
        return { failures: 0, lockedUntil: 0, strikes: 0 };
      }
    }

    function writeState(state) {
      try {
        global.localStorage?.setItem(key, JSON.stringify(state));
      } catch (e) {}
    }

    function getRemainingSeconds() {
      const state = readState();
      const diff = state.lockedUntil - Date.now();
      return diff > 0 ? Math.ceil(diff / 1000) : 0;
    }

    function recordFailure() {
      const state = readState();
      if (state.lockedUntil > Date.now()) {
        return Math.ceil((state.lockedUntil - Date.now()) / 1000);
      }
      state.failures += 1;
      if (state.failures >= limit) {
        const multiplier = Math.min(8, Math.pow(2, state.strikes));
        const lockMs = baseSec * multiplier * 1000;
        state.lockedUntil = Date.now() + lockMs;
        state.failures = 0;
        state.strikes = Math.min(state.strikes + 1, 4);
        writeState(state);
        return Math.ceil(lockMs / 1000);
      }
      writeState(state);
      return 0;
    }

    function recordSuccess() {
      try {
        global.localStorage?.removeItem(key);
      } catch (e) {}
    }

    return {
      getRemainingSeconds,
      recordFailure,
      recordSuccess,
    };
  }

  global.AniSecurity = {
    TURNSTILE_SITEKEY,
    loadTurnstileScript,
    createTurnstileController,
    checkLeakedPassword,
    createRateLimiter,
  };
})(window);
