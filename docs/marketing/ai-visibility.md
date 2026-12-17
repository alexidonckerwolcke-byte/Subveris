# AI visibility (GEO): what runs by itself, and what only you can do

AI answers (ChatGPT, Perplexity, Copilot, Gemini, Claude) come from two places:

1. **Pages the AI can find and read.** The site handles this itself (list below).
2. **What other sites say about Subveris.** Reviews, listings, "best app" articles and
   forum answers. Nobody can automate this without spamming, so these steps are yours.
   The texts below are ready to paste.

## What the site does by itself

| What | Where |
|---|---|
| Every AI crawler may read every public page (named one by one); the app, marketing and API stay out | `client/public/robots.txt`, checked by `tests/robots.test.ts` |
| `llms.txt`: a list of every public page with a one-line description | built on each deploy |
| `llms-full.txt`: the full text of every public page as Markdown, including the price tables | built on each deploy |
| Bing is told about every new or changed page (IndexNow) once Render has deployed it. ChatGPT search and Copilot use Bing's index | `.github/workflows/indexnow.yml`, `scripts/indexnow.mjs` |
| Structured data: organisation, app with Free/Premium/Family prices (monthly and yearly), articles, FAQs, language versions | `client/index.html`, guide layout |
| A price list with sources (`/subscription-prices`, Dutch: `/nl/abonnementsprijzen`) that AI can quote | `client/src/content/question-guides.ts` |
| Crawler files (`robots.txt`, `sitemap.xml`, `llms.txt`) are cached for 1 hour, not a year | `server.js` |
| The GEO tab on the Marketing page checks whether AI models mention Subveris | Marketing > GEO |

## One-time steps (about 30 minutes in all)

1. **Bing Webmaster Tools** (10 min): https://www.bing.com/webmasters, sign in, choose
   "Import from Google Search Console". The site and sitemap come over automatically.
2. **Submit every page to Bing once**: GitHub > Actions > "IndexNow (Bing)" > Run workflow,
   tick "Submit every page". After that, new pages go automatically.
3. **Google Search Console**: request indexing for `/subscription-prices`,
   `/nl/abonnementsprijzen` and `/nl/telecom-prijsverhoging-2027`.
4. **Baseline**: Marketing > GEO > run the check once now, then once a month. Write down
   which questions mention Subveris.
5. **Official profiles**: send me the exact URLs of the Subveris LinkedIn page, X account and
   any other official profiles. I add them to the structured data (`sameAs`) so AI tools
   connect them to the site. Only real, active profiles; I won't guess them.

## Listings: where to post, and the text

Post these yourself, from your own account, as the maker. Each one is a page that AI
models and search engines read and cite.

| Site | Why | Time |
|---|---|---|
| AlternativeTo (alternativeto.net), as an alternative to Rocket Money and Bobby | Often cited when someone asks for "an app like X" | 10 min |
| SaaSHub (saashub.com) | Listed in AI answers about software alternatives | 10 min |
| Product Hunt | One launch day; the page stays and is cited for years | 1 hour + launch day |
| Capterra / G2 (free vendor listing) | Review sites that AI uses for "best X" questions | 20 min each |
| Firefox Add-ons and Edge Add-ons pages | Already there: ask happy users for a review | 5 min |

### Short description (up to 160 characters)

> Subscription tracker that shows what you pay, what you actually use, and what to cancel. No bank login. Free for up to 3 subscriptions.

### Long description

> Subveris tracks your subscriptions next to how often you actually use them. You add what you pay for, or on Premium let it find subscriptions in your Gmail receipts. There is no bank login: you never share account details.
>
> On Premium, a browser extension (Firefox and Edge) counts the days and time you spend on each service; on Free you log a use with one click. Subveris then shows the cost per active day and tells you which subscriptions to cancel, downgrade or switch to yearly billing, with the reason and the amount you'd save. It reminds you before each renewal.
>
> Plans: Free (up to 3 subscriptions), Premium €7.99 a month or €79.99 a year, Family €14.99 a month or €149.99 a year for the whole household. 14-day money-back guarantee.
>
> Free guides explain how to cancel 21 services, including Netflix, Spotify, Amazon Prime and ChatGPT Plus, and subscriptions billed through Apple, Google Play or PayPal. They are checked against each service's own help pages.

### Product Hunt

- **Name:** Subveris
- **Tagline (up to 60 characters):** See which subscriptions you use, and cancel the rest
- **First comment (from you, as the maker):**

> Hi Product Hunt! I built Subveris because I kept paying for subscriptions I'd stopped using. Most trackers only list what you pay. Subveris also measures what you use (with a browser extension, or one click per use), so it can tell you which ones aren't worth it and what you'd save.
>
> No bank login, ever. Free for up to 3 subscriptions. I'd love your feedback, especially on the savings suggestions.

### Dutch (for Belgian and Dutch sites and groups)

> Subveris houdt je abonnementen bij naast hoe vaak je ze echt gebruikt. Je ziet wat elk abonnement per gebruik kost, welke je beter opzegt en hoeveel je bespaart, en je krijgt een seintje vóór elke verlenging. Geen bankkoppeling nodig. Gratis voor 3 abonnementen.

## Answering questions on Reddit and forums

AI models quote Reddit threads a lot. Done right, it works. Done wrong, you get banned:

- Answer the actual question first, fully, without Subveris (for example the exact steps to cancel).
- Mention Subveris only when it fits, and say it's yours: "Disclosure: I made Subveris, a tracker that does this."
- Link to a guide that answers the question (for example `/cancel-netflix`), not to the homepage.
- Read each subreddit's rules on self-promotion first. Never use more than one account, and never post the same text twice.

## How to tell it works

- Bing Webmaster Tools > URL inspection: new pages show up as indexed within a few days.
- Marketing > GEO: compare the monthly check with your baseline.
- PostHog: visits with a referrer from chatgpt.com, perplexity.ai, copilot.microsoft.com or gemini.google.com.
