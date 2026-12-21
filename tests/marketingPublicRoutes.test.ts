import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Routes that jobs, webhooks and email links call without a login. index.ts
// refuses every POST without a login unless the route is on its list, so a
// route missing there answers 401 before marketing.ts can check its own key.
const index = readFileSync(resolve(__dirname, "../supabase/functions/api/index.ts"), "utf8");
const marketing = readFileSync(resolve(__dirname, "../supabase/functions/api/marketing.ts"), "utf8");

function publicList(): Set<string> {
  const start = index.indexOf("const isAdminRenewalRoute =");
  const end = index.indexOf(";", start);
  expect(start).toBeGreaterThan(-1);
  return new Set(Array.from(index.slice(start, end).matchAll(/pathname === "([^"]+)"/g), (match) => match[1]));
}

describe("routes without a login", () => {
  it("lets every marketing job, webhook and voice callback past the login check", () => {
    const list = publicList();
    const needed = new Set(
      Array.from(marketing.matchAll(/"(\/marketing\/(?:jobs\/[a-z/-]+|webhooks\/[a-z-]+|voice\/(?:incoming|status|turn)))"/g), (match) => match[1]),
    );
    expect(needed.size).toBeGreaterThanOrEqual(12);
    const missing = Array.from(needed).filter((route) => !list.has(route));
    expect(missing).toEqual([]);
  });

  it("keeps admin-only marketing routes behind the login", () => {
    const list = publicList();
    for (const route of ["/marketing/voice/config", "/marketing/voice/test-call", "/marketing/team/full-auto", "/marketing/oauth/start"]) {
      expect(list.has(route)).toBe(false);
    }
  });
});
