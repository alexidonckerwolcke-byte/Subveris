import { useState } from "react";
import { Link } from "wouter";
import { AuthModal } from "@/components/auth-modal";
import { CancelPageJsonLd, CancelRelatedGuides, getProductBadge } from "@/components/cancel-page-helpers";
import { usePageMeta } from "@/lib/usePageMeta";

const amazonHelpUrl = "https://www.amazon.com/gp/help/customer/display.html?nodeId=GTJQ7QZY7QL2HK4Y";
const amazonTermsUrl = "https://www.amazon.com/gp/help/customer/display.html?nodeId=G2B9L3YR7LR8J4XP";
const lastReviewed = "2026-12-05";

const steps = [
  {
    title: "Open Prime membership settings",
    description: "Sign in to the Amazon account that pays for Prime and open its Prime membership settings.",
  },
  {
    title: "Choose the membership update or cancellation option",
    description: "Use the option to update or cancel the Prime membership.",
  },
  {
    title: "Review and confirm the cancellation",
    description: "Follow Amazon's prompts and review the membership end date or any refund option shown before confirming.",
  },
];

const faqSections = [
  {
    heading: "Cancel-anytime, auto-renewal, and end timing",
    question: "When does Amazon Prime end after I cancel?",
    answer: "Amazon.com members can start cancellation from Prime membership settings. Turning off renewal or canceling a free trial without a refund request leaves Prime active through the current trial or billing period and prevents another charge. If Amazon approves a refund, Prime benefits end immediately. Check the confirmation screen for the account-specific end date.",
    sourceUrl: amazonHelpUrl,
    sourceLabel: "Amazon Prime cancellation help",
  },
  {
    heading: "Open orders and Prime Video add-on channels",
    question: "What happens to open orders or add-on channels if I cancel Prime?",
    answer: "Prime membership cancellation does not provide an order-specific status. Check Your Orders for each order's delivery status and any separate change or cancellation options. Prime Video add-on channels are separate subscriptions and need to be canceled separately in the account that bills them.",
    sourceUrl: amazonHelpUrl,
    sourceLabel: "Amazon Prime cancellation help",
  },
  {
    heading: "Refund eligibility",
    question: "Can I get a refund after canceling Amazon Prime?",
    answer: "Amazon.com terms describe refunds for eligible memberships, including a full refund when no Prime benefits were used in the current paid period. The terms also describe a three-business-day period after a new membership or trial conversion, with the refund reduced by the value of benefits used. Eligibility and rules can differ by marketplace; check the terms for the country that bills you.",
    sourceUrl: amazonTermsUrl,
    sourceLabel: "Amazon Prime terms",
  },
];
const faqs = faqSections.map(({ question, answer }) => ({ question, answer }));

export default function CancelAmazonPrimePage() {
  const [authModalOpen, setAuthModalOpen] = useState(false);

  usePageMeta({
    title: "How to Cancel Amazon Prime (US Guide)",
    description: "How to cancel Amazon Prime through Amazon.com, what happens to renewal and access, and where to check refund eligibility.",
    canonical: "https://subveris.com/cancel-amazon-prime",
    image: "https://subveris.com/assets/logo.png?v=3",
    author: "Subveris",
    type: "guide",
    modifiedTime: `${lastReviewed}T00:00:00Z`,
  });

  return (
    <main className="cancel-guide-page min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.14),_transparent_35%),linear-gradient(135deg,_#f8fffc_0%,_#f3f7f9_100%)] text-slate-900 dark:bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.16),_transparent_35%),linear-gradient(135deg,_#07140f_0%,_#0f172a_100%)] dark:text-slate-100">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 lg:px-8">
        <header className="rounded-[28px] border border-emerald-500/20 bg-white/80 p-8 shadow-[0_25px_80px_-30px_rgba(15,23,42,0.35)] backdrop-blur-xl dark:border-emerald-400/20 dark:bg-slate-900/70">
          <div className="inline-flex items-center rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">
            {getProductBadge("Amazon Prime")}
          </div>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">How to cancel Amazon Prime</h1>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-slate-600 dark:text-slate-300">
            For an Amazon.com membership, open Prime membership settings, choose the update or cancel option, and follow the prompts to confirm. Check the confirmation screen for your end date and any refund option. This guide covers Amazon.com / US guidance; terms and consumer rights can differ by marketplace.
          </p>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
            <strong>Official sources:</strong>{" "}
            <a className="underline underline-offset-4" href={amazonHelpUrl} target="_blank" rel="noopener noreferrer">Amazon Prime cancellation help</a>
            {" · "}
            <a className="underline underline-offset-4" href={amazonTermsUrl} target="_blank" rel="noopener noreferrer">Amazon Prime terms</a>
          </p>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            <strong>Last checked:</strong> <time dateTime={lastReviewed}>5 December 2026</time>
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center justify-center rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-500"
            >
              Start with Subveris
            </button>
            <Link
              href="/"
              className="inline-flex items-center justify-center rounded-full border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Back to home
            </Link>
          </div>
        </header>

        <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
          <h2 className="text-2xl font-semibold tracking-tight">Cancel Amazon Prime</h2>
          <ol className="mt-5 space-y-3 pl-5 text-slate-600 dark:text-slate-300">
            {steps.map((step) => (
              <li key={step.title} className="list-decimal leading-7">
                <strong>{step.title}:</strong> {step.description}
              </li>
            ))}
          </ol>
        </section>

        <div id="faq" className="space-y-6">
          {faqSections.map((faq) => (
            <section key={faq.question} className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-2xl font-semibold tracking-tight">{faq.heading}</h2>
              <div className="mt-4">
                <h3 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{faq.question}</h3>
                <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">{faq.answer}</p>
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                  Source:{" "}
                  <a className="underline underline-offset-4" href={faq.sourceUrl} target="_blank" rel="noopener noreferrer">
                    {faq.sourceLabel}
                  </a>
                </p>
              </div>
            </section>
          ))}
        </div>

        <CancelRelatedGuides current="/cancel-amazon-prime" />
        <CancelPageJsonLd
          productName="Amazon Prime"
          url="https://subveris.com/cancel-amazon-prime"
          steps={steps}
          faqs={faqs}
          lastReviewed={lastReviewed}
        />
      </div>

      <AuthModal open={authModalOpen} onOpenChange={setAuthModalOpen} defaultTab="signup" />
    </main>
  );
}
