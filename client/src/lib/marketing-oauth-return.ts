/**
 * Safety net for Marketing > Integrations > Connect.
 *
 * Connect stores the one-time `state` it sent to the platform. If the
 * platform's answer (?state=…&code=…) then lands on any page other than
 * /marketing/oauth/callback, this forwards it there before the rest of the
 * app loads (and before anything can redirect to the dashboard), and keeps
 * the page it landed on so the callback page can say where it went.
 *
 * Only an answer whose state equals the stored one is forwarded, so sign-in
 * and the Gmail import are never touched.
 */
export const MARKETING_OAUTH_CALLBACK_PATH = "/marketing/oauth/callback";
export const MARKETING_OAUTH_PENDING_KEY = "subveris.marketing.oauthPending";
export const MARKETING_OAUTH_LANDED_KEY = "subveris.marketing.oauthLanded";
export const MARKETING_OAUTH_PENDING_TTL_MS = 15 * 60 * 1000;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function safeSession(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Call with the platform URL /marketing/oauth/start returned, just before leaving for it. */
export function rememberMarketingOAuthStart(authorizeUrl: string, now = Date.now(), storage: StorageLike | null = safeSession()) {
  if (!storage) return;
  try {
    const state = new URL(authorizeUrl).searchParams.get("state");
    if (!state) return;
    storage.setItem(MARKETING_OAUTH_PENDING_KEY, JSON.stringify({ state, at: now }));
    storage.removeItem(MARKETING_OAUTH_LANDED_KEY);
  } catch {
    // A malformed URL: nothing to remember.
  }
}

/** The callback page calls this once it has read the answer. Returns the page the answer first landed on, if it was not the callback page. */
export function finishMarketingOAuthReturn(storage: StorageLike | null = safeSession()): string | null {
  if (!storage) return null;
  const landed = storage.getItem(MARKETING_OAUTH_LANDED_KEY);
  storage.removeItem(MARKETING_OAUTH_PENDING_KEY);
  storage.removeItem(MARKETING_OAUTH_LANDED_KEY);
  return landed;
}

/**
 * Where to send this page, or null to leave it alone. Pure: reads the
 * location and storage, writes only the landed page.
 */
export function strayMarketingOAuthTarget(
  location: { pathname: string; search: string },
  now = Date.now(),
  storage: StorageLike | null = safeSession(),
): string | null {
  if (!storage) return null;
  if (location.pathname === MARKETING_OAUTH_CALLBACK_PATH) return null;
  // Forward once only: if an old cached script sends the callback away again, stop instead of looping.
  if (storage.getItem(MARKETING_OAUTH_LANDED_KEY)) return null;
  const raw = storage.getItem(MARKETING_OAUTH_PENDING_KEY);
  if (!raw) return null;
  let pending: { state?: unknown; at?: unknown } | null = null;
  try {
    pending = JSON.parse(raw);
  } catch {
    pending = null;
  }
  if (!pending || typeof pending.state !== "string" || typeof pending.at !== "number" || now - pending.at > MARKETING_OAUTH_PENDING_TTL_MS || now < pending.at) {
    storage.removeItem(MARKETING_OAUTH_PENDING_KEY);
    return null;
  }
  const params = new URLSearchParams(location.search);
  if (params.get("state") !== pending.state) return null;
  if (!params.get("code") && !params.get("error")) return null;
  storage.setItem(MARKETING_OAUTH_LANDED_KEY, location.pathname || "/");
  return `${MARKETING_OAUTH_CALLBACK_PATH}${location.search}`;
}

/** Runs at startup, before the app. True when the page is being forwarded. */
export function forwardStrayMarketingOAuthReturn(): boolean {
  if (typeof window === "undefined") return false;
  const target = strayMarketingOAuthTarget(window.location);
  if (!target) return false;
  window.location.replace(target);
  return true;
}
