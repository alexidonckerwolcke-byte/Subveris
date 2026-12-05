import { useState } from "react";
import { Link } from "wouter";
import { AuthModal } from "@/components/auth-modal";
import { usePageMeta } from "@/lib/usePageMeta";
import { AlertCircle } from "lucide-react";
import { CancelRelatedGuides, CancelPageFaq, CancelPageJsonLd, getProductWhyCopy, getProductSidebarCopy, getProductIntro, getProductBadge } from "@/components/cancel-page-helpers";

export default function CancelReadlyPage() {
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authDefaultTab, setAuthDefaultTab] = useState<'signin' | 'signup'>('signup');

          const meta = {
            title: "How to Cancel Readly (Web, App Store, Google Play)",
            description: "Cancel Readly through Readly or the store that bills you. Check App Store, Google Play, free-trial, and access rules using Readly's official help.",
            canonical: "https://subveris.com/cancel-readly",
            image: "https://subveris.com/assets/logo.png?v=3",
            author: "Subveris",
            type: "guide",
            publishedTime: "2026-12-05T00:00:00Z",
            modifiedTime: "2026-12-05T00:00:00Z",
          };
          usePageMeta(meta);
  return (
    <main className="cancel-guide-page min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.14),_transparent_35%),linear-gradient(135deg,_#f8fffc_0%,_#f3f7f9_100%)] text-slate-900 dark:bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.16),_transparent_35%),linear-gradient(135deg,_#07140f_0%,_#0f172a_100%)] dark:text-slate-100">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 lg:px-8">
        <header className="rounded-[28px] border border-emerald-500/20 bg-white/80 p-8 shadow-[0_25px_80px_-30px_rgba(15,23,42,0.35)] backdrop-blur-xl dark:border-emerald-400/20 dark:bg-slate-900/70">
          <div className="inline-flex items-center rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">{getProductBadge("Readly")}</div>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">
            How to cancel Readly
          </h1>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-slate-600 dark:text-slate-300">
            Readly (sometimes searched as "readily") is canceled through the website account if Readly bills you directly. If Apple or Google bills you, cancel in the corresponding store subscription settings instead.
          </p>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
            <strong>Last checked:</strong> <time dateTime="2026-12-05">5 December 2026</time>. <strong>Official source:</strong>{" "}
            <a className="underline underline-offset-4" href="https://support.readly.com/hc/en-us/articles/360011419400-How-do-I-cancel-my-subscription" target="_blank" rel="noopener noreferrer">Readly Help: Cancel your subscription</a>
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

        <div className="space-y-6">
          <section className="rounded-[24px] border border-red-500/30 bg-red-50/80 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-red-500/20 dark:bg-red-950/20">
            <div className="flex gap-4">
              <AlertCircle className="h-6 w-6 flex-shrink-0 text-red-600 dark:text-red-400" />
              <div>
                <h2 className="text-xl font-semibold text-red-900 dark:text-red-200">Check the cutoff for your billing source</h2>
                <p className="mt-2 text-base leading-8 text-red-800 dark:text-red-300">
                  Check the renewal date and any cancellation deadline shown in your Readly account or by the store or provider that bills you. Do not rely on a universal 24-hour rule. After canceling, verify the account shows a canceled state or end date and keep the confirmation for your records.
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
            <h2 className="text-2xl font-semibold tracking-tight">Cancel a Readly direct subscription on the web</h2>
            <ol className="mt-5 space-y-3 pl-5 text-slate-600 dark:text-slate-300">
              <li className="list-decimal leading-7">Sign in to <strong>Readly.com</strong>.</li>
              <li className="list-decimal leading-7">Open <strong>My Account</strong>, then <strong>Subscription</strong>.</li>
              <li className="list-decimal leading-7">Choose <strong>Cancel</strong> and follow the confirmation prompts.</li>
              <li className="list-decimal leading-7">Verify that the account status changes to canceled and keep the confirmation.</li>
            </ol>
          </section>

          <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
            <h2 className="text-2xl font-semibold tracking-tight">App Store or Google Play subscription</h2>
            <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">If Apple or Google Play manages the purchase, cancel in that store's subscription settings. Canceling Readly in the app or deleting the app does not replace the store cancellation.</p>
            <p className="mt-3"><Link href="/cancel-subscriptions-iphone" className="underline underline-offset-4">Cancel subscriptions on iPhone</Link> · <Link href="/cancel-google-play-subscription" className="underline underline-offset-4">Cancel on Google Play</Link></p>
          </section>

          <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
            <h2 className="text-2xl font-semibold tracking-tight">Canceling during a free trial</h2>
            <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">Cancel through whichever biller started the trial. The trial and renewal date shown by that biller determine when paid access begins or stops. Confirm the cancellation where the subscription was purchased.</p>
          </section>

          <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
            <h2 className="text-2xl font-semibold tracking-tight">What happens to access after cancellation?</h2>
            <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">Use the end date and confirmation shown by Readly or the relevant store. Readly's cancellation status should continue only through the period the biller states; recheck the account instead of relying on a universal notice period.</p>
          </section>
        </div>

        <CancelRelatedGuides current="/cancel-readly" />
        <CancelPageFaq productName="Readly" />
        <CancelPageJsonLd productName="Readly" url="https://subveris.com/cancel-readly" />

        <section className="rounded-[32px] border border-emerald-500/20 bg-gradient-to-br from-emerald-600 via-emerald-500 to-cyan-600 p-8 text-white shadow-[0_25px_90px_-35px_rgba(5,150,105,0.6)]">
          <h2 className="text-3xl font-semibold tracking-tight">Stop hidden charges before they happen</h2>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-emerald-50">
            Review Readly's recurring cost against the reading use you record, and check its account-specific renewal cutoff before the next period.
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
