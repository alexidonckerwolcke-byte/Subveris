import { useState } from "react";
import { Link } from "wouter";
import { AuthModal } from "@/components/auth-modal";
import { usePageMeta } from "@/lib/usePageMeta";
import { AlertCircle } from "lucide-react";
import { CancelRelatedGuides, CancelPageFaq, CancelPageJsonLd, getProductWhyCopy, getProductSidebarCopy, getProductIntro, getProductBadge } from "@/components/cancel-page-helpers";

export default function CancelLinkedInPremiumPage() {
          const meta = {
            title: "How to Cancel LinkedIn Premium and Recruiter Lite",
            description: "Learn how to cancel LinkedIn Premium, stop future renewals, and keep your access until your current billing period ends.",
            canonical: "https://subveris.com/cancel-linkedin-premium",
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
          <div className="inline-flex items-center rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">{getProductBadge("LinkedIn Premium")}</div>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">
            How to cancel LinkedIn Premium subscription
          </h1>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-slate-600 dark:text-slate-300">
            This guide shows how to cancel LinkedIn Premium and stop recurring charges for premium career features.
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
                <h2 className="text-xl font-semibold text-red-900 dark:text-red-200">Review plan-specific credits before confirming</h2>
                <p className="mt-2 text-base leading-8 text-red-800 dark:text-red-300">
                  Before confirming, read the cancellation screen for how your plan handles unused InMail credits and when Premium features end. Credit treatment can depend on the offer and billing arrangement, so rely on the terms shown for your account rather than assuming credits remain usable or disappear immediately.
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
            <h2 className="text-2xl font-semibold tracking-tight">Cancel LinkedIn Recruiter Lite</h2>
            <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">Recruiter Lite is a separate account product from LinkedIn Premium. Open the Recruiter subscription or account settings, use LinkedIn's account-management path, and confirm the cancellation. Free-trial and billing-source rules can differ, so check the current LinkedIn help page for Recruiter Lite.</p>
            <p className="mt-3 text-sm"><strong>Official source:</strong> <a className="underline" href="https://www.linkedin.com/help/linkedin/topic/6114" target="_blank" rel="noopener noreferrer">LinkedIn Help</a></p>
          </section>

          <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
            <h2 className="text-2xl font-semibold tracking-tight">How to cancel LinkedIn Premium via desktop browser</h2>
            <ol className="mt-5 space-y-3 pl-5 text-slate-600 dark:text-slate-300">
              <li className="list-decimal leading-7">Click the <strong>Me icon</strong> (your profile picture) at the top of your LinkedIn homepage.</li>
              <li className="list-decimal leading-7">Select <strong>Premium Subscriptions settings</strong> from the dropdown menu.</li>
              <li className="list-decimal leading-7">Under <strong>Manage Premium Account</strong> on the right rail, click <strong>Cancel subscription</strong>.</li>
              <li className="list-decimal leading-7">Click <strong>Continue to cancel</strong> and follow the prompts until you hit the confirmation screen.</li>
            </ol>
            <div className="mt-4 rounded-lg bg-slate-100 p-4 dark:bg-slate-800">
              <p className="text-sm leading-6 text-slate-600 dark:text-slate-300">
                <strong>Note:</strong> If you signed up through an iPhone, Apple's privacy policies prevent LinkedIn from cancelling it for you. You must go to your iPhone's Settings → Tap your name → Subscriptions to end it.
              </p>
            </div>
          </section>
        </div>

        <CancelRelatedGuides current="/cancel-linkedin-premium" />
        <CancelPageFaq productName="LinkedIn Premium" />
        <CancelPageJsonLd productName="LinkedIn Premium" url="https://subveris.com/cancel-linkedin-premium" />

        <section className="rounded-[32px] border border-emerald-500/20 bg-gradient-to-br from-emerald-600 via-emerald-500 to-cyan-600 p-8 text-white shadow-[0_25px_90px_-35px_rgba(5,150,105,0.6)]">
          <h2 className="text-3xl font-semibold tracking-tight">Stop hidden charges before they happen</h2>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-emerald-50">
            Compare LinkedIn Premium's recorded use and renewal date with your other career-tool costs before deciding whether to keep it.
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
