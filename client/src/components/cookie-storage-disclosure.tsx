import { CookieSettingsLink } from "@/components/cookie-consent";

export function CookieStorageDisclosure() {
  return (
    <section className="space-y-5" aria-labelledby="cookie-storage-heading">
      <div>
        <h2 id="cookie-storage-heading" className="text-lg font-semibold">What Subveris stores</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          The website uses browser storage listed below. Necessary storage is always on. Analytics and Marketing stay off unless you choose them. You can change your choice at any time using <CookieSettingsLink className="font-medium text-primary underline" />.
        </p>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          The website client does not explicitly set first-party cookies. Authentication and preferences are stored in local or session storage as listed here. Google and Stripe may use their own technologies when you choose their services.
        </p>
      </div>

      <div>
        <h3 className="font-semibold">Necessary</h3>
        <ul className="mt-2 list-disc space-y-1 pl-6 text-sm leading-6 text-muted-foreground">
          <li><code>supabase.auth.token</code> and Supabase PKCE verifier keys (<code>supabase.auth.token-code-verifier</code>, flow verifier keys, and flow index) keep login and OAuth secure.</li>
          <li>Session storage keys <code>subveris.session.id</code> and <code>subveris.csrf.token</code> support protected API requests; <code>subveris.auth.returnTo</code> preserves a safe login destination.</li>
          <li>Session storage key <code>subveris-preload-recovery</code> stores a temporary asset-recovery timestamp for the current tab.</li>
          <li><code>subveris.cookie-consent</code> stores your necessary/analytics/marketing choices and the time you made them, so we can honor them and ask again after 12 months.</li>
        </ul>
      </div>

      <div>
        <h3 className="font-semibold">Analytics (optional)</h3>
        <ul className="mt-2 list-disc space-y-1 pl-6 text-sm leading-6 text-muted-foreground">
          <li><code>abmeta:${"{experiment}"}</code> stores an A/B variant for subscription cancellation guides.</li>
          <li><code>abmeta:reported:${"{experiment}"}</code> prevents duplicate first-party A/B impression reports to Subveris. Conversion events are also sent to Subveris.</li>
          <li>PostHog product analytics (EU cloud): after you allow Analytics, PostHog stores an anonymous visitor ID and session information in a cookie and local storage whose names start with <code>ph_</code>, and records which pages you open and which buttons you click. The text of what you click (such as subscription names and prices) is not recorded, and no screen recordings are made. When you are signed in, events are linked to your account ID, not your email address.</li>
          <li>Until you allow Analytics, cancellation guides use their default content; no A/B assignment is stored and no A/B event is sent. The PostHog script is part of the site but records nothing and stores nothing in your browser. Withdrawing Analytics deletes PostHog&apos;s browser storage and stops recording.</li>
        </ul>
      </div>

      <div>
        <h3 className="font-semibold">Marketing (optional)</h3>
        <ul className="mt-2 list-disc space-y-1 pl-6 text-sm leading-6 text-muted-foreground">
          <li><code>subveris.affiliate.trackingEnabled</code> mirrors the current Marketing consent. The legacy <code>subveris.affiliate.trackingDisabled</code> value may be read for compatibility and is cleared when consent changes; the consent controls are now the source of the choice.</li>
          <li><code>subveris.affiliate.visitor</code> and <code>subveris.affiliate.expiresAt</code> are created only after Marketing consent and an eligible referral link visit. The visitor token is used for first-party affiliate attribution and expires according to the referral window.</li>
          <li><code>subveris.campaign</code> is created only after Marketing consent, when you open a Subveris campaign link (a link with <code>utm_campaign=mkt-…</code>). It holds the campaign name and the time of the visit for up to 30 days. If you create an account in that time, the campaign is linked to your new account once and the value is removed.</li>
          <li>Rejecting or withdrawing Marketing removes the local referral token, expiry and campaign value and stops future referral and campaign capture.</li>
        </ul>
      </div>

      <div>
        <h3 className="font-semibold">Preferences you choose</h3>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          These values support choices or features you use. They are not used for analytics or advertising:
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-6 text-sm leading-6 text-muted-foreground">
          <li>Theme: <code>theme</code>, <code>theme-guest</code>, and <code>theme-${"{userId}"}</code>.</li>
          <li>Currency: <code>subveris-currency-guest</code>, <code>subveris-currency-${"{userId}"}</code> and <code>subveris-currency-pending-${"{userId}"}</code> (a choice not yet saved to your account).</li>
          <li>Savings goals: <code>subveris-savings-goal-${"{currency}"}</code>, the user/family variants ending in <code>-user-${"{userId}"}</code> or <code>-family-${"{familyId}"}</code>, and their legacy <code>-usd</code> and unqualified goal keys.</li>
          <li>Dismissed family notices: <code>family-owner-banner-hidden</code> and <code>family-member-banner-hidden</code>.</li>
          <li>Tutorial and signup flow state: <code>tutorialCompleted</code>, <code>showTutorial</code>, <code>justSignedUp</code>, <code>postSignupPlan</code>, <code>postSignupSetup2FA</code>, and <code>postSignupFlowCompleted</code>.</li>
          <li>Family view cache: <code>subveris-family-group:${"{userId}"}</code> and <code>subveris-family-mode:${"{userId}"}:${"{familyId}"}</code>.</li>
          <li>Account and interface cache: <code>subveris-plan:${"{userId}"}</code>, <code>subveris.password-configured:${"{userId}"}</code>, <code>supabaseUserUUID</code>, <code>subverisApiUrl</code>, and <code>subveris.account-time-zone</code>.</li>
          <li>Tab-only state: <code>subveris.query-cache.v1:${"{userId}"}</code> caches successful account API responses for the current tab; <code>downgradeRedirect</code> carries a one-time plan message. <code>staleBuildReloadAttempts</code> is only used on the local development port.</li>
        </ul>
      </div>

      <div>
        <h3 className="font-semibold">Browser extension storage and cookie access</h3>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Extension storage is separate from this website&apos;s consent settings. The installed extension stores its authentication/session state, account and plan status, detected subscription and usage data, scan status, and (if separately authorized) Gmail scan state. On sign-in, eligible Premium or Family accounts currently trigger a one-time cookie session scan without a separate in-extension notice. The extension reads cookie names and values locally to find session-like matches, then sends matching domain names, the scan source, and scan time to Subveris—not cookie names or values. When checking a supported service page, it reads cookie names for that domain and returns only whether a matching session cookie exists. This extension behavior is not controlled by the website banner.
        </p>
      </div>

      <div>
        <h3 className="font-semibold">Third-party services</h3>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Subveris does not load advertising scripts. PostHog (EU cloud) provides product analytics only after you allow Analytics. Supabase provides login and application services. Google is contacted when you authorize OAuth/Gmail features. Stripe may use its own storage on Stripe-hosted checkout pages after you choose to open checkout; those provider-controlled technologies follow the provider&apos;s policies.
        </p>
      </div>
    </section>
  );
}
