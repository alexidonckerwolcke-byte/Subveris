import { useEffect, useRef, useState } from "react";
import { motion, useInView, useReducedMotion } from "framer-motion";
import { Link } from "wouter";
import { ArrowRight, Check, ChevronDown, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthModal } from "@/components/auth-modal";
import { CookieSettingsLink } from "@/components/cookie-consent";
import { BillingCycleToggle, type BillingCycle } from "@/components/billing-cycle-toggle";
import { usePageMeta } from "@/lib/usePageMeta";
import { PRODUCT_POSITIONING } from "@/lib/product-positioning";
import { FEATURES, type FeatureId } from "@/lib/features";

// Scroll reveal for the homepage sections.
// Defined at module level on purpose: inside HomePage, every state change (the login modal,
// the billing toggle) would create a new component type and React would remount the sections.
//
// The homepage is also prerendered to static HTML. Content stays fully visible until the
// page has hydrated ("armed"), so crawlers, no-JS visitors and slow connections never see
// hidden sections. After that, each section fades in once as it scrolls into view.
function Reveal({ children, className, ...props }: React.ComponentProps<typeof motion.section>) {
  const ref = useRef<HTMLElement | null>(null);
  const isInView = useInView(ref, { once: true, amount: 0.08 });
  const reduceMotion = useReducedMotion();
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    setArmed(true);
  }, []);

  const shown = reduceMotion || !armed || isInView;

  return (
    <motion.section
      ref={ref}
      initial={false}
      animate={shown ? { opacity: 1, y: 0 } : { opacity: 0, y: 16 }}
      transition={shown && armed ? { duration: 0.4, ease: [0.25, 0.1, 0.25, 1] } : { duration: 0 }}
      className={className}
      {...props}
    >
      {children}
    </motion.section>
  );
}

const euro = (value: number) =>
  new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }).format(value);

// Screenshots of the real app (client/public/images/app), taken from an example account so
// no personal data is shown. Width and height are the image's pixel size (2x) for layout.
const SHOWCASE: Array<{ id: FeatureId; image: string; width: number; height: number; alt: string; points: string[] }> = [
  {
    id: "usage",
    image: "/images/app/usage.webp",
    width: 1984,
    height: 940,
    alt: "Usage page: 6 of 9 subscriptions used in the last 30 days, Disney+ marked as not used in 30 days.",
    points: ["Active days and time per subscription", "Cost per active day", "Spots usage that is dropping"],
  },
  {
    id: "savings",
    image: "/images/app/savings-engine.webp",
    width: 1984,
    height: 1320,
    alt: "Savings Engine: €31.77 a month you could save, AI advice card, and a suggestion to drop Claude Pro because ChatGPT Plus does the same job.",
    points: ["Each saving with its reason and amount", "Mark what you did and track what you saved", "Written advice from Gemini on Premium"],
  },
  {
    id: "scores",
    image: "/images/app/scores.webp",
    width: 1984,
    height: 1032,
    alt: "Value Scores: average score 62, Disney+ scored 14 (poor value), The New York Times 50, ChatGPT Plus 93.",
    points: ["A score from 0 to 100 per subscription", "The main reason behind each score", "Compared with typical use for that category"],
  },
  {
    id: "assistant",
    image: "/images/app/assistant.webp",
    width: 1728,
    height: 1088,
    alt: "Assistant answering “Which subscriptions do I use the least?” with a table of active days, last use and monthly cost.",
    points: ["Answers from your own data, with a table", "Says which data is missing", "Suggests the next question"],
  },
  {
    id: "family",
    image: "/images/app/family-insights.webp",
    width: 1984,
    height: 1112,
    alt: "Family Insights: the household pays €80.95 a month; Spotify and Netflix are each paid twice by different members.",
    points: ["Spend per family member", "Subscriptions the family pays for twice", "Each member controls what they share"],
  },
];

const PLAN_LABEL = { free: "Free", premium: "Premium", family: "Family" } as const;

const STEPS = [
  {
    title: "Add what you pay for",
    body: "Type in a subscription, or on Premium let Subveris find them in your Gmail receipts. There is no bank login: you never share account details with us.",
  },
  {
    title: "See what you actually use",
    body: "On Premium, the browser extension counts the days and time you spend on each service. On Free, you log a use with one click.",
  },
  {
    title: "Change what isn't worth it",
    body: "Each suggestion names the reason and the amount: unused for six weeks, a cheaper plan, yearly billing. You decide, and the cancellation guides show you how.",
  },
];


const PLANS = [
  {
    tier: "free",
    name: "Free",
    monthly: 0,
    yearly: 0,
    summary: "A first look at where the money goes.",
    features: [
      "Up to 3 subscriptions",
      "Dashboard and renewal calendar",
      "Usage you log yourself",
      "Your top 3 savings",
      "Cancellation guides",
    ],
  },
  {
    tier: "premium",
    name: "Premium",
    monthly: 7.99,
    yearly: 79.99,
    summary: "Usage measured for you, and every saving.",
    features: [
      "Unlimited subscriptions",
      "Automatic usage tracking with the extension",
      "Every saving, plus AI advice from Gemini",
      "Value Scores, Price Watch and the Assistant",
      "Smart Alerts and a monthly email report",
      "Gmail receipt discovery and CSV/PDF export",
    ],
  },
  {
    tier: "family",
    name: "Family",
    monthly: 14.99,
    yearly: 149.99,
    summary: "Premium for the whole household.",
    features: [
      "Everything in Premium",
      "Household spend per member",
      "Duplicate subscriptions across the family",
      "Family plan vs separate accounts",
      "Shared subscriptions and split costs",
      "Privacy controls per member",
    ],
  },
] as const;

// Plan comparison shown under the plan cards. `true` = included, `false` =
// not included, text = included with that limit. Keep in step with the plan
// cards above and the pricing page.
type PlanCell = boolean | string;
const COMPARISON: Array<{ group: string; rows: Array<{ feature: string; free: PlanCell; premium: PlanCell; family: PlanCell }> }> = [
  {
    group: "Track",
    rows: [
      { feature: "Subscriptions", free: "Up to 3", premium: "Unlimited", family: "Unlimited" },
      { feature: "Dashboard and renewal calendar", free: true, premium: true, family: true },
      { feature: "Usage per subscription", free: "Logged by you", premium: "Automatic", family: "Automatic" },
      { feature: "Cost per use", free: true, premium: true, family: true },
      { feature: "Gmail receipt discovery", free: false, premium: true, family: true },
    ],
  },
  {
    group: "Save",
    rows: [
      { feature: "Savings Engine", free: "Top 3", premium: "All", family: "All" },
      { feature: "Savings goals", free: true, premium: true, family: true },
      { feature: "Cancellation guides", free: true, premium: true, family: true },
      { feature: "AI advice from Gemini", free: false, premium: true, family: true },
      { feature: "Value Scores", free: false, premium: true, family: true },
      { feature: "Price Watch", free: false, premium: true, family: true },
      { feature: "Assistant", free: false, premium: true, family: true },
      { feature: "Smart Alerts and monthly email report", free: false, premium: true, family: true },
      { feature: "Export to CSV and PDF", free: false, premium: true, family: true },
    ],
  },
  {
    group: "Household",
    rows: [
      { feature: "Household spend per member", free: false, premium: false, family: true },
      { feature: "Duplicate subscriptions across the family", free: false, premium: false, family: true },
      { feature: "Family plan vs separate accounts", free: false, premium: false, family: true },
      { feature: "Shared subscriptions and split costs", free: false, premium: false, family: true },
      { feature: "Privacy controls per member", free: false, premium: false, family: true },
    ],
  },
  {
    group: "Support",
    rows: [{ feature: "Support", free: "Email", premium: "Priority", family: "Priority" }],
  },
];

function PlanCellValue({ value }: { value: PlanCell }) {
  if (value === true) {
    return (
      <>
        <Check className="mx-auto h-4 w-4 text-[var(--home-save)]" aria-hidden="true" />
        <span className="sr-only">Included</span>
      </>
    );
  }
  if (value === false) {
    return (
      <>
        <Minus className="mx-auto h-4 w-4 text-[#b6bfcc]" aria-hidden="true" />
        <span className="sr-only">Not included</span>
      </>
    );
  }
  return <span className="text-[11px] leading-snug min-[360px]:text-xs sm:text-sm">{value}</span>;
}

const FAQS = [
  {
    q: "Do I need to connect my bank?",
    a: "No. You add subscriptions yourself or import them from Gmail receipts. Subveris never asks for bank or card details; payments for paid plans go through Stripe.",
  },
  {
    q: "What does the browser extension see?",
    a: "It records which supported subscription sites you open and how long you are active there. It doesn't collect passwords, card numbers, keystrokes or your full browsing history, and you can remove it at any time.",
  },
  {
    q: "Does Subveris cancel subscriptions for me?",
    a: "No. It shows which ones deserve a second look and why. Cancelling stays your decision; the guides link to the right page at each provider.",
  },
  {
    q: "Is the Free plan really free?",
    a: "Yes, with no time limit and no card. It covers up to 3 subscriptions with logged usage and your top 3 savings.",
  },
  {
    q: "Can I cancel a paid plan?",
    a: "Yes, any time from your account settings. You keep the paid features until the end of the period you paid for.",
  },
  {
    q: "How does the Family plan work?",
    a: "One subscription covers the household. The family sees combined spend and duplicate subscriptions, and each member chooses what they share.",
  },
];

export default function HomePage() {
  usePageMeta({
    title: "Subscription Tracker Without Bank Login | Subveris",
    description: PRODUCT_POSITIONING.description,
    canonical: "https://subveris.com/",
  });

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authDefaultTab, setAuthDefaultTab] = useState<"signin" | "signup">("signup");
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("monthly");

  useEffect(() => {
    document.documentElement.classList.remove("dark");
  }, []);

  const openAuth = (tab: "signin" | "signup") => {
    setAuthDefaultTab(tab);
    setAuthModalOpen(true);
  };

  return (
    <div className="home-page min-h-screen">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>

      <header className="home-header sticky top-0 z-50 border-b border-[var(--home-line)]">
        <div className="home-container flex h-16 items-center justify-between gap-4">
          <a href="/" className="flex items-center gap-2.5" aria-label="Subveris home">
            <picture>
              <source srcSet="/assets/logo-icon-64.webp" type="image/webp" />
              <img src="/assets/logo-icon.png" alt="" width={32} height={32} className="h-8 w-8 rounded-md" />
            </picture>
            <span className="text-lg font-semibold tracking-tight">Subveris</span>
          </a>

          <nav aria-label="Homepage sections" className="hidden items-center gap-7 text-sm md:flex">
            <a href="#how-it-works" className="home-link">How it works</a>
            <a href="#features" className="home-link">Features</a>
            <a href="#pricing" className="home-link">Pricing</a>
            <a href="#faq" className="home-link">FAQ</a>
          </nav>

          <div className="flex items-center gap-1 sm:gap-2">
            <Button variant="ghost" size="sm" onClick={() => openAuth("signin")}>
              Log in
            </Button>
            <Button size="sm" onClick={() => openAuth("signup")}>
              Start free
            </Button>
          </div>
        </div>
      </header>

      <main id="main-content">
        <section className="home-container pb-20 pt-12 md:pt-20 lg:pb-28">
          <div className="mx-auto max-w-4xl text-center">
            <p className="inline-flex items-center gap-2 rounded-full border border-[var(--home-line)] bg-white px-3.5 py-1.5 text-[13px] font-medium text-[var(--home-muted)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--home-save)]" aria-hidden="true" />
              Subscription tracker for individuals and families
            </p>
            <h1 className="home-h1 mx-auto mt-6 max-w-[17ch] sm:max-w-none">
              Know what you pay. Know what you use. Know what to change.
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-[var(--home-muted)]">
              Subveris puts each subscription next to how often you really use it, so the ones you've
              stopped using stand out. Every suggestion shows the reason and what you'd save.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
              <Button size="lg" className="h-12 px-6 text-base" onClick={() => openAuth("signup")}>
                Start free
                <ArrowRight className="ml-1 h-4 w-4" aria-hidden="true" />
              </Button>
              <a href="#pricing" className="home-link text-[15px] font-medium text-[var(--home-ink)]">
                See plans
              </a>
            </div>
            <p className="mt-5 text-sm text-[var(--home-muted)]">Free for up to 3 subscriptions. No card needed.</p>
          </div>

          <figure className="mx-auto mt-14 max-w-6xl lg:mt-16">
            <picture className="home-shot block">
              {/* Phones get a crop they can read: the totals and the top suggestion. */}
              <source
                media="(max-width: 639px)"
                srcSet="/images/app/dashboard-mobile.webp"
                width={1280}
                height={1620}
              />
              <img
                src="/images/app/dashboard.webp"
                width={2368}
                height={1282}
                alt="The Subveris dashboard: €178.31 a month across 9 subscriptions, 6 used in the last 30 days, €31.77 a month to save, the top suggestion (drop Claude Pro, saving €21.78 a month) and the next three renewals."
                {...{ fetchpriority: "high" }}
                decoding="async"
                className="block h-auto w-full"
              />
            </picture>
            <figcaption className="mt-3 text-center text-sm text-[var(--home-muted)]">
              The dashboard, shown with an example account.
            </figcaption>
          </figure>
        </section>

        <Reveal id="how-it-works" className="home-band">
          <div className="home-container py-20 lg:py-24">
            <h2 className="home-h2">How it works</h2>
            <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
              {STEPS.map((step, index) => (
                <li key={step.title} className="border-t border-[var(--home-ink)] pt-5">
                  <span className="text-sm font-medium tabular-nums text-[var(--home-muted)]">{index + 1}</span>
                  <h3 className="mt-2 text-xl font-semibold tracking-tight">{step.title}</h3>
                  <p className="mt-3 leading-relaxed text-[var(--home-muted)]">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </Reveal>

        <section id="features" className="home-container py-20 lg:py-28">
          <h2 className="home-h2 max-w-2xl">Each feature answers one question</h2>
          <p className="mt-4 max-w-2xl leading-relaxed text-[var(--home-muted)]">
            These are screenshots of the app itself, with an example account. Every number comes from
            the subscriptions, prices and usage in that account.
          </p>

          <div className="mt-16 space-y-20 lg:space-y-28">
            {SHOWCASE.map((item, index) => {
              const feature = FEATURES[item.id];
              const Icon = feature.icon;
              return (
                <Reveal
                  key={item.id}
                  aria-labelledby={`feature-${item.id}`}
                  className={`grid items-center gap-8 lg:gap-14 ${index % 2 === 1 ? "lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)]" : "lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)]"}`}
                >
                  <div className={index % 2 === 1 ? "lg:order-2" : undefined}>
                    <p className={`flex items-center gap-2 text-sm font-medium ${feature.tone.text}`}>
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {feature.name}
                      {feature.plan !== "free" && (
                        <span className="font-normal text-[var(--home-muted)]">· {PLAN_LABEL[feature.plan]}</span>
                      )}
                    </p>
                    <h3 id={`feature-${item.id}`} className="mt-3 text-2xl font-semibold tracking-tight md:text-[1.75rem] md:leading-tight">
                      {feature.question}
                    </h3>
                    <p className="mt-3 leading-relaxed text-[var(--home-muted)]">{feature.description}</p>
                    <ul className="mt-5 space-y-2 text-[15px]">
                      {item.points.map((point) => (
                        <li key={point} className="flex gap-2.5">
                          <Check className="mt-1 h-4 w-4 shrink-0 text-[var(--home-save)]" aria-hidden="true" />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className={`home-shot ${index % 2 === 1 ? "lg:order-1" : ""}`}>
                    <img
                      src={item.image}
                      width={item.width}
                      height={item.height}
                      alt={item.alt}
                      loading="lazy"
                      decoding="async"
                      className="block h-auto w-full"
                    />
                  </div>
                </Reveal>
              );
            })}
          </div>

          <div className="mt-20 grid gap-8 border-t border-[var(--home-line)] pt-10 md:grid-cols-2 lg:mt-28">
            {(["prices", "alerts"] as const).map((id) => {
              const feature = FEATURES[id];
              const Icon = feature.icon;
              return (
                <div key={id} className="flex gap-4">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${feature.tone.soft} ${feature.tone.text}`}>
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-lg font-semibold tracking-tight">{feature.question}</h3>
                    <p className="mt-0.5 text-sm text-[var(--home-muted)]">
                      {feature.name} · {PLAN_LABEL[feature.plan]}
                    </p>
                    <p className="mt-2 leading-relaxed text-[var(--home-muted)]">{feature.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <Reveal id="pricing" className="home-band">
          <div className="home-container py-20 lg:py-24">
            <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
              <div>
                <h2 className="home-h2">Pricing</h2>
                <p className="mt-3 text-[var(--home-muted)]">Prices in euro. Paying yearly saves about two months.</p>
              </div>
              <BillingCycleToggle value={billingCycle} onChange={setBillingCycle} />
            </div>

            <div className="mt-10 grid gap-5 lg:grid-cols-3">
              {PLANS.map((plan) => {
                const highlighted = plan.tier === "premium";
                const price = billingCycle === "yearly" ? plan.yearly : plan.monthly;
                return (
                  <div
                    key={plan.tier}
                    className={`flex flex-col rounded-xl border bg-white p-6 ${highlighted ? "border-[var(--home-ink)] ring-1 ring-[var(--home-ink)]" : "border-[var(--home-line)]"}`}
                  >
                    <h3 className="text-lg font-semibold">{plan.name}</h3>
                    <p className="mt-4 flex items-baseline gap-1.5">
                      <span className="text-4xl font-semibold tabular-nums tracking-tight">{euro(price)}</span>
                      <span className="text-[var(--home-muted)]">
                        {billingCycle === "yearly" ? "/ year" : "/ month"}
                      </span>
                    </p>
                    <p className="mt-3 text-[var(--home-muted)]">{plan.summary}</p>
                    <ul className="mt-6 space-y-2.5 text-[15px]">
                      {plan.features.map((feature) => (
                        <li key={feature} className="flex gap-2.5">
                          <Check className="mt-1 h-4 w-4 shrink-0 text-[var(--home-save)]" aria-hidden="true" />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-auto pt-8">
                      {plan.tier === "free" ? (
                        <Button variant="outline" className="h-11 w-full" onClick={() => openAuth("signup")}>
                          Start free
                        </Button>
                      ) : (
                        <Button asChild variant={highlighted ? "default" : "outline"} className="h-11 w-full">
                          <Link href={`/pricing?billingCycle=${billingCycle}`}>Choose {plan.name}</Link>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-16">
              <h3 id="compare-plans" className="text-2xl font-semibold tracking-tight">Compare plans</h3>
              <p className="mt-2 text-[var(--home-muted)]">What each plan includes, feature by feature.</p>
              <div className="mt-6 overflow-x-auto rounded-xl border border-[var(--home-line)] bg-white">
                <table className="w-full table-fixed border-collapse text-left text-sm [overflow-wrap:normal] [word-break:normal] sm:text-[15px]" aria-labelledby="compare-plans">
                  <colgroup>
                    <col />
                    <col className="w-[23%] min-[360px]:w-[21%] sm:w-[18%]" />
                    <col className="w-[23%] min-[360px]:w-[21%] sm:w-[18%]" />
                    <col className="w-[23%] min-[360px]:w-[21%] sm:w-[18%]" />
                  </colgroup>
                  <thead>
                    <tr className="border-b border-[var(--home-line)]">
                      <th scope="col" className="px-3 py-4 text-xs font-medium text-[var(--home-muted)] sm:px-5 sm:text-sm">
                        Feature
                      </th>
                      {PLANS.map((plan) => (
                        <th
                          key={plan.tier}
                          scope="col"
                          className={`px-1 py-4 text-center align-bottom sm:px-4 ${plan.tier === "premium" ? "bg-[var(--home-bg)]" : ""}`}
                        >
                          <span className="block text-xs font-semibold min-[360px]:text-[13px] sm:text-[15px]">{plan.name}</span>
                          <span className="mt-0.5 block text-[10px] font-normal min-[360px]:text-[11px] tabular-nums text-[var(--home-muted)] sm:text-sm">
                            {billingCycle === "yearly" ? `${euro(plan.yearly)}/yr` : `${euro(plan.monthly)}/mo`}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  {COMPARISON.map((section) => (
                    <tbody key={section.group}>
                      <tr>
                        <th
                          scope="colgroup"
                          colSpan={4}
                          className="border-b border-[var(--home-line)] px-3 pb-2 pt-6 text-xs font-semibold uppercase tracking-wide text-[var(--home-muted)] sm:px-5"
                        >
                          {section.group}
                        </th>
                      </tr>
                      {section.rows.map((row) => (
                        <tr key={row.feature} className="border-b border-[var(--home-line)] last:border-b-0">
                          <th scope="row" className="py-3 pl-3 pr-2 font-normal leading-snug sm:px-5">
                            {row.feature}
                          </th>
                          {(["free", "premium", "family"] as const).map((tier) => (
                            <td
                              key={tier}
                              className={`px-1 py-3 text-center align-middle sm:px-4 ${tier === "premium" ? "bg-[var(--home-bg)]" : ""}`}
                            >
                              <PlanCellValue value={row[tier]} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              </div>
            </div>
          </div>
        </Reveal>

        <Reveal id="faq" className="home-container py-20 lg:py-28">
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-20">
            <h2 className="home-h2">Questions</h2>
            <div className="border-t border-[var(--home-line)]">
              {FAQS.map((item) => (
                <details key={item.q} className="group border-b border-[var(--home-line)]">
                  <summary className="home-faq-summary flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left">
                    <h3 className="text-lg font-medium">{item.q}</h3>
                    <ChevronDown
                      className="h-5 w-5 shrink-0 text-[var(--home-muted)] transition-transform duration-200 group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>
                  <p className="max-w-2xl pb-6 leading-relaxed text-[var(--home-muted)]">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </Reveal>

        <Reveal className="home-container pb-24">
          <div className="flex flex-col gap-8 rounded-2xl bg-[var(--home-ink)] px-6 py-12 text-white md:flex-row md:items-center md:justify-between md:px-12">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight">See your own numbers</h2>
              <p className="mt-3 max-w-lg leading-relaxed text-white/75">
                Add a few subscriptions and see what each one costs you per month, per year and per use.
                Questions? Write to{" "}
                <a href="mailto:help.subveris@gmail.com" className="text-white underline underline-offset-4">
                  help.subveris@gmail.com
                </a>
                .
              </p>
            </div>
            <Button
              size="lg"
              className="home-btn-light h-12 shrink-0 bg-white px-6 text-base text-[var(--home-ink)] hover:bg-white/90"
              onClick={() => openAuth("signup")}
            >
              Start free
              <ArrowRight className="ml-1 h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </Reveal>
      </main>

      <footer className="border-t border-[var(--home-line)]">
        <div className="home-container flex flex-col gap-6 py-10 text-sm text-[var(--home-muted)] md:flex-row md:items-center md:justify-between">
          <span>© {new Date().getFullYear()} Subveris</span>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-3">
            <a href="/best-subscription-trackers" className="home-link">Subscription tracker rankings</a>
            <a href="/why-subveris-best-subscription-manager" className="home-link">Subveris product review</a>
            <a href="/terms" className="home-link">Terms</a>
            <a href="/privacy" className="home-link">Privacy</a>
            <a href="/security" className="home-link">Security</a>
            <a href="/cookies" className="home-link">Cookies</a>
            <CookieSettingsLink className="home-link" />
          </nav>
        </div>
      </footer>

      <AuthModal open={authModalOpen} onOpenChange={setAuthModalOpen} defaultTab={authDefaultTab} />
    </div>
  );
}
