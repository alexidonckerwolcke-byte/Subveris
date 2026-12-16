import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module used by server.js
import { canonicalRedirectLocation, shouldNoindex } from "../server/canonical-redirect.js";

const req = (url: string, host = "subveris.com", method = "GET", extra: Record<string, string> = {}) =>
  ({ method, url, headers: { host, ...extra } });

describe("canonical redirects", () => {
  it("sends www to the plain domain, keeping path and query", () => {
    expect(canonicalRedirectLocation(req("/cancel-netflix?ref=x", "www.subveris.com"))).toBe("https://subveris.com/cancel-netflix?ref=x");
    expect(canonicalRedirectLocation(req("/", "WWW.Subveris.com:443"))).toBe("https://subveris.com/");
  });

  it("uses the host Render forwards", () => {
    expect(canonicalRedirectLocation(req("/pricing", "internal:10000", "GET", { "x-forwarded-host": "www.subveris.com" }))).toBe("https://subveris.com/pricing");
  });

  it("lowercases guide paths like /cancel-Adobe", () => {
    expect(canonicalRedirectLocation(req("/cancel-Adobe"))).toBe("https://subveris.com/cancel-adobe");
    expect(canonicalRedirectLocation(req("/Cancel-Netflix", "www.subveris.com"))).toBe("https://subveris.com/cancel-netflix");
  });

  it("leaves normal requests, the API and non-GET methods alone", () => {
    expect(canonicalRedirectLocation(req("/cancel-netflix"))).toBeNull();
    expect(canonicalRedirectLocation(req("/api/feedback", "www.subveris.com", "POST"))).toBeNull();
    expect(canonicalRedirectLocation(req("/api/subscriptions", "www.subveris.com"))).toBeNull();
    expect(canonicalRedirectLocation(req("/dashboard", "localhost:3000"))).toBeNull();
    expect(canonicalRedirectLocation(req("/auth/callback?code=AbC"))).toBeNull();
  });

  it("moves the old product review address to /why-subveris", () => {
    expect(canonicalRedirectLocation(req("/why-subveris-best-subscription-manager"))).toBe("https://subveris.com/why-subveris");
    expect(canonicalRedirectLocation(req("/why-subveris-best-subscription-manager/", "www.subveris.com"))).toBe("https://subveris.com/why-subveris");
    expect(canonicalRedirectLocation(req("/why-subveris"))).toBeNull();
  });

  it("removes trailing slashes and /index.html", () => {
    expect(canonicalRedirectLocation(req("/cancel-netflix/"))).toBe("https://subveris.com/cancel-netflix");
    expect(canonicalRedirectLocation(req("/pricing/?plan=family"))).toBe("https://subveris.com/pricing?plan=family");
    expect(canonicalRedirectLocation(req("/index.html"))).toBe("https://subveris.com/");
    expect(canonicalRedirectLocation(req("/subscription-manager-review"))).toBe("https://subveris.com/why-subveris");
    expect(canonicalRedirectLocation(req("/cancel"))).toBe("https://subveris.com/cancel-subscriptions");
    expect(canonicalRedirectLocation(req("/cancel-netflix"))).toBeNull();
    expect(canonicalRedirectLocation(req("/"))).toBeNull();
    expect(canonicalRedirectLocation(req("/auth/callback/?code=x"))).toBeNull();
  });

  it("drops the old _asset_reload parameter but keeps referral codes", () => {
    expect(canonicalRedirectLocation(req("/?_asset_reload=1796947200032"))).toBe("https://subveris.com/");
    expect(canonicalRedirectLocation(req("/?ref=Smol+Hunt&_asset_reload=1796947200032"))).toBe("https://subveris.com/?ref=Smol+Hunt");
    expect(canonicalRedirectLocation(req("/?ref=Smol+Hunt"))).toBeNull();
  });

  it("keeps the custom cancel tool out of search results", () => {
    expect(shouldNoindex("/cancel-custom?name=Foo")).toBe(true);
    expect(shouldNoindex("/cancel-netflix")).toBe(false);
  });
});
