import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CookieSettingsLink } from "@/components/cookie-consent";
import { CookieStorageDisclosure } from "@/components/cookie-storage-disclosure";

export default function Cookies() {
  return (
    <div className="container mx-auto max-w-4xl px-6 py-16">
      <header className="rounded-2xl border border-slate-200 bg-slate-950 p-8 text-white">
        <p className="text-xs uppercase tracking-[0.3em] text-slate-400">Cookie Policy</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight">Cookies and browser storage</h1>
        <p className="mt-4 max-w-2xl text-base leading-7 text-slate-300">
          This page explains the cookies and browser storage used by the Subveris website and extension.
        </p>
        <p className="mt-5 text-sm text-slate-300">Last updated: December 4, 2026</p>
      </header>

      <Card className="mt-8 border border-border/80 shadow-sm">
        <CardHeader>
          <CardTitle>Storage and consent</CardTitle>
          <CardDescription>
            Necessary storage is always active. Analytics and Marketing are optional and off until you choose them.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-8">
          <CookieStorageDisclosure />

          <section>
            <h2 className="text-lg font-semibold">Managing your choice</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Your choice is saved with a timestamp and remains valid for 12 months. You can reopen the settings at any time:
            </p>
            <CookieSettingsLink className="mt-3 inline-flex min-h-10 items-center rounded-md bg-[#1769d2] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0759bf]" />
          </section>

          <section>
            <h2 className="text-lg font-semibold">Provider technologies</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              When you choose to sign in with Google or continue to Stripe-hosted checkout, those providers may process data or use storage on their own services. Their technologies are governed by their own notices and settings. See the{" "}
              <a className="text-primary underline" href="https://supabase.com/privacy" target="_blank" rel="noopener noreferrer">Supabase Privacy Policy</a>,{" "}
              <a className="text-primary underline" href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google Privacy Policy</a>, and{" "}
              <a className="text-primary underline" href="https://stripe.com/privacy" target="_blank" rel="noopener noreferrer">Stripe Privacy Center</a>.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">Browser controls and questions</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              You can view, block, or delete site data in your browser settings. Blocking necessary storage may prevent login or core features from working. For questions, email{" "}
              <a className="font-medium text-primary underline" href="mailto:help.subveris@gmail.com">help.subveris@gmail.com</a>.
            </p>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
