// Do not load an SDK, tracking pixel or analytics here. The one-time link
// stays in the URL fragment, then memory, until a person explicitly clicks.
const AUTH_ORIGIN = "https://abgkkvkcslezrmbqxbht.supabase.co";
const BETA_ORIGIN = "https://money-reboot-demo.onrender.com";

export function parseConfirmation(fragment, origin) {
  // Bind a link to the exact verified site. Never transfer a bearer
  // fragment to a different host or accept a callback from the caller.
  if (![BETA_ORIGIN,'https://mymoneyreboot.com'].includes(origin) || typeof fragment !== "string" ||
      !fragment.startsWith("#") || fragment.length > 4096) return null;
  try {
    // The reset email carries no provider URL for mail scanners to follow.
    // Accept only an implicit-flow hash and construct both destinations locally.
    if (/^#recovery=[a-f0-9]{56}$/.test(fragment) && fragment.length === 66) {
      const target = new URL("/auth/v1/verify", AUTH_ORIGIN);
      target.search = new URLSearchParams({
        token: fragment.slice(10), type: "recovery", redirect_to: origin + "/"
      });
      return { href: target.href, recovery: true };
    }
    // Previously issued confirmation links still use the nested URL format.
    const params = new URLSearchParams(fragment.slice(1));
    if ([...params].length !== 1 || !params.has("confirmation_url")) return null;
    const raw = params.get("confirmation_url");
    if (typeof raw !== "string" || /[\u0000-\u0020\u007f\\]/.test(raw)) return null;
    const target = new URL(raw);
    if (target.origin !== AUTH_ORIGIN || target.pathname !== "/auth/v1/verify" ||
        target.username || target.password || target.hash) return null;
    const keys = [...target.searchParams.keys()];
    if (keys.length !== 3 || new Set(keys).size !== 3 ||
        !keys.every(k => ["token", "type", "redirect_to"].includes(k))) return null;
    // GoTrue sends a hashed one-time token. Accept only bounded URL-safe tokens.
    const token = target.searchParams.get("token");
    if (!token || !/^[A-Za-z0-9_-]{32,200}$/.test(token)) return null;
    const type = target.searchParams.get("type");
    if (!["signup", "email", "recovery"].includes(type)) return null;
    const callback = new URL(target.searchParams.get("redirect_to"));
    if (callback.origin !== origin || callback.username || callback.password ||
        callback.search || callback.hash || !["/", "/index.html"].includes(callback.pathname)) return null;
    return { href: target.href, recovery: type === "recovery" };
  } catch { return null; }
}

export function mountConfirmation(win, doc) {
  const title = doc.getElementById("action-title");
  const detail = doc.getElementById("action-detail");
  const button = doc.getElementById("action-continue");
  const label = doc.getElementById("reset-label");
  const word = doc.getElementById("reset-word");
  let pending = null;
  // Mail previews can click buttons. This local confirmation is never sent
  // to the server and is cleared whenever a different message is opened.
  function resetPrompt(show) {
    word.value = "";
    label.hidden = word.hidden = !show;
  }
  function ready() {
    return pending && (!pending.recovery || word.value.trim().toUpperCase() === "RESET");
  }
  word.addEventListener("input", () => { button.disabled = !ready(); });
  word.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing && ready()) button.click();
  });
  function unavailable() {
    pending = null;
    resetPrompt(false);
    button.hidden = true;
    button.disabled = true;
    title.textContent = "This link is unavailable";
    detail.textContent = "Open the latest Money Reboot email, or return to the app and request a new confirmation or password reset.";
  }
  function readNewLink() {
    // Reopening a newer email in the same tab may be a hash-only navigation.
    // Always clear any previous pending token before handling a new fragment.
    pending = null;
    try {
      if (!win.location.search) pending = parseConfirmation(win.location.hash, win.location.origin);
      win.history.replaceState(null, "", win.location.pathname);
    } catch { pending = null; }
    if (!pending) { unavailable(); return; }
    title.textContent = pending.recovery ? "Reset your password" : "Confirm your email";
    detail.textContent = pending.recovery
      ? "Continue only if you requested a password reset. You’ll return to Money Reboot to choose a new password."
      : "Continue only if you created this account. You’ll return to Money Reboot after confirming your email.";
    button.textContent = pending.recovery ? "Continue to password reset" : "Confirm email";
    button.hidden = false;
    resetPrompt(pending.recovery);
    button.disabled = !ready();
  }
  win.addEventListener("hashchange", readNewLink);
  readNewLink();
  button.addEventListener("click", () => {
    if (!ready()) return;
    resetPrompt(false);
    const {href} = pending;
    pending = null;
    button.disabled = true;
    detail.textContent = "Opening the secure account service…";
    // Navigation only, no prefetch or hyperlink with a secret in the DOM.
    win.location.replace(href);
  });
  // A back-forward cached page must not keep a secret or a clickable old link.
  win.addEventListener("pagehide", unavailable);
}

if (typeof window !== "undefined") mountConfirmation(window, document);
