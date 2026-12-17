import fs from "fs";
import path from "path";

const pagesDir = path.resolve("client/src/pages");
const sitemapPath = path.resolve("client/public/sitemap.xml");
// Date the public pages were last reviewed; update it when guides are re-checked.
const LAST_MODIFIED = "2026-12-15";

// Subscription question guides (client/src/content/question-paths.ts), dated by their publish/check date.
const QUESTION_LAST_MODIFIED = "2026-12-17";
const QUESTION_PATHS = [...fs.readFileSync(path.resolve("client/src/content/question-paths.ts"), "utf8").matchAll(/^\s*"(\/[a-z0-9/-]+)",$/gm)].map((match) => match[1]);

const commonUrls = [
  "/",
  "/pricing",
  "/support",
  "/best-subscription-trackers",
  "/docs",
  "/privacy",
  "/terms",
  "/security",
  "/contact",
  "/cancel-subscriptions",
  "/cancel-subscriptions-iphone",
  "/cancel-google-play-subscription",
  "/cancel-paypal-automatic-payment",
  "/find-all-my-subscriptions",
  "/cancel-chatgpt-plus",
  "/charged-after-cancelling-subscription",
  "/apple-com-bill-charge",
  "/free-trial-charged-refund",
  "/unknown-subscription-charge",
  "/sepa-direct-debit-refund",
  "/why-subveris",
  ...QUESTION_PATHS,
];

const pageFiles = fs.readdirSync(pagesDir).filter((file) =>
  file.startsWith("cancel-") && file.endsWith(".tsx") && file !== "cancel-custom.tsx"
);
// Guides written by the marketing SEO agent (client/src/content/generated-guides), dated by their last check.
const generatedDir = path.resolve("client/src/content/generated-guides");
const generated = new Map();
for (const file of fs.existsSync(generatedDir) ? fs.readdirSync(generatedDir).filter((name) => /^cancel-[a-z0-9-]+\.json$/.test(name)) : []) {
  const guide = JSON.parse(fs.readFileSync(path.join(generatedDir, file), "utf8"));
  generated.set(guide.path, guide.lastChecked);
}
const urls = Array.from(new Set([...commonUrls, ...pageFiles.map((file) => `/${path.basename(file, ".tsx")}`), ...generated.keys()])).sort((a, b) => a.localeCompare(b));

const lines = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
];

for (const url of urls) {
  let priority = "0.6";
  if (url === "/") priority = "1.0";
  else if (url === "/pricing" || url === "/docs") priority = "0.8";
  else if (url.startsWith("/cancel-")) priority = "0.7";

  lines.push("  <url>");
  lines.push(`    <loc>https://subveris.com${url}</loc>`);
  lines.push(`    <lastmod>${generated.get(url) ?? (QUESTION_PATHS.includes(url) ? QUESTION_LAST_MODIFIED : LAST_MODIFIED)}</lastmod>`);
  lines.push("  </url>");
}

lines.push("</urlset>");

fs.writeFileSync(sitemapPath, lines.join("\n") + "\n");
console.log(`Generated sitemap with ${urls.length} URLs at ${sitemapPath}`);
