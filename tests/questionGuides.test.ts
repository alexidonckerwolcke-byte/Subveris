import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { QUESTION_GUIDES, QUESTION_GUIDE_LINKS } from "../client/src/content/question-guides";
import { QUESTION_GUIDE_PATHS } from "../client/src/content/question-paths";

describe("subscription question guides", () => {
  it("has one guide per registered path, and every path is in the sitemap and the hub", () => {
    expect(QUESTION_GUIDES.map((guide) => guide.path).sort()).toEqual([...QUESTION_GUIDE_PATHS].sort());
    // The guides hub is English: it lists every English guide.
    expect(QUESTION_GUIDE_LINKS.map(([, href]) => href).sort()).toEqual(QUESTION_GUIDE_PATHS.filter((path) => !path.startsWith("/nl/")).sort());
    const sitemap = readFileSync("client/public/sitemap.xml", "utf8");
    for (const path of QUESTION_GUIDE_PATHS) expect(sitemap).toContain(`<loc>https://subveris.com${path}</loc>`);
  });

  it("keeps titles and descriptions within what search engines show", () => {
    for (const guide of QUESTION_GUIDES) {
      expect(guide.title.length, guide.path).toBeLessThanOrEqual(60);
      expect(guide.description.length, guide.path).toBeLessThanOrEqual(160);
      expect(guide.description.length, guide.path).toBeGreaterThanOrEqual(110);
    }
    expect(new Set(QUESTION_GUIDES.map((guide) => guide.title)).size).toBe(QUESTION_GUIDES.length);
  });

  it("cites sources and links only to pages that exist", () => {
    const sitemap = readFileSync("client/public/sitemap.xml", "utf8");
    for (const guide of QUESTION_GUIDES) {
      expect(guide.sources.length, guide.path).toBeGreaterThanOrEqual(3);
      for (const source of guide.sources) expect(source.url).toMatch(/^https:\/\//);
      expect(guide.faqs.length).toBeGreaterThanOrEqual(3);
      for (const link of guide.relatedLinks ?? []) {
        expect(link.href).not.toBe(guide.path);
        expect(sitemap, `${guide.path} links to ${link.href}`).toContain(`<loc>https://subveris.com${link.href}</loc>`);
      }
    }
  });

  it("links the English and Dutch telecom pages to each other", () => {
    const en = QUESTION_GUIDES.find((guide) => guide.path === "/belgium-telecom-price-increase-2027")!;
    const nl = QUESTION_GUIDES.find((guide) => guide.path === "/nl/telecom-prijsverhoging-2027")!;
    expect(nl.locale).toBe("nl");
    for (const guide of [en, nl]) {
      expect(guide.alternates?.map((item) => item.href)).toEqual([
        "https://subveris.com/belgium-telecom-price-increase-2027",
        "https://subveris.com/nl/telecom-prijsverhoging-2027",
        "https://subveris.com/belgium-telecom-price-increase-2027",
      ]);
      expect(guide.alternates?.map((item) => item.hreflang)).toEqual(["en", "nl-BE", "x-default"]);
    }
    expect(nl.sources).toEqual(en.sources);
  });

  it("links every language version both ways, including itself", () => {
    const withAlternates = QUESTION_GUIDES.filter((guide) => guide.alternates);
    expect(withAlternates.length).toBeGreaterThanOrEqual(4);
    for (const guide of withAlternates) {
      const hrefs = guide.alternates!.map((item) => item.href);
      expect(hrefs).toContain(`https://subveris.com${guide.path}`);
      expect(guide.alternates!.at(-1)!.hreflang).toBe("x-default");
      for (const item of guide.alternates!.filter((alt) => alt.hreflang !== "x-default")) {
        const partner = QUESTION_GUIDES.find((other) => `https://subveris.com${other.path}` === item.href);
        expect(partner, item.href).toBeDefined();
        expect(partner!.alternates).toEqual(guide.alternates);
        expect(partner!.locale ?? "en").toBe(item.hreflang === "nl-BE" ? "nl" : "en");
      }
    }
  });

  it("keeps every table row as wide as its header", () => {
    for (const guide of QUESTION_GUIDES) {
      for (const table of guide.tables ?? []) {
        for (const row of table.rows) expect(row.length, `${guide.path}: ${row[0]}`).toBe(table.columns.length);
      }
    }
  });
});
