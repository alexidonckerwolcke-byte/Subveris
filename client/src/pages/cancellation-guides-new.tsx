import { Link } from "wouter";
import { usePageMeta } from "@/lib/usePageMeta";
import { CancelGuidePage, formatGuideDate } from "@/components/cancel-guide-layout";
import { chatgptGuide, googlePlayGuide, iphoneGuide, paypalGuide } from "@/content/cancel-guides";
import { generatedGuideLinks } from "@/content/generated-guides";
import { QUESTION_GUIDE_LINKS } from "@/content/question-guides";

const SITE = "https://subveris.com";
const image = `${SITE}/assets/subveris-social-guides-1200x630.png`;
const CHECKED = "2026-12-15";
const card = "rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur";
const pageBg = "min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.14),_transparent_35%),linear-gradient(135deg,_#f8fffc_0%,_#f3f7f9_100%)] text-slate-900";
const linkClass = "font-medium text-emerald-800 underline decoration-emerald-800/30 underline-offset-4 hover:decoration-emerald-800";

function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />;
}

function Faqs({ faqs }: { faqs: Array<{ question: string; answer: string }> }) {
  return (
    <section id="faq" className={card}>
      <h2 className="text-2xl font-semibold tracking-tight">Frequently asked questions</h2>
      <div className="mt-5 space-y-6">
        {faqs.map((faq) => (
          <div key={faq.question}>
            <h3 className="text-xl font-semibold tracking-tight">{faq.question}</h3>
            <p className="mt-3 text-base leading-8 text-slate-600">{faq.answer}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function faqSchema(faqs: Array<{ question: string; answer: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({ "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer } })),
  };
}

const guideGroups: Array<{ heading: string; guides: Array<[string, string]> }> = [
  {
    heading: "Streaming, music and TV",
    guides: [["Netflix", "/cancel-netflix"], ["Spotify Premium", "/cancel-spotify"], ["Disney+", "/cancel-disney-plus"], ["YouTube Premium", "/cancel-youtube-premium"], ["HBO Max", "/cancel-hbo-max"], ["Amazon Prime", "/cancel-amazon-prime"], ["Viaplay", "/cancel-viaplay"]],
  },
  {
    heading: "Software, AI and cloud storage",
    guides: [["ChatGPT Plus", "/cancel-chatgpt-plus"], ["Microsoft 365", "/cancel-microsoft-365"], ["Adobe Creative Cloud", "/cancel-adobe"], ["Canva Pro", "/cancel-canva-pro"], ["iCloud+", "/cancel-icloud"], ["NordVPN", "/cancel-nordvpn"]],
  },
  {
    heading: "Gaming",
    guides: [["PlayStation Plus", "/cancel-playstation-plus"], ["Xbox Game Pass", "/cancel-xbox-game-pass"]],
  },
  {
    heading: "Dating, career and learning",
    guides: [["Tinder Plus, Gold and Platinum", "/cancel-tinder-gold"], ["LinkedIn Premium", "/cancel-linkedin-premium"], ["Super Duolingo (Duolingo Plus)", "/cancel-duolingo"], ["Audible", "/cancel-audible"], ["Readly", "/cancel-readly"]],
  },
  {
    heading: "Food delivery",
    guides: [["HelloFresh", "/cancel-hellofresh"]],
  },
  // Guides the marketing SEO agent added (client/src/content/generated-guides).
  ...(generatedGuideLinks.length ? [{ heading: "More services", guides: generatedGuideLinks.map((link): [string, string] => [link.label, link.href]) }] : []),
];

const billerGuides: Array<[string, string, string]> = [
  ["Cancel subscriptions on iPhone", "/cancel-subscriptions-iphone", "Anything billed by Apple: Settings > your name > Subscriptions."],
  ["Cancel a Google Play subscription", "/cancel-google-play-subscription", "Anything billed by Google Play, on Android or a computer."],
  ["Cancel a PayPal automatic payment", "/cancel-paypal-automatic-payment", "Stop PayPal paying a merchant every month."],
  ["Find all my subscriptions", "/find-all-my-subscriptions", "Six places to check for charges you forgot about."],
];

const problemGuides: Array<[string, string, string]> = [
  ["Charged after cancelling?", "/charged-after-cancelling-subscription", "Why it happens and how to get the money back."],
  ["Unknown subscription charge", "/unknown-subscription-charge", "Find out which company is charging you, and stop it."],
  ["What is apple.com/bill?", "/apple-com-bill-charge", "Trace an Apple charge to the app or subscription behind it."],
  ["Forgot to cancel a free trial", "/free-trial-charged-refund", "How to ask Apple, Google Play or the company for a refund."],
  ["SEPA direct debit refund", "/sepa-direct-debit-refund", "In Europe, get a direct debit back within 8 weeks."],
];

const questionGuides = QUESTION_GUIDE_LINKS;

const hubFaqs = [
  {
    question: "Does deleting an app cancel the subscription?",
    answer: "No. Apple, Google Play and most services keep billing after you delete the app or even your account. You have to cancel the subscription in the place that bills you.",
  },
  {
    question: "How do I know who bills a subscription?",
    answer: "Check the receipt email and the name on your card statement. Charges from Apple usually show as APPLE.COM/BILL, Google Play charges start with GOOGLE, and PayPal charges start with PAYPAL followed by the merchant.",
  },
  {
    question: "Will I get a refund when I cancel?",
    answer: "Usually not automatically. Most services let you use the time you already paid for and simply stop the next renewal. Some, like Amazon Prime or a NordVPN first purchase, have refund rules; each guide lists them.",
  },
];

export function CancelSubscriptionsHubPage() {
  usePageMeta({
    title: "How to Cancel a Subscription: Step-by-Step Guides",
    description: "Step-by-step guides to cancel Netflix, Spotify, Amazon Prime, Tinder, ChatGPT and more, plus iPhone, Google Play and PayPal subscriptions.",
    canonical: `${SITE}/cancel-subscriptions`,
    image,
    type: "guide",
    modifiedTime: `${CHECKED}T00:00:00Z`,
  });
  const allGuides = guideGroups.flatMap((group) => group.guides);
  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Subscription cancellation guides",
    itemListElement: allGuides.map(([name, url], index) => ({ "@type": "ListItem", position: index + 1, name: `Cancel ${name}`, url: `${SITE}${url}` })),
  };
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE },
      { "@type": "ListItem", position: 2, name: "Cancel subscriptions", item: `${SITE}/cancel-subscriptions` },
    ],
  };

  return (
    <main className={pageBg}>
      <JsonLd data={itemList} />
      <JsonLd data={faqSchema(hubFaqs)} />
      <JsonLd data={breadcrumb} />
      <div className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-10 sm:px-6 lg:px-8">
        <header className="rounded-[28px] border border-emerald-500/20 bg-white/80 p-8 shadow-[0_25px_80px_-30px_rgba(15,23,42,0.35)]">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">How to cancel a subscription</h1>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-slate-600">
            Every subscription is cancelled in the place that bills you: the service's own website, Apple, Google Play, PayPal, or the phone or TV company that sold it. Find the biller first, cancel there, and keep the confirmation. Pick your service below for exact steps, refund rules and what you keep after cancelling.
          </p>
          <p className="mt-4 text-sm text-slate-600">
            <strong>Last updated:</strong> <time dateTime={CHECKED}>{formatGuideDate(CHECKED)}</time>. Every guide is checked against the service's own help pages.
          </p>
        </header>

        <section className={card}>
          <h2 className="text-2xl font-semibold tracking-tight">Cancel any subscription in 3 steps</h2>
          <ol className="mt-5 space-y-4 pl-5 leading-7 text-slate-700">
            <li className="list-decimal pl-1"><strong>Find who bills you.</strong> Open the last receipt email or your card statement. APPLE.COM/BILL means Apple, a charge starting with GOOGLE means Google Play, and PAYPAL means a PayPal automatic payment.</li>
            <li className="list-decimal pl-1"><strong>Cancel in that place,</strong> signed in to the account that pays. Deleting the app or your account does not cancel a subscription.</li>
            <li className="list-decimal pl-1"><strong>Check the confirmation.</strong> Look for an end date or a confirmation email, and make sure no new charge arrives after that date.</li>
          </ol>
        </section>

        <section className={card}>
          <h2 className="text-2xl font-semibold tracking-tight">Cancel by app store or payment method</h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {billerGuides.map(([label, href, text]) => (
              <li key={href} className="rounded-2xl border border-slate-200/80 bg-slate-50 p-4">
                <Link href={href} className={linkClass}>{label}</Link>
                <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className={card}>
          <h2 className="text-2xl font-semibold tracking-tight">Fix a subscription problem</h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {problemGuides.map(([label, href, text]) => (
              <li key={href} className="rounded-2xl border border-slate-200/80 bg-slate-50 p-4">
                <Link href={href} className={linkClass}>{label}</Link>
                <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className={card}>
          <h2 className="text-2xl font-semibold tracking-tight">Subscription questions people ask now</h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {questionGuides.map(([label, href, text]) => (
              <li key={href} className="rounded-2xl border border-slate-200/80 bg-slate-50 p-4">
                <Link href={href} className={linkClass}>{label}</Link>
                <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        {guideGroups.map((group) => (
          <section key={group.heading} className={card}>
            <h2 className="text-2xl font-semibold tracking-tight">{group.heading}</h2>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2 md:grid-cols-3">
              {group.guides.map(([name, href]) => (
                <li key={href}>
                  <Link href={href} className="block rounded-2xl border border-slate-200/80 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 transition hover:border-slate-300 hover:bg-slate-100">
                    How to cancel {name}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <Faqs faqs={hubFaqs} />

        <section className={card}>
          <h2 className="text-2xl font-semibold tracking-tight">Keep track of what renews next</h2>
          <p className="mt-3 text-base leading-8 text-slate-600">
            Subveris is a subscription tracker: add the services you pay for and see your monthly and yearly total, every renewal date on a calendar, and which subscriptions you barely use. The free plan tracks up to 3 subscriptions. <Link href="/pricing" className={linkClass}>See plans</Link> or <Link href="/best-subscription-trackers" className={linkClass}>compare subscription trackers</Link>.
          </p>
        </section>
      </div>
    </main>
  );
}

export function CancelIPhoneSubscriptionsPage() {
  return <CancelGuidePage guide={iphoneGuide} />;
}

export function CancelGooglePlaySubscriptionPage() {
  return <CancelGuidePage guide={googlePlayGuide} />;
}

export function CancelPayPalAutomaticPaymentPage() {
  return <CancelGuidePage guide={paypalGuide} />;
}

export function CancelChatGPTPlusPage() {
  return <CancelGuidePage guide={chatgptGuide} />;
}

const findPlaces: Array<{ heading: string; text: string; link?: [string, string] }> = [
  {
    heading: "1. Your bank and card statements",
    text: "Go back at least 12 months so you also catch yearly renewals. Look for the same merchant at the same amount every month or year, and for small charges you don't recognise. Check every card, including old ones still linked to accounts.",
  },
  {
    heading: "2. Apple subscriptions",
    text: "On an iPhone or iPad open Settings > your name > Subscriptions. Everything billed through your Apple Account is listed there, active and expired. On a statement these charges usually appear as APPLE.COM/BILL.",
    link: ["How to cancel subscriptions on iPhone", "/cancel-subscriptions-iphone"],
  },
  {
    heading: "3. Google Play subscriptions",
    text: "Open the Play Store, tap your profile picture > Payments & subscriptions > Subscriptions. If you use more than one Google account, switch accounts and check each one.",
    link: ["How to cancel a Google Play subscription", "/cancel-google-play-subscription"],
  },
  {
    heading: "4. Amazon memberships and subscriptions",
    text: "In your Amazon account open Memberships & Subscriptions. Besides Prime, it lists Prime Video channels, Kindle Unlimited, Audible and Subscribe & Save deliveries.",
    link: ["How to cancel Amazon Prime", "/cancel-amazon-prime"],
  },
  {
    heading: "5. PayPal automatic payments",
    text: "Sign in to PayPal and open Settings > Payments > Automatic payments. Every merchant allowed to charge you automatically is listed, including ones you stopped using years ago.",
    link: ["How to cancel a PayPal automatic payment", "/cancel-paypal-automatic-payment"],
  },
  {
    heading: "6. Your email inbox",
    text: "Search for words like receipt, subscription, renewal, your plan, free trial and invoice. Receipts tell you the service, the price and often the renewal date, even for services you forgot you signed up for.",
  },
];

const findFaqs = [
  {
    question: "What is the fastest way to find forgotten subscriptions?",
    answer: "Start with your card and bank statements for the last 12 months, then check Apple, Google Play, Amazon and PayPal. Between them they cover almost every recurring charge.",
  },
  {
    question: "Why don't I see a subscription in my App Store list?",
    answer: "Apple and Google only list subscriptions they bill. If you paid the service directly with a card or PayPal, it only shows up on your statement, in PayPal and in the service's own account settings.",
  },
  {
    question: "Can Subveris find my subscriptions automatically?",
    answer: "Partly. You can add any subscription by hand on the free plan. On Premium, Subveris can scan Gmail receipts you authorise and suggest subscriptions to add; you confirm each one, so check your statements as well.",
  },
];

export function FindAllSubscriptionsPage() {
  usePageMeta({
    title: "How to Find All Your Subscriptions (6 Places to Check)",
    description: "Find every subscription you pay for: check card statements, Apple, Google Play, Amazon, PayPal and your inbox, then cancel the ones you don't use.",
    canonical: `${SITE}/find-all-my-subscriptions`,
    image,
    type: "guide",
    modifiedTime: `${CHECKED}T00:00:00Z`,
  });
  const howTo = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: "How to find all your subscriptions",
    step: findPlaces.map((place, index) => ({ "@type": "HowToStep", position: index + 1, name: place.heading.replace(/^\d+\.\s*/, ""), text: place.text })),
  };
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE },
      { "@type": "ListItem", position: 2, name: "Cancel subscriptions", item: `${SITE}/cancel-subscriptions` },
      { "@type": "ListItem", position: 3, name: "Find all my subscriptions", item: `${SITE}/find-all-my-subscriptions` },
    ],
  };

  return (
    <main className={pageBg}>
      <JsonLd data={howTo} />
      <JsonLd data={faqSchema(findFaqs)} />
      <JsonLd data={breadcrumb} />
      <div className="mx-auto flex max-w-4xl flex-col gap-8 px-4 py-10 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
          <Link href="/" className="underline-offset-4 hover:underline">Home</Link>
          <span aria-hidden="true"> / </span>
          <Link href="/cancel-subscriptions" className="underline-offset-4 hover:underline">Cancel subscriptions</Link>
        </nav>
        <header className="rounded-[28px] border border-emerald-500/20 bg-white/80 p-8 shadow-[0_25px_80px_-30px_rgba(15,23,42,0.35)]">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">How to find all your subscriptions</h1>
          <p className="mt-4 text-lg leading-8 text-slate-600">
            No single place lists everything you pay for. Subscriptions are spread over your cards, Apple, Google Play, Amazon and PayPal. Check these six places once, write down each service with its price and renewal date, and you will usually find at least one you forgot about.
          </p>
          <p className="mt-4 text-sm text-slate-600">
            <strong>Last updated:</strong> <time dateTime={CHECKED}>{formatGuideDate(CHECKED)}</time>
          </p>
        </header>

        {findPlaces.map((place) => (
          <section key={place.heading} className={card}>
            <h2 className="text-2xl font-semibold tracking-tight">{place.heading}</h2>
            <p className="mt-3 text-base leading-8 text-slate-600">{place.text}</p>
            {place.link && <p className="mt-3 text-sm"><Link href={place.link[1]} className={linkClass}>{place.link[0]}</Link></p>}
          </section>
        ))}

        <section className={card}>
          <h2 className="text-2xl font-semibold tracking-tight">Then decide what to keep</h2>
          <p className="mt-3 text-base leading-8 text-slate-600">
            For each subscription, ask when you last used it and what it costs per year, not per month. Cancel the ones you no longer use with our <Link href="/cancel-subscriptions" className={linkClass}>step-by-step cancellation guides</Link>. To keep the list up to date, add your subscriptions to Subveris: it shows your total spend, every renewal date on a calendar and which services you barely use.
          </p>
        </section>

        <Faqs faqs={findFaqs} />
      </div>
    </main>
  );
}
