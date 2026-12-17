import fs from "node:fs";
import path from "node:path";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { AuthProvider } from "../client/src/lib/auth-context";
import { CurrencyProvider } from "../client/src/lib/currency-context";
import { PageMetaCollectorContext, type PageMetaParams } from "../client/src/lib/usePageMeta";
import { SubscriptionProvider } from "../client/src/lib/subscription-context";
import { TooltipProvider } from "../client/src/components/ui/tooltip";
import { CookieConsentProvider } from "../client/src/components/cookie-consent";
import HomePage from "../client/src/pages/home";
import PricingPage from "../client/src/pages/pricing";
import BestSubscriptionTrackersPage from "../client/src/pages/best-subscription-trackers";
import WhySubverisPage from "../client/src/pages/why-subveris";
import DocsPage from "../client/src/pages/docs";
import SupportPage from "../client/src/pages/support";
import { ContactPage } from "../client/src/pages/contact";
import PrivacyPage from "../client/src/pages/privacy";
import TermsPage from "../client/src/pages/terms";
import SecurityPage from "../client/src/pages/security";
import CancelAdobePage from "../client/src/pages/cancel-adobe";
import CancelAmazonPrimePage from "../client/src/pages/cancel-amazon-prime";
import CancelAudiblePage from "../client/src/pages/cancel-audible";
import CancelCanvaPage from "../client/src/pages/cancel-canva-pro";
import CancelDisneyPlusPage from "../client/src/pages/cancel-disney-plus";
import CancelDuolingoPage from "../client/src/pages/cancel-duolingo";
import CancelHBOMaxPage from "../client/src/pages/cancel-hbo-max";
import CancelHelloFreshPage from "../client/src/pages/cancel-hellofresh";
import CancelICloudPage from "../client/src/pages/cancel-icloud";
import CancelLinkedInPremiumPage from "../client/src/pages/cancel-linkedin-premium";
import CancelMicrosoft365Page from "../client/src/pages/cancel-microsoft-365";
import CancelNetflixPage from "../client/src/pages/cancel-netflix";
import CancelNordVPNPage from "../client/src/pages/cancel-nordvpn";
import CancelPlayStationPlusPage from "../client/src/pages/cancel-playstation-plus";
import CancelReadlyPage from "../client/src/pages/cancel-readly";
import CancelSpotifyPage from "../client/src/pages/cancel-spotify";
import CancelTinderGoldPage from "../client/src/pages/cancel-tinder-gold";
import CancelViaplayPage from "../client/src/pages/cancel-viaplay";
import CancelXboxGamePassPage from "../client/src/pages/cancel-xbox-game-pass";
import CancelYouTubePremiumPage from "../client/src/pages/cancel-youtube-premium";
import NotFoundPage from "../client/src/pages/not-found";
import { CancelGuidePage, type CancelGuide } from "../client/src/components/cancel-guide-layout";
import { ChargedAfterCancellingPage, AppleBillChargePage, FreeTrialChargedPage, UnknownSubscriptionChargePage, SepaDirectDebitRefundPage } from "../client/src/pages/subscription-problem-guides";
import { questionGuidePage } from "../client/src/pages/question-guides";
import { QUESTION_GUIDE_PATHS } from "../client/src/content/question-paths";
import { CancelSubscriptionsHubPage, CancelIPhoneSubscriptionsPage, CancelGooglePlaySubscriptionPage, CancelPayPalAutomaticPaymentPage, FindAllSubscriptionsPage, CancelChatGPTPlusPage } from "../client/src/pages/cancellation-guides-new";

const publicPages = new Map<string, React.ComponentType>([
  ["/", HomePage],
  ["/pricing", PricingPage],
  ["/best-subscription-trackers", BestSubscriptionTrackersPage],
  ["/why-subveris", WhySubverisPage],
  ["/docs", DocsPage],
  ["/support", SupportPage],
  ["/contact", ContactPage],
  ["/privacy", PrivacyPage],
  ["/terms", TermsPage],
  ["/security", SecurityPage],
  ["/cancel-subscriptions", CancelSubscriptionsHubPage],
  ["/cancel-subscriptions-iphone", CancelIPhoneSubscriptionsPage],
  ["/cancel-google-play-subscription", CancelGooglePlaySubscriptionPage],
  ["/cancel-paypal-automatic-payment", CancelPayPalAutomaticPaymentPage],
  ["/find-all-my-subscriptions", FindAllSubscriptionsPage],
  ["/cancel-chatgpt-plus", CancelChatGPTPlusPage],
  ["/charged-after-cancelling-subscription", ChargedAfterCancellingPage],
  ["/apple-com-bill-charge", AppleBillChargePage],
  ["/free-trial-charged-refund", FreeTrialChargedPage],
  ["/unknown-subscription-charge", UnknownSubscriptionChargePage],
  ["/sepa-direct-debit-refund", SepaDirectDebitRefundPage],
  ...QUESTION_GUIDE_PATHS.map((path): [string, React.ComponentType] => [path, questionGuidePage(path)]),
  ["/cancel-adobe", CancelAdobePage],
  ["/cancel-amazon-prime", CancelAmazonPrimePage],
  ["/cancel-audible", CancelAudiblePage],
  ["/cancel-canva-pro", CancelCanvaPage],
  ["/cancel-disney-plus", CancelDisneyPlusPage],
  ["/cancel-duolingo", CancelDuolingoPage],
  ["/cancel-hbo-max", CancelHBOMaxPage],
  ["/cancel-hellofresh", CancelHelloFreshPage],
  ["/cancel-icloud", CancelICloudPage],
  ["/cancel-linkedin-premium", CancelLinkedInPremiumPage],
  ["/cancel-microsoft-365", CancelMicrosoft365Page],
  ["/cancel-netflix", CancelNetflixPage],
  ["/cancel-nordvpn", CancelNordVPNPage],
  ["/cancel-playstation-plus", CancelPlayStationPlusPage],
  ["/cancel-readly", CancelReadlyPage],
  ["/cancel-spotify", CancelSpotifyPage],
  ["/cancel-tinder-gold", CancelTinderGoldPage],
  ["/cancel-viaplay", CancelViaplayPage],
  ["/cancel-xbox-game-pass", CancelXboxGamePassPage],
  ["/cancel-youtube-premium", CancelYouTubePremiumPage],
]);

// Guides written by the marketing SEO agent: one JSON file each (see scripts/generated-guides.ts).
const generatedDir = path.join(process.cwd(), "client/src/content/generated-guides");
for (const file of fs.existsSync(generatedDir) ? fs.readdirSync(generatedDir).filter((name) => /^cancel-[a-z0-9-]+\.json$/.test(name)).sort() : []) {
  const guide = JSON.parse(fs.readFileSync(path.join(generatedDir, file), "utf8")) as CancelGuide;
  if (publicPages.has(guide.path)) throw new Error(`Generated guide ${file} uses a path that already has a page: ${guide.path}`);
  publicPages.set(guide.path, () => <CancelGuidePage guide={guide} />);
}

function renderPage(path: string, Page: React.ComponentType) {
  let pageMeta: PageMetaParams | null = null;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const staticLocation = () => [path, () => {}] as const;

  const markup = renderToStaticMarkup(
    <Router hook={staticLocation}>
      <CookieConsentProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <CurrencyProvider>
              <SubscriptionProvider>
                <TooltipProvider>
                  <PageMetaCollectorContext.Provider value={(meta) => { pageMeta = meta; }}>
                    <Page />
                  </PageMetaCollectorContext.Provider>
                </TooltipProvider>
              </SubscriptionProvider>
            </CurrencyProvider>
          </AuthProvider>
        </QueryClientProvider>
      </CookieConsentProvider>
    </Router>,
  );

  return { markup, pageMeta };
}

export function getPublicPagePaths() {
  return [...publicPages.keys()];
}

export function renderPublicPage(path: string) {
  const Page = publicPages.get(path);
  if (!Page) throw new Error(`No prerender component registered for ${path}`);
  return renderPage(path, Page);
}

export function renderNotFound(path: string) {
  return renderPage(path, NotFoundPage);
}