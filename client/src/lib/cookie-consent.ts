export const COOKIE_CONSENT_KEY = "subveris.cookie-consent";
export const COOKIE_CONSENT_CHANGED_EVENT = "subveris:cookie-consent-changed";
export const COOKIE_SETTINGS_OPEN_EVENT = "subveris:open-cookie-settings";
export const COOKIE_CONSENT_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

export interface CookieConsent {
  necessary: true;
  analytics: boolean;
  marketing: boolean;
  updatedAt: string;
}

export function getCookieConsent(now = Date.now()): CookieConsent | null {
  if (typeof window === "undefined") return null;

  try {
    const stored = window.localStorage.getItem(COOKIE_CONSENT_KEY);
    if (!stored) return null;

    const consent = JSON.parse(stored) as Partial<CookieConsent>;
    const updatedAt = typeof consent.updatedAt === "string" ? Date.parse(consent.updatedAt) : Number.NaN;
    if (
      consent.necessary !== true ||
      typeof consent.analytics !== "boolean" ||
      typeof consent.marketing !== "boolean" ||
      !Number.isFinite(updatedAt) ||
      now - updatedAt >= COOKIE_CONSENT_MAX_AGE_MS ||
      updatedAt > now
    ) {
      return null;
    }

    return {
      necessary: true,
      analytics: consent.analytics,
      marketing: consent.marketing,
      updatedAt: new Date(updatedAt).toISOString(),
    };
  } catch {
    return null;
  }
}

export function hasCookieConsent(category: "analytics" | "marketing"): boolean {
  return getCookieConsent()?.[category] === true;
}

export function saveCookieConsent(
  choices: Pick<CookieConsent, "analytics" | "marketing">,
  now = new Date(),
): CookieConsent {
  const consent: CookieConsent = {
    necessary: true,
    analytics: choices.analytics,
    marketing: choices.marketing,
    updatedAt: now.toISOString(),
  };
  window.localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify(consent));
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_CHANGED_EVENT, { detail: consent }));
  return consent;
}
