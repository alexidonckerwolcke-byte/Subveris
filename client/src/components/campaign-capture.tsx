import { useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useCookieConsent } from "@/components/cookie-consent";
import { hasCookieConsent } from "@/lib/cookie-consent";
import { campaignFromSearch, clearStoredCampaign, readStoredCampaign, rememberCampaign } from "@/lib/campaign-attribution";

// Campaigns counted in this page load (memory only), so a re-render or a
// navigation inside the app does not count the same visit twice.
const countedVisits = new Set<string>();

/**
 * Marketing campaign links (utm_campaign=mkt-...):
 * - every visit adds one to a per-day counter on the server. Nothing is stored
 *   in the browser and the server keeps no visitor id or IP address.
 * - with Marketing consent, the campaign is kept for 30 days so a sign-up can be
 *   credited to it. It is sent once, after login, and then removed.
 */
export function CampaignCapture() {
  const [location] = useLocation();
  const { user } = useAuth();
  const { consent } = useCookieConsent();
  const claiming = useRef(false);

  useEffect(() => {
    const campaign = campaignFromSearch(window.location.search);
    if (!campaign) return;
    if (!countedVisits.has(campaign)) {
      countedVisits.add(campaign);
      void apiFetch("/api/marketing/visit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaign }),
      }).catch(() => undefined);
    }
    rememberCampaign(campaign);
  }, [location, consent?.updatedAt]);

  useEffect(() => {
    if (!user?.id || claiming.current) return;
    if (!hasCookieConsent("marketing")) {
      clearStoredCampaign();
      return;
    }
    const stored = readStoredCampaign();
    if (!stored) return;
    claiming.current = true;
    void apiFetch("/api/marketing/attribution", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaign: stored.campaign, landedAt: new Date(stored.landedAt).toISOString() }),
    })
      .then((response) => {
        // Keep it only when the server could not answer now (try again next time).
        if (response.status < 500) clearStoredCampaign();
      })
      .catch(() => undefined)
      .finally(() => {
        claiming.current = false;
      });
  }, [user?.id, consent?.updatedAt]);

  return null;
}
