/**
 * @vitest-environment jsdom
 */

import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("wouter", () => ({
  useLocation: () => [`${window.location.pathname}${window.location.search}`],
}));

vi.mock("@/lib/queryClient", () => ({
  apiRequest: mocks.apiRequest,
}));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: null }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

import { AffiliateReferralCapture } from "../client/src/components/affiliate-referral-capture";
import { CookieConsentProvider } from "../client/src/components/cookie-consent";
import {
  COOKIE_CONSENT_KEY,
} from "../client/src/lib/cookie-consent";
import {
  AFFILIATE_TRACKING_ENABLED_KEY,
  AFFILIATE_TRACKING_DISABLED_KEY,
  AFFILIATE_VISITOR_EXPIRY_KEY,
  AFFILIATE_VISITOR_TOKEN_KEY,
} from "../client/src/lib/affiliate-referral-storage";

describe("AffiliateReferralCapture", () => {
  const renderCapture = () => render(
    <CookieConsentProvider>
      <AffiliateReferralCapture />
    </CookieConsentProvider>,
  );

  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState({}, "", "/?ref=creator-code");
    mocks.apiRequest.mockReset();
    mocks.toast.mockReset();
  });
  it("records a referral only after tracking has been enabled", async () => {
    mocks.apiRequest.mockResolvedValue({
      json: async () => ({
        recorded: true,
        expiresAt: "2026-12-10T00:00:00.000Z",
      }),
    });

    renderCapture();

    fireEvent.click((await screen.findAllByRole("button", { name: "Settings" }))[0]);
    fireEvent.click(screen.getByRole("checkbox", { name: /Marketing/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save choices" }));

    await waitFor(() => {
      expect(mocks.apiRequest).toHaveBeenCalledWith("POST", "/api/affiliate/click", {
        code: "creator-code",
        visitorToken: expect.any(String),
      });
    });
    expect(window.location.search).toBe("");
    expect(window.localStorage.getItem(AFFILIATE_VISITOR_TOKEN_KEY)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(window.localStorage.getItem(AFFILIATE_VISITOR_EXPIRY_KEY)).toBe(
      String(new Date("2026-12-10T00:00:00.000Z").getTime()),
    );
    expect(window.localStorage.getItem(AFFILIATE_TRACKING_ENABLED_KEY)).toBe("true");
  });

  it("does not record a referral or create a token before Marketing consent", async () => {
    renderCapture();

    expect(mocks.apiRequest).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(AFFILIATE_VISITOR_TOKEN_KEY)).toBeNull();
    expect(window.localStorage.getItem(AFFILIATE_VISITOR_EXPIRY_KEY)).toBeNull();
    expect(window.location.search).toBe("?ref=creator-code");
  });

  it("does not record referrals when tracking has been turned off", async () => {
    window.localStorage.setItem(AFFILIATE_TRACKING_DISABLED_KEY, "true");

    renderCapture();

    expect(window.location.search).toBe("?ref=creator-code");
    expect(mocks.apiRequest).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(AFFILIATE_VISITOR_TOKEN_KEY)).toBeNull();
  });

  it("notifies the visitor and leaves the referral URL available when recording fails", async () => {
    window.localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify({
      necessary: true,
      analytics: false,
      marketing: true,
      updatedAt: new Date().toISOString(),
    }));
    window.localStorage.setItem(AFFILIATE_TRACKING_ENABLED_KEY, "true");
    mocks.apiRequest.mockRejectedValue(new Error("Network unavailable"));

    renderCapture();

    await waitFor(() => {
      expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({
        title: "Referral tracking could not be saved",
        description: "Network unavailable",
        variant: "destructive",
      }));
    });
    expect(window.location.search).toBe("?ref=creator-code");
  });
});
