import { AlertCircle, ArrowUpRight, Chrome, Puzzle, ShieldCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PremiumGate } from "@/components/premium-gate";
import { useSubscription } from "@/lib/subscription-context";

const extensionStores = [
  {
    name: "Google Chrome",
    store: "Chrome Web Store",
    url: "https://chromewebstore.google.com/search/Subveris%20Subscription%20Insights",
    button: "Find it on Chrome Web Store",
    icon: Chrome,
    steps: [
      "Open the Chrome Web Store search for Subveris Subscription Insights.",
      "Choose the Subveris extension and select Add to Chrome.",
      "Review the requested permissions and confirm Add extension.",
    ],
  },
  {
    name: "Firefox",
    store: "Firefox Browser Add-ons",
    url: "https://addons.mozilla.org/nl/firefox/addon/subveris-subscription-insights/",
    button: "Open Firefox Add-ons listing",
    icon: Puzzle,
    steps: [
      "Open the Subveris listing on Firefox Browser Add-ons.",
      "Select Add to Firefox.",
      "Review the requested permissions and confirm Add.",
    ],
  },
  {
    name: "Microsoft Edge",
    store: "Microsoft Edge Add-ons",
    url: "https://microsoftedge.microsoft.com/addons/detail/subveris-subscription-ins/hnkacnifbngaphogmkpdjjlalkiilajc",
    button: "Find it on Edge Add-ons",
    icon: Puzzle,
    steps: [
      "Open the Subveris listing on Microsoft Edge Add-ons.",
      "Choose the Subveris extension and select Get.",
      "Review the requested permissions and confirm Add extension.",
    ],
  },
];

export default function Files() {
  const { limits } = useSubscription();

  return (
    <div className="container mx-auto max-w-5xl space-y-6 p-6">
      <div>
        <h1 className="text-3xl font-bold">Browser extension</h1>
        <p className="mt-2 text-muted-foreground">
          Install the Subveris browser extension from your browser&apos;s official add-ons store. It measures how often you
          really use your subscriptions — only real, active use on sites of subscriptions you track, never a tab left open
          in the background — and finds subscriptions in your email.
        </p>
      </div>

      <PremiumGate feature="The browser extension" showBlurred={false}>
        <Alert>
          <ShieldCheck className="h-4 w-4" />
          <AlertDescription>
            Choose your browser below. Install the extension directly from its official store;
            you do not need to download a ZIP file, enable developer mode, or load a temporary
            extension.
          </AlertDescription>
        </Alert>

        <div className="grid gap-4 md:grid-cols-3" data-tour="extension-stores">
          {extensionStores.map(({ name, store, url, button, icon: StoreIcon, steps }) => (
            <Card key={name} className="flex flex-col">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <StoreIcon className="h-5 w-5" />
                  {name}
                </CardTitle>
                <CardDescription>{store}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-5">
                <ol className="list-inside list-decimal space-y-2 text-sm text-muted-foreground">
                  {steps.map((step) => <li key={step}>{step}</li>)}
                </ol>
                <Button asChild className="mt-auto w-full">
                  <a href={url} target="_blank" rel="noopener noreferrer">
                    {button}
                    <ArrowUpRight className="ml-2 h-4 w-4" />
                  </a>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" />
              Sign in to Subveris
            </CardTitle>
            <CardDescription>
              After installation, open the extension from your browser toolbar and sign in with
              your Subveris account.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Usage tracking requires an eligible Premium or Family plan. You do not need to keep
              the Subveris website open while the extension is running.
            </p>
            {!limits?.hasAutopilot && (
              <Alert>
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  Autopilot access is not currently enabled for this account.
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
      </PremiumGate>
    </div>
  );
}
