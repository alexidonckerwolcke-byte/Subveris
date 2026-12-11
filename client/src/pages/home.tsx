import { useEffect, useRef, useState } from "react";
import { motion, useInView, useReducedMotion } from "framer-motion";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AuthModal } from "@/components/auth-modal";
import { CurrencySelector } from "@/components/currency-selector";
import { CookieSettingsLink } from "@/components/cookie-consent";
import { BillingCycleToggle, type BillingCycle } from "@/components/billing-cycle-toggle";
import { usePageMeta } from "@/lib/usePageMeta";
import { PRODUCT_POSITIONING } from "@/lib/product-positioning";
import { FEATURES } from "@/lib/features";
import {
  TrendingUp,
  Shield,
  BarChart3,
  Zap,
  CheckCircle,
  Star,
  ArrowRight,
  Play,
  Users,
  DollarSign,
  Check,
  Gauge,
  Lock,
  Target,
  Mail,
  Phone,
  MapPin,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  AlertCircle,
  PieChart,
  Calendar,
  Eye,
  MessageCircle,
  X,
  Target as TargetIcon,
  TrendingDown,
} from "lucide-react";

// Scroll reveal used by every section of the homepage.
// Defined at module level on purpose: when it lived inside HomePage, any state change
// (opening an FAQ, the login modal) produced a new component type, React remounted every
// section, and the animation replayed and jumped.
//
// The homepage is also prerendered to static HTML. Content stays fully visible until the
// page has hydrated ("armed"), so crawlers, no-JS visitors and slow connections never see
// hidden sections. After that, each section fades in and slides up once as it scrolls into view.
function DirectionalReveal({
  children,
  className,
  amount = 0.05,
  delay = 0,
  ...props
}: React.ComponentProps<typeof motion.section> & { amount?: number; delay?: number }) {
  const ref = useRef<HTMLElement | null>(null);
  const isInView = useInView(ref, { once: true, amount });
  const reduceMotion = useReducedMotion();
  const [armed, setArmed] = useState(false);
  const { style, ...sectionProps } = props;

  useEffect(() => {
    setArmed(true);
  }, []);

  const shown = reduceMotion || !armed || isInView;

  return (
    <motion.section
      ref={ref}
      initial={false}
      animate={shown ? { opacity: 1, y: 0 } : { opacity: 0, y: 48 }}
      transition={shown && armed ? { duration: 0.7, ease: [0.22, 1, 0.36, 1], delay } : { duration: 0 }}
      style={style}
      className={className}
      {...sectionProps}
    >
      {children}
    </motion.section>
  );
}

export default function HomePage() {
  usePageMeta({
    title: "Subscription Tracker Without Bank Login | Subveris",
    description: PRODUCT_POSITIONING.description,
    canonical: "https://subveris.com/",
  });

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authDefaultTab, setAuthDefaultTab] = useState<'signin' | 'signup'>('signup');
  const [expandedFAQ, setExpandedFAQ] = useState<number | string | null>(null);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("monthly");

  const revealUp = {
    hidden: { opacity: 1, y: 16, filter: "blur(0px)" },
    visible: { opacity: 1, y: 0, filter: "blur(0px)" },
  };

  const revealViewport = { once: true, amount: 0.3 };
  const revealTransition = { duration: 0.65, ease: [0.22, 1, 0.36, 1] };

  useEffect(() => {
    document.documentElement.classList.remove("dark");
  }, []);

  const comparison = [
    {
      feature: "Bank connection",
      details: "Not required. You can add subscriptions manually.",
    },
    {
      feature: "Usage signals",
      details: "Recorded usage and supported browser-extension signals can inform your overview.",
    },
    {
      feature: "Value analysis",
      details: "Monthly cost is compared with activity, frequency, recency, and cost per use.",
    },
    {
      feature: "Recommendations",
      details: "The app highlights services that may be unused, underused, or poor value for you to review.",
    },
    {
      feature: "Cancellation",
      details: "Cancellation guides and provider links help you complete the action yourself.",
    },
    {
      feature: "Your decision",
      details: "Subveris surfaces evidence; you decide whether to keep, downgrade, or cancel.",
    },
  ];

  const featureHighlights = [
    {
      icon: DollarSign,
      title: "Cost Per Use",
      description: "Estimate what each subscription costs per recorded session and use that context when reviewing your recurring spend.",
    },
    {
      icon: Zap,
      title: "Optional Browser Signals",
      description: "Enable the optional browser extension when you want supported usage signals included in your subscription overview.",
    },
    {
      icon: BarChart3,
      title: "Usage-Based Recommendations",
      description: "Subveris highlights possible savings using the subscription costs, usage frequency, recent activity, and cost per use recorded in your account.",
    },
  ];

  const problems = [
    {
      icon: Eye,
      text: "Most people don't know what they actually use.",
    },
    {
      icon: RefreshCw,
      text: "Subscriptions auto-renew silently.",
    },
    {
      icon: AlertCircle,
      text: "You pay for services you forgot about.",
    },
    {
      icon: Gauge,
      text: "You don't know your real cost per use.",
    },
  ];

  const faqs = [
    {
      question: "How much am I actually spending on subscriptions?",
      answer: "Add your recurring services to Subveris and the dashboard calculates your monthly subscription spend, spending by category, recent spending history, and a yearly projection. The totals are based on the subscription details in your account, so they become more complete as you add or update services.",
    },
    {
      question: "Which subscriptions are actually worth keeping?",
      answer: "Subveris does not make that decision for you. It compares the cost of a service with the usage you record, including sessions per month, time since last use, and cost per use. It then highlights services that look unused, underused, or poor value so you can decide what to keep, downgrade, or cancel.",
    },
    {
      question: "Is there a free subscription tracking app?",
      answer: "Yes. Subveris has a free plan with manual subscription entry, a basic spending overview, monthly spending reports, free cancellation guides, and support for up to three recurring services. Cost-per-use analytics on the free plan is available for up to two subscriptions; unlimited tracking and additional optimization features are part of paid plans.",
    },
    {
      question: "How are the recommendations made?",
      answer: "Recommendations use the subscription details and usage data in your account, including cost per use, sessions per month, usage frequency, and time since last use. They are decision support, not a guarantee that you should cancel a service, so you can review the details and choose the action yourself.",
    },
  ];

  return (
    <div className="home-page min-h-screen bg-white">
      {/* Header */}
      <header className="home-header border-b border-border/40 bg-white/90 backdrop-blur-sm sticky top-0 z-50">
        <div className="home-header-inner container mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex shrink-0 items-center gap-1 sm:gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg overflow-hidden shadow-sm">
              <picture>
                <source srcSet="/assets/logo-icon-64.webp" type="image/webp" />
                <img src="/assets/logo-icon.png" alt="Subveris Logo" width={40} height={40} className="h-full w-full object-cover" />
              </picture>
            </div>
            <span className="text-xl font-bold tracking-tight">Subveris</span>
          </div>

          <nav className="hidden md:flex items-center gap-8">
            <a href="#problem" className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
              Why You Need This
            </a>
            <a href="#comparison" className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
              Why Us
            </a>
            <a href="#pricing" className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
              Pricing
            </a>
            <a href="#faq" className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
              FAQs
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <Button onClick={() => { setAuthDefaultTab('signin'); setAuthModalOpen(true); }} variant="ghost" size="sm" className="text-xs font-medium sm:text-sm">
              Log In
            </Button>
            <Button onClick={() => { setAuthDefaultTab('signup'); setAuthModalOpen(true); }} size="sm" className="bg-primary px-3 text-xs hover:bg-primary/90 sm:text-sm">
              Get Started
            </Button>
          </div>
        </div>
      </header>

      <main id="main-content">

      {/* 1️⃣ HERO SECTION */}
      <section className="home-section home-hero relative overflow-hidden bg-white text-center">
        <div className="absolute inset-x-0 top-0 h-64 bg-white" />

        <div className="home-hero-content mx-auto relative z-10">
          <p className="home-hero-kicker mb-6">
            Subscription intelligence for individuals and families
          </p>

          <h1 className="home-hero-title text-6xl md:text-7xl font-bold tracking-tighter mb-8 leading-tight">
            Know what you pay. Know what you use. Know what to change.
          </h1>

          <p className="home-hero-copy text-2xl text-muted-foreground mb-12 max-w-2xl mx-auto leading-relaxed font-light">
            Subveris measures how often you really use each subscription, spots price increases and cheaper plans, and shows the savings you would miss — with the reason behind every number. No bank connection needed.
          </p>

          <div className="home-hero-actions flex flex-col sm:flex-row gap-4 justify-center mb-16">
            <Button size="lg" className="text-lg px-12 py-7 bg-primary hover:bg-primary/90 transition-all duration-300" onClick={() => setAuthModalOpen(true)}>
              Get Started Free
              <ArrowRight className="ml-2 h-5 w-5" />
            </Button>
          </div>

          <div className="home-hero-media">
            <div className="hero-savings-preview" role="img" aria-label="Illustrative Subveris dashboard preview with sample potential savings, monthly spend, yearly projection, subscription counts, and family cost">
              <div className="hero-savings-summary">
                <div>
                  <p className="hero-savings-label">Total potential savings</p>
                  <p className="hero-savings-value">$10.99<span>/mo</span></p>
                  <p className="hero-savings-copy">Example amount only; results depend on the data recorded.</p>
                </div>
                <div className="hero-savings-icon" aria-hidden="true">
                  <TrendingDown />
                </div>
              </div>

              <div className="hero-savings-grid">
                <div className="hero-savings-stat">
                  <DollarSign className="hero-stat-icon hero-stat-cyan" aria-hidden="true" />
                  <div>
                    <p className="hero-savings-label">Monthly spend</p>
                    <p className="hero-savings-number">$85.00</p>
                    <p className="hero-savings-unit">/mo</p>
                  </div>
                </div>

                <div className="hero-savings-stat">
                  <BarChart3 className="hero-stat-icon hero-stat-green" aria-hidden="true" />
                  <div>
                    <p className="hero-savings-label">Yearly projection</p>
                    <p className="hero-savings-number">$1,020.00</p>
                    <p className="hero-savings-unit">/yr</p>
                  </div>
                </div>

                <div className="hero-savings-stat">
                  <Target className="hero-stat-icon hero-stat-purple" aria-hidden="true" />
                  <div>
                    <p className="hero-savings-label">Active subscriptions</p>
                    <p className="hero-savings-number">3</p>
                    <p className="hero-savings-unit">active</p>
                  </div>
                </div>

                <div className="hero-savings-stat">
                  <Gauge className="hero-stat-icon hero-stat-orange" aria-hidden="true" />
                  <div>
                    <p className="hero-savings-label">Detected subscriptions</p>
                    <p className="hero-savings-number">0</p>
                    <p className="hero-savings-unit">extension</p>
                  </div>
                </div>

                <div className="hero-savings-stat">
                  <DollarSign className="hero-stat-icon hero-stat-pink" aria-hidden="true" />
                  <div>
                    <p className="hero-savings-label">Your family cost</p>
                    <p className="hero-savings-number">$6.45</p>
                    <p className="hero-savings-unit">assigned share</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="home-proof-line mx-auto flex flex-wrap justify-center items-center gap-6 rounded-full border border-slate-200/70 bg-white px-6 py-4 shadow-lg shadow-slate-200/50 backdrop-blur-sm text-sm text-slate-600">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-green-500" />
              <span>No bank connection required</span>
            </div>
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-blue-500" />
              <span>Session-protected access</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle className="h-4 w-4 text-green-500" />
              <span>Usage-based insights</span>
            </div>
            <div className="flex items-center gap-2">
              <Star className="h-4 w-4 text-yellow-500 fill-yellow-500" />
              <span>Simple setup</span>
            </div>
          </div>
        </div>
      </section>

      {/* 2️⃣ PROBLEM SECTION */}
      <DirectionalReveal id="problem" className="home-section home-problem bg-white py-28" delay={0}>
        <div className="container mx-auto px-4">
          <div className="text-center mb-20">
            <h2 className="text-5xl font-bold mb-6 tracking-tight">
              Subscriptions are designed to be forgotten.
            </h2>
            <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
              Recurring charges are easy to start and easy to overlook. Subveris gives you one place to review what you pay for and how often you use it.
            </p>
          </div>

          <div className="grid md:grid-cols-4 gap-8">
            {problems.map((item, index) => (
              <motion.div
                key={item.text}
                initial="hidden"
                whileInView="visible"
                viewport={revealViewport}
                variants={revealUp}
                transition={{ ...revealTransition, delay: index * 0.05 }}
                className="bg-white p-8 rounded-[1.75rem] shadow-lg border border-slate-200/70 hover:-translate-y-1 hover:shadow-[0_20px_60px_rgba(15,23,42,0.10)] transition-all duration-300 group"
              >
                <div className="h-12 w-12 bg-primary/10 rounded-2xl flex items-center justify-center mb-6 group-hover:bg-primary/20 transition-colors duration-300">
                  <item.icon className="h-6 w-6 text-primary" />
                </div>
                <p className="text-lg font-semibold leading-snug text-slate-800">{item.text}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </DirectionalReveal>

      {/* 2b FEATURE MAP: one question per feature */}
      <section id="what-subveris-answers" className="home-section bg-slate-50 py-24">
        <div className="container mx-auto px-4">
          <div className="mx-auto mb-14 max-w-3xl text-center">
            <h2 className="text-4xl font-bold tracking-tight md:text-5xl">Every feature answers one question</h2>
            <p className="mt-5 text-lg text-muted-foreground">
              No vague “insights”. Each part of Subveris does one job, and shows the data behind it.
            </p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {(["usage", "savings", "scores", "prices", "assistant", "family"] as const).map((id) => {
              const feature = FEATURES[id];
              const Icon = feature.icon;
              return (
                <div key={id} className={`rounded-3xl border bg-white p-6 shadow-sm ${feature.tone.border}`}>
                  <div className="flex items-center gap-3">
                    <span className={`flex h-10 w-10 items-center justify-center rounded-2xl ${feature.tone.iconBg}`}>
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <p className={`text-xs font-semibold uppercase tracking-[0.16em] ${feature.tone.text}`}>{feature.name}</p>
                      <p className="text-xs text-muted-foreground">{feature.plan === "free" ? "Free and up" : feature.plan === "premium" ? "Premium and Family" : "Family plan"}</p>
                    </div>
                  </div>
                  <h3 className="mt-4 text-xl font-semibold leading-snug text-slate-900">{feature.question}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{feature.description}</p>
                </div>
              );
            })}
          </div>
          <div className="mx-auto mt-14 grid max-w-5xl gap-4 md:grid-cols-2">
            {[
              ["Real use, not open tabs", "The extension counts a day only after a minute of real activity. A tab left open in the background never counts."],
              ["Honest about missing data", "Apps on your phone or TV can’t be measured from a browser. Subveris says “unknown” instead of calling them unused."],
              ["Savings you can actually keep", "Each subscription counts once in your savings total, and every suggestion shows its evidence and confidence."],
              ["Your price is verified, list prices are estimates", "Price comparisons only use the same currency and show when the reference price was checked."],
            ].map(([title, text]) => (
              <div key={title} className="flex gap-3 rounded-2xl bg-white p-5 shadow-sm">
                <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-slate-900">{title}</p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3️⃣ FEATURES SECTION */}
      <DirectionalReveal id="features" className="home-section home-features container mx-auto px-4 py-28" delay={0}>
        <div className="max-w-4xl mx-auto">
          <div>
            <Badge variant="outline" className="mb-6 max-w-full border-primary px-4 py-1 text-center text-primary whitespace-normal">Premium Features</Badge>
            <h2 className="text-5xl font-bold mb-8 tracking-tight">Features designed for high-value spenders.</h2>
            <p className="text-xl text-muted-foreground max-w-3xl mb-12">
              Subveris combines clear data handling with practical analytics so you can make better decisions about recurring spending.
            </p>
          </div>
          <div className="home-feature-grid grid md:grid-cols-3 gap-10">
            {featureHighlights.map((feature, index) => (
              <motion.div
                key={feature.title}
                initial="hidden"
                whileInView="visible"
                viewport={revealViewport}
                variants={revealUp}
                transition={{ ...revealTransition, delay: index * 0.03 }}
                className="home-feature-item flex flex-col gap-6 rounded-3xl border border-border/40 bg-white p-8 shadow-lg transition-transform hover:-translate-y-1 dark:bg-slate-900/70"
              >
                <div className="h-14 w-14 rounded-2xl bg-primary/10 flex items-center justify-center">
                  <feature.icon className="h-7 w-7 text-primary" />
                </div>
                <div>
                  <h3 className="text-xl font-bold mb-2">{feature.title}</h3>
                  <p className="text-slate-600 leading-relaxed">{feature.description}</p>
                </div>
              </motion.div>
            ))}
          </div>
          <div className="home-trust-grid mt-16 grid gap-5 md:grid-cols-4 text-left">
            {[{
              icon: Shield,
              title: 'No bank data required',
              text: 'You can add and review subscriptions without connecting a bank account. Optional browser usage signals can add context when you enable them.',
              color: 'bg-emerald-100 text-emerald-700',
            }, {
              icon: Lock,
              title: 'Protected access',
              text: 'Sensitive actions use authenticated sessions and CSRF checks so your account and billing-related requests are not treated as anonymous.',
              color: 'bg-blue-100 text-blue-700',
            }, {
              icon: Eye,
              title: 'You control the data',
              text: 'The product is built around the subscriptions you add and the usage signals you intentionally share, rather than hidden financial data collection.',
              color: 'bg-violet-100 text-violet-700',
            }, {
              icon: TargetIcon,
              title: 'Usage-based recommendations',
              text: 'Recommendations are grounded in the subscriptions you maintain and the usage patterns you track, so decisions are based on real behavior.',
              color: 'bg-amber-100 text-amber-700',
            }].map((item, index) => (
              <motion.div
                key={item.title}
                initial="hidden"
                whileInView="visible"
                viewport={{ once: false, amount: 0.7 }}
                variants={revealUp}
                transition={{ ...revealTransition, delay: 0.02 + index * 0.03 }}
                className="home-trust-item rounded-3xl border border-border/40 bg-white/85 p-6 shadow-lg"
              >
                <div className={`mb-4 inline-flex h-11 w-11 items-center justify-center rounded-2xl ${item.color}`}>
                  <item.icon className="h-5 w-5" />
                </div>
                <h3 className="mb-2 text-lg font-semibold">{item.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{item.text}</p>
              </motion.div>
            ))}
          </div>
          <div className="home-capability-grid mt-16 grid gap-5 sm:grid-cols-3 text-left">
            {[
              { icon: DollarSign, title: 'Estimated Cost per Use', text: 'Compare subscription costs with the usage you record to get another perspective on recurring value.', color:'bg-primary/10 text-primary', iconColor:'text-primary' },
              { icon: BarChart3, title: 'Renewal Review', text: 'See upcoming renewal dates alongside recorded usage so you can review services before they renew.', color:'bg-blue-500/10 text-blue-600', iconColor:'text-blue-600' },
              { icon: TrendingUp, title: 'Possible Savings', text: 'Review data-based recommendations and decide whether to keep, change, or cancel a service.', color:'bg-green-500/10 text-green-600', iconColor:'text-green-600' },
            ].map((item, index) => (
              <motion.div
                key={item.title}
                initial="hidden"
                whileInView="visible"
                viewport={{ once: false, amount: 0.7 }}
                variants={revealUp}
                transition={{ ...revealTransition, delay: 0.02 + index * 0.03 }}
                className="home-capability-item rounded-3xl border border-border/40 bg-background/80 p-8 shadow-lg"
              >
                <div className={`inline-flex items-center justify-center rounded-2xl p-3 mb-4 ${item.color}`}>
                  <item.icon className={`h-6 w-6 ${item.iconColor}`} />
                </div>
                <h3 className="text-xl font-semibold mb-2">{item.title}</h3>
                <p className="text-muted-foreground leading-relaxed">{item.text}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </DirectionalReveal>

      {/* 4️⃣ COMPARISON SECTION */}
      <DirectionalReveal id="comparison" className="home-section home-comparison bg-white py-28" delay={0}>
        <div className="container mx-auto px-4">
          <div className="text-center mb-20">
            <h2 className="text-5xl font-bold mb-6 tracking-tight">What Subveris shows you</h2>
            <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
              A clear view of the information Subveris uses to help you review recurring spending.
            </p>
          </div>

          <div className="home-comparison-table max-w-4xl mx-auto overflow-x-auto rounded-[2rem] shadow-2xl border border-slate-200/70 bg-white">
            <table className="min-w-[560px] w-full text-left border-collapse">
              <thead>
                <tr className="bg-white border-b border-slate-200/70">
                  <th className="p-8 text-lg font-bold text-slate-900">Capability</th>
                  <th className="p-8 text-lg font-bold text-slate-900 text-center bg-white">How it works</th>
                </tr>
              </thead>
              <tbody>
                {comparison.map((item, index) => (
                  <tr key={index} className="border-b border-border last:border-0 hover:bg-white transition-colors">
                    <td className="p-8 font-medium">{item.feature}</td>
                    <td colSpan={1} className="p-8 text-center text-muted-foreground bg-white">{item.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </DirectionalReveal>

      {/* 5️⃣ PRODUCT PROOF SECTION */}
      <DirectionalReveal className="home-section home-proof container mx-auto px-4 py-28" delay={0}>
        <motion.div initial="hidden" whileInView="visible" viewport={{ once: false, amount: 0.3 }} variants={revealUp} transition={{ ...revealTransition, duration: 0.65, delay: 0.05 }}>
          <div className="text-center mb-20">
            <h2 className="text-5xl font-bold mb-6 tracking-tight">See what Subveris actually does</h2>
            <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
              No invented reviews or inflated numbers. These are the product capabilities you can try and verify for yourself.
            </p>
          </div>
        </motion.div>

        <motion.div
          className="home-cost-use-showcase"
          initial="hidden"
          whileInView="visible"
          viewport={{ once: false, amount: 0.25 }}
          variants={revealUp}
          transition={{ ...revealTransition, duration: 0.65, delay: 0.08 }}
        >
          <img
            src="/images/cost-per-use-analysis.png"
            alt="Subveris cost-per-use analysis and spending comparison dashboard"
            width={2462}
            height={692}
            loading="lazy"
          />
        </motion.div>

        <div className="grid md:grid-cols-3 gap-8">
          {[
            {
              icon: BarChart3,
              title: "Start with your real spend",
              description: "Add recurring services manually and see monthly totals, category spending, recent history, and a yearly projection based on your entries.",
              color: "bg-primary/10 text-primary",
            },
            {
              icon: DollarSign,
              title: "Measure value by usage",
              description: "Record how often you use a service and compare its monthly cost with sessions, recent activity, and cost per use.",
              color: "bg-blue-500/10 text-blue-600",
            },
            {
              icon: CheckCircle,
              title: "Choose the next action",
              description: "Review recommendations and use the included cancellation guides when a service no longer earns its place in your budget.",
              color: "bg-emerald-500/10 text-emerald-600",
            },
          ].map((item, index) => (
            <motion.div
              key={item.title}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: false, amount: 0.35 }}
              variants={revealUp}
              transition={{ ...revealTransition, duration: 0.65, delay: index * 0.08 }}
            >
              <Card className="home-proof-card border-border/50 shadow-md hover:shadow-xl transition-all bg-white dark:bg-slate-900/70 h-full">
                <CardContent className="pt-8">
                  <div className={`mb-6 inline-flex h-12 w-12 items-center justify-center rounded-2xl ${item.color}`}>
                    <item.icon className="h-6 w-6" />
                  </div>
                  <h3 className="mb-3 text-xl font-semibold">{item.title}</h3>
                  <p className="text-base leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </CardContent>
              </Card>
            </motion.div>
          ))}
        </div>
      </DirectionalReveal>

      {/* 8️⃣ BIG VISION SECTION */}
      <DirectionalReveal className="home-section home-vision bg-white py-28 border-y border-border/50" delay={0}>
        <div className="container mx-auto px-4">
          <motion.div
            className="max-w-3xl mx-auto text-center"
            initial="hidden"
            whileInView="visible"
            viewport={{ once: false, amount: 0.35 }}
            variants={revealUp}
            transition={{ ...revealTransition, duration: 0.65, delay: 0.05 }}
          >
            <h2 className="text-5xl font-bold mb-8 tracking-tight">
              A Clearer View of Your Subscriptions
            </h2>
            <p className="text-xl text-muted-foreground mb-8 leading-relaxed">
              Subveris brings subscription costs, recorded usage, and renewal dates together so people can review recurring services with better context.
            </p>
            <p className="text-lg text-foreground font-medium">
              A focused tool for subscription tracking and review.
            </p>
          </motion.div>
        </div>
      </DirectionalReveal>

      {/* TRUSTED BY SECTION */}
      <DirectionalReveal className="home-section home-trusted bg-white py-16">
        <div className="container mx-auto px-4">
          <div className="text-center mb-12">
            <h3 className="text-2xl font-bold mb-4">Built for trust and clarity</h3>
            <p className="text-muted-foreground">
              People use Subveris because it keeps recurring spend understandable and under their control.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-5 text-center">
            {['No bank link required','Usage-based insights','Account-level protection','Clear renewal visibility','Built around user control'].map((text, index) => (
              <motion.div
                key={text}
                initial="hidden"
                whileInView="visible"
                viewport={revealViewport}
                variants={revealUp}
                transition={{ ...revealTransition, delay: index * 0.05 }}
                className="rounded-2xl border border-border/60 bg-white px-4 py-5 shadow-sm"
              >
                <div className="text-sm text-muted-foreground">{text}</div>
              </motion.div>
            ))}
          </div>
        </div>
      </DirectionalReveal>

      {/* PRICING SECTION */}
      <DirectionalReveal id="pricing" className="home-section home-pricing bg-white py-28" delay={0}>
        <div className="container mx-auto px-4">
          <div className="text-center mb-20">
            <h2 className="text-5xl font-bold mb-6 tracking-tight">
              Pricing for people who want better subscription decisions.
            </h2>
            <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
              Start free. Upgrade anytime. Cancel anytime. Cancellation guides are included for everyone.
            </p>
            <BillingCycleToggle value={billingCycle} onChange={setBillingCycle} className="mt-8" />
          </div>

          <div className="home-pricing-grid grid md:grid-cols-3 gap-8 max-w-6xl mx-auto mb-16">
            {/* FREE PLAN */}
            <Card className="home-plan-card home-plan-free relative flex flex-col transition-all border border-border/50 shadow-md hover:shadow-lg hover:border-primary/30 bg-white dark:bg-slate-900/70">
              <CardHeader className="text-center pb-6 pt-8">
                <CardTitle className="text-3xl font-bold">Free</CardTitle>
                <div className="mt-6">
                  <span className="text-5xl font-bold text-foreground">€0</span>
                  <span className="text-muted-foreground ml-2">/forever</span>
                </div>
                <CardDescription className="mt-4 text-base">
                  Full power to optimize, up to 3 subscriptions
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1 pb-6">
                <ul className="space-y-4">
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Manage up to 3 subscriptions</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Cost-per-use analytics</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Behavioral insights & trends</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Usage-based recommendations</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Savings projections</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Export reports</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Lock className="h-5 w-5 text-muted-foreground mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-muted-foreground">Extension tracking</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Lock className="h-5 w-5 text-muted-foreground mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-muted-foreground">Autopilot automation</span>
                  </li>
                </ul>
              </CardContent>
              <div className="p-6 pt-2">
                <Button
                  variant="outline"
                  className="w-full font-semibold py-6 text-base border-2 hover:bg-muted/50"
                  size="lg"
                  onClick={() => setAuthModalOpen(true)}
                >
                  Get Started Free
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
            </Card>

            {/* PREMIUM PLAN */}
            <Card className="home-plan-card home-plan-premium relative flex flex-col transition-all border-2 border-primary shadow-2xl scale-105 bg-white hover:shadow-2xl">
              <div className="absolute -top-4 left-1/2 transform -translate-x-1/2">
                <Badge className="bg-gradient-to-r from-primary to-blue-600 text-white px-4 py-2 font-semibold shadow-lg">
                  <Star className="h-4 w-4 mr-2 fill-white" />
                  Popular
                </Badge>
              </div>

              <CardHeader className="text-center pb-6 pt-8">
                <CardTitle className="text-3xl font-bold">Premium</CardTitle>
                <div className="mt-6">
                  <span className="text-5xl font-bold bg-gradient-to-r from-primary to-blue-500 bg-clip-text text-transparent">
                    {billingCycle === "yearly" ? "€79.99" : "€7.99"}
                  </span>
                  <span className="text-muted-foreground ml-2">{billingCycle === "yearly" ? "/year" : "/month"}</span>
                </div>
                <CardDescription className="mt-4 text-base font-medium">
                  Unlimited subscriptions + optimization workflows
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1 pb-6">
                <ul className="space-y-4">
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Unlimited subscriptions</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Browser extension tracking</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Cost-per-use analytics</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Usage-based recommendations</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Behavioral insights</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Savings projections</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-primary mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Optimization workflows</span>
                  </li>
                </ul>
              </CardContent>
              <div className="p-6 pt-2">
                <Button
                  className="w-full font-semibold py-6 text-base bg-gradient-to-r from-primary to-blue-600 hover:from-primary/90 hover:to-blue-700 shadow-lg"
                  size="lg"
                  onClick={() => setAuthModalOpen(true)}
                >
                  Upgrade Now
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
            </Card>

            {/* FAMILY PLAN */}
            <Card className="home-plan-card home-plan-family relative flex flex-col transition-all border-2 border-purple-500/50 shadow-xl bg-white hover:shadow-xl hover:border-purple-500/80">
              <div className="absolute -top-4 left-1/2 transform -translate-x-1/2">
                <Badge className="bg-gradient-to-r from-purple-600 to-pink-600 text-white px-4 py-2 font-semibold shadow-lg">
                  <Users className="h-4 w-4 mr-2" />
                  Best for Families
                </Badge>
              </div>

              <CardHeader className="text-center pb-6 pt-8">
                <CardTitle className="text-3xl font-bold">Family</CardTitle>
                <div className="mt-6">
                  <span className="text-5xl font-bold bg-gradient-to-r from-purple-600 to-pink-600 bg-clip-text text-transparent">
                    {billingCycle === "yearly" ? "€149.99" : "€14.99"}
                  </span>
                  <span className="text-muted-foreground ml-2">{billingCycle === "yearly" ? "/year" : "/month"}</span>
                </div>
                <CardDescription className="mt-4 text-base font-medium">
                  Share subscriptions and automate with family
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1 pb-6">
                <ul className="space-y-4">
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-purple-600 mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Everything in Premium</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-purple-600 mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Optimization workflows</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-purple-600 mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Family spending optimization</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-purple-600 mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Share subscriptions with members</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-purple-600 mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Family spending insights</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-purple-600 mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Split costs with family</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Check className="h-5 w-5 text-purple-600 mr-2 flex-shrink-0 mt-0.5" />
                    <span className="text-sm font-medium">Up to 5 family members</span>
                  </li>
                </ul>
              </CardContent>
              <div className="p-6 pt-2">
                <Button
                  className="w-full font-semibold py-6 text-base bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 shadow-lg text-white"
                  size="lg"
                  onClick={() => setAuthModalOpen(true)}
                >
                  Upgrade Now
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
            </Card>
          </div>

          <div className="home-pricing-savings-statement mx-auto mb-16 max-w-4xl">
            <p>
              The average family wastes <strong>€600 a year</strong> on unused and forgotten subscriptions.
            </p>
          </div>

          {/* Feature Comparison Table */}
          <motion.div
            className="home-pricing-table max-w-6xl mx-auto"
            initial="hidden"
            whileInView="visible"
            viewport={revealViewport}
            variants={revealUp}
            transition={revealTransition}
          >
            <h3 className="text-2xl font-bold text-center mb-8">Detailed Feature Comparison</h3>
            <div className="max-w-full overflow-x-auto overscroll-x-contain">
              <table className="min-w-[620px] w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b-2 border-primary/20 bg-white">
                    <th className="text-left py-4 px-6 font-semibold">Feature</th>
                    <th className="text-center py-4 px-6 font-semibold text-muted-foreground">Free</th>
                    <th className="text-center py-4 px-6 font-semibold text-primary bg-white">Premium</th>
                    <th className="text-center py-4 px-6 font-semibold text-purple-600 bg-white">Family</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  <tr className="hover:bg-white transition-colors">
                    <td className="py-4 px-6 font-medium">Subscriptions Managed</td>
                    <td className="text-center py-4 px-6 text-muted-foreground">Up to 5</td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white">Unlimited</td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white">Unlimited</td>
                  </tr>
                  <tr className="hover:bg-white transition-colors">
                    <td className="py-4 px-6 font-medium">Browser Extension Tracking</td>
                    <td className="text-center py-4 px-6"><X className="h-5 w-5 text-red-500 mx-auto" /></td>
                    <td className="text-center py-4 px-6 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                    <td className="text-center py-4 px-6 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                  </tr>
                  <tr className="hover:bg-white transition-colors">
                    <td className="py-4 px-6 font-medium">Cost Per Use Analytics</td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white">Yes, unlimited</td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white">Yes, unlimited</td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white">Yes, unlimited</td>
                  </tr>
                  <tr className="hover:bg-white transition-colors">
                    <td className="py-4 px-6 font-medium">Usage-Based Recommendations</td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                  </tr>
                  <tr className="hover:bg-white transition-colors">
                    <td className="py-4 px-6 font-medium">Behavioral Insights</td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                  </tr>
                  <tr className="hover:bg-white transition-colors">
                    <td className="py-4 px-6 font-medium">Savings Projections</td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                  </tr>
                  <tr className="hover:bg-white transition-colors">
                    <td className="py-4 px-6 font-medium">Export Reports</td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                    <td className="text-center py-4 px-6 font-semibold text-green-600 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                  </tr>
                  <tr className="hover:bg-white transition-colors">
                    <td className="py-4 px-6 font-medium">Optimization Workflows</td>
                    <td className="text-center py-4 px-6"><X className="h-5 w-5 text-red-500 mx-auto" /></td>
                    <td className="text-center py-4 px-6 bg-white"><Check className="h-5 w-5 text-green-600 mx-auto" /></td>
                    <td className="text-center py-4 px-6 bg-white"><Check className="h-5 w-5 text-purple-600 mx-auto" /></td>
                  </tr>
                  <tr className="hover:bg-white transition-colors">
                    <td className="py-4 px-6 font-medium">Family Sharing</td>
                    <td className="text-center py-4 px-6"><X className="h-5 w-5 text-red-500 mx-auto" /></td>
                    <td className="text-center py-4 px-6"><X className="h-5 w-5 text-red-500 mx-auto" /></td>
                    <td className="text-center py-4 px-6 bg-white"><Check className="h-5 w-5 text-purple-600 mx-auto" /></td>
                  </tr>
                  <tr className="hover:bg-white transition-colors">
                    <td className="py-4 px-6 font-medium">Up to 5 Family Members</td>
                    <td className="text-center py-4 px-6"><X className="h-5 w-5 text-red-500 mx-auto" /></td>
                    <td className="text-center py-4 px-6"><X className="h-5 w-5 text-red-500 mx-auto" /></td>
                    <td className="text-center py-4 px-6 bg-white"><Check className="h-5 w-5 text-purple-600 mx-auto" /></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </motion.div>

          {/* FAQ for Pricing */}
          <motion.div
            className="home-pricing-faq mt-20 max-w-3xl mx-auto"
            initial="hidden"
            whileInView="visible"
            viewport={revealViewport}
            variants={revealUp}
            transition={{ ...revealTransition, delay: 0.04 }}
          >
            <h3 className="text-2xl font-bold text-center mb-8">Pricing Questions</h3>
            <div className="space-y-4">
              <Card className="border border-border/50 shadow-sm hover:shadow-md transition-shadow overflow-hidden">
                <button
                  onClick={() => setExpandedFAQ(expandedFAQ === 'payment' ? null : 'payment')}
                  className="w-full flex items-center justify-between p-6 text-left hover:bg-muted/30 transition-colors"
                >
                  <h3 className="text-lg font-semibold pr-4">Can I switch plans anytime?</h3>
                  {expandedFAQ === 'payment' ? (
                    <ChevronUp className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                  ) : (
                    <ChevronDown className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                  )}
                </button>
                {expandedFAQ === 'payment' && (
                  <div className="px-6 pb-6 pt-0 text-muted-foreground leading-relaxed border-t border-border/50">
                    Yes! You can upgrade to Premium or downgrade to Free anytime. Your subscription is immediately updated, and billing adjusts proportionally.
                  </div>
                )}
              </Card>

              <Card className="border border-border/50 shadow-sm hover:shadow-md transition-shadow overflow-hidden">
                <button
                  onClick={() => setExpandedFAQ(expandedFAQ === 'cancel' ? null : 'cancel')}
                  className="w-full flex items-center justify-between p-6 text-left hover:bg-muted/30 transition-colors"
                >
                  <h3 className="text-lg font-semibold pr-4">Can I cancel anytime?</h3>
                  {expandedFAQ === 'cancel' ? (
                    <ChevronUp className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                  ) : (
                    <ChevronDown className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                  )}
                </button>
                {expandedFAQ === 'cancel' && (
                  <div className="px-6 pb-6 pt-0 text-muted-foreground leading-relaxed border-t border-border/50">
                    Absolutely. No contracts, no lock-in periods, no penalties. Cancel your Premium subscription anytime and instantly fall back to the Free plan.
                  </div>
                )}
              </Card>

              <Card className="border border-border/50 shadow-sm hover:shadow-md transition-shadow overflow-hidden">
                <button
                  onClick={() => setExpandedFAQ(expandedFAQ === 'discount' ? null : 'discount')}
                  className="w-full flex items-center justify-between p-6 text-left hover:bg-muted/30 transition-colors"
                >
                  <h3 className="text-lg font-semibold pr-4">Do you offer annual plans or discounts?</h3>
                  {expandedFAQ === 'discount' ? (
                    <ChevronUp className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                  ) : (
                    <ChevronDown className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                  )}
                </button>
                {expandedFAQ === 'discount' && (
                  <div className="px-6 pb-6 pt-0 text-muted-foreground leading-relaxed border-t border-border/50">
                    Premium is €7.99 per month or €79.99 per year. Family is €14.99 per month or €149.99 per year.
                  </div>
                )}
              </Card>
            </div>
          </motion.div>
        </div>
      </DirectionalReveal>

      {/* 9️⃣ FAQ SECTION */}
      <DirectionalReveal id="faq" className="home-section home-faq container mx-auto px-4 py-28" delay={0}>
        <div className="text-center mb-20">
          <h2 className="text-5xl font-bold mb-6 tracking-tight">
            Common Questions
          </h2>
        </div>

        <motion.div
          className="max-w-3xl mx-auto space-y-4"
          initial="hidden"
          whileInView="visible"
          viewport={revealViewport}
          variants={revealUp}
          transition={{ ...revealTransition, delay: 0.08 }}
        >
          {faqs.map((faq, index) => (
            <Card key={index} className="border border-border/50 shadow-sm hover:shadow-md transition-shadow overflow-hidden">
              <button
                onClick={() => setExpandedFAQ(expandedFAQ === index ? null : index)}
                className="w-full flex items-center justify-between p-6 text-left hover:bg-muted/30 transition-colors"
              >
                <h3 className="text-lg font-semibold pr-4">{faq.question}</h3>
                {expandedFAQ === index ? (
                  <ChevronUp className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                )}
              </button>
              {expandedFAQ === index && (
                <div className="px-6 pb-6 pt-0 text-muted-foreground leading-relaxed border-t border-border/50">
                  {faq.answer}
                </div>
              )}
            </Card>
          ))}
        </motion.div>
      </DirectionalReveal>

      {/* Final CTA section */}
      <DirectionalReveal className="home-section home-cta bg-white py-32 border-y border-border/50" delay={0}>
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto text-center">
            <h2 className="text-6xl font-bold mb-8 tracking-tight">
              Start Tracking and Reviewing Your Subscriptions
            </h2>
            <p className="text-xl text-muted-foreground mb-8 leading-relaxed">
              Record usage, estimate cost per use, and review upcoming renewals and possible savings.
            </p>

            <div className="home-cta-proof bg-white border border-border/50 rounded-lg p-6 mb-8 max-w-2xl mx-auto dark:bg-slate-900/70">
              <div className="flex items-center justify-center gap-4 text-sm">
                <div className="flex items-center gap-2">
                  <CheckCircle className="h-4 w-4 text-green-500" />
                  <span>Free forever plan</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle className="h-4 w-4 text-green-500" />
                  <span>No credit card required</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle className="h-4 w-4 text-green-500" />
                  <span>Cancel anytime</span>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-4 justify-center mb-8">
              <Button size="lg" className="text-lg px-12 py-8 bg-gradient-to-r from-primary to-blue-600 hover:from-primary/90 hover:to-blue-700 shadow-xl" onClick={() => setAuthModalOpen(true)}>
                Get Started Free
                <ArrowRight className="ml-2 h-5 w-5" />
              </Button>
            </div>

            <div className="text-center">
              <p className="text-sm text-muted-foreground mb-2">
                Need help? Contact our support team
              </p>
              <a
                href="mailto:help.subveris@gmail.com"
                className="text-sky-300 font-semibold hover:underline text-sm"
              >
                help.subveris@gmail.com
              </a>
            </div>
          </div>
        </div>
      </DirectionalReveal>

      {/* CONTACT SECTION */}
      <DirectionalReveal className="home-section home-contact bg-white py-20" delay={0}>
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto">
            <div className="text-center mb-12">
              <h2 className="text-4xl font-bold mb-4 tracking-tight">
                Get in Touch
              </h2>
              <p className="text-lg text-muted-foreground">
                Have questions? Need help? We're here to assist you.
              </p>
            </div>

            <div className="max-w-md mx-auto">
              <Card className="border border-border/50 shadow-md hover:shadow-lg transition-all text-center">
                <CardContent className="p-8">
                  <div className="flex justify-center mb-6">
                    <div className="p-4 rounded-xl bg-primary/10">
                      <Mail className="h-8 w-8 text-primary" />
                    </div>
                  </div>
                  <h3 className="text-xl font-bold mb-3">Email Support</h3>
                  <p className="text-muted-foreground mb-4">
                    Contact our support team for help with your account.
                  </p>
                  <a
                    href="mailto:help.subveris@gmail.com"
                    className="text-primary font-semibold hover:underline"
                  >
                    help.subveris@gmail.com
                  </a>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </DirectionalReveal>
      </main>

      {/* Footer */}
      <footer className="home-footer bg-background border-t border-border/40 py-12">
        <div className="container mx-auto px-4">
          <div className="flex flex-col md:flex-row justify-between items-center gap-8">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg overflow-hidden shadow-sm">
                <picture>
                  <source srcSet="/assets/logo-icon-64.webp" type="image/webp" />
                  <img src="/assets/logo-icon.png" alt="Subveris Logo" width={32} height={32} className="h-full w-full object-cover" />
                </picture>
              </div>
              <span className="text-lg font-bold tracking-tight">Subveris</span>
            </div>
            
            <nav className="flex flex-wrap justify-center gap-8 text-sm font-medium text-muted-foreground">
              <a href="/best-subscription-trackers" className="hover:text-foreground transition-colors">Subscription tracker rankings</a>
              <a href="/why-subveris-best-subscription-manager" className="hover:text-foreground transition-colors">Subveris product review</a>
              <a href="/terms" className="hover:text-foreground transition-colors">Terms</a>
              <a href="/privacy" className="hover:text-foreground transition-colors">Privacy</a>
              <a href="/security" className="hover:text-foreground transition-colors">Security</a>
              <a href="/cookies" className="hover:text-foreground transition-colors">Cookies</a>
              <CookieSettingsLink className="hover:text-foreground transition-colors" />
            </nav>

            <div className="text-sm text-muted-foreground">
              © {new Date().getFullYear()} Subveris. All rights reserved.
            </div>
          </div>
        </div>
      </footer>

      <AuthModal open={authModalOpen} onOpenChange={setAuthModalOpen} defaultTab={authDefaultTab} />
    </div>
  );
}
