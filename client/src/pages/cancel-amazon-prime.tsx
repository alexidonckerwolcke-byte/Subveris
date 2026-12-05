import { useState } from "react";
import { Link } from "wouter";
import { AuthModal } from "@/components/auth-modal";
import { usePageMeta } from "@/lib/usePageMeta";
import { CancelRelatedGuides, CancelPageFaq, CancelPageJsonLd, getProductWhyCopy, getProductSidebarCopy, getProductIntro, getProductBadge } from "@/components/cancel-page-helpers";

const steps = [
  {
    title: "Step 1: Sign in to your Amazon account",
    description:
      "Log in to your Amazon account using the email address associated with your Prime membership. Then open Your Account and select Prime Membership to view your current plan, renewal date, and included benefits.",
  },
  {
    title: "Step 2: Manage your membership",
    description:
      "Choose Manage Membership and then End Membership or Cancel Membership. Amazon may remind you about the benefits you will lose and ask you to confirm your decision before the cancellation is finalized.",
  },
  {
    title: "Step 3: Confirm the cancellation",
    description:
      "Once the process is complete, Amazon will send a confirmation email. You can also revisit the Prime Membership page to verify that automatic renewal has been turned off.",
  },
];

const afterCancellation = [
  "Use the end date and refund option shown by Amazon; available choices can depend on recent use, plan, marketplace, and billing source.",
  "Return to Prime Membership and verify that automatic renewal is off or that an end date is displayed.",
  "Review which bundled Prime benefits will end on the date shown before completing cancellation.",
  "If another provider billed the membership, confirm the change with that provider as well.",
];

const reasons = [
  "The free trial has ended.",
  "You don't shop on Amazon as often anymore.",
  "You rarely use Prime Video or other included services.",
  "You're looking to reduce monthly expenses.",
  "You only signed up for a seasonal promotion or special event.",
];

export default function CancelAmazonPrimePage() {
          const meta = {
            title: "How to Cancel Amazon Prime (and What Happens After)",
            description: "Cancel Amazon Prime step by step, check whether benefits continue, turn off auto-renewal, and review refund eligibility using Amazon's official guidance.",
            canonical: "https://subveris.com/cancel-amazon-prime",
            image: "https://subveris.com/assets/logo.png?v=3",
            author: "Subveris",
            type: "guide",
            publishedTime: "2026-12-05T00:00:00Z",
            modifiedTime: "2026-12-05T00:00:00Z",
          };
          usePageMeta(meta);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authDefaultTab, setAuthDefaultTab] = useState<'signin' | 'signup'>('signup');

  return (
    <main className="cancel-guide-page min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.14),_transparent_35%),linear-gradient(135deg,_#f8fffc_0%,_#f3f7f9_100%)] text-slate-900 dark:bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.16),_transparent_35%),linear-gradient(135deg,_#07140f_0%,_#0f172a_100%)] dark:text-slate-100">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 lg:px-8">
        <header className="rounded-[28px] border border-emerald-500/20 bg-white/80 p-8 shadow-[0_25px_80px_-30px_rgba(15,23,42,0.35)] backdrop-blur-xl dark:border-emerald-400/20 dark:bg-slate-900/70">
          <div className="inline-flex items-center rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">{getProductBadge("Amazon Prime")}</div>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">
            How to cancel Amazon Prime
          </h1>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-slate-600 dark:text-slate-300">
            For Amazon US memberships: sign in, open <strong>Prime Membership</strong>, choose <strong>Manage Membership</strong>, select <strong>End Membership</strong>, and confirm the option Amazon displays. Keep the confirmation and verify the displayed end date.
          </p>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
            <strong>Last checked:</strong> <time dateTime="2026-12-05">5 December 2026</time>. <strong>Official source:</strong>{" "}
            <a className="underline underline-offset-4" href="https://www.amazon.com/gp/help/customer/display.html?nodeId=GTJQ7QZYM5WNCFSD" target="_blank" rel="noopener noreferrer">Amazon: End Your Amazon Prime Membership</a>
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                  setAuthDefaultTab('signup');
                  setAuthModalOpen(true);
                }}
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

        <div className="grid gap-8 lg:grid-cols-[1.45fr_0.75fr]">
          <article className="space-y-6">
            {steps.map((step, index) => (
              <section
                key={step.title}
                className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70"
              >
                <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-sm font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  {index + 1}
                </div>
                <h2 className="text-2xl font-semibold tracking-tight">{step.title}</h2>
                <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">
                  {step.description}
                </p>
              </section>
            ))}

            <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-2xl font-semibold tracking-tight">Does Amazon Prime end immediately after cancellation?</h2>
              <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">Amazon tells US members to follow the on-screen end date and benefit information. The exact timing and refund choice shown in the membership flow should control; do not assume every membership ends instantly.</p>
            </section>

            <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-2xl font-semibold tracking-tight">Can I cancel Amazon Prime at any time?</h2>
              <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">For US memberships, Amazon provides a membership-end option in Prime settings. Available refund and end-date choices can depend on the plan and recent membership use. Check the wording Amazon displays before confirming.</p>
            </section>

            <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-2xl font-semibold tracking-tight">What happens to open orders if I cancel Prime?</h2>
              <p className="mt-3 text-base leading-8 text-slate-300 dark:text-slate-300">Amazon's separate order-help pages govern open and placed orders. Prime status does not replace the order's own delivery or cancellation rules, so review the order in Your Orders and the applicable Amazon order help.</p>
            </section>

            <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-2xl font-semibold tracking-tight">Can I get a refund after canceling Amazon Prime?</h2>
              <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">Refund eligibility is shown by Amazon during membership cancellation and can depend on plan, recent use, billing source, and country. Amazon is the source for whether a refund is available for a US membership.</p>
            </section>

            <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-2xl font-semibold tracking-tight">How do I turn off Amazon Prime auto-renewal?</h2>
              <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">Open Prime Membership, select Manage Membership, and complete the end-membership prompts until Amazon confirms automatic renewal is off. Check the membership page again for the final status and end date.</p>
            </section>

            <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-2xl font-semibold tracking-tight">When does Amazon Prime renew or expire?</h2>
              <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">The renewal or membership end date is shown in the US Prime Membership settings and in the Amazon account used for the charge. Review that date instead of relying on a fixed general period.</p>
            </section>

            <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-2xl font-semibold tracking-tight">Why do so many people cancel Amazon Prime?</h2>
              <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">
                {getProductWhyCopy("Amazon Prime")}
              </p>
              <ul className="mt-5 space-y-3 pl-5 text-slate-600 dark:text-slate-300">
                {reasons.map((reason) => (
                  <li key={reason} className="list-disc leading-7">
                    {reason}
                  </li>
                ))}
              </ul>
              <p className="mt-5 text-base leading-8 text-slate-600 dark:text-slate-300">
                Because Prime renews automatically, many users continue paying for months without realizing it.
              </p>
            </section>
          </article>

          <aside className="space-y-6">
            <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-xl font-semibold tracking-tight">What happens after you cancel?</h2>
              <ul className="mt-4 space-y-3 pl-5 text-slate-600 dark:text-slate-300">
                {afterCancellation.map((item) => (
                  <li key={item} className="list-disc leading-7">
                    {item}
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-[24px] border border-emerald-500/20 bg-gradient-to-br from-emerald-50 to-cyan-50 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] dark:from-emerald-500/10 dark:to-cyan-500/10">
              <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
                Stop wasting money on forgotten subscriptions
              </h2>
              <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">
                {getProductSidebarCopy("Amazon Prime")}
              </p>
            </section>
          </aside>
        </div>

        <CancelRelatedGuides current="/cancel-amazon-prime" />
        <CancelPageFaq productName="Amazon Prime" />
        <CancelPageJsonLd productName="Amazon Prime" url="https://subveris.com/cancel-amazon-prime" />

        <section className="rounded-[32px] border border-emerald-500/20 bg-gradient-to-br from-emerald-600 via-emerald-500 to-cyan-600 p-8 text-white shadow-[0_25px_90px_-35px_rgba(5,150,105,0.6)]">
          <h2 className="text-3xl font-semibold tracking-tight">Stop wasting money on forgotten subscriptions</h2>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-emerald-50">
            Subveris helps you keep track of all your subscriptions in one place. You’ll get a clear overview of your recurring payments, making it easier to identify subscriptions you no longer use and save money.
          </p>
          <button
            type="button"
            onClick={() => {
              setAuthDefaultTab('signup');
              setAuthModalOpen(true);
            }}
            className="mt-7 inline-flex items-center justify-center rounded-full bg-white px-6 py-3 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50"
          >
            Create your free account
          </button>
        </section>
      </div>

      <AuthModal open={authModalOpen} onOpenChange={setAuthModalOpen} defaultTab={authDefaultTab} />
    </main>
  );
}
