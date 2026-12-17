#!/usr/bin/env node
// Tells Bing (and the other IndexNow search engines: Yandex, Seznam, Naver, Yep) which public
// pages are new or changed, so they are crawled within days. ChatGPT search and Copilot use
// Bing's index, so this is how new pages reach AI answers fastest.
//
//   node scripts/indexnow.mjs --base <git commit>   pages new or changed in the sitemap since that commit
//   node scripts/indexnow.mjs --all                 every page in the sitemap
//   add --dry-run to print the list without waiting for the site or submitting
//
// Before submitting it waits until the live site serves the key file and a sitemap that lists
// every page with the same lastmod, so Bing never fetches a page before Render has deployed it.
// Output is public (GitHub Actions): it prints public page paths and HTTP statuses only.
import { execFileSync } from "node:child_process";
import fs from "node:fs";

export const INDEXNOW_KEY = "a1deb1585c63756c1f12b3b1b0008739";
const SITE = "https://subveris.com";
const HOST = "subveris.com";

/** Map of URL -> lastmod from a sitemap's XML. */
export function parseSitemap(xml) {
  const entries = new Map();
  for (const match of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = match[1].match(/<loc>([^<]+)<\/loc>/)?.[1]?.trim();
    const lastmod = match[1].match(/<lastmod>([^<]+)<\/lastmod>/)?.[1]?.trim() ?? "";
    if (loc) entries.set(loc, lastmod);
  }
  return entries;
}

/** URLs that are new, or whose lastmod changed, between two sitemaps. Only this site's URLs. */
export function changedUrls(before, after) {
  return [...after].filter(([url, lastmod]) => url.startsWith(`${SITE}/`) || url === SITE ? before.get(url) !== lastmod : false).map(([url]) => url);
}

/** True when the live sitemap lists every URL with the expected lastmod. */
export function sitemapIsLive(live, expected, urls) {
  return urls.every((url) => live.get(url) === expected.get(url));
}

async function fetchText(url) {
  const response = await fetch(url, { headers: { "Cache-Control": "no-cache" } });
  return { status: response.status, text: response.ok ? await response.text() : "" };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const current = parseSitemap(fs.readFileSync("client/public/sitemap.xml", "utf8"));
  let urls;
  if (args.includes("--all")) {
    urls = [...current.keys()];
  } else {
    const base = args[args.indexOf("--base") + 1];
    if (!args.includes("--base") || !base) throw new Error("Pass --base <commit> or --all.");
    let previous = new Map();
    try {
      previous = parseSitemap(execFileSync("git", ["show", `${base}:client/public/sitemap.xml`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
    } catch {
      console.log("The previous sitemap could not be read; submitting every page.");
    }
    urls = changedUrls(previous, current);
  }

  if (!urls.length) {
    console.log("No new or changed pages in the sitemap. Nothing to submit.");
    return;
  }
  console.log(`${urls.length} page(s) to submit:`);
  for (const url of urls) console.log(`  ${url.replace(SITE, "") || "/"}`);
  if (dryRun) return;

  // Wait for the deploy: up to 30 minutes.
  const deadline = Date.now() + 30 * 60 * 1000;
  for (;;) {
    const [key, sitemap] = await Promise.all([fetchText(`${SITE}/${INDEXNOW_KEY}.txt`), fetchText(`${SITE}/sitemap.xml`)]);
    const keyLive = key.text.trim() === INDEXNOW_KEY;
    const pagesLive = sitemap.status === 200 && sitemapIsLive(parseSitemap(sitemap.text), current, urls);
    if (keyLive && pagesLive) break;
    if (Date.now() > deadline) {
      throw new Error(`The site did not serve the new pages within 30 minutes (key file: ${keyLive ? "live" : "missing"}, sitemap: ${pagesLive ? "up to date" : "not yet updated"}).`);
    }
    console.log(`Waiting for the deploy (key file: ${keyLive ? "live" : "missing"}, sitemap: ${pagesLive ? "up to date" : "not yet updated"})...`);
    await sleep(30_000);
  }

  // IndexNow accepts up to 10,000 URLs per request.
  const response = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: HOST, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList: urls.slice(0, 10_000) }),
  });
  const meaning = {
    200: "accepted",
    202: "accepted; the key is being verified",
    400: "bad request",
    403: "key not valid for this site",
    422: "URLs do not belong to this site",
    429: "too many requests, try again later",
  }[response.status] ?? "unexpected answer";
  console.log(`IndexNow answered HTTP ${response.status}: ${meaning}.`);
  if (response.status !== 200 && response.status !== 202) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "IndexNow submission failed.");
    process.exitCode = 1;
  });
}
