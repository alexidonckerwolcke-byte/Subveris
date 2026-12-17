import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without types
import { INDEXNOW_KEY, changedUrls, parseSitemap, sitemapIsLive } from "../scripts/indexnow.mjs";

const sitemap = (entries: Array<[string, string]>) =>
  `<urlset>${entries.map(([loc, lastmod]) => `<url><loc>${loc}</loc><lastmod>${lastmod}</lastmod></url>`).join("")}</urlset>`;

describe("IndexNow submission", () => {
  it("serves the key file the script submits", () => {
    expect(INDEXNOW_KEY).toMatch(/^[a-f0-9]{32}$/);
    expect(readFileSync(`client/public/${INDEXNOW_KEY}.txt`, "utf8").trim()).toBe(INDEXNOW_KEY);
  });

  it("submits only new pages and pages whose lastmod changed", () => {
    const before = parseSitemap(sitemap([["https://subveris.com/", "2026-12-15"], ["https://subveris.com/a", "2026-12-15"], ["https://subveris.com/b", "2026-12-15"]]));
    const after = parseSitemap(sitemap([["https://subveris.com/", "2026-12-15"], ["https://subveris.com/a", "2026-12-17"], ["https://subveris.com/b", "2026-12-15"], ["https://subveris.com/c", "2026-12-17"], ["https://elsewhere.example/x", "2026-12-17"]]));
    expect(changedUrls(before, after)).toEqual(["https://subveris.com/a", "https://subveris.com/c"]);
    expect(changedUrls(after, after)).toEqual([]);
  });

  it("waits until the live sitemap lists every page with the new lastmod", () => {
    const expected = parseSitemap(sitemap([["https://subveris.com/c", "2026-12-17"]]));
    expect(sitemapIsLive(parseSitemap(sitemap([])), expected, ["https://subveris.com/c"])).toBe(false);
    expect(sitemapIsLive(parseSitemap(sitemap([["https://subveris.com/c", "2026-12-15"]])), expected, ["https://subveris.com/c"])).toBe(false);
    expect(sitemapIsLive(expected, expected, ["https://subveris.com/c"])).toBe(true);
  });

  it("reads the real sitemap", () => {
    const entries = parseSitemap(readFileSync("client/public/sitemap.xml", "utf8"));
    expect(entries.size).toBeGreaterThan(40);
    for (const lastmod of entries.values()) expect(lastmod).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
