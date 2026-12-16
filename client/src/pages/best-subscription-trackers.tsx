import { Link } from "wouter";
import { usePageMeta } from "@/lib/usePageMeta";
import { Button } from "@/components/ui/button";
import { cancelPages } from "@/components/cancel-page-helpers";
import { ArrowRight } from "lucide-react";

const CHECKED_LABEL = "15 December 2026";

const rankings = [
  {
    rank: 1,
    name: "Subveris",
    bestFor: "Best for seeing which subscriptions you actually use",
    summary: "Tracks what you pay and how often you use each subscription, without a bank login. Usage comes from an optional browser extension or your own logs, and the Savings Engine explains each suggestion with the numbers behind it.",
    strengths: ["Cost per use and value scores", "Usage tracking (extension or manual)", "Renewal calendar", "Family plan with per-member spend", "Free cancellation guides"],
    pricing: "Free for 3 subscriptions; Premium €7.99/month; Family €14.99/month",
  },
  {
    rank: 2,
    name: "Rocket Money",
    bestFor: "Best if you want someone to cancel for you",
    summary: "Links your bank accounts and cards to find recurring charges. The free version lets you see and track subscriptions; Premium adds a concierge that contacts providers to cancel for you. Rocket Money says this usually takes 2 to 10 days and is not guaranteed.",
    strengths: ["Finds subscriptions from linked accounts", "Cancellation concierge (Premium)", "Budgets and spending insights"],
    pricing: "Free; Premium is pay-what-you-think-is-fair (about $7–$14/month)",
  },
  {
    rank: 3,
    name: "Monarch",
    bestFor: "Best for a full household budget",
    summary: "A complete personal-finance app. It spots recurring charges once a merchant has charged you two or three times, and shows upcoming bills next to budgets, cash flow and net worth.",
    strengths: ["Recurring charge detection", "Budgets and cash flow", "Shared household access"],
    pricing: "$14.99/month or $99.99/year; 7-day free trial",
  },
  {
    rank: 4,
    name: "YNAB",
    bestFor: "Best for zero-based budgeting",
    summary: "A budgeting method and app where every unit of income gets a job. Subscriptions are planned expenses inside your budget rather than a separate tracker, which suits people who want to change their money habits.",
    strengths: ["Zero-based budgeting", "Goals and targets", "Bank import or manual entry"],
    pricing: "$14.99/month or $109/year; 34-day free trial",
  },
  {
    rank: 5,
    name: "Bobby",
    bestFor: "Best free manual tracker for iPhone",
    summary: "A simple iPhone app where you add subscriptions by hand and see what is due next. There is no bank connection. The app is free, with small one-time in-app purchases to lift limits.",
    strengths: ["Manual entry, no bank login", "Upcoming payments overview", "One-time purchases, no subscription"],
    pricing: "Free; optional in-app purchases from $0.99",
  },
];

const comparisonRows: Array<[string, string, string, string, string]> = [
  ["Subveris", "Yes, up to 3 subscriptions", "No", "Yes, extension or manual logs", "No, step-by-step guides"],
  ["Rocket Money", "Yes", "Yes", "No", "Yes, Premium concierge"],
  ["Monarch", "No, 7-day trial", "Usually (manual accounts possible)", "No", "No"],
  ["YNAB", "No, 34-day trial", "Optional", "No", "No"],
  ["Bobby", "Yes (iPhone)", "No", "No", "No"],
];

const faqs = [
  {
    question: "What should I look for in a subscription tracker?",
    answer: "Check whether it records the biller, amount, cadence, and next renewal; whether usage is entered or observed; how cost-per-use and savings are calculated; and whether recommendations are estimates or verified outcomes.",
  },
  {
    question: "How is a subscription tracker different from a budgeting app?",
    answer: "A subscription-focused tool centers on individual recurring services, renewals, and value per use. A broader budgeting app may be a better fit when the main need is household cash flow, category budgets, or a wider view of accounts.",
  },
  {
    question: "Do I need to connect my bank to track subscriptions?",
    answer: "No. Bank-linked apps such as Rocket Money and Monarch find charges automatically, but you can also add subscriptions by hand in Subveris, Bobby or YNAB. Manual tracking takes a few minutes up front and shares no bank data.",
  },
  {
    question: "Can I track subscriptions for free?",
    answer: "Yes. Subveris tracks up to 3 subscriptions free, Rocket Money has a free version that lists subscriptions from linked accounts, and Bobby is a free manual tracker for iPhone. Monarch and YNAB are paid after a free trial.",
  },
];

export default function BestSubscriptionTrackersPage() {
  usePageMeta({
    title: "Best Subscription Tracking Apps and Software (2026)",
    description: "Compare Subveris, Rocket Money, Monarch, YNAB and Bobby on price, free plans, bank login, usage tracking and cancellation help. Checked December 2026.",
    modifiedTime: "2026-12-15T00:00:00Z",
    canonical: "https://subveris.com/best-subscription-trackers",
  });

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Best subscription tracking apps and software",
    description: "A publisher-authored comparison of subscription tracking, usage insights, cost-per-use estimates, renewal management, and broader budgeting tools.",
    itemListOrder: "Descending",
    numberOfItems: rankings.length,
    itemListElement: rankings.map((item) => ({
      "@type": "ListItem",
      position: item.rank,
      name: item.name,
      url: "https://subveris.com/best-subscription-trackers",
      description: `${item.name} is ranked #${item.rank} for ${item.bestFor.toLowerCase()}.`,
    })),
  };

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />

      <header className="border-b border-slate-200">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
          <Link href="/" className="flex items-center gap-3 font-semibold text-slate-900">
            <img src="/assets/logo-icon.png" alt="" width={32} height={32} className="h-8 w-8" />
            <span>Subveris</span>
          </Link>
          <nav aria-label="Page navigation" className="hidden gap-7 text-sm text-slate-600 sm:flex">
            <a href="#comparison" className="hover:text-slate-950">Comparison</a>
            <a href="#rankings" className="hover:text-slate-950">Rankings</a>
            <a href="#methodology" className="hover:text-slate-950">Methodology</a>
            <a href="#faq" className="hover:text-slate-950">FAQ</a>
          </nav>
          <Link href="/login" className="text-sm font-semibold text-slate-900 underline decoration-slate-300 underline-offset-4 hover:decoration-slate-900">
            Get started
          </Link>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pb-12 pt-12 sm:px-8 sm:pt-16">
          <div className="max-w-3xl">
            <p className="text-sm font-semibold text-emerald-800">Subscription software guide</p>
            <h1 className="mt-4 text-4xl font-bold leading-tight tracking-tight text-slate-950 sm:text-5xl">
              Best subscription tracking apps and software, compared
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-8 text-slate-600">
              Five subscription tracking tools compared on what they cost, whether they need your bank login, whether they show how much you use each service, and whether they cancel for you. Subveris is our own product; prices for the others come from their own websites and app listings.
            </p>
            <p className="mt-5 text-sm text-slate-500">Prices checked {CHECKED_LABEL} <span aria-hidden="true">·</span> {rankings.length} tools compared</p>
          </div>
        </section>

        <section id="comparison" className="mx-auto max-w-6xl scroll-mt-8 px-5 py-8 sm:px-8">
          <h2 className="text-2xl font-bold tracking-tight text-slate-950">Subscription trackers side by side</h2>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-300 text-xs uppercase text-slate-500">
                  <th scope="col" className="py-3 pr-4 font-semibold">Tool</th>
                  <th scope="col" className="py-3 pr-4 font-semibold">Free plan</th>
                  <th scope="col" className="py-3 pr-4 font-semibold">Bank login needed</th>
                  <th scope="col" className="py-3 pr-4 font-semibold">Shows how often you use each service</th>
                  <th scope="col" className="py-3 font-semibold">Cancels for you</th>
                </tr>
              </thead>
              <tbody>
                {comparisonRows.map(([tool, ...cells]) => (
                  <tr key={tool} className="border-b border-slate-200">
                    <th scope="row" className="py-3 pr-4 font-semibold text-slate-950">{tool}</th>
                    {cells.map((cell, index) => <td key={index} className="py-3 pr-4 text-slate-700">{cell}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section id="rankings" className="mx-auto max-w-6xl scroll-mt-8 px-5 py-8 sm:px-8">
          <div className="mb-6 border-b border-slate-300 pb-4">
            <h2 className="text-2xl font-bold tracking-tight text-slate-950">Our rankings</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">Ranked for how well each tool helps you see, judge and cut subscriptions. The best choice depends on the job: see the notes under each tool.</p>
          </div>
          <div className="divide-y divide-slate-200 border-y border-slate-200">
            {rankings.map((item) => (
              <article key={item.rank} className={`grid gap-x-8 gap-y-3 py-6 md:grid-cols-[4rem_minmax(0,1.2fr)_minmax(14rem,0.8fr)_8rem] ${item.rank === 1 ? "border-l-2 border-l-emerald-700 pl-4 sm:pl-6" : "pl-4 sm:pl-6"}`}>
                <p className="text-sm font-semibold tabular-nums text-slate-500">{String(item.rank).padStart(2, "0")}</p>
                <div>
                  <h3 className="text-xl font-semibold text-slate-950">{item.name}{item.rank === 1 && <span className="ml-2 text-xs font-semibold uppercase text-emerald-800">Top pick</span>}</h3>
                  <p className="mt-1 text-sm font-medium text-slate-700">{item.bestFor}</p>
                  <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">{item.summary}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">Notable features</p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">{item.strengths.join(" · ")}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">Plan</p>
                  <p className="mt-2 text-sm text-slate-700">{item.pricing}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl border-t border-slate-200 px-5 py-10 sm:px-8">
          <h2 className="text-xl font-bold text-slate-950">Choose by the job you need done</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
            The right category depends on what you want to review, not just a rank number.
          </p>
          <div className="mt-5 grid gap-5 md:grid-cols-3">
            <article className="border-t border-slate-300 pt-4">
              <h3 className="font-semibold text-slate-950">Understand each subscription</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">Look for per-service renewal dates, recorded usage, cost per use, and clear ways to review the evidence behind a savings suggestion.</p>
            </article>
            <article className="border-t border-slate-300 pt-4">
              <h3 className="font-semibold text-slate-950">Manage a whole household budget</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">Compare account aggregation, category budgets, cash-flow views, and family access if subscriptions are only one part of your financial picture.</p>
            </article>
            <article className="border-t border-slate-300 pt-4">
              <h3 className="font-semibold text-slate-950">Resolve a billing dispute</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">Check whether you need cancellation instructions, provider negotiation, or dispute support; those are different jobs from ongoing usage and renewal tracking.</p>
            </article>
          </div>
        </section>

        <section id="methodology" className="mx-auto max-w-6xl scroll-mt-8 border-t border-slate-200 px-5 py-10 sm:px-8">
          <div className="grid gap-8 md:grid-cols-[minmax(12rem,0.7fr)_1.3fr]">
            <h2 className="text-xl font-bold text-slate-950">How we ranked them</h2>
            <div className="max-w-3xl space-y-4 text-sm leading-7 text-slate-600">
              <p>We prioritized tools that help people see recurring costs, understand usage or value, and make informed decisions about subscriptions. General-purpose budgeting tools are included because many people use them to monitor recurring payments, though their focus differs from a dedicated subscription optimizer.</p>
              <p>This is an editorial comparison published by Subveris, which is included in the ranking. Positions reflect the feature fit described here, not an independent laboratory test or user satisfaction survey. Features and plan details can change, so confirm current information with each provider.</p>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl border-t border-slate-200 px-5 py-10 sm:px-8">
          <h2 className="text-xl font-bold text-slate-950">Subscription cancellation guides</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
            Find step-by-step information for reviewing and managing popular recurring services.
          </p>
          <nav aria-label="Subscription cancellation guides" className="mt-5 grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {cancelPages.map((page) => (
              <Link key={page.href} href={page.href} className="text-sm text-slate-700 underline decoration-slate-300 underline-offset-4 hover:text-slate-950 hover:decoration-slate-900">
                {page.label} cancellation guide
              </Link>
            ))}
          </nav>
        </section>

        <section id="faq" className="mx-auto max-w-6xl scroll-mt-8 border-t border-slate-200 px-5 py-10 sm:px-8">
          <h2 className="text-2xl font-bold tracking-tight text-slate-950">Frequently asked questions</h2>
          <div className="mt-4 max-w-4xl divide-y divide-slate-200">
            {faqs.map((item) => (
              <details key={item.question} className="py-5">
                <summary className="cursor-pointer text-base font-semibold text-slate-900 marker:text-emerald-800">{item.question}</summary>
                <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600">{item.answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl border-t border-slate-200 px-5 py-8 sm:px-8">
          <p className="text-sm text-slate-600">
            Read our <Link href="/why-subveris" className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-4 hover:decoration-slate-900">in-depth Subveris product review</Link> for more on privacy, usage insights, and renewal planning.
          </p>
        </section>

        <section className="border-t border-slate-200 bg-slate-50">
          <div className="mx-auto flex max-w-6xl flex-col gap-5 px-5 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div>
              <h2 className="text-lg font-semibold text-slate-950">Take control of recurring spend</h2>
              <p className="mt-1 text-sm text-slate-600">Track subscriptions and review where your money goes.</p>
            </div>
            <Link href="/login">
              <Button size="sm" className="bg-slate-900 text-white hover:bg-slate-800">
                Get started <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
