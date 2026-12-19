import { describe, expect, it } from "vitest";
import {
  finishMarketingOAuthReturn,
  MARKETING_OAUTH_LANDED_KEY,
  MARKETING_OAUTH_PENDING_KEY,
  MARKETING_OAUTH_PENDING_TTL_MS,
  rememberMarketingOAuthStart,
  strayMarketingOAuthTarget,
} from "../client/src/lib/marketing-oauth-return";

function memory() {
  const map = new Map<string, string>();
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
}
const STATE = "Abc_def-123456789012345678901234567890123";
const AUTHORIZE = `https://accounts.google.com/o/oauth2/v2/auth?response_type=code&state=${STATE}&redirect_uri=x`;

describe("marketing OAuth return safety net", () => {
  it("forwards an answer that landed on the dashboard to the callback page and remembers where it landed", () => {
    const s = memory();
    rememberMarketingOAuthStart(AUTHORIZE, 1000, s);
    const search = `?state=${STATE}&code=4%2F0Ab&scope=x`;
    expect(strayMarketingOAuthTarget({ pathname: "/", search }, 2000, s)).toBe(`/marketing/oauth/callback${search}`);
    expect(finishMarketingOAuthReturn(s)).toBe("/");
    expect(s.map.size).toBe(0);
  });

  it("forwards a cancelled sign-in too, so the callback page can say so", () => {
    const s = memory();
    rememberMarketingOAuthStart(AUTHORIZE, 1000, s);
    expect(strayMarketingOAuthTarget({ pathname: "/auth/callback", search: `?state=${STATE}&error=access_denied` }, 2000, s)).toContain("/marketing/oauth/callback?");
  });

  it("leaves sign-in, the Gmail import and other states alone", () => {
    const s = memory();
    rememberMarketingOAuthStart(AUTHORIZE, 1000, s);
    expect(strayMarketingOAuthTarget({ pathname: "/auth/callback", search: "?state=aaaaaaaa-0000-4000-8000-000000000001&code=gmail" }, 2000, s)).toBeNull();
    expect(strayMarketingOAuthTarget({ pathname: "/dashboard", search: "" }, 2000, s)).toBeNull();
    expect(strayMarketingOAuthTarget({ pathname: "/", search: `?state=${STATE}` }, 2000, s)).toBeNull();
    expect(s.map.has(MARKETING_OAUTH_LANDED_KEY)).toBe(false);
  });

  it("does nothing on the callback page itself, without a pending connect, or after it expired", () => {
    const s = memory();
    const search = `?state=${STATE}&code=c`;
    expect(strayMarketingOAuthTarget({ pathname: "/", search }, 2000, s)).toBeNull();
    rememberMarketingOAuthStart(AUTHORIZE, 1000, s);
    expect(strayMarketingOAuthTarget({ pathname: "/marketing/oauth/callback", search }, 2000, s)).toBeNull();
    expect(strayMarketingOAuthTarget({ pathname: "/", search }, 1000 + MARKETING_OAUTH_PENDING_TTL_MS + 1, s)).toBeNull();
    expect(s.map.has(MARKETING_OAUTH_PENDING_KEY)).toBe(false);
  });

  it("ignores a broken stored value and a URL without state", () => {
    const s = memory();
    s.setItem(MARKETING_OAUTH_PENDING_KEY, "{not json");
    expect(strayMarketingOAuthTarget({ pathname: "/", search: "?state=x&code=c" }, 2000, s)).toBeNull();
    rememberMarketingOAuthStart("https://accounts.google.com/o/oauth2/v2/auth?response_type=code", 1000, s);
    expect(s.map.has(MARKETING_OAUTH_PENDING_KEY)).toBe(false);
    expect(finishMarketingOAuthReturn(s)).toBeNull();
  });
});
