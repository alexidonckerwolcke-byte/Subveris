import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { QUESTION_GUIDES, QUESTION_GUIDE_LINKS } from "../client/src/content/question-guides";
import { QUESTION_GUIDE_PATHS } from "../client/src/content/question-paths";

describe("subscription question guides", () => {
  it("has one guide per registered path, and every path is in the sitemap and the hub", () => {
    expect(QUESTION_GUIDES.map((guide) => guide.path).sort()).toEqual([...QUESTION_GUIDE_PATHS].sort());
    expect(QUESTION_GUIDE_LINKS.map(([, href]) => href).sort()).toEqual([...QUESTION_GUIDE_PATHS].sort());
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
});
