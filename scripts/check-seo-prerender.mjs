import fs from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";

const root = process.cwd();
const dist = path.join(root, "dist/public");
const sitemap = new JSDOM(fs.readFileSync(path.join(dist, "sitemap.xml"), "utf8"), { contentType: "application/xml" });
const urls = [...sitemap.window.document.querySelectorAll("loc")].map((node) => node.textContent?.trim()).filter(Boolean);
const titles = new Map();
const descriptions = new Map();
const failures = [];

for (const url of urls) {
  const parsed = new URL(url);
  const route = parsed.pathname;
  const file = route === "/" ? path.join(dist, "index.html") : path.join(dist, route.slice(1), "index.html");
  if (!fs.existsSync(file)) { failures.push(`${route}: missing prerendered HTML`); continue; }
  const dom = new JSDOM(fs.readFileSync(file, "utf8"));
  const { document } = dom.window;
  const title = document.title.trim();
  const description = document.querySelector('meta[name="description"]')?.getAttribute("content")?.trim() || "";
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute("href") || "";
  const h1s = document.getElementsByTagName("h1");
  if (!title) failures.push(`${route}: missing title`);
  if (!description) failures.push(`${route}: missing description`);
  if (canonical !== url) failures.push(`${route}: canonical ${canonical} != ${url}`);
  if (h1s.length !== 1) failures.push(`${route}: found ${h1s.length} H1 elements`);
  if (document.querySelector('meta[name="keywords"]')) failures.push(`${route}: contains keywords meta tag`);
  if (document.querySelectorAll('script[type="application/ld+json"]').length === 0) failures.push(`${route}: missing JSON-LD`);
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { JSON.parse(script.textContent || "{}"); } catch { failures.push(`${route}: invalid JSON-LD`); }
  }
  if (titles.has(title)) failures.push(`${route}: duplicate title with ${titles.get(title)}`); else titles.set(title, route);
  if (descriptions.has(description)) failures.push(`${route}: duplicate description with ${descriptions.get(description)}`); else descriptions.set(description, route);
  dom.window.close();
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`SEO prerender audit passed for ${urls.length} sitemap URLs.`);
