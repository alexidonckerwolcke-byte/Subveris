import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { CAMPAIGN_STORAGE_KEY } from "@/lib/campaign-attribution";
import { useLocation } from "wouter";
import {
  AFFILIATE_TRACKING_DISABLED_EVENT,
  AFFILIATE_TRACKING_DISABLED_KEY,
  AFFILIATE_TRACKING_ENABLED_EVENT,
  AFFILIATE_TRACKING_ENABLED_KEY,
  AFFILIATE_VISITOR_EXPIRY_KEY,
  AFFILIATE_VISITOR_TOKEN_KEY,
} from "@/lib/affiliate-referral-storage";
import {
  COOKIE_CONSENT_CHANGED_EVENT,
  COOKIE_SETTINGS_OPEN_EVENT,
  getCookieConsent,
  saveCookieConsent,
  type CookieConsent,
} from "@/lib/cookie-consent";

interface CookieConsentContextValue {
  consent: CookieConsent | null;
  openSettings: () => void;
  updateConsent: (analytics: boolean, marketing: boolean) => void;
}

const CookieConsentContext = createContext<CookieConsentContextValue | null>(null);

function clearStoredCategoryData(analytics: boolean, marketing: boolean) {
  if (!analytics) {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith("abmeta:")) window.localStorage.removeItem(key);
    }
  }

  if (!marketing) {
    window.localStorage.removeItem(AFFILIATE_TRACKING_ENABLED_KEY);
    window.localStorage.removeItem(AFFILIATE_TRACKING_DISABLED_KEY);
    window.localStorage.removeItem(AFFILIATE_VISITOR_TOKEN_KEY);
    window.localStorage.removeItem(AFFILIATE_VISITOR_EXPIRY_KEY);
    window.localStorage.removeItem(CAMPAIGN_STORAGE_KEY);
  }
}

export function CookieConsentProvider({ children }: { children: ReactNode }) {
  const [consent, setConsent] = useState<CookieConsent | null>(null);
  const [mounted, setMounted] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [analyticsChoice, setAnalyticsChoice] = useState(false);
  const [marketingChoice, setMarketingChoice] = useState(false);

  const openSettings = useCallback(() => {
    const current = getCookieConsent();
    setAnalyticsChoice(current?.analytics ?? false);
    setMarketingChoice(current?.marketing ?? false);
    setSettingsOpen(true);
  }, []);

  const updateConsent = useCallback((analytics: boolean, marketing: boolean) => {
    const next = saveCookieConsent({ analytics, marketing });
    clearStoredCategoryData(analytics, marketing);

    if (marketing) {
      window.localStorage.setItem(AFFILIATE_TRACKING_ENABLED_KEY, "true");
      window.localStorage.removeItem(AFFILIATE_TRACKING_DISABLED_KEY);
      window.dispatchEvent(new Event(AFFILIATE_TRACKING_ENABLED_EVENT));
    } else {
      window.dispatchEvent(new Event(AFFILIATE_TRACKING_DISABLED_EVENT));
    }

    setConsent(next);
    setSettingsOpen(false);
  }, []);

  useEffect(() => {
    const stored = getCookieConsent();
    setConsent(stored);
    clearStoredCategoryData(stored?.analytics === true, stored?.marketing === true);
    setMounted(true);
  }, []);

  useEffect(() => {
    const handleSettingsOpen = () => openSettings();
    const handleConsentChange = (event: Event) => {
      const detail = (event as CustomEvent<CookieConsent>).detail;
      if (detail) setConsent(detail);
    };
    window.addEventListener(COOKIE_SETTINGS_OPEN_EVENT, handleSettingsOpen);
    window.addEventListener(COOKIE_CONSENT_CHANGED_EVENT, handleConsentChange);
    return () => {
      window.removeEventListener(COOKIE_SETTINGS_OPEN_EVENT, handleSettingsOpen);
      window.removeEventListener(COOKIE_CONSENT_CHANGED_EVENT, handleConsentChange);
    };
  }, [openSettings]);

  const contextValue = useMemo(
    () => ({ consent, openSettings, updateConsent }),
    [consent, openSettings, updateConsent],
  );

  return (
    <CookieConsentContext.Provider value={contextValue}>
      {children}
      {mounted && (
        <CookieConsentBanner
          consent={consent}
          settingsOpen={settingsOpen}
          analyticsChoice={analyticsChoice}
          marketingChoice={marketingChoice}
          setAnalyticsChoice={setAnalyticsChoice}
          setMarketingChoice={setMarketingChoice}
          onAcceptAll={() => updateConsent(true, true)}
          onRejectAll={() => updateConsent(false, false)}
          onSave={() => updateConsent(analyticsChoice, marketingChoice)}
          onOpenSettings={openSettings}
        />
      )}
    </CookieConsentContext.Provider>
  );
}

export function useCookieConsent() {
  const context = useContext(CookieConsentContext);
  if (!context) throw new Error("useCookieConsent must be used within CookieConsentProvider");
  return context;
}

export function CookieSettingsLink({ className }: { className?: string }) {
  const { openSettings } = useCookieConsent();
  const [, setLocation] = useLocation();

  return (
    <a
      href="/cookies#settings"
      className={className}
      onClick={(event) => {
        event.preventDefault();
        openSettings();
        setLocation("/cookies");
      }}
    >
      Cookie settings
    </a>
  );
}

interface CookieConsentBannerProps {
  consent: CookieConsent | null;
  settingsOpen: boolean;
  analyticsChoice: boolean;
  marketingChoice: boolean;
  setAnalyticsChoice: (value: boolean) => void;
  setMarketingChoice: (value: boolean) => void;
  onAcceptAll: () => void;
  onRejectAll: () => void;
  onSave: () => void;
  onOpenSettings: () => void;
}

function CookieConsentBanner({
  consent,
  settingsOpen,
  analyticsChoice,
  marketingChoice,
  setAnalyticsChoice,
  setMarketingChoice,
  onAcceptAll,
  onRejectAll,
  onSave,
  onOpenSettings,
}: CookieConsentBannerProps) {
  if (consent && !settingsOpen) return null;

  return (
    <section
      aria-label="Cookie consent"
      aria-live="polite"
      className="ph-no-capture fixed inset-x-0 bottom-0 z-[100] p-3 sm:p-5"
      data-testid="cookie-consent-banner"
    >
      <div className="mx-auto max-w-5xl rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-[0_12px_48px_rgba(15,23,42,0.18)] dark:border-border dark:bg-popover dark:text-popover-foreground dark:shadow-[0_12px_48px_rgba(0,0,0,0.5)] sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold">Your privacy choices</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-muted-foreground">
              Necessary storage supports core functions. Analytics and referral tracking are optional.
            </p>
          </div>
          <button
            type="button"
            className="self-start text-sm font-medium text-[#1769d2] underline underline-offset-4 dark:text-primary"
            onClick={onOpenSettings}
          >
            Settings
          </button>
        </div>

        {settingsOpen && (
          <div className="mt-5 grid gap-3 border-t border-slate-200 pt-4 dark:border-border sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 p-3 dark:border-border">
              <p className="text-sm font-semibold">Necessary</p>
              <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-muted-foreground">Always on for authentication and security.</p>
              <span className="mt-2 inline-block text-xs font-medium text-slate-700 dark:text-foreground">Always active</span>
            </div>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 dark:border-border">
              <input
                type="checkbox"
                checked={analyticsChoice}
                onChange={(event) => setAnalyticsChoice(event.target.checked)}
                className="mt-1 h-4 w-4 accent-[#1769d2]"
              />
              <span>
                <span className="block text-sm font-semibold">Analytics</span>
                <span className="mt-1 block text-xs leading-5 text-slate-600 dark:text-muted-foreground">Product analytics with PostHog (EU), A/B guide variants and first-party event reporting.</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 dark:border-border">
              <input
                type="checkbox"
                checked={marketingChoice}
                onChange={(event) => setMarketingChoice(event.target.checked)}
                className="mt-1 h-4 w-4 accent-[#1769d2]"
              />
              <span>
                <span className="block text-sm font-semibold">Marketing</span>
                <span className="mt-1 block text-xs leading-5 text-slate-600 dark:text-muted-foreground">First-party affiliate referral and campaign sign-up attribution.</span>
              </span>
            </label>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={onAcceptAll}
            className="min-h-11 flex-1 rounded-md bg-[#1769d2] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0759bf]"
          >
            Accept all
          </button>
          <button
            type="button"
            onClick={onRejectAll}
            className="min-h-11 flex-1 rounded-md bg-[#1769d2] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0759bf]"
          >
            Reject all
          </button>
          {settingsOpen ? (
            <button
              type="button"
              onClick={onSave}
              className="min-h-11 flex-1 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-input dark:bg-transparent dark:text-foreground dark:hover:bg-accent"
            >
              Save choices
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenSettings}
              className="min-h-11 flex-1 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-input dark:bg-transparent dark:text-foreground dark:hover:bg-accent"
            >
              Settings
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
