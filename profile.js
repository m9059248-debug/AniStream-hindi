
/* ==========================================
   AniStream Hindi - Universal Profile System
   + Automatic Watch History Display
========================================== */

const SUPABASE_URL = "https://gmacsiymybvfcxydvkla.supabase.co";
const SUPABASE_KEY = "sb_publishable_Li6BRvLN87cvF8zghHQCxw_STmBDeGF";

const db = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY,
  { auth: { experimental: { passkey: true } } }
);

let currentUser = null;
let historyRequest = 0;
let historyRecords = [];
let historyPage = 1;
const HISTORY_PER_PAGE = 18;

const loginRateLimiter = window.AniSecurity?.createRateLimiter("profile_login", 5, 60);
const loginTurnstile = window.AniSecurity?.createTurnstileController("loginTurnstile", { theme: "light" });
const signupTurnstile = window.AniSecurity?.createTurnstileController("signupTurnstile", { theme: "light" });
let pendingEnrollFactorId = "";
let pendingEnrollSecret = "";
let lastUnconfirmedEmail = "";

const el = (...ids) => {
  for (const id of ids) {
    const node = document.getElementById(id);
    if (node) return node;
  }
  return null;
};

/* ==========================================
   MESSAGE
========================================== */

function msg(text, type = "info") {
  const box = el("profileMessage");

  if (!box) {
    console.log(text);
    return;
  }

  box.textContent = text;
  box.className = "profile-message show " + type;
}

function clearMsg() {
  const box = el("profileMessage");

  if (box) {
    box.textContent = "";
    box.className = "profile-message";
  }
}

/* ==========================================
   SHOW / HIDE SECTIONS
========================================== */

function showMfaChallengeView(show) {
  const mfaBox = el("mfaChallengeBox");
  const loginForm = el("loginForm");
  const signupForm = el("signupForm");
  const resendBox = el("resendVerifyBox");
  const orDiv = el("authOrDivider");
  const gBtn = el("googleLoginBtn");
  const pBtn = el("passkeyLoginBtn");
  const tabsWrap = el("authPanel")?.querySelector(".tabs");

  if (mfaBox) mfaBox.hidden = !show;
  if (tabsWrap) tabsWrap.hidden = show;
  if (orDiv) orDiv.hidden = show;
  if (gBtn) gBtn.hidden = show;
  if (pBtn) pBtn.hidden = show;
  if (show) {
    if (loginForm) loginForm.hidden = true;
    if (signupForm) signupForm.hidden = true;
    if (resendBox) resendBox.hidden = true;
    if (el("mfaLoginCode")) {
      el("mfaLoginCode").value = "";
      el("mfaLoginCode").focus();
    }
  }
}

function showLogin() {
  const auth = el("authPanel");
  const account = el("profilePanel");
  const history = el("watchHistoryPanel");

  if (auth) auth.hidden = false;
  if (account) account.hidden = true;
  if (history) history.hidden = true;

  showMfaChallengeView(false);
  clearHistory();
}

function showAccount() {
  const auth = el("authPanel");
  const account = el("profilePanel");
  const history = el("watchHistoryPanel");

  if (auth) auth.hidden = true;
  if (account) account.hidden = false;
  if (history) history.hidden = false;
}

/* ==========================================
   USER NAME
========================================== */

function userName(user) {
  const meta = user.user_metadata || {};

  return meta.full_name ||
    meta.name ||
    meta.username ||
    user.email?.split("@")[0] ||
    "AniStream User";
}

/* ==========================================
   LOGIN / SIGNUP TABS
========================================== */

function switchTab(tab) {
  const login = tab === "login";

  showMfaChallengeView(false);

  const loginForm = el("loginForm");
  const signupForm = el("signupForm");
  const resendBox = el("resendVerifyBox");

  if (loginForm) loginForm.hidden = !login;
  if (signupForm) signupForm.hidden = login;
  if (resendBox) resendBox.hidden = true;

  el("loginTab")?.classList.toggle("active", login);
  el("signupTab")?.classList.toggle("active", !login);

  if (login) {
    loginTurnstile?.mount();
  } else {
    signupTurnstile?.mount();
  }

  clearMsg();
}

/* ==========================================
   PROFILE AVATAR
========================================== */

async function renderAvatar(user) {
  const meta = user.user_metadata || {};
  const name = userName(user);

  const initial = el("profileInitial");
  const preview = el("avatarPreview");

  let imageUrl = meta.avatar_url || meta.picture || "";

  if (meta.avatar_path) {
    const { data, error } = await db.storage
      .from("avatars")
      .createSignedUrl(meta.avatar_path, 3600);

    if (!error && data?.signedUrl) {
      imageUrl = data.signedUrl;
    }
  }

  if (initial) {
    initial.textContent = name.charAt(0).toUpperCase();
  }

  if (preview) {
    if (imageUrl && /^https?:\/\//i.test(imageUrl)) {
      preview.src = imageUrl;
      preview.style.display = "block";
    } else {
      preview.removeAttribute("src");
      preview.style.display = "none";
    }
  }
}

/* ==========================================
   PROFILE COVER BACKGROUND
========================================== */
async function renderCover(user) {
  const hero = el("profileHero");
  if (!hero) return;
  const path = user?.user_metadata?.cover_path;
  if (!path) {
    hero.style.backgroundImage = "";
    return;
  }
  try {
    const { data, error } = await db.storage.from("avatars").createSignedUrl(path, 3600);
    if (error) throw error;
    if (data?.signedUrl) {
      hero.style.backgroundImage = `linear-gradient(180deg,rgba(5,7,12,.15),rgba(5,7,12,.78)),url("${data.signedUrl}")`;
      hero.style.backgroundSize = "cover";
      hero.style.backgroundPosition = "center";
    }
  } catch (error) {
    console.error("Cover render error:", error);
    hero.style.backgroundImage = "";
  }
}

async function uploadCover(event) {
  if (!currentUser) return msg("Please login first.", "error");
  const file = event.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) { event.target.value = ""; return msg("Select a valid image file.", "error"); }
  if (file.size > 5 * 1024 * 1024) { event.target.value = ""; return msg("Cover image must be under 5 MB.", "error"); }
  const oldPath = currentUser.user_metadata?.cover_path;
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `${currentUser.id}/cover-${Date.now()}.${ext}`;
  try {
    msg("Uploading cover background...", "info");
    const { error: uploadError } = await db.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: false });
    if (uploadError) throw uploadError;
    const { data, error } = await db.auth.updateUser({ data: { cover_path: path } });
    if (error) { await db.storage.from("avatars").remove([path]); throw error; }
    currentUser = data.user;
    await renderCover(currentUser);
    if (oldPath) await db.storage.from("avatars").remove([oldPath]);
    msg("Cover background updated!", "success");
  } catch (error) { msg("Cover upload failed: " + error.message, "error"); }
  event.target.value = "";
}

async function removeCover() {
  if (!currentUser) return;
  const path = currentUser.user_metadata?.cover_path;
  if (!path) return msg("No cover background uploaded yet.", "info");
  if (!confirm("Remove your cover background?")) return;
  try {
    const { data, error } = await db.auth.updateUser({ data: { cover_path: null } });
    if (error) throw error;
    currentUser = data.user;
    await db.storage.from("avatars").remove([path]);
    await renderCover(currentUser);
    msg("Cover background removed.", "success");
  } catch (error) { msg("Could not remove cover: " + error.message, "error"); }
}

/* ==========================================
   LOAD PROFILE
========================================== */

async function handleAuthenticatedUser(user) {
  if (!user) {
    currentUser = null;
    showLogin();
    return false;
  }

  try {
    if (db.auth.mfa?.getAuthenticatorAssuranceLevel) {
      const { data: aal } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
        currentUser = null;
        const auth = el("authPanel");
        const account = el("profilePanel");
        const history = el("watchHistoryPanel");
        if (auth) auth.hidden = false;
        if (account) account.hidden = true;
        if (history) history.hidden = true;
        showMfaChallengeView(true);
        msg("2-Step Verification required. Enter code from your Authenticator app.", "info");
        return false;
      }
    }
  } catch (err) {
    console.warn("AAL check warning:", err);
  }

  await loadProfile(user);
  return true;
}

async function verifyMfaChallengeLogin() {
  clearMsg();
  const code = (el("mfaLoginCode")?.value || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) {
    return msg("Enter valid 6-digit Authenticator code.", "error");
  }

  const btn = el("mfaVerifyLoginBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Verifying...";
  }

  try {
    const { data: factorsData, error: listErr } = await db.auth.mfa.listFactors();
    if (listErr) throw listErr;
    const totpFactor = (factorsData?.totp || []).find((f) => f.status === "verified") || factorsData?.totp?.[0];
    if (!totpFactor) throw new Error("No verified TOTP factor found.");

    const { data: chData, error: chErr } = await db.auth.mfa.challenge({ factorId: totpFactor.id });
    if (chErr) throw chErr;

    const { error: verErr } = await db.auth.mfa.verify({
      factorId: totpFactor.id,
      challengeId: chData.id,
      code,
    });
    if (verErr) throw verErr;

    const { data: userData } = await db.auth.getUser();
    showMfaChallengeView(false);
    await loadProfile(userData?.user || null);
    msg("2FA verified! Login successful.", "success");
  } catch (error) {
    msg(error.message || "Invalid 2FA code.", "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Verify & Continue";
    }
  }
}

async function cancelMfaChallengeLogin() {
  try {
    await db.auth.signOut();
  } catch (e) {}
  currentUser = null;
  showLogin();
  switchTab("login");
  msg("2FA cancelled. Signed out.", "info");
}

async function loadSecurityStatus(user) {
  if (!user) return;

  // 1. Email Verification Status
  const eBadge = el("emailVerifyBadge");
  const eSub = el("emailVerifySub");
  const eBtn = el("resendOwnVerifyBtn");
  const isConfirmed = Boolean(user.email_confirmed_at || user.confirmed_at);
  if (eBadge) {
    eBadge.textContent = isConfirmed ? "Verified" : "Unverified";
    eBadge.className = "sec-badge " + (isConfirmed ? "on" : "off");
  }
  if (eSub) {
    eSub.textContent = isConfirmed
      ? `Verified email: ${user.email || "—"}`
      : "Email verify karna baaki hai. Security notifications verified email par aate hain.";
  }
  if (eBtn) eBtn.hidden = isConfirmed;

  // 2. TOTP 2FA Status
  const mBadge = el("mfaStatusBadge");
  const mSub = el("mfaStatusSub");
  const mEnrollBtn = el("mfaStartEnrollBtn");
  const mDisableBtn = el("mfaDisableBtn");

  try {
    const { data: fData, error: fErr } = await db.auth.mfa.listFactors();
    if (!fErr && fData) {
      const verifiedTotp = (fData.totp || []).filter((f) => f.status === "verified");
      const active = verifiedTotp.length > 0;
      if (mBadge) {
        mBadge.textContent = active ? "Enabled" : "Off";
        mBadge.className = "sec-badge " + (active ? "on" : "off");
      }
      if (mSub) {
        mSub.textContent = active
          ? "2-Step Verification active hai. Har login par 6-digit TOTP code maanga jayega."
          : "Google Authenticator / Authy app se apna account lock karein.";
      }
      if (mEnrollBtn) mEnrollBtn.hidden = active;
      if (mDisableBtn) {
        mDisableBtn.hidden = !active;
        mDisableBtn.dataset.factorId = active ? verifiedTotp[0].id : "";
      }
    }
  } catch (err) {
    console.warn("MFA status load warning:", err);
  }

  // 3. Passkeys Status
  await loadPasskeyList();
}

async function startTotpEnroll() {
  if (!currentUser) return;
  clearMsg();
  const setupBox = el("totpSetupBox");
  const qrImg = el("totpQrImg");
  const secretEl = el("totpSecretText");
  const codeInput = el("totpEnrollCode");

  try {
    // Clean up any leftover unverified TOTP factor first so enrollment always succeeds cleanly
    const { data: existing } = await db.auth.mfa.listFactors();
    for (const f of existing?.all || []) {
      if (f.factor_type === "totp" && f.status === "unverified") {
        await db.auth.mfa.unenroll({ factorId: f.id });
      }
    }

    const { data, error } = await db.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "AniStream Authenticator",
    });
    if (error) throw error;

    pendingEnrollFactorId = data.id;
    pendingEnrollSecret = data.totp?.secret || "";
    if (qrImg && data.totp?.qr_code) qrImg.src = data.totp.qr_code;
    if (secretEl) secretEl.textContent = pendingEnrollSecret || "—";
    if (codeInput) codeInput.value = "";
    if (setupBox) setupBox.hidden = false;
    msg("QR code scan karein aur 6-digit code daalkar Activate par click karein.", "info");
  } catch (error) {
    msg("2FA setup failed: " + error.message, "error");
  }
}

async function confirmTotpEnroll() {
  clearMsg();
  const code = (el("totpEnrollCode")?.value || "").replace(/\s+/g, "");
  if (!pendingEnrollFactorId) return msg("Please start 2FA setup first.", "error");
  if (!/^\d{6}$/.test(code)) return msg("Enter valid 6-digit code from Authenticator app.", "error");

  const btn = el("totpConfirmEnrollBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Verifying...";
  }

  try {
    const { data: chData, error: chErr } = await db.auth.mfa.challenge({
      factorId: pendingEnrollFactorId,
    });
    if (chErr) throw chErr;

    const { error: verErr } = await db.auth.mfa.verify({
      factorId: pendingEnrollFactorId,
      challengeId: chData.id,
      code,
    });
    if (verErr) throw verErr;

    pendingEnrollFactorId = "";
    pendingEnrollSecret = "";
    if (el("totpSetupBox")) el("totpSetupBox").hidden = true;
    await loadSecurityStatus(currentUser);
    msg("✅ 2-Step Verification (2FA) enabled successfully!", "success");
  } catch (error) {
    msg("Verification failed: " + error.message, "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Verify & Activate 2FA";
    }
  }
}

function cancelTotpEnroll() {
  if (pendingEnrollFactorId) {
    db.auth.mfa.unenroll({ factorId: pendingEnrollFactorId }).catch(() => {});
    pendingEnrollFactorId = "";
    pendingEnrollSecret = "";
  }
  if (el("totpSetupBox")) el("totpSetupBox").hidden = true;
  clearMsg();
}

async function disableTotpMfa() {
  const factorId = el("mfaDisableBtn")?.dataset.factorId;
  if (!factorId) return;
  if (!confirm("2-Step Verification (2FA) disable karna chahte hain?")) return;

  try {
    const { error } = await db.auth.mfa.unenroll({ factorId });
    if (error) throw error;
    await db.auth.refreshSession().catch(() => {});
    await loadSecurityStatus(currentUser);
    msg("2-Step Verification disabled.", "success");
  } catch (error) {
    msg("2FA disable failed: " + error.message, "error");
  }
}

async function loadPasskeyList() {
  const badge = el("passkeyStatusBadge");
  const sub = el("passkeyStatusSub");
  const listBox = el("passkeyListBox");
  if (!listBox) return;
  listBox.replaceChildren();

  if (!db.auth.passkey || typeof db.auth.passkey.list !== "function") {
    if (badge) badge.textContent = "SDK N/A";
    return;
  }

  try {
    const { data, error } = await db.auth.passkey.list();
    if (error) {
      if (String(error.code || error.message).includes("passkey_disabled")) {
        if (badge) {
          badge.textContent = "Pending Server";
          badge.className = "sec-badge off";
        }
        if (sub) {
          sub.textContent = "Supabase Dashboard → Authentication → Passkeys ON karne ke baad Passkey add kar sakte hain.";
        }
        return;
      }
      throw error;
    }

    const keys = Array.isArray(data) ? data : (data?.passkeys || []);
    if (badge) {
      badge.textContent = keys.length + " Added";
      badge.className = "sec-badge " + (keys.length ? "on" : "off");
    }
    if (sub) {
      sub.textContent = keys.length
        ? "Biometric / Device Passkey login active hai."
        : "Fingerprint, Face ID ya PIN se passwordless login ke liye passkey add karein.";
    }

    keys.forEach((pk) => {
      const row = document.createElement("div");
      row.className = "passkey-row";
      const label = document.createElement("span");
      const created = pk.created_at ? new Date(pk.created_at).toLocaleDateString("en-IN") : "";
      label.textContent = "🔑 " + (pk.friendly_name || "Device Passkey") + (created ? " · " + created : "");
      const del = document.createElement("button");
      del.type = "button";
      del.className = "sec-btn danger";
      del.textContent = "Remove";
      del.onclick = async () => {
        if (!confirm("Remove this passkey?")) return;
        const { error: delErr } = await db.auth.passkey.delete({ passkeyId: pk.id });
        if (delErr) return msg("Passkey remove failed: " + delErr.message, "error");
        await loadPasskeyList();
        msg("Passkey removed.", "success");
      };
      row.append(label, del);
      listBox.appendChild(row);
    });
  } catch (err) {
    console.warn("Passkey list warning:", err);
  }
}

async function registerNewPasskey() {
  clearMsg();
  if (!currentUser) return msg("Please login first.", "error");
  if (!window.PublicKeyCredential || typeof db.auth.registerPasskey !== "function") {
    return msg("Yeh browser Passkeys support nahi karta.", "error");
  }

  const btn = el("registerPasskeyBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Waiting for device...";
  }

  try {
    const { error } = await db.auth.registerPasskey();
    if (error) {
      if (String(error.code || error.message).includes("passkey_disabled")) {
        return msg("Supabase Dashboard → Authentication → Passkeys pehle ON karein.", "error");
      }
      throw error;
    }
    await loadPasskeyList();
    msg("✅ Passkey registered successfully!", "success");
  } catch (error) {
    msg("Passkey registration failed: " + (error.message || "Cancelled"), "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "➕ Add Passkey";
    }
  }
}

async function passkeySignIn() {
  clearMsg();
  if (!window.PublicKeyCredential || typeof db.auth.signInWithPasskey !== "function") {
    return msg("Yeh browser Passkey login support nahi karta.", "error");
  }

  const btn = el("passkeyLoginBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Verifying Passkey...";
  }

  try {
    const { data, error } = await db.auth.signInWithPasskey();
    if (error) {
      if (String(error.code || error.message).includes("passkey_disabled")) {
        return msg("Supabase Dashboard → Authentication → Passkeys abhi OFF hai. Pehle wahan ON karein.", "error");
      }
      throw error;
    }
    if (data?.user) {
      loginRateLimiter?.recordSuccess();
      const entered = await handleAuthenticatedUser(data.user);
      if (entered) msg("Passkey login successful!", "success");
    }
  } catch (error) {
    msg("Passkey login failed: " + (error.message || "Cancelled"), "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "🔑 Sign in with Passkey";
    }
  }
}

async function resendVerificationEmail(emailOverride) {
  clearMsg();
  const targetEmail = (emailOverride || lastUnconfirmedEmail || currentUser?.email || el("loginEmail")?.value || "").trim();
  if (!targetEmail) return msg("Email address enter karein.", "error");

  try {
    const { error } = await db.auth.resend({
      type: "signup",
      email: targetEmail,
      options: {
        emailRedirectTo: new URL("profile.html", window.location.href).href,
      },
    });
    if (error) throw error;
    msg("Verification email sent to " + targetEmail + ". Inbox/Spam check karein.", "success");
  } catch (error) {
    msg("Verification email failed: " + error.message, "error");
  }
}

async function loadProfile(user) {
  if (!user) {
    currentUser = null;
    showLogin();
    return;
  }

  currentUser = user;

  const meta = user.user_metadata || {};
  const name = userName(user);

  showAccount();

  if (el("profileName")) {
    el("profileName").textContent = name;
  }

  if (el("profileEmail")) {
    el("profileEmail").textContent = user.email || "";
  }

  if (el("usernameInput")) {
    el("usernameInput").value = meta.username || "";
  }

  if (el("bioInput")) {
    el("bioInput").value = meta.bio || "";
  }

  if (el("joinedDate")) {
    el("joinedDate").textContent = user.created_at
      ? new Date(user.created_at).toLocaleDateString("en-IN")
      : "—";
  }

  await renderAvatar(user);
  await renderCover(user);

  await Promise.allSettled([
    loadWatchHistory(user.id),
    loadSecurityStatus(user),
  ]);
}

/* ==========================================
   SIGNUP
========================================== */

async function signupUser(event) {
  event.preventDefault();
  clearMsg();

  const name = el("signupName")?.value.trim();
  const username = name?.replace(/\s+/g, "_");
  const email = el("signupEmail")?.value.trim();
  const password = el("signupPassword")?.value;

  if (!name || !email || !password) {
    return msg("Please fill all required fields.", "error");
  }

  if (password.length < 8) {
    return msg("Password must be at least 8 characters.", "error");
  }

  if (username && !/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
    return msg("Username must use 3-24 letters, numbers or underscores.", "error");
  }

  if (signupTurnstile?.isRequiredAndMissing()) {
    return msg("Please complete the CAPTCHA verification first.", "error");
  }

  const button = el("signupButton");

  if (button) {
    button.disabled = true;
    button.textContent = "Checking Security...";
  }

  try {
    if (window.AniSecurity?.checkLeakedPassword) {
      const leakCheck = await window.AniSecurity.checkLeakedPassword(password);
      if (leakCheck.leaked) {
        return msg(
          "Yeh password known data breach mein leak ho chuka hai. Kripya koi naya aur strong password chunein.",
          "error"
        );
      }
    }

    if (button) button.textContent = "Creating Account...";

    const captchaToken = signupTurnstile?.getToken() || undefined;
    const { data, error } = await db.auth.signUp({
      email,
      password,
      options: {
        ...(captchaToken ? { captchaToken } : {}),
        emailRedirectTo: new URL(
          "profile.html",
          window.location.href
        ).href,

        data: {
          full_name: name,
          username: username,
          bio: "",
          private_profile: true
        }
      }
    });

    if (error) throw error;

    if (data.session && data.user) {
      await handleAuthenticatedUser(data.user);
      msg("Account created successfully!", "success");
    } else {
      lastUnconfirmedEmail = email;
      switchTab("login");
      if (el("resendVerifyBox")) el("resendVerifyBox").hidden = false;
      msg(
        "Account created! Please check your email and click verification link before login.",
        "success"
      );
    }

  } catch (error) {
    msg(error.message, "error");
  } finally {
    signupTurnstile?.reset();
    if (button) {
      button.disabled = false;
      button.textContent = "Create Account";
    }
  }
}

/* ==========================================
   LOGIN
========================================== */

async function loginUser(event) {
  event.preventDefault();
  clearMsg();

  const waitSec = loginRateLimiter?.getRemainingSeconds() || 0;
  if (waitSec > 0) {
    return msg(`Too many failed attempts. Please wait ${waitSec}s before trying again.`, "error");
  }

  const email = el("loginEmail")?.value.trim();
  const password = el("loginPassword")?.value;

  if (loginTurnstile?.isRequiredAndMissing()) {
    return msg("Please complete the CAPTCHA verification first.", "error");
  }

  const button = el("loginButton");

  if (button) {
    button.disabled = true;
    button.textContent = "Logging in...";
  }

  try {
    const captchaToken = loginTurnstile?.getToken() || undefined;
    const { data, error } = await db.auth.signInWithPassword({
      email,
      password,
      options: captchaToken ? { captchaToken } : undefined,
    });

    if (error) {
      const lockSec = loginRateLimiter?.recordFailure() || 0;
      if (/email not confirmed/i.test(error.message)) {
        lastUnconfirmedEmail = email || "";
        if (el("resendVerifyBox")) el("resendVerifyBox").hidden = false;
      }
      if (lockSec > 0) {
        throw new Error(`${error.message} (Too many attempts — locked for ${lockSec}s)`);
      }
      throw error;
    }

    loginRateLimiter?.recordSuccess();
    if (el("resendVerifyBox")) el("resendVerifyBox").hidden = true;

    const entered = await handleAuthenticatedUser(data.user);
    if (entered) {
      msg("Login successful!", "success");
    }

  } catch (error) {
    msg(error.message, "error");
  } finally {
    loginTurnstile?.reset();
    if (button) {
      button.disabled = false;
      button.textContent = "Login";
    }
  }
}

/* ==========================================
   GOOGLE LOGIN
========================================== */

async function googleLogin() {
  clearMsg();

  const button = el("googleLoginBtn");

  if (button) {
    button.disabled = true;
    button.textContent = "Connecting...";
  }

  try {
    const redirectUrl = new URL(
      "profile.html",
      window.location.href
    ).href;

    const { error } = await db.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: redirectUrl
      }
    });

    if (error) throw error;

  } catch (error) {
    msg(error.message, "error");

    if (button) {
      button.disabled = false;
      button.textContent = "Continue with Google";
    }
  }
}

/* ==========================================
   FORGOT PASSWORD
========================================== */

async function forgotPassword() {
  clearMsg();

  const email = el("loginEmail")?.value.trim();

  if (!email) {
    return msg("Enter your email address first.", "error");
  }

  if (loginTurnstile?.isRequiredAndMissing()) {
    return msg("Please complete the CAPTCHA verification first.", "error");
  }

  try {
    const captchaToken = loginTurnstile?.getToken() || undefined;
    const { error } = await db.auth.resetPasswordForEmail(email, {
      redirectTo: new URL(
        "profile.html",
        window.location.href
      ).href,
      ...(captchaToken ? { captchaToken } : {}),
    });

    if (error) throw error;

    msg("Password reset email sent!", "success");

  } catch (error) {
    msg(error.message, "error");
  } finally {
    loginTurnstile?.reset();
  }
}

/* ==========================================
   SAVE PROFILE
========================================== */

async function saveProfile() {
  if (!currentUser) return;

  clearMsg();

  const username = el("usernameInput")?.value.trim();
  const bio = el("bioInput")?.value.trim() || "";

  if (!username) {
    return msg("Please enter a username.", "error");
  }

  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
    return msg(
      "Username must be 3-24 letters, numbers or underscores.",
      "error"
    );
  }

  const button = el("saveProfileBtn");

  if (button) {
    button.disabled = true;
    button.textContent = "Saving...";
  }

  try {
    const { data, error } = await db.auth.updateUser({
      data: {
        username,
        bio
      }
    });

    if (error) throw error;

    currentUser = data.user;

    await loadProfile(currentUser);

    msg("Profile updated successfully!", "success");

  } catch (error) {
    msg(error.message, "error");
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = "Save Changes";
    }
  }
}

/* ==========================================
   PHOTO UPLOAD
========================================== */

async function uploadPhoto(event) {
  if (!currentUser) return;

  const file = event.target.files?.[0];
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    return msg("Select a valid image.", "error");
  }

  if (file.size > 5 * 1024 * 1024) {
    return msg("Image must be under 5 MB.", "error");
  }

  try {
    msg("Uploading photo...", "info");

    const oldPath = currentUser.user_metadata?.avatar_path;

    const extension = file.name.split(".").pop().toLowerCase();

    const path = `${currentUser.id}/${Date.now()}.${extension}`;

    const { error: uploadError } = await db.storage
      .from("avatars")
      .upload(path, file, {
        contentType: file.type,
        upsert: false
      });

    if (uploadError) throw uploadError;

    const { data, error } = await db.auth.updateUser({
      data: {
        avatar_path: path
      }
    });

    if (error) {
      await db.storage.from("avatars").remove([path]);
      throw error;
    }

    currentUser = data.user;

    if (oldPath) {
      await db.storage.from("avatars").remove([oldPath]);
    }

    await loadProfile(currentUser);

    msg("Profile photo updated!", "success");

  } catch (error) {
    msg(error.message, "error");
  }

  event.target.value = "";
}

/* ==========================================
   REMOVE PHOTO
========================================== */

async function removePhoto() {
  if (!currentUser) return;

  const path = currentUser.user_metadata?.avatar_path;

  if (!path) {
    return msg("No uploaded photo found.", "error");
  }

  if (!confirm("Remove your profile photo?")) return;

  try {
    const { data, error } = await db.auth.updateUser({
      data: {
        avatar_path: null
      }
    });

    if (error) throw error;

    await db.storage.from("avatars").remove([path]);

    currentUser = data.user;

    await loadProfile(currentUser);

    msg("Profile photo removed.", "success");

  } catch (error) {
    msg(error.message, "error");
  }
}

/* ==========================================
   WATCH HISTORY - CLEAR
========================================== */

function clearHistory() {
  const list = el("historyList");
  const count = el("historyCount");
  const empty = el("historyEmpty");
  const loading = el("historyLoading");

  if (list) list.replaceChildren();
  historyRecords = []; historyPage = 1;
  const pagination = el("historyPagination"); if (pagination) pagination.replaceChildren();
  if (count) count.textContent = "0 Anime";
  if (empty) empty.hidden = true;
  if (loading) loading.hidden = true;
}

/* ==========================================
   WATCH HISTORY - DATE
========================================== */

function formatWatchDate(date) {
  if (!date) return "Date unavailable";

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) {
    return "Date unavailable";
  }

  return parsed.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

/* ==========================================
   WATCH HISTORY - SAFE IMAGE
========================================== */

function safeImage(url) {
  if (!url) return "";

  try {
    const parsed = new URL(url, window.location.origin);

    if (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:"
    ) {
      return parsed.href;
    }
  } catch (error) {}

  return "";
}

/* ==========================================
   WATCH HISTORY - RENDER
========================================== */

function renderWatchHistory(records) {
  const list = el("historyList");
  const count = el("historyCount");
  const empty = el("historyEmpty");

  if (!list) return;

  list.replaceChildren();

  if (!records.length) {
    if (count) count.textContent = "0 Anime";
    if (empty) empty.hidden = false;
    return;
  }

  if (empty) empty.hidden = true;

  if (count) {
    count.textContent =
      records.length + (records.length === 1 ? " Anime" : " Anime");
  }

  historyRecords = records;
  const totalPages = Math.max(1, Math.ceil(records.length / HISTORY_PER_PAGE));
  historyPage = Math.min(Math.max(1, historyPage), totalPages);
  const start = (historyPage - 1) * HISTORY_PER_PAGE;
  records.slice(start, start + HISTORY_PER_PAGE).forEach((anime) => {
    const card = document.createElement("article");
    card.className = "history-card";

    const poster = document.createElement("img");
    poster.className = "history-poster";
    poster.alt = anime.anime_title || "Anime poster";
    poster.loading = "lazy";

    poster.src = safeImage(anime.anime_thumbnail) ||
      "https://placehold.co/160x220/141827/ffffff?text=AniStream";

    poster.onerror = () => {
      poster.src = "https://placehold.co/160x220/141827/ffffff?text=AniStream";
    };

    const info = document.createElement("div");
    info.className = "history-info";

    const title = document.createElement("h3");
    title.textContent = anime.anime_title || "Unknown Anime";

    const episode = document.createElement("div");
    episode.className = "history-episode";

    episode.textContent = anime.episode_number
      ? "Last watched: Episode " + anime.episode_number
      : "Episode information unavailable";

    const date = document.createElement("div");
    date.className = "history-date";

    date.textContent = "Watched: " + formatWatchDate(anime.watched_at);

    const watchLink = document.createElement("a");
    watchLink.className = "history-watch";
    watchLink.textContent = "▶ Watch Again";

    let watchUrl = anime.watch_url;

    if (!watchUrl && anime.anime_id) {
      watchUrl = "/watch?id=" +
        encodeURIComponent(anime.anime_id) +
        "&episode=" +
        encodeURIComponent(anime.episode_number || 1);
    }

    if (watchUrl) {
      try {
        const parsed = new URL(watchUrl, window.location.href);

        if (
          parsed.origin === window.location.origin &&
          ["http:", "https:"].includes(parsed.protocol)
        ) {
          watchLink.href = parsed.href;
        } else {
          watchLink.hidden = true;
        }
      } catch (error) {
        watchLink.hidden = true;
      }
    } else {
      watchLink.hidden = true;
    }

    info.append(title, episode, date, watchLink);
    card.append(poster, info);

    list.appendChild(card);
  });

  renderHistoryPagination(records.length);
}

function renderHistoryPagination(total) {
  const box = el("historyPagination");
  if (!box) return;
  box.replaceChildren();
  const pages = Math.ceil(total / HISTORY_PER_PAGE);
  if (pages <= 1) return;
  const makeButton = (label, page, disabled = false, active = false) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.disabled = disabled;
    if (active) b.classList.add("active");
    b.addEventListener("click", () => { historyPage = page; renderWatchHistory(historyRecords); el("watchHistoryPanel")?.scrollIntoView({ behavior: "smooth", block: "start" }); });
    box.appendChild(b);
  };
  makeButton("‹ Prev", historyPage - 1, historyPage === 1);
  for (let p = 1; p <= pages; p++) makeButton(String(p), p, false, p === historyPage);
  makeButton("Next ›", historyPage + 1, historyPage === pages);
}

/* ==========================================
   WATCH HISTORY - LOAD FROM SUPABASE
========================================== */

async function loadWatchHistory(userId) {
  if (!userId) return;

  const requestId = ++historyRequest;

  const list = el("historyList");
  const loading = el("historyLoading");
  const empty = el("historyEmpty");
  const count = el("historyCount");

  if (list) list.replaceChildren();
  if (empty) empty.hidden = true;
  if (loading) loading.hidden = false;
  if (count) count.textContent = "Loading...";

  try {
    const { data, error } = await db
      .from("watch_history")
      .select(
        "id,user_id,anime_id,anime_title,anime_thumbnail,episode_number,watched_at,watch_url"
      )
      .eq("user_id", userId)
      .order("watched_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    // Prevent an old user's request from updating the current profile
    if (
      requestId !== historyRequest ||
      !currentUser ||
      currentUser.id !== userId
    ) {
      return;
    }

    // One card per anime, newest record first
    const uniqueAnime = new Map();

    (data || []).forEach((item) => {
      const key = String(item.anime_id || item.id);

      if (!uniqueAnime.has(key)) {
        uniqueAnime.set(key, item);
      }
    });

    renderWatchHistory(Array.from(uniqueAnime.values()));

  } catch (error) {
    console.error("Watch History Error:", error);

    if (requestId !== historyRequest) return;

    if (list) list.replaceChildren();

    if (count) count.textContent = "Unavailable";

    if (empty) {
      empty.hidden = false;
      empty.querySelector("h3").textContent = "History Could Not Load";
      empty.querySelector("p").textContent =
        "Please check your watch_history database and try again.";
    }

  } finally {
    if (requestId === historyRequest && loading) {
      loading.hidden = true;
    }
  }
}

/* ==========================================
   LOGOUT
========================================== */

async function logoutUser() {
  if (!confirm("Are you sure you want to logout?")) return;

  try {
    const { error } = await db.auth.signOut();

    if (error) throw error;

    currentUser = null;
    historyRequest++;

    showLogin();
    switchTab("login");

    msg("Logged out successfully.", "success");

  } catch (error) {
    msg(error.message, "error");
  }
}

/* ==========================================
   AUTH INITIALIZATION
========================================== */

document.addEventListener("DOMContentLoaded", async () => {

  try {
    showLogin();
    switchTab("login");

    // Tab events
    el("loginTab")?.addEventListener("click", () => {
      switchTab("login");
    });

    el("signupTab")?.addEventListener("click", () => {
      switchTab("signup");
    });

    // Authentication
    el("loginForm")?.addEventListener("submit", loginUser);
    el("signupForm")?.addEventListener("submit", signupUser);

    el("googleLoginBtn")?.addEventListener("click", googleLogin);
    el("passkeyLoginBtn")?.addEventListener("click", passkeySignIn);

    el("forgotPasswordBtn")?.addEventListener("click", forgotPassword);
    el("resendVerifyBtn")?.addEventListener("click", () => resendVerificationEmail());
    el("resendOwnVerifyBtn")?.addEventListener("click", () => resendVerificationEmail());

    // MFA Challenge & Enrollment
    el("mfaVerifyLoginBtn")?.addEventListener("click", verifyMfaChallengeLogin);
    el("mfaCancelLoginBtn")?.addEventListener("click", cancelMfaChallengeLogin);
    el("mfaLoginCode")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        verifyMfaChallengeLogin();
      }
    });
    el("mfaStartEnrollBtn")?.addEventListener("click", startTotpEnroll);
    el("totpConfirmEnrollBtn")?.addEventListener("click", confirmTotpEnroll);
    el("totpCancelEnrollBtn")?.addEventListener("click", cancelTotpEnroll);
    el("mfaDisableBtn")?.addEventListener("click", disableTotpMfa);
    el("totpCopySecretBtn")?.addEventListener("click", async () => {
      if (!pendingEnrollSecret) return;
      try {
        await navigator.clipboard.writeText(pendingEnrollSecret);
        msg("Secret key copied! Authenticator app mein paste karein.", "success");
      } catch (e) {
        msg("Secret key copy failed — manually copy karein.", "info");
      }
    });

    // Passkeys
    el("registerPasskeyBtn")?.addEventListener("click", registerNewPasskey);

    // Profile
    el("saveProfileBtn")?.addEventListener("click", saveProfile);
    el("logoutBtn")?.addEventListener("click", logoutUser);

    // Avatar
    el("avatarInput")?.addEventListener("change", uploadPhoto);

    el("deleteAvatarBtn")?.addEventListener("click", removePhoto);
    el("coverInput")?.addEventListener("change", uploadCover);
    el("removeCoverBtn")?.addEventListener("click", removeCover);

    // Get current session
    const { data, error } = await db.auth.getSession();

    if (error) throw error;

    if (data.session?.user) {
      await handleAuthenticatedUser(data.session.user);
    } else {
      showLogin();
    }

    // Auth state listener
    db.auth.onAuthStateChange((event, session) => {

      if (event === "SIGNED_OUT") {
        currentUser = null;
        historyRequest++;
        showLogin();
      }

      else if (
        session?.user &&
        ["SIGNED_IN", "INITIAL_SESSION", "USER_UPDATED"].includes(event)
      ) {
        setTimeout(() => {
          if (currentUser?.id !== session.user.id) {
            handleAuthenticatedUser(session.user);
          }
        }, 0);
      }
    });

  } catch (error) {
    console.error("AniStream Profile Error:", error);

    showLogin();

    msg(
      "Profile error: " + error.message,
      "error"
    );
  }
});
