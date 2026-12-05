import { useState } from "react";
import { Link } from "wouter";
import { AuthModal } from "@/components/auth-modal";
import { usePageMeta } from "@/lib/usePageMeta";
import { AlertCircle } from "lucide-react";
import { CancelRelatedGuides, CancelPageFaq, CancelPageJsonLd, getProductWhyCopy, getProductSidebarCopy, getProductIntro, getProductBadge } from "@/components/cancel-page-helpers";

export default function CancelTinderGoldPage() {
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authDefaultTab, setAuthDefaultTab] = useState<'signin' | 'signup'>('signup');

  const meta = {
            title: "How to cancel Tinder Gold subscription: stop recurring charges | Subveris",
            description: "Cancel Tinder Gold before the next renewal, avoid surprise charges, and confirm the billing cycle ends without extra fees.",
            canonical: "https://subveris.com/cancel-tinder-gold",
            image: "https://subveris.com/assets/logo.png?v=3",
            author: "Subveris",
            type: "guide",
            publishedTime: "2026-12-05T00:00:00Z",
            modifiedTime: "2026-12-05T00:00:00Z",
          };
          usePageMeta(meta);

  return (
    <main className="cancel-guide-page min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.14),_transparent_35%),linear-gradient(135deg,_#f8fffc_0%,_#f3f7f9_100%)] text-slate-900 dark:bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.16),_transparent_35%),linear-gradient(135deg,_#07140f,_#0f172a_100%)] dark:text-slate-100">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 lg:px-8">
        <header className="rounded-[28px] border border-emerald-500/20 bg-white/80 p-8 shadow-[0_25px_80px_-30px_rgba(15,23,42,0.35)] backdrop-blur-xl dark:border-emerald-400/20 dark:bg-slate-900/70">
          <div className="inline-flex items-center rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">{getProductBadge("Tinder Gold")}</div>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">
            How to cancel Tinder Gold and Tinder Platinum
          </h1>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-slate-600 dark:text-slate-300">
            Found the one, or just completely done with endless swiping? Before you clean up your phone, make sure you don't fall into Tinder's favorite billing loop.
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
                <h2 className="text-xl font-semibold text-red-900 dark:text-red-200">Critical: Deleting the App Does NOT Cancel Billing</h2>
                <p className="mt-2 text-base leading-8 text-red-800 dark:text-red-300">
                  This is a critical mistake thousands of people make every month: they delete the Tinder app or even delete their Tinder profile, thinking that ends it. It doesn't. Tinder will gladly keep charging your credit card forever. Your premium tier is tied directly to your Apple ID or Google Play billing ecosystem, not the actual app on your screen. You must revoke the subscription manually inside your phone's app store settings before walking away.
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
            <h2 className="text-2xl font-semibold tracking-tight">How to cancel on iPhone (Apple ID)</h2>
            <ol className="mt-5 space-y-3 pl-5 text-slate-600 dark:text-slate-300">
              <li className="list-decimal leading-7">Open your iPhone <strong>Settings</strong>.</li>
              <li className="list-decimal leading-7">Tap your <strong>Name / Apple ID</strong> at the top of the screen.</li>
              <li className="list-decimal leading-7">Tap <strong>Subscriptions</strong>.</li>
              <li className="list-decimal leading-7">Find <strong>Tinder</strong> in the list and tap it.</li>
              <li className="list-decimal leading-7">Tap <strong>Cancel Subscription</strong> and confirm.</li>
            </ol>
          </section>

          <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
            <h2 className="text-2xl font-semibold tracking-tight">How to cancel on the Tinder website</h2>
            <p className="mt-3 text-base leading-8 text-slate-600 dark:text-slate-300">Sign in to Tinder at Tinder.com only if the website or another provider you recognize manages billing. Open account or subscription settings and cancel there. If Apple or Google Play appears on the receipt, manage it in that store instead.</p>
          </section>

          <section className="rounded-[24px] border border-slate-200/80 bg-white/75 p-7 shadow-[0_15px_50px_-25px_rgba(15,23,42,0.28)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
            <h2 className="text-2xl font-semibold tracking-tight">How to cancel on Android (Google Play)</h2>
            <ol className="mt-5 space-y-3 pl-5 text-slate-600 dark:text-slate-300">
              <li className="list-decimal leading-7">Open the <strong>Google Play Store</strong>.</li>
              <li className="list-decimal leading-7">Tap your <strong>Profile picture</strong> in the top-right corner.</li>
              <li className="list-decimal leading-7">Go to <strong>Payments & subscriptions</strong> and then select <strong>Subscriptions</strong>.</li>
              <li className="list-decimal leading-7">Tap <strong>Tinder</strong> from the list of active apps.</li>
              <li className="list-decimal leading-7">Tap <strong>Cancel subscription</strong> at the bottom and follow the prompts.</li>
            </ol>
          </section>
        </div>

        <CancelRelatedGuides current="/cancel-tinder-gold" />
        <CancelPageFaq productName="Tinder Gold" />
        <CancelPageJsonLd productName="Tinder Gold" url="https://subveris.com/cancel-tinder-gold" />

        <section className="rounded-[32px] border border-emerald-500/20 bg-gradient-to-br from-emerald-600 via-emerald-500 to-cyan-600 p-8 text-white shadow-[0_25px_90px_-35px_rgba(5,150,105,0.6)]">
          <h2 className="text-3xl font-semibold tracking-tight">Stop hidden charges before they happen</h2>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-emerald-50">
            Keep Tinder Gold's renewal and purchase source clear; removing the app does not change the billing settings where you subscribed.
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
