/**
 * @vitest-environment jsdom
 */

import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("wouter", () => ({
  useLocation: () => [window.location.pathname, () => {}],
}));

import { CookieConsentProvider, CookieSettingsLink } from "../client/src/components/cookie-consent";
import {
  AFFILIATE_TRACKING_ENABLED_KEY,
  AFFILIATE_VISITOR_EXPIRY_KEY,
  AFFILIATE_VISITOR_TOKEN_KEY,
} from "../client/src/lib/affiliate-referral-storage";
import {
  COOKIE_CONSENT_KEY,
  COOKIE_CONSENT_MAX_AGE_MS,
  getCookieConsent,
} from "../client/src/lib/cookie-consent";
function consentStorage() {
  return JSON.parse(window.localStorage.getItem(COOKIE_CONSENT_KEY) ?? "null");
}

describe("cookie consent", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes only necessary consent when rejecting all", async () => {
    render(<CookieConsentProvider><div>Page content</div></CookieConsentProvider>);

    expect(screen.getByText("Page content")).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "Reject all" }));

    expect(window.localStorage.length).toBe(1);
    expect(window.localStorage.key(0)).toBe(COOKIE_CONSENT_KEY);
    expect(consentStorage()).toMatchObject({ necessary: true, analytics: false, marketing: false });
    expect(consentStorage().updatedAt).toEqual(expect.any(String));
  });

  it("enables only Analytics when that category is selected", async () => {
    render(<CookieConsentProvider><div>Page content</div></CookieConsentProvider>);

    fireEvent.click((await screen.findAllByRole("button", { name: "Settings" }))[0]);
    const analytics = screen.getByRole("checkbox", { name: /Analytics/ });
    const marketing = screen.getByRole("checkbox", { name: /Marketing/ });
    expect(analytics).not.toBeChecked();
    expect(marketing).not.toBeChecked();
    fireEvent.click(analytics);
    fireEvent.click(screen.getByRole("button", { name: "Save choices" }));

    expect(consentStorage()).toMatchObject({ necessary: true, analytics: true, marketing: false });
    if (typeof navigator.sendBeacon === "function") {
      vi.spyOn(navigator, "sendBeacon").mockReturnValue(true);
    } else {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    }
    expect(window.localStorage.getItem(AFFILIATE_TRACKING_ENABLED_KEY)).toBeNull();
    expect(window.localStorage.getItem(AFFILIATE_VISITOR_TOKEN_KEY)).toBeNull();
    expect(window.localStorage.getItem(AFFILIATE_VISITOR_EXPIRY_KEY)).toBeNull();
  });

  it("enables only Marketing when that category is selected", async () => {
    render(<CookieConsentProvider><div>Page content</div></CookieConsentProvider>);

    fireEvent.click((await screen.findAllByRole("button", { name: "Settings" }))[0]);
    fireEvent.click(screen.getByRole("checkbox", { name: /Marketing/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save choices" }));

    expect(consentStorage()).toMatchObject({ necessary: true, analytics: false, marketing: true });
    expect(window.localStorage.getItem(AFFILIATE_TRACKING_ENABLED_KEY)).toBe("true");
    expect(window.localStorage.getItem(AFFILIATE_VISITOR_TOKEN_KEY)).toBeNull();
    expect(window.localStorage.getItem(AFFILIATE_VISITOR_EXPIRY_KEY)).toBeNull();
  });

  it("enables both optional categories with Accept all", async () => {
    render(<CookieConsentProvider><div>Page content</div></CookieConsentProvider>);

    fireEvent.click(await screen.findByRole("button", { name: "Accept all" }));

    expect(consentStorage()).toMatchObject({ necessary: true, analytics: true, marketing: true });
    expect(window.localStorage.getItem(AFFILIATE_TRACKING_ENABLED_KEY)).toBe("true");
  });

  it("keeps the choice for 12 months and hides the banner after remount", async () => {
    const firstRender = render(
      <CookieConsentProvider><div>Page content</div></CookieConsentProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Reject all" }));
    firstRender.unmount();

    render(<CookieConsentProvider><div>Page content</div></CookieConsentProvider>);
    await waitFor(() => {
      expect(screen.queryByTestId("cookie-consent-banner")).not.toBeInTheDocument();
    });

    const consent = consentStorage();
    expect(getCookieConsent(Date.parse(consent.updatedAt) + COOKIE_CONSENT_MAX_AGE_MS - 1)).not.toBeNull();
    expect(getCookieConsent(Date.parse(consent.updatedAt) + COOKIE_CONSENT_MAX_AGE_MS)).toBeNull();
  });

  it("opens settings from the footer link and applies changed preferences", async () => {
    window.localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify({
      necessary: true,
      analytics: true,
      marketing: true,
      updatedAt: new Date().toISOString(),
    }));
    window.localStorage.setItem(AFFILIATE_TRACKING_ENABLED_KEY, "true");

    render(
      <CookieConsentProvider>
        <footer><CookieSettingsLink /></footer>
      </CookieConsentProvider>,
    );

    fireEvent.click(screen.getByRole("link", { name: "Cookie settings" }));
    expect(await screen.findByTestId("cookie-consent-banner")).toBeVisible();
    expect(screen.getByRole("checkbox", { name: /Analytics/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Marketing/ })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: /Analytics/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Marketing/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save choices" }));

    expect(consentStorage()).toMatchObject({ necessary: true, analytics: false, marketing: false });
    expect(window.localStorage.getItem(AFFILIATE_TRACKING_ENABLED_KEY)).toBeNull();
  });
});
