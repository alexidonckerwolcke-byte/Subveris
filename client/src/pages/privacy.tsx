import React from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { CookieStorageDisclosure } from "@/components/cookie-storage-disclosure";

export default function Privacy() {
  return (
    <div className="container mx-auto max-w-4xl min-w-0 px-4 py-10 sm:px-6 sm:py-16">
      <div className="min-w-0 rounded-[2rem] bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 p-5 text-white shadow-2xl ring-1 ring-white/10 sm:p-10">
        <p className="text-xs uppercase tracking-[0.3em] text-slate-400">Privacy Policy</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight text-white">How Subveris protects your data</h1>
        <p className="mt-4 max-w-2xl text-base leading-7 text-slate-300">
          We use your information to identify subscription waste and provide optimization recommendations.
          This page explains what we collect, why we collect it, and the controls available to you.
        </p>
        <div className="mt-6 rounded-3xl border border-white/10 bg-white/5 p-5 text-sm text-slate-300 shadow-lg shadow-slate-950/20">
          Effective date: November 10, 2026
        </div>
      </div>

      <div className="mt-10 grid gap-6">
        <Card className="min-w-0 border border-border/80 shadow-xl">
          <CardHeader className="bg-background/80">
            <div>
              <CardTitle>Trusted data handling</CardTitle>
              <CardDescription>Clear rules for collection, storage, and use of personal information.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            <div>
              <h2 className="text-lg font-semibold">Data Controller</h2>
              <p className="mt-3 text-muted-foreground">
                The data controller and developer is <strong>Subveris</strong>.
                Our contact email is <a href="mailto:help.subveris@gmail.com" className="font-medium text-primary underline">help.subveris@gmail.com</a>.
                Subveris is the application and brand responsible for the processing described in this policy.
              </p>
            </div>

            <div>
              <h2 className="text-lg font-semibold">Introduction</h2>
              <p className="mt-3 text-muted-foreground">
                Subveris values your privacy. This policy explains what information we collect, how we use it, and how we store it safely.
              </p>
            </div>

            <div>
              <h2 className="text-lg font-semibold">Data We Collect</h2>
              <ul className="mt-3 space-y-2 text-muted-foreground list-disc pl-6">
                <li>Account information such as name and email when you sign up.</li>
                <li>Subscription details you enter manually and automatically detected subscriptions from our browser extension (website visits, Gmail receipts, CSV imports, and authentication cookies).</li>
                <li><strong>Google user data accessed through Gmail:</strong> when you connect Gmail, Subveris accesses Gmail messages and related metadata needed to identify subscription receipts, invoices, renewals, charges, service names, prices, currencies, and billing dates. Subveris does not access unrelated mailbox data beyond what is needed for this feature.</li>
                <li>Usage data from our browser extension including time spent on subscription service websites and zero-usage patterns.</li>
                <li>Billing and payment information for Premium purchases processed through Stripe.</li>
                <li><strong>Affiliate referrals, when tracking is enabled:</strong> an opaque first-party visitor token, referral code, click timestamp, and expiry when you open a creator referral link. Tracking is off by default and can be enabled or disabled on the Cookie Policy page. If you register or sign in with an eligible referral, the affiliate and referral timestamp are linked to your account. No IP address or device fingerprint is stored for affiliate attribution.</li>
                <li><strong>Marketing campaign links:</strong> links in our own posts and emails carry a campaign name (<code>utm_campaign</code>). When you open one, we add one to a daily visit count for that campaign; no cookie, visitor identifier or IP address is stored for this count. Only if you allowed Marketing on the Cookie Policy page, the campaign name is kept in your browser for up to 30 days, and if you create an account in that time we record which campaign you came from with your account. This record is deleted with your account.</li>
                <li><strong>Affiliate program records:</strong> creator application details, attributed registrations and payment references, commission amounts and statuses, and completed payout references where you participate as an approved creator.</li>
                <li>Technical and security data generated when you use the service, such as IP address and request information in server logs, error logs, and authentication/session identifiers. We do not use this policy to claim collection of browser or device data that is not described elsewhere in the service.</li>
                <li>Cookies and similar technologies used for authentication, security, preferences, and service operation.</li>
                <li>Limited technical and subscription-usage data necessary to provide, secure, and improve the app’s core subscription-management functionality.</li>
              </ul>
            </div>

            <div>
              <h2 className="text-lg font-semibold">Legal Bases</h2>
              <ul className="mt-3 space-y-2 text-muted-foreground list-disc pl-6">
                <li><strong>Contract performance:</strong> to create and maintain your account, provide subscription tracking and analytics, synchronize extension data, and deliver features you request.</li>
                <li><strong>Consent:</strong> to scan Gmail after you authorize Google OAuth. You can withdraw that consent by disconnecting Gmail in Settings; this does not affect processing that occurred before withdrawal.</li>
                <li><strong>Affiliate attribution:</strong> optional referral tracking is off until enabled in the Cookie Policy. When enabled, referral data is processed if you open a creator link. You can turn tracking off there; an attribution already locked to an account may remain in records needed to explain eligible payments and commissions. Separately, if you enter a creator code at checkout, your account is linked to that creator when you start the checkout; no cookie is used for this.</li>
                <li><strong>Product analytics:</strong> only with your consent to Analytics in the Cookie Policy. We use it to see which pages and features are used and where people get stuck, so we can improve Subveris. You can withdraw it there at any time.</li>
                <li><strong>Legitimate interests:</strong> to secure the service, prevent abuse, troubleshoot errors, and improve Subveris, balanced against your privacy rights.</li>
                <li><strong>Legal obligation:</strong> to retain or disclose information where required by tax, accounting, fraud-prevention, court, or other applicable legal requirements.</li>
              </ul>
            </div>

            <div>
              <h2 className="text-lg font-semibold">How We Use Your Data</h2>
              <p className="mt-3 text-muted-foreground">
                We use data only to provide and improve the core functionality of Subveris: to identify subscriptions, track usage,
                calculate recurring costs, and process payments. Google user data, including Gmail message content and metadata, is used
                only to find subscription-related information, create pending detection candidates, and improve the accuracy and functionality
                of the Gmail scanning feature you explicitly authorize. Detected candidates remain pending until you approve them.
                We do not use Google user data for advertising, profiling, credit decisions, lending, data brokerage, or unrelated analytics.
                We do not sell Google user data or use it to create advertising databases. We do not use Google user data to develop, improve,
                or train generalized or non-personalized artificial intelligence or machine-learning models.
                The use of raw or derived user data received from Google Workspace APIs will adhere to the Google User Data Policy,
                including the Limited Use requirements. Gmail-derived data is used only for the requesting user&apos;s personalized,
                user-facing subscription-detection and subscription-management features.
                We may share the minimum data needed with service providers that operate Subveris, such as Supabase for database and authentication
                services and Stripe for payment processing, solely to provide or improve Subveris features requested by you.
                When you use a creator code at checkout, or referral tracking is enabled and you open a creator link, we use the referral only to attribute an eligible new paying customer, calculate the configured commission, prevent duplicate or fraudulent credit, and maintain audit and payout records. Tracking is off by default and can be enabled or disabled on the Cookie Policy page. Affiliates receive only an anonymized referral reference and their own commission data, not your email, account credentials, payment method, or private subscription details.
              </p>
            </div>

            <div>
              <h2 className="text-lg font-semibold">Google User Data and Gmail Limited Use</h2>
              <p className="mt-3 text-muted-foreground">
                When you choose Connect Gmail, Subveris uses Google OAuth to access the Gmail account you authorize. The Gmail integration accesses message search results, message headers, message dates, sender information, subjects, and the limited message content needed to identify subscription receipts, invoices, renewals, charges, service names, prices, currencies, and billing dates. It does not access Gmail unless you authorize the connection, and it does not intentionally access unrelated messages.
              </p>
              <p className="mt-3 text-muted-foreground">
                Subveris uses this Google user data to provide the Gmail subscription discovery, tracking, renewal, cost, and account-management features you request. When AI recommendations are generated, Google Gemini receives selected fields from approved subscription records (service name, category, price, currency, billing frequency, recorded usage, and renewal timing) so it can consider related subscriptions. In family mode, when the family owner requests recommendations and family data sharing is enabled, this includes approved subscription and usage details for the owner and group members; the resulting recommendations are shown to the family owner. We do not send raw Gmail messages, email addresses, account identifiers, or credentials to Gemini. Gemini requests disable Interactions history storage, but Google may process prompts under the terms and data practices for the API project's billing tier; free-tier prompts may be used to improve Google products. Subveris does not use this information to train its own generalized models.
              </p>
              <p className="mt-3 text-muted-foreground">
                Extracted subscription information is stored with your Subveris account in Supabase so the application can show subscription candidates and user-approved subscriptions. Full Gmail message content is not intentionally retained after processing. Gmail OAuth credentials are stored only as needed for the authorized Gmail scan, are not sold or shared for unrelated purposes, and are deleted when you disconnect Gmail or delete your account. You can request deletion of Gmail-derived subscription data by deleting your account or contacting Subveris.
              </p>
              <p className="mt-3 text-muted-foreground">
                Google user data is disclosed only to Subveris personnel and service providers necessary to operate the requested feature, primarily Supabase for authentication, database storage, and hosted API functions. It is not sold, rented, or transferred to advertising networks or other unrelated third parties. All use and transfer of Google user data follows the Google User Data Policy, including the Limited Use requirements.
              </p>
            </div>

            <div>
              <h2 className="text-lg font-semibold">Browser Extension Data Collection</h2>
              <p className="mt-3 text-muted-foreground font-medium">What the Extension Collects</p>
              <ul className="mt-2 space-y-2 text-muted-foreground list-disc pl-6">
                <li><strong>Website Visits:</strong> We track when you visit subscription service websites (Netflix, Spotify, Adobe, etc.) and measure time spent on each site to understand your usage patterns.</li>
                <li><strong>Subscription checkout alerts:</strong> The extension locally checks page paths and limited visible text to determine whether a page appears to offer a recurring subscription and to infer the merchant and category. If an active subscription in the same category exists, it sends only the inferred merchant name, checkout page domain, and category to Subveris to check for overlap. It does not send page text, the full URL, form values, or payment details. The extension shows a warning and may email you no more than once per merchant every 24 hours.</li>
                <li><strong>Authentication Cookies:</strong> On first login, the extension may inspect authentication session cookies to identify active website sessions. Being logged into a website is not treated as proof that you pay for a subscription, and these session signals do not create or count a Subveris subscription by themselves.</li>
                <li><strong>Gmail Receipts:</strong> With your permission via OAuth, we scan your Gmail inbox for subscription-related emails (receipts, invoices, renewals) and extract service names and amounts. This scan runs periodically and we retain only the extracted subscription information, not the full email content.</li>
                <li><strong>CSV Imports:</strong> The extension automatically detects subscription list CSV files in your Downloads folder and parses them to extract subscription data.</li>
              </ul>
              <p className="mt-4 text-muted-foreground font-medium">How We Use Extension Data</p>
              <p className="mt-2 text-muted-foreground">
                Extension data is used to detect subscriptions, track usage, identify possible waste, and provide cost optimization recommendations. Gmail message content is processed to identify subscription services, prices, currencies, and renewal dates and is not intentionally stored as full email content. Extracted subscription candidates remain pending until you approve them. Only approved subscription records can be included in Gemini recommendation requests, as described above; raw Gmail message content is not sent. Subveris does not use this information for advertising, profiling, unrelated analytics, or training its own generalized AI/ML models.
              </p>
              <p className="mt-4 text-muted-foreground font-medium">Privacy & Control</p>
              <ul className="mt-2 space-y-2 text-muted-foreground list-disc pl-6">
                <li>Gmail scanning requires explicit OAuth authorization and can be disabled anytime in Settings → Connected Services.</li>
                <li>Deployed API requests use HTTPS. Database protection, backups, and encryption at rest depend on the Supabase project configuration and provider controls.</li>
                <li>Full extension tracking is enabled for authenticated Premium or Family plan users. Free tier users see a notice that full tracking is paused, although previously synced account data may remain until deleted.</li>
                <li>You can start an account export or deletion from account settings. The automated export currently includes your account fields, subscriptions, transactions, insights, plan record, notification preferences, family memberships, and calendar events. It does not include provider-held records or credentials.</li>
                <li>The account-deletion action removes application records for subscriptions, transactions, insights, billing-plan data, push subscriptions, notification preferences, family memberships, family-plan backups, family settings, owned family groups, and the public user record before deleting the Supabase Auth account. Contact us for records not covered by the automated action.</li>
              </ul>
            </div>

            <div>
              <h2 className="text-lg font-semibold">Third-Party Services</h2>
              <p className="mt-3 text-muted-foreground">
                We use Stripe to process payments and Supabase for authentication, database storage, and hosted API functions.
                Extension usage records are associated with your Subveris account rather than being anonymous. These providers process data
                under their own privacy terms. We do not transfer, disclose, or provide Google user data to third parties except to the
                limited service providers described below when necessary to provide or improve a Subveris feature requested by you.
              </p>
            </div>

            <div>
              <h2 className="text-lg font-semibold">Who Receives Your Data</h2>
              <ul className="mt-3 space-y-2 text-muted-foreground list-disc pl-6">
                <li>Subveris personnel only where access is necessary to operate, support, or secure the service.</li>
                <li><strong>Supabase:</strong> authentication, database hosting, backups, and hosted API infrastructure.</li>
                <li><strong>Stripe:</strong> payment processing, customer records, invoices, and subscription billing. Stripe receives the payment and billing information required to process your purchase.</li>
                <li><strong>PostHog (EU cloud):</strong> product analytics, only if you allow Analytics cookies. PostHog receives the pages you open, the buttons you click (without their text), basic device and browser information, and your Subveris account ID when you are signed in. It does not receive your email address, subscription details, payment details, or screen recordings.</li>
                <li><strong>Approved affiliates:</strong> receive a privacy-preserving referral reference and eligibility/commission status only. They do not receive your identity, account email, payment details, or subscription list.</li>
                <li><strong>Google:</strong> Gmail API access when you authorize Gmail scanning, and Gemini API processing of selected approved subscription fields to generate recommendations. No raw Gmail messages, account identifiers, or credentials are sent to Gemini.</li>
                <li>We do not sell or rent Google user data or use it for advertising, data brokerage, credit decisions, or lending. Gemini API data handling depends on the project's billing tier and Google's current terms; free-tier prompts may be used to improve Google products.</li>
              </ul>
            </div>

            <div>
              <h2 className="text-lg font-semibold">How We Store Data</h2>
              <p className="mt-3 text-muted-foreground">
                Your data is stored in Supabase Postgres. Google user data is transmitted over HTTPS/TLS and access is restricted to the
                Subveris service and authorized providers needed to operate the features you request. Gemini recommendation requests use the Interactions API with history storage disabled; provider-side processing and retention outside that history control follow Google's API terms and project tier. Stripe secret keys and Supabase service-role credentials are intended to remain
                in server-side environment variables and are not required by the browser. The extension stores its session token in browser
                extension storage so it can sync data, and that local storage should be protected by the browser account and device security.
              </p>
            </div>

            <div>
              <h2 className="text-lg font-semibold">Retention</h2>
              <ul className="mt-3 space-y-2 text-muted-foreground list-disc pl-6">
                <li>Account, subscription, and extension usage records are retained while your account is active. The account-deletion action removes the application-controlled records immediately; any temporary application copy under Subveris control is removed within 30 days, except where retention is required by law or necessary to resolve disputes.</li>
                <li>Gmail OAuth tokens are stored only for Gmail scanning and are deleted when you disconnect Gmail or delete your account. Extracted subscription details remain subject to the account retention period; full email content is not intentionally stored by the current Gmail integration.</li>
                <li>When you disconnect Gmail, Subveris stops future Gmail scans and deletes the stored Gmail OAuth token. You may request deletion of extracted Gmail-derived subscription data by contacting us or deleting your Subveris account. Current pending detection candidates are also removed through the account deletion process.</li>
                <li>Application-owned local cron logs and A/B event logs are pruned to retain no more than 30 days of entries. Supabase, hosting, and other provider-managed logs may have separate retention periods under their policies.</li>
                <li>Affiliate click events and expired attributions without commissions are removed after 24 months when retention cleanup runs; visitor-token hashes are cleared after attribution or expiry cleanup. Rejected/inactive application details are redacted after 24 months or on account deletion. Commission, refund/dispute, audit, and completed-payout records currently have no automated expiry and are retained indefinitely in version one. A jurisdiction-specific financial retention and purge schedule must be approved before real payouts are enabled.</li>
                <li>Supabase, Stripe, and Google may retain information under their own policies and legal obligations. This policy does not claim a 30-day deletion period for provider-managed backups or logs.</li>
              </ul>
            </div>

            <div>
              <h2 className="text-lg font-semibold">International Transfers</h2>
              <p className="mt-3 text-muted-foreground">
                Supabase, Stripe, Google, and other providers may process data outside the European Economic Area, including in the United States.
                The specific transfer mechanism and safeguards must be confirmed for each provider before publication. We will document an adequacy decision,
                the European Commission&apos;s Standard Contractual Clauses, or another lawful mechanism where it applies. You can request information about the applicable safeguards by contacting us.
              </p>
            </div>

            <div>
              <h2 className="text-lg font-semibold">Security</h2>
              <p className="mt-3 text-muted-foreground">
                We use HTTPS for deployed web and API traffic and rely on Supabase and Stripe security controls for hosted infrastructure.
                We use row-level security policies for user-owned database records where configured. No security system is infallible, so keep
                your account credentials private and report suspected unauthorized access promptly.
              </p>
            </div>

            <div>
              <h2 className="text-lg font-semibold">Your Rights</h2>
              <p className="mt-3 text-muted-foreground">
                Depending on applicable law, you may have the right to access your personal data, correct inaccurate data, request deletion,
                restrict processing, receive a portable copy, object to processing based on legitimate interests, and withdraw consent.
                You may also object to direct marketing at any time.
              </p>
              <p className="mt-3 text-muted-foreground">
                To exercise a right, email <a href="mailto:help.subveris@gmail.com" className="font-medium text-primary underline">help.subveris@gmail.com</a>
                from the address associated with your account and describe your request. We may ask for information needed to verify your identity.
                We will respond without undue delay and normally within one month. This period may be extended by up to two additional months for complex requests,
                and we will explain any extension. Account settings provide export and account-deletion actions, but the current automated export does not include every data category. Contact us for data not available through those actions.
              </p>
            </div>

            <CookieStorageDisclosure />

            <div>
              <h2 className="text-lg font-semibold">Complaints</h2>
              <p className="mt-3 text-muted-foreground">
                Contact us first so we can try to resolve your concern. You also have the right to lodge a complaint with the Belgian Data Protection Authority (GBA/APD):
                <a href="https://www.dataprotectionauthority.be" target="_blank" rel="noopener noreferrer" className="ml-1 font-medium text-primary underline">www.dataprotectionauthority.be</a>,
                Rue de la Presse 35, 1000 Brussels, Belgium, <a href="mailto:contact@apd-gba.be" className="ml-1 font-medium text-primary underline">contact@apd-gba.be</a>, +32 (0)2 274 48 00.
              </p>
            </div>

            <div>
              <h2 className="text-lg font-semibold">Changes to This Policy</h2>
              <p className="mt-3 text-muted-foreground">
                We may update this policy to reflect changes in the service, law, or our data practices. We will publish the revised policy here,
                update the effective date, and provide additional notice through the service or email when a change materially affects your rights.
              </p>
            </div>

            <div className="text-sm text-muted-foreground">
              This policy describes the current intended processing of personal data by Subveris. We may update this policy occasionally and post the
              revised effective date here.
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
