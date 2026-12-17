import { useState } from "react";
import { Link } from "wouter";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { AuthModal } from "@/components/auth-modal";
import { CancelRelatedGuides } from "@/components/cancel-page-helpers";
import { usePageMeta } from "@/lib/usePageMeta";

export interface CancelGuideMethod {
  /** Section heading, e.g. "Cancel on iPhone (Apple billing)". */
  heading: string;
  intro?: string;
  steps: string[];
  note?: string;
}

export interface CancelGuideSection {
  heading: string;
  paragraphs?: string[];
  points?: string[];
}

/** A data table, e.g. current prices; shown before the methods. */
export interface CancelGuideTable {
  heading: string;
  intro?: string;
  columns: string[];
  rows: string[][];
  note?: string;
}

export interface CancelGuideFaq {
  question: string;
  answer: string;
}

export interface CancelGuideSource {
  label: string;
  url: string;
}

export interface CancelGuide {
  /** Path on subveris.com, e.g. "/cancel-tinder-gold". */
  path: string;
  /** Name used in breadcrumbs and structured data. */
  productName: string;
  badge: string;
  /** Under 60 characters so Google shows it whole. */
  title: string;
  /** Under 160 characters. */
  description: string;
  h1: string;
  /** One-paragraph answer shown first: what to do, in plain words. */
  quickAnswer: string;
  /** ISO date the steps were last checked against the official sources. */
  lastChecked: string;
  warning?: { heading: string; text: string };
  /** First section tells readers how to find out who bills them. */
  findBiller?: CancelGuideSection;
  tables?: CancelGuideTable[];
  methods: CancelGuideMethod[];
  afterCancel: CancelGuideSection;
  extraSections?: CancelGuideSection[];
  faqs: CancelGuideFaq[];
  sources: CancelGuideSource[];
  /** Replaces the default "not affiliated" note above the source links. */
  sourcesNote?: string;
  cta: string;
  /** Show the related-guides block (off for the billing-provider guides that link elsewhere). */
  showRelated?: boolean;
  /** ISO date the page was first published; defaults to the original guides' launch date. */
  published?: string;
  /** Add HowTo structured data (default true). Off for pages that answer a question rather than give steps. */
  howTo?: boolean;
  /** Page language; the layout's own labels follow it. Default English. */
  locale?: "en" | "nl";
  /** Language versions of this page, including itself, for hreflang links and the language switch. */
  alternates?: Array<{ hreflang: string; href: string; label: string }>;
  /** Replaces the default line next to "Last checked". */
  checkedNote?: string;
  /** Links shown instead of the related cancellation guides (used by the question guides). */
  relatedLinks?: Array<{ label: string; href: string }>;
}

const SITE = "https://subveris.com";
const PUBLISHED = "2025-06-01";

const card = "rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur";

const LABELS = {
  en: {
    home: "Home",
    hub: "Cancel subscriptions",
    shortAnswer: "Short answer",
    lastChecked: "Last checked:",
    checkedNote: "Checked against the official help pages listed under Sources. Menu names can differ slightly by country and app version.",
    track: "Track my renewals free",
    allGuides: "All cancellation guides",
    onThisPage: "On this page",
    faq: "Frequently asked questions",
    sources: "Sources",
    moreQuestions: "More subscription questions",
    ctaHeading: "Never miss the next renewal date",
    createAccount: "Create your free account",
    months: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  },
  nl: {
    home: "Home",
    hub: "Abonnementen opzeggen",
    shortAnswer: "Kort antwoord",
    lastChecked: "Laatst gecontroleerd:",
    checkedNote: "Gecontroleerd aan de hand van de bronnen onderaan deze pagina.",
    track: "Volg gratis je verlengingen",
    allGuides: "Alle gidsen",
    onThisPage: "Op deze pagina",
    faq: "Veelgestelde vragen",
    sources: "Bronnen",
    moreQuestions: "Meer vragen over abonnementen",
    ctaHeading: "Mis nooit meer een verlengingsdatum",
    createAccount: "Maak gratis je account",
    months: ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"],
  },
} as const;

export function formatGuideDate(iso: string, locale: "en" | "nl" = "en") {
  const [year, month, day] = iso.split("-").map(Number);
  return `${day} ${LABELS[locale].months[month - 1]} ${year}`;
}

function sectionId(heading: string) {
  return heading.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function GuideSection({ section }: { section: CancelGuideSection }) {
  return (
    <section className={card} id={sectionId(section.heading)}>
      <h2 className="text-2xl font-semibold tracking-tight">{section.heading}</h2>
      {section.paragraphs?.map((text) => (
        <p key={text} className="mt-3 text-base leading-8 text-slate-600">{text}</p>
      ))}
      {section.points && (
        <ul className="mt-4 space-y-3">
          {section.points.map((point) => (
            <li key={point} className="flex gap-3 leading-7 text-slate-600">
              <CheckCircle2 className="mt-1 h-4 w-4 flex-shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{point}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function CancelGuideJsonLd({ guide }: { guide: CancelGuide }) {
  const url = `${SITE}${guide.path}`;
  const modified = `${guide.lastChecked}T00:00:00Z`;
  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.h1,
    inLanguage: guide.locale === "nl" ? "nl-BE" : "en",
    description: guide.description,
    url,
    mainEntityOfPage: url,
    datePublished: `${guide.published ?? PUBLISHED}T00:00:00Z`,
    dateModified: modified,
    image: `${SITE}/assets/subveris-social-guides-1200x630.png`,
    author: { "@type": "Organization", name: "Subveris", url: SITE },
    publisher: { "@type": "Organization", name: "Subveris", url: SITE, logo: { "@type": "ImageObject", url: `${SITE}/assets/logo.png?v=3` } },
    citation: guide.sources.map((source) => source.url),
  };
  const firstMethod = guide.methods[0];
  const howTo = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: guide.h1,
    description: guide.quickAnswer,
    dateModified: modified,
    step: firstMethod.steps.map((text, index) => ({
      "@type": "HowToStep",
      position: index + 1,
      name: `Step ${index + 1}`,
      text,
      url: `${url}#${sectionId(firstMethod.heading)}`,
    })),
  };
  const faq = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    dateModified: modified,
    mainEntity: guide.faqs.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE },
      { "@type": "ListItem", position: 2, name: LABELS[guide.locale ?? "en"].hub, item: `${SITE}/cancel-subscriptions` },
      { "@type": "ListItem", position: 3, name: guide.productName, item: url },
    ],
  };
  return (
    <>
      {[article, ...(guide.howTo === false ? [] : [howTo]), faq, breadcrumb].map((schema) => (
        <script key={schema["@type"]} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />
      ))}
    </>
  );
}

export function CancelGuidePage({ guide }: { guide: CancelGuide }) {
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const canonical = `${SITE}${guide.path}`;
  const t = LABELS[guide.locale ?? "en"];
  const otherLanguages = guide.alternates?.filter((item) => item.href !== canonical && item.hreflang !== "x-default") ?? [];

  usePageMeta({
    title: guide.title,
    description: guide.description,
    canonical,
    image: `${SITE}/assets/subveris-social-guides-1200x630.png`,
    author: "Subveris",
    type: "guide",
    publishedTime: `${guide.published ?? PUBLISHED}T00:00:00Z`,
    modifiedTime: `${guide.lastChecked}T00:00:00Z`,
    lang: guide.locale === "nl" ? "nl-BE" : undefined,
    alternates: guide.alternates?.map(({ hreflang, href }) => ({ hreflang, href })),
  });

  return (
    <main lang={guide.locale === "nl" ? "nl-BE" : undefined} className="cancel-guide-page min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.14),_transparent_35%),linear-gradient(135deg,_#f8fffc_0%,_#f3f7f9_100%)] text-slate-900">
      <div className="mx-auto flex max-w-4xl flex-col gap-8 px-4 py-10 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
          <Link href="/" className="underline-offset-4 hover:underline">{t.home}</Link>
          <span aria-hidden="true"> / </span>
          <Link href="/cancel-subscriptions" className="underline-offset-4 hover:underline">{t.hub}</Link>
          <span aria-hidden="true"> / </span>
          <span>{guide.productName}</span>
          {otherLanguages.map((item) => (
            <Link key={item.href} href={item.href.replace(SITE, "")} hrefLang={item.hreflang} className="ml-3 font-medium text-emerald-800 underline decoration-emerald-800/30 underline-offset-4 hover:decoration-emerald-800">
              {item.label}
            </Link>
          ))}
        </nav>

        <header className="rounded-[28px] border border-emerald-500/20 bg-white/80 p-8 shadow-[0_25px_80px_-30px_rgba(15,23,42,0.35)] backdrop-blur-xl">
          <div className="inline-flex items-center rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-sm font-medium text-emerald-700">{guide.badge}</div>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">{guide.h1}</h1>
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-5">
            <p className="text-sm font-semibold uppercase tracking-wide text-emerald-800">{t.shortAnswer}</p>
            <p className="mt-2 text-lg leading-8 text-slate-800">{guide.quickAnswer}</p>
          </div>
          <p className="mt-5 text-sm text-slate-600">
            <strong>{t.lastChecked}</strong> <time dateTime={guide.lastChecked}>{formatGuideDate(guide.lastChecked, guide.locale)}</time>
            {" · "}{guide.checkedNote ?? t.checkedNote}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center justify-center rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-500"
            >
              {t.track}
            </button>
            <Link
              href="/cancel-subscriptions"
              className="inline-flex items-center justify-center rounded-full border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-slate-100"
            >
              {t.allGuides}
            </Link>
          </div>
        </header>

        {guide.methods.length + (guide.tables?.length ?? 0) > 1 && (
          <nav aria-label={t.onThisPage} className={card}>
            <h2 className="text-lg font-semibold">{t.onThisPage}</h2>
            <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              {[...(guide.findBiller ? [guide.findBiller.heading] : []), ...(guide.tables ?? []).map((table) => table.heading), ...guide.methods.map((method) => method.heading), guide.afterCancel.heading].map((heading) => (
                <li key={heading}>
                  <a href={`#${sectionId(heading)}`} className="font-medium text-emerald-800 underline decoration-emerald-800/30 underline-offset-4 hover:decoration-emerald-800">{heading}</a>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {guide.warning && (
          <section className="rounded-[24px] border border-red-500/30 bg-amber-50/80 p-7">
            <div className="flex gap-4">
              <AlertCircle className="h-6 w-6 flex-shrink-0 text-amber-700" aria-hidden="true" />
              <div>
                <h2 className="text-xl font-semibold text-amber-950">{guide.warning.heading}</h2>
                <p className="mt-2 text-base leading-8 text-amber-900">{guide.warning.text}</p>
              </div>
            </div>
          </section>
        )}

        {guide.findBiller && <GuideSection section={guide.findBiller} />}

        {guide.tables?.map((table) => (
          <section key={table.heading} id={sectionId(table.heading)} className={card}>
            <h2 className="text-2xl font-semibold tracking-tight">{table.heading}</h2>
            {table.intro && <p className="mt-3 text-base leading-8 text-slate-600">{table.intro}</p>}
            <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left text-sm [overflow-wrap:normal] [word-break:normal]">
                <caption className="sr-only">{table.heading}</caption>
                <thead className="bg-slate-50 text-slate-700">
                  <tr>
                    {table.columns.map((column) => (
                      <th key={column} scope="col" className="whitespace-nowrap border-b border-slate-200 px-4 py-3 font-semibold">{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => (
                    <tr key={row.join("|")} className="border-b border-slate-100 last:border-b-0">
                      {row.map((cell, index) => index === 0
                        ? <th key={index} scope="row" className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">{cell}</th>
                        : <td key={index} className={`px-4 py-3 text-slate-700 ${index === table.columns.length - 1 ? "min-w-[11rem]" : ""}`}>{cell}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {table.note && <p className="mt-4 rounded-xl bg-slate-100 px-4 py-3 text-sm leading-7 text-slate-700">{table.note}</p>}
          </section>
        ))}

        {guide.methods.map((method) => (
          <section key={method.heading} id={sectionId(method.heading)} className={card}>
            <h2 className="text-2xl font-semibold tracking-tight">{method.heading}</h2>
            {method.intro && <p className="mt-3 text-base leading-8 text-slate-600">{method.intro}</p>}
            <ol className="mt-5 space-y-3 pl-5 text-slate-700">
              {method.steps.map((step) => (
                <li key={step} className="list-decimal pl-1 leading-7">{step}</li>
              ))}
            </ol>
            {method.note && <p className="mt-4 rounded-xl bg-slate-100 px-4 py-3 text-sm leading-7 text-slate-700">{method.note}</p>}
          </section>
        ))}

        <GuideSection section={guide.afterCancel} />
        {guide.extraSections?.map((section) => <GuideSection key={section.heading} section={section} />)}

        <section id="faq" className={card}>
          <h2 className="text-2xl font-semibold tracking-tight">{t.faq}</h2>
          <div className="mt-5 space-y-6">
            {guide.faqs.map((faq) => (
              <div key={faq.question}>
                <h3 className="text-xl font-semibold tracking-tight text-slate-900">{faq.question}</h3>
                <p className="mt-3 text-base leading-8 text-slate-600">{faq.answer}</p>
              </div>
            ))}
          </div>
        </section>

        <section className={card}>
          <h2 className="text-2xl font-semibold tracking-tight">{t.sources}</h2>
          <p className="mt-3 text-sm leading-7 text-slate-600">
            {guide.sourcesNote ?? <>These steps were checked on <time dateTime={guide.lastChecked}>{formatGuideDate(guide.lastChecked)}</time> against the service's own help pages. Subveris is not affiliated with {guide.productName}. If a step no longer matches what you see, the official page below is the final word.</>}
          </p>
          <ul className="mt-4 space-y-2 text-sm">
            {guide.sources.map((source) => (
              <li key={source.url}>
                <a className="font-medium text-emerald-800 underline decoration-emerald-800/30 underline-offset-4 hover:decoration-emerald-800" href={source.url} target="_blank" rel="noopener noreferrer">{source.label}</a>
              </li>
            ))}
          </ul>
        </section>

        {guide.relatedLinks?.length ? (
          <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
            <h2 className="text-2xl font-semibold tracking-tight">{t.moreQuestions}</h2>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {guide.relatedLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {link.label}
                </Link>
              ))}
            </div>
          </section>
        ) : guide.showRelated !== false && <CancelRelatedGuides current={guide.path} />}
        <CancelGuideJsonLd guide={guide} />

        <section className="rounded-[32px] border border-emerald-500/20 bg-gradient-to-br from-emerald-700 via-emerald-600 to-teal-700 p-8 text-white shadow-[0_25px_90px_-35px_rgba(5,150,105,0.6)]">
          <h2 className="text-3xl font-semibold tracking-tight">{t.ctaHeading}</h2>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-emerald-50">{guide.cta}</p>
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="mt-7 inline-flex items-center justify-center rounded-full bg-emerald-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-emerald-500"
          >
            {t.createAccount}
          </button>
        </section>
      </div>

      <AuthModal open={authModalOpen} onOpenChange={setAuthModalOpen} defaultTab="signup" />
    </main>
  );
}
