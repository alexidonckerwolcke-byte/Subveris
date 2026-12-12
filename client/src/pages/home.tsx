import { useEffect, useRef, useState } from "react";
import { motion, useInView, useReducedMotion } from "framer-motion";
import { Link } from "wouter";
import { ArrowRight, Check, ChevronDown } from "lucide-react";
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

// Example account shown in the hero. Prices are typical EUR list prices, and the numbers are
// worked out the way the app does it: cost per active day = monthly price / active days.
type PreviewRow = { name: string; price: number; days: number | null; note: string; flag?: string };

const PREVIEW_ROWS: PreviewRow[] = [
  { name: "Netflix Standard", price: 13.99, days: 22, note: "€0.64 per active day" },
  { name: "Spotify Premium", price: 11.99, days: 28, note: "€0.43 per active day" },
  { name: "Adobe Photography", price: 12.09, days: 3, note: "€4.03 per active day", flag: "Low use" },
  { name: "Disney+ Standard", price: 9.99, days: 0, note: "Last opened 41 days ago", flag: "Unused" },
  { name: "iCloud+ 200 GB", price: 2.99, days: null, note: "Runs in the background" },
];

const euro = (value: number) =>
  new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }).format(value);

function ProductPreview() {
  const total = PREVIEW_ROWS.reduce((sum, row) => sum + row.price, 0);
  const review = PREVIEW_ROWS.filter((row) => row.flag);
  const reviewTotal = review.reduce((sum, row) => sum + row.price, 0);

  return (
    <figure className="home-preview">
      <div className="flex items-end justify-between gap-4 border-b border-[var(--home-line)] px-5 py-4">
        <div>
          <p className="text-sm text-[var(--home-muted)]">December</p>
          <p className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight">
            {euro(total)}
            <span className="text-base font-normal text-[var(--home-muted)]"> / month</span>
          </p>
        </div>
        <p className="pb-1 text-sm text-[var(--home-muted)]">{PREVIEW_ROWS.length} subscriptions</p>
      </div>

      <ul className="divide-y divide-[var(--home-line)]">
        {PREVIEW_ROWS.map((row) => (
          <li key={row.name} className="space-y-1.5 px-5 py-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-medium">{row.name}</span>
                {row.flag && (
                  <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">
                    {row.flag}
                  </span>
                )}
              </div>
              <span className="shrink-0 tabular-nums">{euro(row.price)}</span>
            </div>
            <div className="flex items-center justify-between gap-4 text-xs text-[var(--home-muted)]">
              <div className="flex shrink-0 items-center gap-3">
                <span className="home-usage-track" aria-hidden="true">
                  {row.days !== null && (
                    <span
                      className={row.days < 5 ? "home-usage-fill home-usage-fill--low" : "home-usage-fill"}
                      style={{ width: `${(Math.max(row.days, 0.5) / 30) * 100}%` }}
                    />
                  )}
                </span>
                <span className="whitespace-nowrap tabular-nums">
                  {row.days === null ? "Not measured" : `${row.days} of 30 days`}
                </span>
              </div>
              <span className="min-w-0 text-right">{row.note}</span>
            </div>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-[var(--home-line)] bg-[var(--home-save-soft)] px-5 py-4">
        <p className="text-sm">
          <span className="font-medium">{review.length} to review</span>
          <span className="text-[var(--home-muted)]"> · Disney+ and Adobe</span>
        </p>
        <p className="text-sm font-semibold tabular-nums text-[var(--home-save)]">
          Save up to {euro(reviewTotal)}/mo
        </p>
      </div>
      <figcaption className="sr-only">
        Example of the Subveris dashboard: five subscriptions costing {euro(total)} a month. Disney+ is
        unused and Adobe is barely used, together {euro(reviewTotal)} a month.
      </figcaption>
    </figure>
  );
}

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

const FEATURE_ORDER: FeatureId[] = ["usage", "savings", "scores", "prices", "assistant", "alerts", "family"];

const PLAN_LABEL = { free: "Free", premium: "Premium", family: "Family" } as const;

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
        <section className="home-container grid items-center gap-12 pb-20 pt-12 md:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:pb-28">
          <div>
            <h1 className="home-h1">Know what you pay. Know what you use. Know what to change.</h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-[var(--home-muted)]">
              Subveris puts each subscription next to how often you really use it, so the ones you've
              stopped using stand out. Every suggestion shows the reason and what you'd save.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
              <Button size="lg" className="h-12 px-6 text-base" onClick={() => openAuth("signup")}>
                Start free
                <ArrowRight className="ml-1 h-4 w-4" aria-hidden="true" />
              </Button>
              <a href="#pricing" className="home-link text-[15px] font-medium text-[var(--home-ink)]">
                See plans
              </a>
            </div>
            <p className="mt-6 text-sm text-[var(--home-muted)]">Free for up to 3 subscriptions. No card needed.</p>
          </div>

          <ProductPreview />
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

        <Reveal id="features" className="home-container py-20 lg:py-28">
          <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-20">
            <div className="lg:sticky lg:top-28 lg:self-start">
              <h2 className="home-h2">One question per feature</h2>
              <p className="mt-4 max-w-md leading-relaxed text-[var(--home-muted)]">
                Each part of Subveris answers one thing you'd want to know about your subscriptions,
                using your own prices and usage.
              </p>
            </div>
            <ul className="divide-y divide-[var(--home-line)] border-y border-[var(--home-line)]">
              {FEATURE_ORDER.map((id) => {
                const feature = FEATURES[id];
                const Icon = feature.icon;
                return (
                  <li key={id} className="grid grid-cols-[auto_1fr] gap-x-4 py-6">
                    <span className={`mt-0.5 flex h-9 w-9 items-center justify-center rounded-lg ${feature.tone.soft} ${feature.tone.text}`}>
                      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <h3 className="text-lg font-semibold tracking-tight">{feature.question}</h3>
                        <span className="text-sm text-[var(--home-muted)]">
                          {feature.name}
                          {feature.plan !== "free" && ` · ${PLAN_LABEL[feature.plan]}`}
                        </span>
                      </div>
                      <p className="mt-1.5 leading-relaxed text-[var(--home-muted)]">{feature.description}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </Reveal>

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
            <p className="mt-6 text-sm">
              <Link href="/pricing" className="home-link underline underline-offset-4">
                Compare every feature by plan
              </Link>
            </p>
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
