import { useState } from "react";
import { Link } from "wouter";
import { AuthModal } from "@/components/auth-modal";
import { usePageMeta } from "@/lib/usePageMeta";
import { CancelRelatedGuides, CancelPageFaq, CancelPageJsonLd, getProductWhyCopy, getProductSidebarCopy, getProductIntro, getProductBadge } from "@/components/cancel-page-helpers";

const steps = [
  {
    title: "Step 1: Sign in to account management",
    description:
      "Go to playstation.com in your browser, sign in to your Sony account, click your profile avatar at the top-right, and open Account Settings.",
  },
  {
    title: "Step 2: Open subscription management",
    description:
      "From the left-hand menu, click Subscription, find your active PlayStation Plus membership, and select Turn Off Recurring Billing.",
  },
  {
    title: "Step 3: Confirm cancellation",
    description:
      "Follow the prompts to confirm that you want to stop automatic renewal. Make sure the final screen shows recurring billing is turned off and check your email for confirmation.",
  },
];

const reasons = [
  "Recent price increases have made the annual tiers too expensive.",
  "They don't have enough free time to play online multiplayer games.",
  "They have cleared their gaming backlog and want to pause their spending.",
];

const afterCancellation = [
  "Your membership remains active until the end of the current billing period.",
  "You can keep using the benefits until your current term ends.",
  "You can reactivate your membership later if you want to return.",
];

export default function CancelPlayStationPlusPage() {
          const meta = {
            title: "How to Cancel PlayStation Plus: Web, Console and Phone",
            description: "Learn how to cancel PlayStation Plus, stop the recurring charge, and keep your current access until the end of the billing period.",
            canonical: "https://subveris.com/cancel-playstation-plus",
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
          <div className="inline-flex items-center rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">{getProductBadge("PlayStation Plus")}</div>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">
            How to cancel PlayStation Plus
          </h1>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-slate-600 dark:text-slate-300">
            Whether you are taking a break from gaming or trying to cut costs, turn off PlayStation Plus auto-renewal in the account or billing source that manages it.
          </p>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300"><strong>Last checked:</strong> <time dateTime="2026-12-05">5 December 2026</time></p>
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
              <h2 className="text-2xl font-semibold tracking-tight">Turn off auto-renewal on the web</h2>
              <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">Sign in to PlayStation account management on the web, open Subscriptions, select PlayStation Plus, and turn off auto-renewal. Official PlayStation support is the source for current account-navigation steps.</p>
              <p className="mt-3 text-sm"><strong>Official source:</strong> <a className="underline" href="https://www.playstation.com/en-us/support/store/cancel-playstation-plus-subscription/" target="_blank" rel="noopener noreferrer">Sony: Cancel PlayStation Plus</a></p>
            </section>

            <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-2xl font-semibold tracking-tight">Turn off auto-renewal on a console</h2>
              <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">On a PS4 or PS5, open the account or subscription management settings and disable the auto-renewal option for PlayStation Plus. Menu labels can differ by console and account region.</p>
            </section>

            <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-2xl font-semibold tracking-tight">Turn off auto-renewal on a phone</h2>
              <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">Sign in through PlayStation's web account management from the phone browser, open Subscriptions, and turn off auto-renewal. If the subscription was purchased through a mobile carrier or app store, use that billing provider for cancellation.</p>
            </section>

            <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-2xl font-semibold tracking-tight">Why do so many people cancel PlayStation Plus?</h2>
              <ul className="mt-5 space-y-3 pl-5 text-slate-600 dark:text-slate-300">
                {reasons.map((reason) => (
                  <li key={reason} className="list-disc leading-7">
                    {reason}
                  </li>
                ))}
              </ul>
            </section>
          </article>

          <aside className="space-y-6">
            <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-xl font-semibold tracking-tight">What happens after cancellation?</h2>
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
                Manage your gaming and digital budget
              </h2>
              <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">
                {getProductSidebarCopy("PlayStation Plus")}
              </p>
            </section>
          </aside>
        </div>

        <CancelRelatedGuides current="/cancel-playstation-plus" />
        <CancelPageFaq productName="PlayStation Plus" />
        <CancelPageJsonLd productName="PlayStation Plus" url="https://subveris.com/cancel-playstation-plus" />

        <section className="rounded-[32px] border border-emerald-500/20 bg-gradient-to-br from-emerald-600 via-emerald-500 to-cyan-600 p-8 text-white shadow-[0_25px_90px_-35px_rgba(5,150,105,0.6)]">
          <h2 className="text-3xl font-semibold tracking-tight">Take control of your subscriptions</h2>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-emerald-50">
            Gaming subscriptions and recurring digital purchases can quietly drain your finances. Start using Subveris for free today and keep your budget under control.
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
