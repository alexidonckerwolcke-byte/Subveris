import { Switch, Route, Link, Redirect } from "wouter";
import { useState, useEffect, lazy, Suspense } from "react";
import { generatedGuideLinks } from "@/content/generated-guides";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "./components/ui/tooltip.js";
import { SidebarProvider, SidebarTrigger } from "./components/ui/sidebar.js";
import { AppSidebar } from "./components/app-sidebar.js";
import { ThemeToggle } from "./components/theme-toggle.js";
import { QUESTION_GUIDE_PATHS } from "@/content/question-paths";
import { SubscriptionProvider } from "@/lib/subscription-context";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { GuidedTour } from "./components/guided-tour.js";
import { PostSignupFlow } from "./components/post-signup-flow.js";
import { FeedbackPrompt } from "./components/feedback-prompt.js";
import { openFeedbackDialog } from "@/lib/feedback-prompt";
import { MFAChallengeModal } from "./components/mfa-challenge-modal.js";
import { Button } from "./components/ui/button.js";
import { useLocation } from "wouter";
import { CurrencyProvider } from "@/lib/currency-context";
import { ErrorBoundary } from "./components/error-boundary.js";
import { AffiliateReferralCapture } from "./components/affiliate-referral-capture";
import { CampaignCapture } from "./components/campaign-capture";
import { AnalyticsIdentity } from "./components/analytics-identity";
import { CookieConsentProvider, useCookieConsent } from "./components/cookie-consent";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "./components/ui/dropdown-menu.js";
import { Avatar, AvatarFallback, AvatarImage } from "./components/ui/avatar.js";
import React from "react";

const NotFound = lazy(() => import("./pages/not-found.js"));
const Dashboard = lazy(() => import("./pages/dashboard.js"));
const Subscriptions = lazy(() => import("./pages/subscriptions.js"));
const DetectedSubscriptions = lazy(() => import("./pages/detected-subscriptions.js"));
const Savings = lazy(() => import("./pages/savings.js"));
const UsagePage = lazy(() => import("./pages/usage.js"));
const SavingsEnginePage = lazy(() => import("./pages/savings-engine.js"));
const ScoresPage = lazy(() => import("./pages/scores.js"));
const PriceWatchPage = lazy(() => import("./pages/price-watch.js"));
const AssistantPage = lazy(() => import("./pages/assistant.js"));
const PilotPage = lazy(() => import("./pages/pilot.js"));
const FamilyInsightsPage = lazy(() => import("./pages/family-insights.js"));
const Settings = lazy(() => import("./pages/settings.js"));
const Pricing = lazy(() => import("./pages/pricing.js"));
const AffiliatePage = lazy(() => import("./pages/affiliate.js"));
const AffiliateAdminPage = lazy(() => import("./pages/affiliate-admin.js"));
const MarketingAdminPage = lazy(() => import("./pages/marketing-admin.js"));
const EmailUnsubscribePage = lazy(() => import("./pages/email-unsubscribe.js"));
const MarketingStopPage = lazy(() => import("./pages/marketing-stop.js"));
const MarketingApprovePage = lazy(() => import("./pages/marketing-approve.js"));
const MarketingOAuthCallbackPage = lazy(() => import("./pages/marketing-admin.js").then((module) => ({ default: module.MarketingOAuthCallbackPage })));
const Support = lazy(() => import("./pages/support.js"));
const Files = lazy(() => import("./pages/files.js"));
const HomePage = lazy(() => import("./pages/home.js"));
const BestSubscriptionTrackersPage = lazy(() => import("./pages/best-subscription-trackers.js"));
const WhySubverisPage = lazy(() => import("./pages/why-subveris.js"));
const WhySubverisRedirect = lazy(() => import("./pages/why-subveris-redirect.js"));
const Privacy = lazy(() => import("./pages/privacy.js"));
const Login = lazy(() => import("./pages/login.js"));
const Cookies = lazy(() => import("./pages/cookies.js"));
const CancelNetflixPage = lazy(() => import("./pages/cancel-netflix.js"));
const CancelAmazonPrimePage = lazy(() => import("./pages/cancel-amazon-prime.js"));
const CancelSpotifyPage = lazy(() => import("./pages/cancel-spotify.js"));
const CancelAdobePage = lazy(() => import("./pages/cancel-adobe.js"));
const CancelHelloFreshPage = lazy(() => import("./pages/cancel-hellofresh.js"));
const CancelDisneyPlusPage = lazy(() => import("./pages/cancel-disney-plus.js"));
const CancelYouTubePremiumPage = lazy(() => import("./pages/cancel-youtube-premium.js"));
const CancelICloudPage = lazy(() => import("./pages/cancel-icloud.js"));
const CancelXboxGamePassPage = lazy(() => import("./pages/cancel-xbox-game-pass.js"));
const CancelPlayStationPlusPage = lazy(() => import("./pages/cancel-playstation-plus.js"));
const CancelHBOMaxPage = lazy(() => import("./pages/cancel-hbo-max.js"));
const CancelViaplayPage = lazy(() => import("./pages/cancel-viaplay.js"));
const CancelTinderGoldPage = lazy(() => import("./pages/cancel-tinder-gold.js"));
const CancelDuolingoPage = lazy(() => import("./pages/cancel-duolingo.js"));
const CancelMicrosoft365Page = lazy(() => import("./pages/cancel-microsoft-365.js"));
const CancelCanvaProPage = lazy(() => import("./pages/cancel-canva-pro.js"));
const CancelLinkedInPremiumPage = lazy(() => import("./pages/cancel-linkedin-premium.js"));
const CancelNordVPNPage = lazy(() => import("./pages/cancel-nordvpn.js"));
const CancelAudiblePage = lazy(() => import("./pages/cancel-audible.js"));
const CancelReadlyPage = lazy(() => import("./pages/cancel-readly.js"));
const CancelCustomPage = lazy(() => import("./pages/cancel-custom.js"));
const GeneratedGuidePage = lazy(() => import("./pages/generated-guide.js"));
const Terms = lazy(() => import("./pages/terms.js"));
const Security = lazy(() => import("./pages/security.js"));
const AuthCallback = lazy(() => import("./pages/auth-callback.js"));
const FamilyCalendar = lazy(() => import("./pages/family-calendar.js"));
const Calendar = lazy(() => import("./pages/calendar.js"));
const FamilySharingPage = lazy(() => import("./pages/family-sharing.js"));
const DocsPage = lazy(() => import("./pages/docs.js"));
const CancelSubscriptionsHubPage = lazy(() => import("./pages/cancellation-guides-new.js").then(m => ({ default: m.CancelSubscriptionsHubPage })));
const CancelIPhoneSubscriptionsPage = lazy(() => import("./pages/cancellation-guides-new.js").then(m => ({ default: m.CancelIPhoneSubscriptionsPage })));
const CancelGooglePlaySubscriptionPage = lazy(() => import("./pages/cancellation-guides-new.js").then(m => ({ default: m.CancelGooglePlaySubscriptionPage })));
const CancelPayPalAutomaticPaymentPage = lazy(() => import("./pages/cancellation-guides-new.js").then(m => ({ default: m.CancelPayPalAutomaticPaymentPage })));
const FindAllSubscriptionsPage = lazy(() => import("./pages/cancellation-guides-new.js").then(m => ({ default: m.FindAllSubscriptionsPage })));
const CancelChatGPTPlusPage = lazy(() => import("./pages/cancellation-guides-new.js").then(m => ({ default: m.CancelChatGPTPlusPage })));
const ChargedAfterCancellingPage = lazy(() => import("./pages/subscription-problem-guides.js").then(m => ({ default: m.ChargedAfterCancellingPage })));
const AppleBillChargePage = lazy(() => import("./pages/subscription-problem-guides.js").then(m => ({ default: m.AppleBillChargePage })));
const FreeTrialChargedPage = lazy(() => import("./pages/subscription-problem-guides.js").then(m => ({ default: m.FreeTrialChargedPage })));
const UnknownSubscriptionChargePage = lazy(() => import("./pages/subscription-problem-guides.js").then(m => ({ default: m.UnknownSubscriptionChargePage })));
const SepaDirectDebitRefundPage = lazy(() => import("./pages/subscription-problem-guides.js").then(m => ({ default: m.SepaDirectDebitRefundPage })));
const QuestionGuidePage = lazy(() => import("./pages/question-guides.js"));
const ContactPage = lazy(async () => {
  const mod = await import("./pages/contact.js");
  return { default: mod.ContactPage };
});

function PublicPricingPage() {
  return (
    <SubscriptionProvider>
      <Pricing />
    </SubscriptionProvider>
  );
}

function Router({ user }: { user: any }) {
  const authRoutes = [
    <Route key="dashboard" path="/" component={Dashboard} />,
    <Route key="dashboard-alt" path="/dashboard" component={Dashboard} />,
    <Route key="subscriptions" path="/subscriptions" component={Subscriptions} />,
    <Route key="detected-subscriptions" path="/detected-subscriptions" component={DetectedSubscriptions} />,
    // Merged into the intelligence pages: old links and bookmarks keep working.
    <Route key="insights" path="/insights"><Redirect to="/usage" replace /></Route>,
    <Route key="cost-optimizer" path="/cost-optimizer"><Redirect to="/savings-engine" replace /></Route>,
    <Route key="savings" path="/savings" component={Savings} />,
    <Route key="usage" path="/usage" component={UsagePage} />,
    <Route key="savings-engine" path="/savings-engine" component={SavingsEnginePage} />,
    <Route key="scores" path="/scores" component={ScoresPage} />,
    <Route key="price-watch" path="/price-watch" component={PriceWatchPage} />,
    <Route key="assistant" path="/assistant" component={AssistantPage} />,
    <Route key="pilot" path="/pilot" component={PilotPage} />,
    <Route key="family-insights" path="/family-insights" component={FamilyInsightsPage} />,
    <Route key="calendar" path="/calendar" component={Calendar} />,
    <Route key="family-sharing" path="/family-sharing" component={FamilySharingPage} />,
    <Route key="family-calendar" path="/family-calendar" component={FamilyCalendar} />,
    <Route key="settings" path="/settings" component={Settings} />,
    <Route key="pricing" path="/pricing" component={Pricing} />,
    <Route key="affiliate" path="/affiliate" component={AffiliatePage} />,
    <Route key="affiliate-admin" path="/affiliate/admin" component={AffiliateAdminPage} />,
    <Route key="marketing-admin" path="/marketing" component={MarketingAdminPage} />,
    <Route key="marketing-oauth-callback" path="/marketing/oauth/callback" component={MarketingOAuthCallbackPage} />,
    <Route key="email-unsubscribe" path="/email/unsubscribe" component={EmailUnsubscribePage} />,
    <Route key="marketing-stop" path="/marketing/stop" component={MarketingStopPage} />,
    <Route key="marketing-approve" path="/marketing/approve" component={MarketingApprovePage} />,
    <Route key="privacy" path="/privacy" component={Privacy} />,
    <Route key="login" path="/login" component={Login} />,
    <Route key="cookies" path="/cookies" component={Cookies} />,
    <Route key="terms" path="/terms" component={Terms} />,
    <Route key="security" path="/security" component={Security} />,
    <Route key="contact" path="/contact" component={ContactPage} />,
    <Route key="docs" path="/docs" component={DocsPage} />,
    <Route key="best-subscription-trackers" path="/best-subscription-trackers" component={BestSubscriptionTrackersPage} />,
    <Route key="why-subveris" path="/why-subveris" component={WhySubverisPage} />,
    <Route key="why-subveris-old" path="/why-subveris-best-subscription-manager" component={WhySubverisRedirect} />,
    <Route key="subscription-manager-review" path="/subscription-manager-review" component={WhySubverisRedirect} />,
    <Route key="cancel-subscriptions" path="/cancel-subscriptions" component={CancelSubscriptionsHubPage} />,
    <Route key="cancel-iphone" path="/cancel-subscriptions-iphone" component={CancelIPhoneSubscriptionsPage} />,
    <Route key="cancel-google-play" path="/cancel-google-play-subscription" component={CancelGooglePlaySubscriptionPage} />,
    <Route key="cancel-paypal" path="/cancel-paypal-automatic-payment" component={CancelPayPalAutomaticPaymentPage} />,
    <Route key="find-subscriptions" path="/find-all-my-subscriptions" component={FindAllSubscriptionsPage} />,
    <Route key="cancel-chatgpt" path="/cancel-chatgpt-plus" component={CancelChatGPTPlusPage} />,
    <Route key="charged-after-cancelling" path="/charged-after-cancelling-subscription" component={ChargedAfterCancellingPage} />,
    <Route key="apple-com-bill" path="/apple-com-bill-charge" component={AppleBillChargePage} />,
    <Route key="free-trial-refund" path="/free-trial-charged-refund" component={FreeTrialChargedPage} />,
    <Route key="unknown-charge" path="/unknown-subscription-charge" component={UnknownSubscriptionChargePage} />,
    <Route key="sepa-refund" path="/sepa-direct-debit-refund" component={SepaDirectDebitRefundPage} />,
    ...QUESTION_GUIDE_PATHS.map((path) => <Route key={path} path={path} component={QuestionGuidePage} />),
    <Route key="cancel-netflix" path="/cancel-netflix" component={CancelNetflixPage} />,
    <Route key="cancel-amazon-prime" path="/cancel-amazon-prime" component={CancelAmazonPrimePage} />,
    <Route key="cancel-spotify" path="/cancel-spotify" component={CancelSpotifyPage} />,
    <Route key="cancel-adobe" path="/cancel-adobe" component={CancelAdobePage} />,
    <Route key="cancel-hellofresh" path="/cancel-hellofresh" component={CancelHelloFreshPage} />,
    <Route key="cancel-disney-plus" path="/cancel-disney-plus" component={CancelDisneyPlusPage} />,
    <Route key="cancel-youtube-premium" path="/cancel-youtube-premium" component={CancelYouTubePremiumPage} />,
    <Route key="cancel-icloud" path="/cancel-icloud" component={CancelICloudPage} />,
    <Route key="cancel-xbox-game-pass" path="/cancel-xbox-game-pass" component={CancelXboxGamePassPage} />,
    <Route key="cancel-playstation-plus" path="/cancel-playstation-plus" component={CancelPlayStationPlusPage} />,
    <Route key="cancel-hbo-max" path="/cancel-hbo-max" component={CancelHBOMaxPage} />,
    <Route key="cancel-viaplay" path="/cancel-viaplay" component={CancelViaplayPage} />,
    <Route key="cancel-tinder-gold" path="/cancel-tinder-gold" component={CancelTinderGoldPage} />,
    <Route key="cancel-duolingo" path="/cancel-duolingo" component={CancelDuolingoPage} />,
    <Route key="cancel-microsoft-365" path="/cancel-microsoft-365" component={CancelMicrosoft365Page} />,
    <Route key="cancel-canva-pro" path="/cancel-canva-pro" component={CancelCanvaProPage} />,
    <Route key="cancel-linkedin-premium" path="/cancel-linkedin-premium" component={CancelLinkedInPremiumPage} />,
    <Route key="cancel-nordvpn" path="/cancel-nordvpn" component={CancelNordVPNPage} />,
    <Route key="cancel-audible" path="/cancel-audible" component={CancelAudiblePage} />,
    <Route key="cancel-readly" path="/cancel-readly" component={CancelReadlyPage} />,
    <Route key="cancel-custom" path="/cancel-custom" component={CancelCustomPage} />,
    ...generatedGuideLinks.map((link) => <Route key={link.href} path={link.href} component={GeneratedGuidePage} />),
    <Route key="support" path="/support" component={Support} />,
    <Route key="files" path="/files" component={Files} />,
    <Route key="auth-callback" path="/auth/callback" component={AuthCallback} />,
    <Route key="auth-callback-trailing" path="/auth/callback/" component={AuthCallback} />,
    <Route key="not-found" path="*" component={NotFound} />,
  ];

  const publicRoutes = [
    <Route key="home" path="/" component={HomePage} />,
    <Route key="pricing" path="/pricing" component={PublicPricingPage} />,
    <Route key="affiliate" path="/affiliate" component={AffiliatePage} />,
    <Route key="affiliate-admin" path="/affiliate/admin" component={AffiliateAdminPage} />,
    <Route key="marketing-admin" path="/marketing" component={MarketingAdminPage} />,
    <Route key="marketing-oauth-callback" path="/marketing/oauth/callback" component={MarketingOAuthCallbackPage} />,
    <Route key="email-unsubscribe" path="/email/unsubscribe" component={EmailUnsubscribePage} />,
    <Route key="marketing-stop" path="/marketing/stop" component={MarketingStopPage} />,
    <Route key="marketing-approve" path="/marketing/approve" component={MarketingApprovePage} />,
    <Route key="support" path="/support" component={Support} />,
    <Route key="login" path="/login" component={Login} />,
    <Route key="privacy" path="/privacy" component={Privacy} />,
    <Route key="cookies" path="/cookies" component={Cookies} />,
    <Route key="terms" path="/terms" component={Terms} />,
    <Route key="security" path="/security" component={Security} />,
    <Route key="contact" path="/contact" component={ContactPage} />,
    <Route key="docs" path="/docs" component={DocsPage} />,
    <Route key="best-subscription-trackers" path="/best-subscription-trackers" component={BestSubscriptionTrackersPage} />,
    <Route key="why-subveris" path="/why-subveris" component={WhySubverisPage} />,
    <Route key="why-subveris-old" path="/why-subveris-best-subscription-manager" component={WhySubverisRedirect} />,
    <Route key="subscription-manager-review" path="/subscription-manager-review" component={WhySubverisRedirect} />,
    <Route key="cancel-subscriptions" path="/cancel-subscriptions" component={CancelSubscriptionsHubPage} />,
    <Route key="cancel-iphone" path="/cancel-subscriptions-iphone" component={CancelIPhoneSubscriptionsPage} />,
    <Route key="cancel-google-play" path="/cancel-google-play-subscription" component={CancelGooglePlaySubscriptionPage} />,
    <Route key="cancel-paypal" path="/cancel-paypal-automatic-payment" component={CancelPayPalAutomaticPaymentPage} />,
    <Route key="find-subscriptions" path="/find-all-my-subscriptions" component={FindAllSubscriptionsPage} />,
    <Route key="cancel-chatgpt" path="/cancel-chatgpt-plus" component={CancelChatGPTPlusPage} />,
    <Route key="charged-after-cancelling" path="/charged-after-cancelling-subscription" component={ChargedAfterCancellingPage} />,
    <Route key="apple-com-bill" path="/apple-com-bill-charge" component={AppleBillChargePage} />,
    <Route key="free-trial-refund" path="/free-trial-charged-refund" component={FreeTrialChargedPage} />,
    <Route key="unknown-charge" path="/unknown-subscription-charge" component={UnknownSubscriptionChargePage} />,
    <Route key="sepa-refund" path="/sepa-direct-debit-refund" component={SepaDirectDebitRefundPage} />,
    ...QUESTION_GUIDE_PATHS.map((path) => <Route key={path} path={path} component={QuestionGuidePage} />),
    <Route key="cancel-netflix" path="/cancel-netflix" component={CancelNetflixPage} />,
    <Route key="cancel-amazon-prime" path="/cancel-amazon-prime" component={CancelAmazonPrimePage} />,
    <Route key="cancel-spotify" path="/cancel-spotify" component={CancelSpotifyPage} />,
    <Route key="cancel-adobe" path="/cancel-adobe" component={CancelAdobePage} />,
    <Route key="cancel-hellofresh" path="/cancel-hellofresh" component={CancelHelloFreshPage} />,
    <Route key="cancel-disney-plus" path="/cancel-disney-plus" component={CancelDisneyPlusPage} />,
    <Route key="cancel-youtube-premium" path="/cancel-youtube-premium" component={CancelYouTubePremiumPage} />,
    <Route key="cancel-icloud" path="/cancel-icloud" component={CancelICloudPage} />,
    <Route key="cancel-xbox-game-pass" path="/cancel-xbox-game-pass" component={CancelXboxGamePassPage} />,
    <Route key="cancel-playstation-plus" path="/cancel-playstation-plus" component={CancelPlayStationPlusPage} />,
    <Route key="cancel-hbo-max" path="/cancel-hbo-max" component={CancelHBOMaxPage} />,
    <Route key="cancel-viaplay" path="/cancel-viaplay" component={CancelViaplayPage} />,
    <Route key="cancel-tinder-gold" path="/cancel-tinder-gold" component={CancelTinderGoldPage} />,
    <Route key="cancel-duolingo" path="/cancel-duolingo" component={CancelDuolingoPage} />,
    <Route key="cancel-microsoft-365" path="/cancel-microsoft-365" component={CancelMicrosoft365Page} />,
    <Route key="cancel-canva-pro" path="/cancel-canva-pro" component={CancelCanvaProPage} />,
    <Route key="cancel-linkedin-premium" path="/cancel-linkedin-premium" component={CancelLinkedInPremiumPage} />,
    <Route key="cancel-nordvpn" path="/cancel-nordvpn" component={CancelNordVPNPage} />,
    <Route key="cancel-audible" path="/cancel-audible" component={CancelAudiblePage} />,
    <Route key="cancel-readly" path="/cancel-readly" component={CancelReadlyPage} />,
    <Route key="cancel-custom" path="/cancel-custom" component={CancelCustomPage} />,
    ...generatedGuideLinks.map((link) => <Route key={link.href} path={link.href} component={GeneratedGuidePage} />),
    <Route key="auth-callback" path="/auth/callback" component={AuthCallback} />,
    <Route key="auth-callback-trailing" path="/auth/callback/" component={AuthCallback} />,
    ...APP_ONLY_PATHS.map((path) => (
      <Route key={`login-required-${path}`} path={path} component={LoginRequiredRedirect} />
    )),
    <Route key="not-found" path="*" component={NotFound} />,
  ];

  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">Loading...</div>}>
      <Switch>{user ? authRoutes : publicRoutes}</Switch>
    </Suspense>
  );
}


// Pages that only exist for signed-in users. Opening one while signed out
// (an email link, a bookmark, another device) goes to the login page and
// comes back here after signing in, instead of showing a 404.
const APP_ONLY_PATHS = [
  "/dashboard",
  "/subscriptions",
  "/detected-subscriptions",
  "/insights",
  "/cost-optimizer",
  "/savings",
  "/usage",
  "/savings-engine",
  "/scores",
  "/price-watch",
  "/assistant",
  "/family-insights",
  "/calendar",
  "/family-sharing",
  "/family-calendar",
  "/settings",
  "/files",
];

function LoginRequiredRedirect() {
  const next = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  return <Redirect to={`/login?next=${encodeURIComponent(next)}`} replace />;
}


function AppContent() {
  // Call ALL hooks unconditionally at the top level
  useCookieConsent();
  const [location] = useLocation();
  const { user, loading, signOut, justSignedUp, clearSignUpFlag, pendingMfaSession, isLoggingOut } = useAuth();
  const [postSignupOpen, setPostSignupOpen] = useState(false);
  const [postSignupCompleted, setPostSignupCompleted] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setPostSignupCompleted(localStorage.getItem('postSignupFlowCompleted') === 'true');
  }, []);

  useEffect(() => {
    // Show flow only once for users who have just signed up and haven't completed it yet.
    if (user && justSignedUp && !postSignupCompleted && location !== '/pricing') {
      setPostSignupOpen(true);
    }
  }, [justSignedUp, user, postSignupCompleted, location]);

  // Standalone docs page: render only DocsPage, no app shell
  if (location === "/docs") {
    return <DocsPage />;
  }

  // Show blank page during logout to prevent 404 from appearing
  if (isLoggingOut) {
    return <div className="min-h-screen bg-background" />;
  }

  if (loading) {
    return <div className="flex items-center justify-center h-screen">Loading...</div>;
  }

  // Affiliate pages and the admin-only marketing workspace render without the user dashboard layout.
  if (location === "/affiliate" || location === "/affiliate/admin" || location === "/marketing" || location === "/marketing/oauth/callback" || location === "/marketing/stop" || location === "/marketing/approve" || location === "/email/unsubscribe") {
    return (
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Router user={user} />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    );
  }

  if (!user) {
    return (
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Router user={user} />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    );
  }

  if (pendingMfaSession) {
    return (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
        <div className="text-white text-center">
          <p className="text-lg">Verifying your identity...</p>
        </div>
      </div>
    );
  }

  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };

  return (
    <QueryClientProvider client={queryClient}>
      <SubscriptionProvider>
        <TooltipProvider>
          <SidebarProvider style={style as React.CSSProperties}>
            <div className="flex h-screen w-full">
              <AppSidebar disabled={!user} />
              <div className="flex min-w-0 flex-col flex-1 overflow-hidden">
                <header className="flex h-14 items-center justify-between gap-4 border-b border-border/70 bg-surface/80 backdrop-blur-md px-4 shrink-0 shadow-sm">
                  <SidebarTrigger data-testid="button-sidebar-toggle" disabled={!user} />
                  <div className="flex items-center gap-3">
                    <ThemeToggle />
                    {/* Profile dropdown */}
                    {user ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button className="flex items-center gap-2 rounded px-2 py-1 hover:bg-accent">
                            <Avatar className="h-8 w-8">
                              <AvatarFallback>{(user.email || "U").charAt(0).toUpperCase()}</AvatarFallback>
                            </Avatar>
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <div className="px-3 py-2">
                            <div className="text-sm font-semibold">{user.email}</div>
                          </div>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem asChild>
                            <Link href="/settings">Account Settings</Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild>
                            <Link href="/subscriptions">My Subscriptions</Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => openFeedbackDialog()} data-testid="menu-give-feedback">
                            Give feedback
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={(e: any) => { e.preventDefault(); signOut(); }}>
                            Sign out
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => {}}>
                        Sign In
                      </Button>
                    )}
                  </div>
                </header>
                <main className="relative min-w-0 flex-1 overflow-auto">
                  <Router user={user} />
                  <GuidedTour paused={postSignupOpen} />
                  <FeedbackPrompt userId={user.id} accountCreatedAt={user.created_at} paused={postSignupOpen} />
                  <PostSignupFlow
                    open={postSignupOpen}
                    onClose={() => {
                      if (typeof window !== 'undefined') {
                        window.localStorage.setItem('postSignupFlowCompleted', 'true');
                      }
                      setPostSignupCompleted(true);
                      setPostSignupOpen(false);
                      clearSignUpFlag();
                    }}
                  />
                </main>
              </div>
            </div>
          </SidebarProvider>
          <MFAChallengeModal
            open={Boolean(pendingMfaSession)}
            onOpenChange={() => {}}
            onVerifySuccess={() => {
              window.location.reload();
            }}
          />
          <Toaster />
        </TooltipProvider>
      </SubscriptionProvider>
    </QueryClientProvider>
  );
}

function App() {
  return (
    <CookieConsentProvider>
      <ErrorBoundary>
        <AuthProvider>
          <CurrencyProvider>
            <AffiliateReferralCapture />
            <CampaignCapture />
            <AnalyticsIdentity />
            <AppContent />
          </CurrencyProvider>
        </AuthProvider>
      </ErrorBoundary>
    </CookieConsentProvider>
  );
}

export default App;
