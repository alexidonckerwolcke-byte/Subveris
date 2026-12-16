import { hasCookieConsent } from "./cookie-consent";

/** Marketing campaign links carry utm_campaign=mkt-<agent>-<8 hex> (set by the marketing workspace). */
export const CAMPAIGN_PATTERN = /^mkt-[a-z]+-[0-9a-f]{8}$/;
export const CAMPAIGN_STORAGE_KEY = "subveris.campaign";
export const CAMPAIGN_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function campaignFromSearch(search: string): string | null {
  const value = new URLSearchParams(search).get("utm_campaign")?.trim().toLowerCase() ?? "";
  return CAMPAIGN_PATTERN.test(value) ? value : null;
}

export interface StoredCampaign {
  campaign: string;
  landedAt: number;
}

/** Remembers the campaign of this visit, only with Marketing consent. The first campaign wins. */
export function rememberCampaign(campaign: string, now = Date.now()): boolean {
  if (!hasCookieConsent("marketing")) return false;
  const current = readStoredCampaign(now);
  if (current) return false;
  window.localStorage.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify({ campaign, landedAt: now }));
  return true;
}

export function readStoredCampaign(now = Date.now()): StoredCampaign | null {
  const raw = window.localStorage.getItem(CAMPAIGN_STORAGE_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (typeof value?.campaign === "string" && CAMPAIGN_PATTERN.test(value.campaign) && typeof value.landedAt === "number" && now - value.landedAt < CAMPAIGN_MAX_AGE_MS && value.landedAt <= now + 60_000) {
      return { campaign: value.campaign, landedAt: value.landedAt };
    }
  } catch {
    // fall through: drop a broken value
  }
  window.localStorage.removeItem(CAMPAIGN_STORAGE_KEY);
  return null;
}

export function clearStoredCampaign() {
  window.localStorage.removeItem(CAMPAIGN_STORAGE_KEY);
}
