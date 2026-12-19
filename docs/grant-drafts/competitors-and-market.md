# Competitors and market: sourced analysis for the EIC and VLAIO applications

Status: draft, 19 December 2026. Every number below has a source link. Where no reliable number was
found, the text says so. Company claims (user counts, partner counts) are marked as the company's own
claim. Prices were checked on the dates of the cited pages and can change; check them again before you
submit.

## 1. Summary

- People lose track of subscriptions. In Europe, 45% were surprised by their total subscription
  spend (Intrum 2023) and 28% do not know their monthly spend (Bango 2024). See the sources in
  `eic-short-proposal.md`.
- Existing tools solve the **"what do I pay"** question, mostly from bank data. None of the tools
  found here measures **"what do I actually use"** on the user's own devices and turns that into
  advice with the amount saved.
- The strongest players are bank-based: Rocket Money in the US, Emma in the UK, Subaio inside
  European banks, and the banks' own apps (Revolut, KBC). In Belgium and the Netherlands, the
  consumer tools found are mainly cancellation services (OpzegApp, Xpendy) and simple trackers.
- Subveris does not use bank data. That is a weakness (less automatic discovery of payments) and a
  strength (no bank credentials, no PSD2 licence needed, works for any bank and any card).

## 2. Market size: what we can show with official numbers

| Fact | Number | Source |
|---|---|---|
| Private households in the EU, 2025 | 203.1 million | [Eurostat, May 2026](https://ec.europa.eu/eurostat/web/products-eurostat-news/w/ddn-20260513-2) |
| EU households with children, 2025 | 47.4 million (23.4%) | same Eurostat release |
| Private households in Belgium, 1 Jan 2025 | 5,199,324 (average size 2.25) | [Statbel](https://statbel.fgov.be/en/themes/population/structure-population/households) |
| EU internet users paying for film, series or sports streaming, 2025 | 32.7% | [Eurostat via Euronews, Sept 2026](https://www.euronews.com/my-europe/2026/09/02/which-eu-countries-have-the-most-paid-online-subscriptions) |
| EU internet users paying for music streaming, 2025 | 23.0% | same |
| Netherlands: internet users paying for video streaming, 2025 | 59.2% | same |
| Belgium: paid video streaming subscriptions per streaming user | 2.4 on average | [Deloitte Digital Consumer Trends Belgium 2025](https://www.deloitte.com/content/dam/assets-zone2/be/en/docs/about/press-releases/be-digital-consumer-trends-2025-en.pdf) |
| Europe: paid video streaming platforms per household | 2.6 (US: 4.7); survey year not stated | [Oliver Wyman](https://www.oliverwyman.com/en/insights/the-media-landscape-and-its-impact-in-digital-consumption/) |

**Not found:** a reliable figure for the total number of all subscriptions (not only streaming) per
European household, and Belgium's own share in the 2025 Eurostat streaming data (dataset
`isoc_ec_ibgs`; look it up directly before quoting it). Market-size numbers for "subscription
management apps" from market-research sellers were left out on purpose: they are not transparent
about method.

### How to size the market in the application (method, not evidence)

Use a bottom-up calculation, and show every assumption so the evaluator can check it:

1. Start: households in the target countries (Eurostat / Statbel, above).
2. Keep households with at least one paid digital subscription. Use the Eurostat streaming share as
   a **lower bound** (it counts only video streaming).
3. Apply a realistic paying share from your own data: free-to-paid conversion and price, taken from
   Stripe once you have it. **Do not invent this number.** Until there is data, present it as a
   scenario (for example 1%, 2% and 3%) and say it is a scenario.
4. Multiply by the yearly price (Premium €79.99 / Family €149.99 per year, or the monthly prices).

The financial model (`financial-model.xlsx`) does this with input cells you can change.

## 3. Competitors

### 3.1 Comparison table

| Product | Where | How it finds subscriptions | Measures real use? | Cancels for you? | Price | Source |
|---|---|---|---|---|---|---|
| **Subveris** | EU, web + browser extension | Manual entry, Gmail receipt scan (on-device extraction), detection in extension | **Yes**: active time per service in the browser, plus self-logged use; family view | No: guides and links to the official cancel page | Free (3 subscriptions), Premium €7.99/mo or €79.99/yr, Family €14.99/mo or €149.99/yr | this repository, `client/src/pages/pricing.tsx` |
| Rocket Money | US only | Bank and card data | Not found | Yes ("concierge" cancellation); bill negotiation | Free tier; Premium pay-what-you-want, about $7–14/mo; Premium+ $15/mo | [Rocket Money](https://www.rocketmoney.com/learn/personal-finance/how-much-does-rocket-money-cost), [help center](https://help.rocketmoney.com/en/articles/2217739-how-much-does-rocket-money-cost) |
| Emma | UK mainly (some features UK-only) | Bank data (open banking) | Not found | No; shows recurring payments | Plus £4.99/mo, Pro £9.99/mo; annual ~30% cheaper | [Emma help center](https://help.emma-app.com/en/article/how-much-does-emma-pro-cost-1ywhulq), [features](https://emma-app.com/features/recurring-payments/) |
| Subaio | Inside banks (DK, NO, NL) | The bank's own transaction data, white label | Not found | Yes, through the bank app | Sold to banks; consumer price set by the bank | [Subaio about](https://subaio.com/about), [ABN AMRO launch](https://finextra.com/pressarticle/84033/abn-amro-adds-subaio-subscription-management-tool-to-grip-app) |
| Revolut Subscriptions | Revolut customers | Revolut card payments and direct debits | No | Blocks the card payment; notice-period contracts must still be cancelled with the merchant | Included in Revolut | [Revolut launch](https://www.revolut.com/news/revolut_launches_smart_subscriptions_feature/), [product page](https://revolut.com/subscriptions) |
| KBC Mobile | KBC customers (BE) | Lists of standing orders and direct debits (domiciliëringen); can block a direct debit | No | Blocks direct debits only | Included in the account | [KBC: direct debits](https://www.kbc.be/particulieren/nl/product/betalen/zelf-bankieren/stappenplannen-digitaal-bankieren/demos-mobile/domicilieringen-terugvinden-blokkeren.html) |
| Bobby | iOS only | Manual entry | No | No | One-time purchase | [App Store](https://apps.apple.com/by/app/id1059152023?l=en-gb) |
| OpzegApp | NL/BE, iPhone | None: you choose the contract | No | Sends a cancellation letter | €1.79 per letter (in-app purchase) | [iCulture](https://www.iculture.nl/apps/opzegapp-eenvoudig-abonnementen-opzeggen-met-iphone-app/) |
| Xpendy | BE/NL | None: you choose the contract | No | Cancels for you | myXpendy €7.95/mo | [Xpendy](https://xpendy.com/be-nl) |
| Manual trackers (ReSubs, Wallos, SubTracker and others) | Global | Manual entry | No | No | Free or low cost | [AlternativeTo](https://alternativeto.net/software/bobby/) |

"Not found" means no such feature was found in the cited sources. It does not prove the feature
does not exist. Check each product's current app before the application is submitted.

### 3.2 Scale of the main competitors (company claims)

- Rocket Money says it has 10 million+ members ([rocketmoney.com](https://rocketmoney.com/)). An
  older company post announced 1 million Premium members
  ([Rocket Money](https://www.rocketmoney.com/company-updates/1-million-premium-users)). It is
  US-only.
- Subaio says it has 15+ bank partners and 20M+ end users, and raised a €4 million Series A
  ([Subaio](https://subaio.com/about),
  [PR Newswire](https://prnewswire.com/sv/pressmeddelanden/banking-solution-from-subaio-outshines-competition-and-wins-eur4m-from-global-paytech-ventures-823885533.html)).
  Mastercard runs its own subscription-control product for banks in North America and Europe
  ([Mastercard](https://www.mastercard.com/news/press/2023/june/mastercard-launches-subscriptions-control-solution)).

These are the companies' own numbers, not independent audits.

### 3.3 Belgian context

- The Belgian consumer organisation Testaankoop warned in August 2025 against paid services that
  cancel subscriptions for you: open-ended contracts can always be cancelled for free, and it is not
  always clear the service is paid
  ([VRT NWS, 26 Aug 2025](https://www.vrt.be/vrtnws/nl/2025/08/26/abonnementen-opzeggen-dienst/)).
  This supports Subveris's choice to give free guides with the official cancel link instead of a paid
  cancellation service.
- Belgian bank apps show direct debits and standing orders, but card subscriptions (most streaming
  and software) are not in those lists.

## 4. Where Subveris is different, and where it is weaker

**Different (and checkable in the code):**

1. **Measured use, not only payments.** The browser extension measures active time per service on
   the user's own device. Only daily seconds per service leave the browser. See `architecture.md`.
   No competitor above was found to measure use.
2. **Advice with an amount and a reason**, based on use, price and plan options (savings engine,
   value scores, price watch). Competitors show what you pay; Subveris says what to change.
3. **Household view.** The Family plan shows duplicates across members and family-plan savings.
4. **No bank credentials.** Works with any bank or card; no PSD2/AISP licence needed.
5. **Gmail receipt discovery with on-device extraction** in English, Dutch and French, with a
   rejection rule for cancellation notices (benchmark: precision 91.7%, recall 100% on the
   labelled set; see `benchmark-results.md`).

**Weaker (say this openly in the application; evaluators check):**

1. **Less automatic discovery than bank-based tools.** Payments that have no email receipt and are
   not entered by hand are missed. Bank data would find them.
2. **Usage tracking covers the browser only.** Apps on phones and TVs are not measured. The
   benchmark shows the effect: precision of "not used" advice drops from 100% when everything happens
   in the browser to 57.7% when 90% of use is off-browser. The weekly check-in in the pilot measures
   how big this gap is for real households.
3. **No proven traction yet.** User numbers, conversion and retention must come from real data.
4. **No cancellation on the user's behalf.** This is a deliberate choice (see 3.3), but some users
   will want it.
5. **Bank apps are free and already installed.** Revolut and KBC users get a basic list at no cost.

## 5. Possible partners and channels (to check, not claims)

- Banks without their own subscription feature could add usage-based advice next to their payment
  data. Subaio shows banks pay for this kind of feature. Subveris has **no bank partner** today.
- Consumer organisations (Testaankoop/Test Achats) publish advice on cancelling subscriptions. A
  content partnership is possible; **no contact has been made**.

## 6. What to do before you submit

1. Open each competitor's current app or price page and confirm the table (prices change).
2. Look up Belgium's share in Eurostat dataset `isoc_ec_ibgs`.
3. Replace the scenario numbers in section 2 with your own Stripe and analytics numbers.
4. Add any competitor an evaluator is likely to know in your target countries.
