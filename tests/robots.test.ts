import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const robots = readFileSync("client/public/robots.txt", "utf8");
const sitemap = readFileSync("client/public/sitemap.xml", "utf8");
const groups = robots.split(/\n\s*\n/).filter((group) => /User-agent:/i.test(group));
const disallows = (group: string) => [...group.matchAll(/^Disallow:\s*(\S+)/gim)].map((match) => match[1]);
const sitemapPaths = [...sitemap.matchAll(/<loc>https:\/\/subveris\.com([^<]*)<\/loc>/g)].map((match) => match[1] || "/");

describe("robots.txt", () => {
  it("never blocks a page that is in the sitemap, for any crawler group", () => {
    expect(sitemapPaths.length).toBeGreaterThan(40);
    for (const group of groups) {
      for (const path of sitemapPaths) {
        for (const rule of disallows(group)) expect(path.startsWith(rule), `${path} blocked by ${rule}`).toBe(false);
      }
    }
  });

  it("gives every group the same private-page rules and names the AI crawlers", () => {
    const sets = groups.map((group) => disallows(group).sort().join(","));
    expect(new Set(sets).size).toBe(1);
    for (const bot of ["OAI-SearchBot", "GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "Bingbot"]) {
      expect(robots).toMatch(new RegExp(`^User-agent: ${bot}$`, "m"));
    }
    for (const route of ["/dashboard", "/marketing", "/settings", "/api/"]) expect(disallows(groups[0])).toContain(route);
    expect(robots).toContain("Sitemap: https://subveris.com/sitemap.xml");
  });
});
