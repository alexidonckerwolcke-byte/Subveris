import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

const root = process.cwd();
const outputDir = path.join(root, "dist/public");
const baseHtml = fs.readFileSync(path.join(outputDir, "index.html"), "utf8");
const sitemap = new JSDOM(fs.readFileSync(path.join(outputDir, "sitemap.xml"), "utf8"), {
  contentType: "application/xml",
});
const sitemapUrls = [...sitemap.window.document.getElementsByTagName("loc")]
  .map((node) => node.textContent?.trim())
  .filter(Boolean);
const publicPaths = sitemapUrls.map((url) => {
  const parsed = new URL(url);
  if (parsed.origin !== "https://subveris.com" || parsed.search || parsed.hash) {
    throw new Error(`Unexpected sitemap URL: ${url}`);
  }
  return parsed.pathname;
});

const rendererPath = path.join(outputDir, ".seo-prerender-renderer.mjs");

await build({
  entryPoints: [path.join(root, "scripts/prerender-public-pages.tsx")],
  bundle: true,
  packages: "external",
  platform: "node",
  format: "esm",
  jsx: "automatic",
  outfile: rendererPath,
  alias: {
    "@": path.join(root, "client/src"),
    "@shared": path.join(root, "shared"),
    "@assets": path.join(root, "attached_assets"),
  },
  define: {
    "import.meta.env": JSON.stringify({
      DEV: false,
      PROD: true,
      MODE: "production",
      VITE_SUPABASE_URL: "",
      VITE_SUPABASE_ANON_KEY: "",
      VITE_API_URL: "",
      VITE_STRIPE_PREMIUM_PRICE_ID: "",
      VITE_STRIPE_FAMILY_PRICE_ID: "",
    }),
  },
  plugins: [{
    name: "ignore-css-during-prerender",
    setup(esbuild) {
      esbuild.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }));
    },
  }],
});

try {
  const renderer = await import(`${pathToFileURL(rendererPath).href}?build=${Date.now()}`);
  const registeredPaths = new Set(renderer.getPublicPagePaths());
  for (const route of publicPaths) {
    if (!registeredPaths.has(route)) {
      throw new Error(`Sitemap route is missing from the prerender renderer: ${route}`);
    }
  }
  if (registeredPaths.size !== publicPaths.length) {
    throw new Error("Prerender route list and sitemap do not match exactly");
  }

  const fallbackMetadata = {
    "/docs": {
      title: "Subveris Help Docs: Tracking, Usage and Savings",
      description: "Learn how Subveris tracks subscriptions, records usage, analyzes cost per use, and helps you manage renewals.",
    },
    "/contact": {
      title: "Contact Subveris | Subscription Management Support",
      description: "Contact the Subveris team for help with subscription tracking, usage insights, or your account.",
    },
    "/support": {
      title: "Subveris Support | Subscription Management Help",
      description: "Get help with Subveris subscription tracking, usage insights, renewal management, and account questions.",
    },
    "/privacy": {
      title: "Subveris Privacy Policy | Data and Account Privacy",
      description: "Read how Subveris handles account, subscription, and usage data and the controls available to users.",
    },
    "/terms": {
      title: "Subveris Terms of Service",
      description: "Review the terms governing use of the Subveris subscription management service.",
    },
    "/security": {
      title: "Subveris Security | Account and Data Protection",
      description: "Learn about security measures used to protect Subveris accounts and subscription data.",
    },
  };

  function setMeta(document, attribute, key, content) {
    if (!content) return;
    let element = document.head.querySelector(`meta[${attribute}="${key}"]`);
    if (!element) {
      element = document.createElement("meta");
      element.setAttribute(attribute, key);
      document.head.appendChild(element);
    }
    element.setAttribute("content", content);
  }

  function updateHead(document, route, metadata, indexable) {
    const fallback = fallbackMetadata[route] || {};
    const title = metadata?.title || fallback.title || "Subveris | Subscription Tracking and Usage Insights";
    const description = metadata?.description || fallback.description || "Track recurring subscriptions, understand usage and cost per use, and manage renewals with Subveris.";
    const canonical = `https://subveris.com${route === "/" ? "/" : route}`;
    const image = metadata?.image || "https://subveris.com/assets/logo.png?v=3";
    const type = metadata?.type === "article" || metadata?.type === "guide" ? "article" : "website";

    document.title = title;
    setMeta(document, "name", "description", description);
    setMeta(document, "name", "robots", indexable ? "index,follow,max-snippet:-1,max-image-preview:large,max-video-preview:-1" : "noindex,nofollow");
    setMeta(document, "name", "googlebot", indexable ? "index,follow" : "noindex,nofollow");
    setMeta(document, "name", "bingbot", indexable ? "index,follow" : "noindex,nofollow");
    setMeta(document, "property", "og:type", type);
    setMeta(document, "property", "og:site_name", "Subveris");
    setMeta(document, "property", "og:title", title);
    setMeta(document, "property", "og:description", description);
    setMeta(document, "property", "og:url", canonical);
    setMeta(document, "property", "og:image", image);
    setMeta(document, "name", "twitter:card", "summary_large_image");
    setMeta(document, "name", "twitter:title", title);
    setMeta(document, "name", "twitter:description", description);
    setMeta(document, "name", "twitter:url", canonical);
    setMeta(document, "name", "twitter:image", image);

    document.head.querySelectorAll('link[rel="canonical"]').forEach((link) => link.remove());
    if (indexable) {
      const canonicalLink = document.createElement("link");
      canonicalLink.rel = "canonical";
      canonicalLink.href = canonical;
      document.head.appendChild(canonicalLink);
    }

    document.documentElement.lang = metadata?.lang || "en";
    if (metadata?.lang) setMeta(document, "property", "og:locale", metadata.lang.replace("-", "_"));
    document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((link) => link.remove());
    if (indexable) {
      for (const alternate of metadata?.alternates || []) {
        const link = document.createElement("link");
        link.rel = "alternate";
        link.hreflang = alternate.hreflang;
        link.href = alternate.href;
        document.head.appendChild(link);
      }
    }

    if (metadata?.author) setMeta(document, "name", "author", metadata.author);
    if (metadata?.publishedTime) setMeta(document, "property", "article:published_time", metadata.publishedTime);
    if (metadata?.modifiedTime) setMeta(document, "property", "article:modified_time", metadata.modifiedTime);
  }

  function createHtml(route, metadata, markup, indexable) {
    const dom = new JSDOM(baseHtml);
    const { document } = dom.window;
    updateHead(document, route, metadata, indexable);
    const snapshot = document.getElementById("seo-prerender");
    if (!snapshot) throw new Error("Base HTML is missing #seo-prerender");
    snapshot.innerHTML = markup;
    const html = dom.serialize();
    dom.window.close();
    return html;
  }

  function assertRenderedPage(route, metadata, markup, html) {
    const expectedCanonical = `https://subveris.com${route === "/" ? "/" : route}`;
    if (metadata?.canonical && metadata.canonical !== expectedCanonical) {
      throw new Error(`${route} React metadata canonical is ${metadata.canonical}; expected ${expectedCanonical}`);
    }
    if (!/<h1\b/i.test(markup)) {
      throw new Error(`${route} has no H1 in its prerendered content`);
    }
    if (/https:\/\/www\.subveris\.com/i.test(markup)) {
      throw new Error(`${route} contains a www Subveris URL in prerendered content`);
    }

    const dom = new JSDOM(html);
    const { document } = dom.window;
    const canonicalLinks = [...document.querySelectorAll('link[rel="canonical"]')];
    const robots = document.querySelector('meta[name="robots"]')?.content || "";
    const pageDescription = document.querySelector('meta[name="description"]')?.content || "";
    const openGraphUrl = document.querySelector('meta[property="og:url"]')?.content || "";

    if (canonicalLinks.length !== 1 || canonicalLinks[0].href !== expectedCanonical) {
      throw new Error(`${route} generated canonical does not match ${expectedCanonical}`);
    }
    if (!document.title.trim() || !pageDescription.trim()) {
      throw new Error(`${route} is missing its title or meta description`);
    }
    if (!robots.includes("index") || robots.includes("noindex")) {
      throw new Error(`${route} must be indexable; received robots directive: ${robots}`);
    }
    if (openGraphUrl !== expectedCanonical) {
      throw new Error(`${route} Open Graph URL does not match its canonical`);
    }

    const schemas = [];
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      let schema;
      try {
        schema = JSON.parse(script.textContent || "");
      } catch {
        throw new Error(`${route} contains invalid JSON-LD`);
      }
      schemas.push(schema);
      const inspect = (value) => {
        if (typeof value === "string" && /^https?:\/\//i.test(value)) {
          if (new URL(value).hostname.toLowerCase() === "www.subveris.com") {
            throw new Error(`${route} JSON-LD contains a www Subveris URL`);
          }
        } else if (Array.isArray(value)) {
          value.forEach(inspect);
        } else if (value && typeof value === "object") {
          Object.values(value).forEach(inspect);
        }
      };
      inspect(schema);
    }

    if (route.startsWith("/cancel-") && !["/cancel-subscriptions", "/cancel-subscriptions-iphone", "/cancel-google-play-subscription", "/cancel-paypal-automatic-payment", "/cancel-chatgpt-plus"].includes(route)) {
      const faqSchema = schemas.find((schema) => schema["@type"] === "FAQPage");
      const faqSection = document.querySelector("#faq");
      const questions = [...(faqSection?.querySelectorAll("h3") || [])];
      const visibleFaqs = questions.map((heading) => ({
        question: heading.textContent?.trim() || "",
        answer: heading.parentElement?.querySelector("p")?.textContent?.trim() || "",
      }));
      const structuredFaqs = faqSchema?.mainEntity || [];

      if (visibleFaqs.length < 3 || structuredFaqs.length !== visibleFaqs.length) {
        throw new Error(`${route} must render at least three visible FAQ items and matching FAQ JSON-LD`);
      }
      for (let index = 0; index < visibleFaqs.length; index += 1) {
        if (
          visibleFaqs[index].question !== structuredFaqs[index].name ||
          visibleFaqs[index].answer !== structuredFaqs[index].acceptedAnswer?.text
        ) {
          throw new Error(`${route} visible FAQ content does not match its FAQ JSON-LD`);
        }
      }
      const answers = structuredFaqs.map((faq) => faq.acceptedAnswer?.text || "");
      if (new Set(answers).size !== answers.length) {
        throw new Error(`${route} repeats an FAQ answer within the guide`);
      }
      const answerSignature = answers.join("\n");
      if (cancellationFaqAnswerSets.has(answerSignature)) {
        throw new Error(`${route} duplicates another cancellation guide's FAQ answers`);
      }
      cancellationFaqAnswerSets.add(answerSignature);
    }

    dom.window.close();
  }

  const llmsEntries = [];
  function titleAndDescription(html) {
    const dom = new JSDOM(html);
    const { document } = dom.window;
    const result = {
      title: document.title.trim(),
      description: document.querySelector('meta[name="description"]')?.getAttribute("content")?.trim() || "",
    };
    dom.window.close();
    return result;
  }
  function renderLlmsTxt(entries) {
    const line = (entry) => `- [${entry.title.replace(/[\[\]]/g, "")}](https://subveris.com${entry.route}): ${entry.description}`;
    const product = ["/", "/pricing", "/why-subveris", "/best-subscription-trackers", "/docs", "/security", "/privacy", "/support", "/contact"];
    const optional = ["/terms"];
    return [
      "# Subveris",
      "",
      "> Subveris is a subscription tracker for individuals and families. It shows what you pay for, how much you use each subscription and what it costs per use, and reminds you before renewals so you can cancel in time. Its free guides explain how to cancel common subscriptions, checked against each service's official help pages.",
      "",
      "Full text of every page below, in one file: https://subveris.com/llms-full.txt",
      "",
      "## Product",
      ...product.map((route) => entries.find((entry) => entry.route === route)).filter(Boolean).map(line),
      "",
      "## Cancellation and billing guides",
      ...entries.filter((entry) => !product.includes(entry.route) && !optional.includes(entry.route)).sort((a, b) => a.route.localeCompare(b.route)).map(line),
      "",
      "## Optional",
      ...entries.filter((entry) => optional.includes(entry.route)).map(line),
      "",
    ].join("\n");
  }


  // llms-full.txt: the readable text of every public page as Markdown, for AI tools that read one file.
  function markupToMarkdown(markup) {
    const dom = new JSDOM(`<body>${markup}</body>`);
    const { document } = dom.window;
    const root = document.querySelector("main") || document.body;
    const skip = new Set(["SCRIPT", "STYLE", "NAV", "BUTTON", "SVG", "FORM", "NOSCRIPT", "TEMPLATE", "FOOTER"]);
    const clean = (text) => text.replace(/\s+/g, " ").trim();
    const inline = (node) => {
      if (node.nodeType === 3) return node.textContent;
      if (node.nodeType !== 1 || skip.has(node.tagName.toUpperCase())) return "";
      if (node.classList?.contains("sr-only")) return "";
      const text = [...node.childNodes].map(inline).join("");
      if (node.tagName === "A") {
        const href = node.getAttribute("href") || "";
        const url = href.startsWith("/") ? `https://subveris.com${href}` : href;
        return /^https?:\/\//.test(url) && clean(text) ? `[${clean(text)}](${url})` : text;
      }
      if (node.tagName === "STRONG" || node.tagName === "B") return clean(text) ? `**${clean(text)}**` : "";
      if (node.tagName === "BR") return " ";
      // A heading inside a list item or card reads as a lead-in sentence.
      if (/^H[1-6]$/.test(node.tagName)) {
        const heading = clean(text);
        return heading ? ` ${heading}${/[.?!:]$/.test(heading) ? "" : "."} ` : "";
      }
      // A step number shown as the first element of a list item ("1", "2") duplicates the list's own numbering.
      if (node.parentElement?.tagName === "LI" && node.parentElement.firstChild === node && node.children.length === 0 && /^\d+$/.test(clean(text))) return " ";
      if (["P", "DIV", "LI", "SECTION", "ARTICLE", "DT", "DD"].includes(node.tagName)) return ` ${text} `;
      return text;
    };
    const blocks = [];
    const walk = (node) => {
      if (node.nodeType !== 1 || skip.has(node.tagName.toUpperCase())) return;
      // Breadcrumbs and in-page tables of contents are navigation, not content.
      if (node.getAttribute("aria-label") && /breadcrumb/i.test(node.getAttribute("aria-label"))) return;
      const tag = node.tagName;
      if (/^H[1-6]$/.test(tag)) {
        const text = clean([...node.childNodes].map(inline).join(""));
        if (text) blocks.push(`${"#".repeat(Number(tag[1]))} ${text}`);
        return;
      }
      if (tag === "P" || tag === "BLOCKQUOTE" || tag === "DT" || tag === "DD") {
        const text = clean(inline(node));
        if (text) blocks.push(text);
        return;
      }
      if (tag === "UL" || tag === "OL") {
        const items = [...node.children].filter((child) => child.tagName === "LI")
          .map((item, index) => `${tag === "OL" ? `${index + 1}.` : "-"} ${clean(inline(item))}`)
          .filter((line) => !/^(-|\d+\.)\s*$/.test(line));
        if (items.length) blocks.push(items.join("\n"));
        return;
      }
      if (tag === "TABLE") {
        const rows = [...node.querySelectorAll("tr")].map((row) => [...row.children].map((cell) => clean(inline(cell)).replace(/\|/g, "/")));
        if (rows.length) {
          const width = Math.max(...rows.map((row) => row.length));
          const line = (row) => `| ${Array.from({ length: width }, (_, index) => row[index] ?? "").join(" | ")} |`;
          blocks.push([line(rows[0]), line(Array(width).fill("---")), ...rows.slice(1).map(line)].join("\n"));
        }
        return;
      }
      // A div that holds only text (no blocks inside) is a paragraph in all but name.
      if (tag === "DIV" && !node.querySelector("div,p,h1,h2,h3,h4,h5,h6,ul,ol,table,section,article,header,main,aside,figure,blockquote,dl,nav,form")) {
        const text = clean(inline(node));
        if (text) blocks.push(text);
        return;
      }
      [...node.children].forEach(walk);
    };
    walk(root);
    dom.window.close();
    return blocks.filter((block, index) => block !== blocks[index - 1]).join("\n\n");
  }
  const llmsFullSections = [];

  let auditedCount = 0;
  const cancellationFaqAnswerSets = new Set();
  for (const route of publicPaths) {
    const { markup, pageMeta } = renderer.renderPublicPage(route);
    const html = createHtml(route, pageMeta, markup, true);
    assertRenderedPage(route, pageMeta, markup, html);
    const relativePath = route === "/" ? "index.html" : path.join(route.slice(1), "index.html");
    const outputPath = path.join(outputDir, relativePath);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, html);
    auditedCount += 1;
    llmsEntries.push({ route, ...titleAndDescription(html) });
    if (!["/terms", "/privacy", "/cookies"].includes(route)) {
      const pageText = markupToMarkdown(markup);
      if (pageText.length < 300 || !/^# \S/m.test(pageText)) throw new Error(`${route}: llms-full.txt text is missing its h1 or is nearly empty`);
      llmsFullSections.push(`# ${titleAndDescription(html).title}\n\nURL: https://subveris.com${route}\n\n${pageText}`);
    }
    console.log(`Prerendered ${route} (${markup.length} HTML characters)`);
  }
  console.log(`SEO prerender audit passed for ${auditedCount} public sitemap routes.`);

  // llms.txt (llmstxt.org): a plain list of the public pages for AI assistants and their crawlers.
  fs.writeFileSync(path.join(outputDir, "llms.txt"), renderLlmsTxt(llmsEntries));
  console.log(`Wrote llms.txt with ${llmsEntries.length} pages.`);
  fs.writeFileSync(
    path.join(outputDir, "llms-full.txt"),
    [
      "# Subveris: full text of the public pages",
      "",
      "> The readable text of every public Subveris page, generated at each deploy. The list of pages is at https://subveris.com/llms.txt.",
      "",
      llmsFullSections.join("\n\n---\n\n"),
      "",
    ].join("\n"),
  );
  console.log(`Wrote llms-full.txt with ${llmsFullSections.length} pages.`);

  const appShell = createHtml("/app", null, "", false);
  fs.writeFileSync(path.join(outputDir, "app-shell.html"), appShell);

  const affiliateAdminShell = createHtml("/affiliate/admin", {
    title: "Affiliate Program Administration | Subveris",
    description: "Restricted Subveris affiliate program administration.",
  }, "", false);
  const affiliateAdminPath = path.join(outputDir, "affiliate", "admin", "index.html");
  fs.mkdirSync(path.dirname(affiliateAdminPath), { recursive: true });
  fs.writeFileSync(affiliateAdminPath, affiliateAdminShell);

  const notFound = renderer.renderNotFound("/not-found");
  const notFoundHtml = createHtml("/not-found", {
    title: "Page Not Found | Subveris",
    description: "The requested Subveris page could not be found.",
  }, notFound.markup, false);
  fs.writeFileSync(path.join(outputDir, "404.html"), notFoundHtml);
} finally {
  fs.rmSync(rendererPath, { force: true });
}