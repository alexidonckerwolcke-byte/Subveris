import { Link } from "wouter";
import { usePageMeta } from "@/lib/usePageMeta";

const image = "https://subveris.com/assets/subveris-social-guides-1200x630.png";

function GuideShell({ title, description, canonical, h1, sourceName, sourceUrl, steps, faqs, children }: {
  title: string; description: string; canonical: string; h1: string; sourceName: string; sourceUrl: string;
  steps: string[]; faqs: Array<{ question: string; answer: string }>; children: React.ReactNode;
}) {
  usePageMeta({ title, description, canonical, image, type: "guide" });
  const howTo = { "@context": "https://schema.org", "@type": "HowTo", name: h1, description, step: steps.map((text, i) => ({ "@type": "HowToStep", position: i + 1, name: `Step ${i + 1}`, text })) };
  const faq = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs.map((item) => ({ "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer } })) };
  const breadcrumb = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: "https://subveris.com/" }, { "@type": "ListItem", position: 2, name: "Cancel subscriptions", item: "https://subveris.com/cancel-subscriptions" }, { "@type": "ListItem", position: 3, name: h1, item: canonical }] };
  return <main className="min-h-screen bg-slate-50 text-slate-900">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(howTo) }} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faq) }} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }} />
    <div className="mx-auto max-w-4xl px-5 py-10">
      <nav className="text-sm"><Link href="/cancel-subscriptions" className="underline">Cancel subscriptions</Link></nav>
      <h1 className="mt-5 text-4xl font-bold">{h1}</h1>
      <p className="mt-4 text-lg leading-8 text-slate-600">{description}</p>
      <p className="mt-1 text-sm"><strong>Source:</strong> <a className="underline" href={sourceUrl} target="_blank" rel="noopener noreferrer">{sourceName}</a></p>
      {children}
    </div>
  </main>;
}

export function CancelSubscriptionsHubPage() {
  usePageMeta({ title: "How to Cancel a Subscription: Guide Hub", description: "Find cancellation instructions by service or billing provider, including iPhone, Google Play, PayPal and ChatGPT Plus.", canonical: "https://subveris.com/cancel-subscriptions", image, type: "guide" });
  const guides = [
    ["Netflix", "/cancel-netflix"], ["Spotify Premium", "/cancel-spotify"], ["Amazon Prime", "/cancel-amazon-prime"], ["Disney Plus", "/cancel-disney-plus"], ["YouTube Premium", "/cancel-youtube-premium"], ["HBO Max", "/cancel-hbo-max"], ["Tinder Gold", "/cancel-tinder-gold"], ["LinkedIn Premium", "/cancel-linkedin-premium"], ["HelloFresh", "/cancel-hellofresh"], ["iCloud", "/cancel-icloud"], ["Canva Pro", "/cancel-canva-pro"], ["Microsoft 365", "/cancel-microsoft-365"], ["NordVPN", "/cancel-nordvpn"], ["PlayStation Plus", "/cancel-playstation-plus"], ["Xbox Game Pass", "/cancel-xbox-game-pass"], ["Audible", "/cancel-audible"], ["Readly", "/cancel-readly"], ["Duolingo Plus", "/cancel-duolingo"], ["Viaplay", "/cancel-viaplay"], ["Adobe", "/cancel-adobe"],
  ] as const;
  const itemList = { "@context": "https://schema.org", "@type": "ItemList", name: "Subscription cancellation guides", itemListElement: guides.map(([name, url], i) => ({ "@type": "ListItem", position: i + 1, name, item: `https://subveris.com${url}` })) };
  return <main className="min-h-screen bg-slate-50 text-slate-900">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(itemList) }} />
    <div className="mx-auto max-w-5xl px-5 py-10">
      <h1 className="text-4xl font-bold">How to cancel a subscription</h1>
      <p className="mt-4 max-w-3xl text-lg leading-8 text-slate-600">Start with the account or biller named on the latest charge. Cancel with that provider, keep confirmation, and check the renewal end date.</p>
      <h2 className="mt-10 text-2xl font-semibold">General steps</h2>
      <ol className="mt-4 list-decimal space-y-2 pl-6 leading-7"><li>Find the exact biller on the receipt or card statement.</li><li>Sign in to the account that made the purchase.</li><li>Open subscriptions or membership settings and cancel before renewal.</li><li>Save the confirmation and verify the service ends at the stated date.</li></ol>
      <h2 className="mt-10 text-2xl font-semibold">Billing providers</h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2"><li><Link className="block rounded-xl border p-4 underline" href="/cancel-subscriptions-iphone">Cancel subscriptions on iPhone</Link></li><li><Link className="block rounded-xl border p-4 underline" href="/cancel-google-play-subscription">Cancel a Google Play subscription</Link></li><li><Link className="block rounded-xl border p-4 underline" href="/cancel-paypal-automatic-payment">Cancel a PayPal automatic payment</Link></li><li><Link className="block rounded-xl border p-4 underline" href="/find-all-my-subscriptions">Find all my subscriptions</Link></li></ul>
      <h2 className="mt-10 text-2xl font-semibold">Service guides</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-3">{guides.map(([name, url]) => <Link key={url} href={url} className="rounded-xl border bg-white p-4 underline">{name}</Link>)}</div>
    </div>
  </main>;
}

export function CancelIPhoneSubscriptionsPage() {
  const faqs = [{ question: "What if there is no Cancel button?", answer: "Apple states that a missing Cancel button or a red expiration message means the subscription is already canceled." }, { question: "Can I cancel a family member's subscription?", answer: "No. Sign in to the Apple Account that appears on the subscription receipt; that account must manage it." }];
  return <GuideShell title="How to Cancel Subscriptions on iPhone | Subveris" description="Follow Apple's official iPhone steps to view and cancel subscriptions billed through an Apple Account." canonical="https://subveris.com/cancel-subscriptions-iphone" h1="How to Cancel Subscriptions on iPhone" sourceName="Apple Support: Cancel a subscription" sourceUrl="https://support.apple.com/en-us/118428" steps={["In Settings, tap your name.","Tap Subscriptions.","Select the subscription.","Tap Cancel Subscription and follow the confirmation."]} faqs={faqs}><section id="faq" className="mt-8"><h2 className="text-2xl font-semibold">Steps</h2><ol className="mt-4 list-decimal space-y-2 pl-6">{["In Settings, tap your name.","Tap Subscriptions.","Select the subscription.","Tap Cancel Subscription. A missing button or red expiration message means it is already canceled."].map((step) => <li key={step}>{step}</li>)}</ol><h2 className="mt-8 text-2xl font-semibold">Frequently asked questions</h2>{faqs.map((faq) => <div className="mt-4" key={faq.question}><h3 className="text-lg font-semibold">{faq.question}</h3><p>{faq.answer}</p></div>)}</section></GuideShell>;
}

export function CancelGooglePlaySubscriptionPage() {
  const faqs = [{ question: "Does uninstalling the app cancel my subscription?", answer: "No. Google Play says uninstalling the app does not cancel the subscription." }, { question: "What happens after I cancel?", answer: "Google Play says you can use the subscription until the end of the time already paid for and will not be charged for the next billing cycle." }];
  return <GuideShell title="How to Cancel a Subscription on Google Play" description="Use Google's official steps to cancel an active Google Play subscription or prepaid plan." canonical="https://subveris.com/cancel-google-play-subscription" h1="How to Cancel a Subscription on Google Play" sourceName="Google Play Help: Cancel, pause or change a subscription" sourceUrl="https://support.google.com/googleplay/answer/7018481" steps={["Open subscriptions in Google Play.","Sign in to the Google Account used for the purchase.","Select the subscription.","Tap Cancel subscription and follow the instructions."]} faqs={faqs}><section id="faq" className="mt-8"><h2 className="text-2xl font-semibold">Steps</h2><ol className="mt-4 list-decimal space-y-2 pl-6">{["Open subscriptions in Google Play.","Sign in to the Google Account used for the purchase.","Select the subscription.","Tap Cancel subscription and follow the instructions."].map((step) => <li key={step}>{step}</li>)}</ol><h2 className="mt-8 text-2xl font-semibold">Frequently asked questions</h2>{faqs.map((faq) => <div className="mt-4" key={faq.question}><h3 className="text-lg font-semibold">{faq.question}</h3><p>{faq.answer}</p></div>)}</section></GuideShell>;
}

export function CancelPayPalAutomaticPaymentPage() {
  const faqs = [{ question: "Where do I find automatic payments?", answer: "Sign in to PayPal and open the settings for Payments or Automatic payments, then select the merchant or subscription." }, { question: "Does canceling here affect a future purchase?", answer: "Canceling an automatic payment stops recurring billing for that agreement; review the merchant's terms for access and refunds." }];
  return <GuideShell title="How to Cancel a PayPal Automatic Payment" description="Find and cancel a recurring payment or automatic billing agreement in PayPal." canonical="https://subveris.com/cancel-paypal-automatic-payment" h1="How to Cancel a PayPal Automatic Payment" sourceName="PayPal Help: Manage subscriptions and recurring payments" sourceUrl="https://www.paypal.com/us/cshelp/article/how-do-i-cancel-a-recurring-payment-subscription-or-automatic-billing-agreement-help167" steps={["Sign in to PayPal.","Open Payments and Automatic payments.","Select the merchant or subscription.","Cancel the agreement and save the confirmation."]} faqs={faqs}><section id="faq" className="mt-8"><h2 className="text-2xl font-semibold">Steps</h2><ol className="mt-4 list-decimal space-y-2 pl-6">{["Sign in to PayPal.","Open Payments and Automatic payments.","Select the merchant or subscription.","Cancel the agreement and save the confirmation."].map((step) => <li key={step}>{step}</li>)}</ol><h2 className="mt-8 text-2xl font-semibold">Frequently asked questions</h2>{faqs.map((faq) => <div className="mt-4" key={faq.question}><h3 className="text-lg font-semibold">{faq.question}</h3><p>{faq.answer}</p></div>)}</section></GuideShell>;
}

export function FindAllSubscriptionsPage() {
  const faqs = [{ question: "Does Subveris discover every subscription?", answer: "No. Subveris can show manually entered services and Gmail receipt discovery is a Premium feature that requires authorization. Confirm subscriptions across the provider accounts and statements too." }, { question: "Should I check card statements?", answer: "Yes. Statements can reveal the merchant or payment partner when an app or provider page does not make billing source clear." }];
  return <GuideShell title="How to Find All My Subscriptions" description="Check Apple, Google Play, Amazon, PayPal and card statements to identify recurring charges, then add verified services to Subveris." canonical="https://subveris.com/find-all-my-subscriptions" h1="How to Find All My Subscriptions" sourceName="Apple Support: View your subscriptions" sourceUrl="https://support.apple.com/en-us/118428" steps={["Check Apple Subscriptions for Apple-billed plans.","Check Google Play subscriptions for the active Google account.","Review Amazon Memberships & Subscriptions and PayPal Automatic Payments.","Review card statements for recurring merchants and add verified services to Subveris."]} faqs={faqs}><section id="faq" className="mt-8"><h2 className="text-2xl font-semibold">Where to check</h2><ul className="mt-4 list-disc space-y-2 pl-6"><li><strong>Apple:</strong> Settings, your name, Subscriptions.</li><li><strong>Google Play:</strong> open the Play account's subscriptions page.</li><li><strong>Amazon:</strong> Memberships & Subscriptions in the signed-in Amazon account.</li><li><strong>PayPal:</strong> Payments and Automatic Payments.</li><li><strong>Statements:</strong> review card and bank statements for recurring merchant names.</li><li><strong>Subveris:</strong> add verified subscriptions manually; Gmail receipt discovery is an authorized Premium feature.</li></ul><h2 className="mt-8 text-2xl font-semibold">Frequently asked questions</h2>{faqs.map((faq) => <div className="mt-4" key={faq.question}><h3 className="text-lg font-semibold">{faq.question}</h3><p>{faq.answer}</p></div>)}</section></GuideShell>;
}

export function CancelChatGPTPlusPage() {
  const faqs = [{ question: "Where do I cancel ChatGPT Plus?", answer: "Use the account settings in the service or provider used to purchase the plan. If a mobile app store billed the purchase, use that store to manage or cancel." }, { question: "Will I lose access immediately?", answer: "Review the confirmation shown by the provider. It should state when Plus access and billing end." }];
  return <GuideShell title="How to Cancel ChatGPT Plus" description="Cancel ChatGPT Plus from the account or app-store billing provider that sold the subscription." canonical="https://subveris.com/cancel-chatgpt-plus" h1="How to Cancel ChatGPT Plus" sourceName="OpenAI Help: Canceling your ChatGPT subscription" sourceUrl="https://help.openai.com/en/articles/7232927-canceling-your-chatgpt-subscription" steps={["Open the account used to purchase ChatGPT Plus.","Open account settings and the subscription or billing section.","Select cancel plan and follow the confirmation.","If Apple or Google Play billed it, cancel in that app store instead."]} faqs={faqs}><section id="faq" className="mt-8"><h2 className="text-2xl font-semibold">Steps</h2><ol className="mt-4 list-decimal space-y-2 pl-6">{["Open the account used to purchase ChatGPT Plus.","Open account settings and the subscription or billing section.","Select cancel plan and follow the confirmation.","If Apple or Google Play billed it, cancel in that app store instead."].map((step) => <li key={step}>{step}</li>)}</ol><h2 className="mt-8 text-2xl font-semibold">Frequently asked questions</h2>{faqs.map((faq) => <div className="mt-4" key={faq.question}><h3 className="text-lg font-semibold">{faq.question}</h3><p>{faq.answer}</p></div>)}</section></GuideShell>;
}
