import type { CancelGuide } from "@/components/cancel-guide-layout";

/**
 * Cancellation guides, written from each service's own help pages.
 * When you re-check a guide, update `lastChecked`; it is shown on the page
 * and used as dateModified in the structured data and sitemap.
 */
const CHECKED = "2026-12-15";

const iphoneSteps = (app: string) => [
  "Open the Settings app on your iPhone or iPad.",
  "Tap your name at the top.",
  "Tap Subscriptions.",
  `Tap ${app}.`,
  "Tap Cancel Subscription and confirm. If there is no Cancel button, or the expiry date is shown in red, the subscription is already cancelled.",
];

const googlePlaySteps = (app: string) => [
  "Open the Google Play Store app on your Android phone or tablet.",
  "Tap your profile picture in the top-right corner.",
  "Tap Payments & subscriptions, then Subscriptions.",
  `Tap ${app}.`,
  "Tap Cancel subscription and follow the prompts.",
];

export const tinderGuide: CancelGuide = {
  path: "/cancel-tinder-gold",
  productName: "Tinder",
  badge: "Tinder Plus, Gold and Platinum",
  title: "How to Cancel Tinder Subscription: Gold, Plus, Platinum",
  description: "Cancel Tinder Plus, Gold or Platinum on iPhone, Android or Tinder.com. Find who bills you from the order number. Deleting the app does not cancel it.",
  h1: "How to cancel a Tinder subscription (Plus, Gold or Platinum)",
  quickAnswer: "Cancel in the place you paid. Bought on an iPhone: Settings > your name > Subscriptions > Tinder. Bought on Android: Google Play > Payments & subscriptions > Subscriptions. Paid on Tinder.com with a card or PayPal: cancel in Tinder under Manage Payment Account. Deleting the app or your profile does not stop the payments.",
  lastChecked: CHECKED,
  warning: {
    heading: "Deleting Tinder does not cancel the subscription",
    text: "Tinder's help centre says uninstalling the app or deleting your account does not cancel a subscription bought through Apple or Google Play. Cancel the subscription first, then delete the app or account if you want to.",
  },
  findBiller: {
    heading: "Check who bills your Tinder subscription",
    paragraphs: [
      "Open the receipt email for your last Tinder payment and look at the order number. Tinder uses the first letters to show where you bought it:",
    ],
    points: [
      "Starts with MK: you bought it through Apple. Cancel on your iPhone or iPad.",
      "Starts with GPA: you bought it through Google Play. Cancel in the Play Store.",
      "Starts with TNDR: you paid Tinder directly with a card or PayPal. Cancel in Tinder's settings.",
    ],
  },
  methods: [
    {
      heading: "Cancel Tinder on iPhone (Apple billing)",
      steps: iphoneSteps("Tinder"),
    },
    {
      heading: "Cancel Tinder on Android (Google Play billing)",
      steps: googlePlaySteps("Tinder"),
    },
    {
      heading: "Cancel Tinder on Tinder.com (card or PayPal)",
      intro: "Use this route only if your order number starts with TNDR.",
      steps: [
        "Sign in on tinder.com or open the Tinder app.",
        "Open your profile and go to Settings.",
        "Choose Manage Payment Account.",
        "Select Cancel Subscription and confirm.",
      ],
    },
  ],
  afterCancel: {
    heading: "What happens after you cancel Tinder",
    points: [
      "You keep Plus, Gold or Platinum features until the end of the period you already paid for.",
      "After that your account switches to free Tinder. Cancelling the subscription does not delete your profile or matches.",
      "Tinder does not refund the unused part of a period. Refunds for Apple and Google Play purchases are decided by Apple or Google, not Tinder.",
    ],
  },
  faqs: [
    {
      question: "Does deleting the Tinder app cancel my subscription?",
      answer: "No. Uninstalling Tinder or deleting your Tinder account leaves an Apple or Google Play subscription running. Cancel it in the App Store or Play Store subscriptions list first.",
    },
    {
      question: "Can I get a refund for Tinder Gold or Platinum?",
      answer: "Tinder does not give refunds for time you have not used. For a purchase through Apple or Google Play you ask Apple or Google, because they took the payment. For a Tinder.com purchase, use Tinder's refund request form; some countries give you a legal cooling-off period.",
    },
    {
      question: "Why was I charged again after cancelling Tinder?",
      answer: "Usually there is a second subscription in another store or on another Apple ID or Google account. Compare the order number prefix (MK, GPA or TNDR) on the new receipt with the one you cancelled, then cancel that one too.",
    },
  ],
  sources: [
    { label: "Tinder Help: How do I cancel my subscription?", url: "https://help.tinder.com/hc/en-us/articles/115003554466" },
    { label: "Tinder Help: Refund requests", url: "https://help.tinder.com/hc/en-us/articles/115003521343" },
    { label: "Apple Support: Cancel a subscription from Apple", url: "https://support.apple.com/en-us/118428" },
  ],
  cta: "Add Tinder and your other subscriptions to Subveris to see every renewal date on one calendar, with the monthly and yearly total.",
};

export const microsoftGuide: CancelGuide = {
  path: "/cancel-microsoft-365",
  productName: "Microsoft 365",
  badge: "Microsoft 365 and other Microsoft subscriptions",
  title: "How to Cancel a Microsoft Subscription or Microsoft 365",
  description: "Cancel Microsoft 365 or turn off recurring billing for any Microsoft subscription at account.microsoft.com, and see when you can get a refund.",
  h1: "How to cancel a Microsoft subscription (including Microsoft 365)",
  quickAnswer: "Sign in at account.microsoft.com/services with the account that pays, find the subscription, select Manage, then Cancel subscription or Turn off recurring billing. You keep access until the paid period ends. If you bought it through Apple, Google Play or a shop, cancel with them instead.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Cancel Microsoft 365 online",
      steps: [
        "Go to account.microsoft.com/services and sign in with the Microsoft account that pays for Microsoft 365.",
        "Find Microsoft 365 and select Manage.",
        "Select Cancel subscription. On some accounts this button is called Upgrade or cancel.",
        "Follow the prompts and confirm the cancellation.",
      ],
      note: "If you only see Turn on recurring billing, your subscription is already set to end on its expiry date and will not renew.",
    },
    {
      heading: "Turn off recurring billing for other Microsoft subscriptions",
      intro: "The same page handles other Microsoft subscriptions, such as Xbox Game Pass or extra OneDrive storage.",
      steps: [
        "Sign in at account.microsoft.com/services.",
        "Find the subscription and select Manage.",
        "Select Turn off recurring billing and confirm.",
      ],
    },
    {
      heading: "Bought through Apple, Google Play or a shop",
      steps: [
        "Apple: on your iPhone open Settings > your name > Subscriptions and cancel Microsoft 365 there.",
        "Google Play: open the Play Store > profile picture > Payments & subscriptions > Subscriptions.",
        "Shop or reseller: contact the seller; Microsoft cannot cancel or refund that purchase.",
      ],
    },
  ],
  afterCancel: {
    heading: "What happens after you cancel Microsoft 365",
    points: [
      "Word, Excel, Outlook and the extra OneDrive storage keep working until the expiry date shown on the Services & subscriptions page.",
      "Before that date, download or move anything you need from OneDrive if you use more than the free storage.",
      "Microsoft checks refund eligibility after you cancel. Prorated refunds are only offered in some countries, and monthly plans and first purchases do not qualify for a prorated refund.",
    ],
  },
  faqs: [
    {
      question: "Will I lose access to Word and Excel straight away?",
      answer: "No. Turning off recurring billing stops the next charge only. Microsoft 365 apps keep working until the expiry date on your Services & subscriptions page.",
    },
    {
      question: "Can I get a refund for Microsoft 365?",
      answer: "Cancel first; Microsoft then shows whether you qualify. Prorated refunds exist only in some countries and not for monthly plans or a first purchase. If Apple, Google Play or a shop sold it, ask them.",
    },
    {
      question: "Why is there no Cancel button for my Microsoft subscription?",
      answer: "Either recurring billing is already off (you see Turn on recurring billing), you are signed in with a different Microsoft account, or the subscription was bought through Apple, Google Play or a reseller.",
    },
    {
      question: "Can a member cancel a shared Microsoft 365 Family plan?",
      answer: "No. Only the person who pays for Microsoft 365 Family can cancel it. A member can stop sharing, but the subscription keeps renewing for the owner.",
    },
  ],
  sources: [
    { label: "Microsoft Support: Turn recurring billing on or off", url: "https://support.microsoft.com/en-us/accounts-billing/subscriptions/turn-recurring-billing-on-or-off-for-a-microsoft-subscription" },
    { label: "Microsoft Support: Cancel a Microsoft 365 subscription", url: "https://support.microsoft.com/en-us/accounts-billing/subscriptions/cancel-a-microsoft-365-subscription" },
    { label: "Microsoft Support: How to get a refund on a Microsoft subscription", url: "https://support.microsoft.com/en-us/accounts-billing/subscriptions/how-to-get-a-refund-on-a-microsoft-subscription" },
  ],
  cta: "Track Microsoft 365 next to your other subscriptions in Subveris and see the renewal date before the yearly charge arrives.",
};

export const amazonPrimeGuide: CancelGuide = {
  path: "/cancel-amazon-prime",
  productName: "Amazon Prime",
  badge: "Amazon Prime membership",
  title: "How to Cancel Amazon Prime: Steps, Refunds and End Date",
  description: "Cancel Amazon Prime on the website or app, see when your Prime benefits end, and check whether you qualify for a full or partial refund.",
  h1: "How to cancel Amazon Prime",
  quickAnswer: "Sign in to Amazon, open Account & Lists > Prime membership, select Manage membership, then End membership, and keep confirming until you see the end date. If you used no Prime benefits in this period you can get a full refund; otherwise Prime normally runs until the period ends.",
  lastChecked: CHECKED,
  warning: {
    heading: "Amazon shows several screens before it cancels",
    text: "After you click End membership, Amazon shows reminders of your benefits and alternatives such as a reminder before renewal. Keep choosing the option to end the membership until you see a confirmation with the end date.",
  },
  methods: [
    {
      heading: "Cancel Amazon Prime on the website",
      steps: [
        "Sign in to Amazon (amazon.com or your country's Amazon site) with the account that pays for Prime.",
        "Open Account & Lists and choose Prime membership (or Memberships & Subscriptions).",
        "Select Manage membership, then End membership.",
        "Confirm on each screen until Amazon shows the date your membership ends.",
      ],
    },
    {
      heading: "Cancel Amazon Prime in the Amazon app",
      steps: [
        "Open the Amazon Shopping app and tap the profile icon.",
        "Tap Your Account, then Prime membership (Manage Prime membership).",
        "Tap Manage membership, then End membership, and confirm each screen.",
      ],
    },
    {
      heading: "Prime bought through someone else",
      steps: [
        "If you joined Prime through a phone carrier or another company, cancel with that company.",
        "If you subscribed through Google Play, cancel in the Play Store under Payments & subscriptions.",
      ],
    },
  ],
  afterCancel: {
    heading: "Refunds and what happens after you cancel Amazon Prime",
    paragraphs: [
      "These rules are from the Amazon.com Prime terms. Other Amazon countries can have different rules, so check the terms of the store that bills you.",
    ],
    points: [
      "No Prime benefits used in the current period: Amazon refunds the full membership fee for that period.",
      "Cancelled within 3 business days of joining or of a free trial turning paid: full refund, though Amazon may deduct benefits you used.",
      "Benefits used: Amazon may give a partial refund based on the full months left.",
      "If you get a refund, Prime benefits stop at once. Without a refund, Prime stays on until the end of the paid period or trial.",
      "Prime bought with a gift or promotional code is not refundable.",
    ],
  },
  extraSections: [
    {
      heading: "Orders and Prime Video channels",
      paragraphs: [
        "Ending Prime does not cancel orders you have already placed; check Your Orders for each one. Prime Video channels (add-on subscriptions) are billed separately, so cancel them on their own under Memberships & Subscriptions.",
      ],
    },
  ],
  faqs: [
    {
      question: "When does Amazon Prime end after I cancel?",
      answer: "Without a refund, Prime stays active to the end of your current paid period or free trial and then stops renewing. If Amazon gives you a refund, Prime benefits end immediately. The confirmation screen shows your exact date.",
    },
    {
      question: "Can I get a refund on Amazon Prime?",
      answer: "Yes, if you used no Prime benefits this period, or if you cancel within 3 business days of joining or of your trial converting. If you used benefits, Amazon may refund part of the fee based on the full months left.",
    },
    {
      question: "Do I get charged if I cancel a Prime free trial?",
      answer: "No. Ending a free trial stops the first charge, and you can usually keep using Prime until the trial end date shown on the confirmation screen.",
    },
  ],
  sources: [
    { label: "Amazon Help: End your Prime membership", url: "https://www.amazon.com/gp/help/customer/display.html?nodeId=GTJQ7QZY7QL2HK4Y" },
    { label: "Amazon Prime Terms (refund rules)", url: "https://www.amazon.com/gp/help/customer/display.html?nodeId=G2B9L3YR7LR8J4XP" },
  ],
  cta: "Yearly memberships like Prime are easy to forget until they renew. Subveris shows the renewal date and what it costs you per year.",
};

export const linkedinGuide: CancelGuide = {
  path: "/cancel-linkedin-premium",
  productName: "LinkedIn Premium",
  badge: "LinkedIn Premium and Recruiter Lite",
  title: "How to Cancel LinkedIn Premium or Recruiter Lite",
  description: "Cancel LinkedIn Premium on desktop, iPhone or Android, or Recruiter Lite as the admin. What you keep, when access ends and the refund rules.",
  h1: "How to cancel LinkedIn Premium (and Recruiter Lite)",
  quickAnswer: "On a computer, click the Me icon > Premium features > Manage subscription, then Cancel subscription and confirm. If you subscribed on an iPhone through Apple, cancel in iPhone Settings instead. Premium stays active until the end of the billing cycle; cancel at least one day before the billing date.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Cancel LinkedIn Premium on a computer",
      steps: [
        "Sign in to LinkedIn and click the Me icon at the top of the homepage.",
        "Select Premium features, then Manage subscription.",
        "On the purchases page, select your Premium subscription and choose Cancel subscription.",
        "Follow the prompts and confirm the cancellation.",
      ],
      note: "Bought Premium on an iPhone in a browser (not the app)? Then LinkedIn bills you, so cancel on a computer using these steps.",
    },
    {
      heading: "Cancel LinkedIn Premium on iPhone (Apple billing)",
      steps: iphoneSteps("LinkedIn"),
    },
    {
      heading: "Cancel LinkedIn Premium on Android (Google Play billing)",
      intro: "A Google Play subscription can be cancelled on a computer, in the LinkedIn app or in Google Play.",
      steps: googlePlaySteps("LinkedIn"),
    },
    {
      heading: "Cancel LinkedIn Recruiter Lite",
      intro: "Only the admin who bought Recruiter Lite can cancel it. If you bought it through LinkedIn's sales team, contact your account manager instead.",
      steps: [
        "Open Recruiter Lite and go to the Admin Center (or Product settings > Manage Account).",
        "Select Actions, then Cancel subscription (or Cancel free trial).",
        "Confirm. The subscription ends at the end of the billing period.",
      ],
      note: "When Recruiter Lite ends, its projects and job postings are removed and unused InMail credits do not move to your personal account. LinkedIn may refund Recruiter Lite if you ask within 7 days of a charge.",
    },
  ],
  afterCancel: {
    heading: "What happens after you cancel LinkedIn Premium",
    points: [
      "Paid Premium stays active until the end of the current billing cycle, then your account becomes a free Basic account.",
      "You keep your profile, connections and messages. You lose Premium features and any unused InMail credits.",
      "Cancelling a free trial ends Premium immediately, not at the end of the trial.",
      "Cancel at least one day before your billing date to avoid the next charge.",
    ],
  },
  faqs: [
    {
      question: "Will I lose my connections if I cancel LinkedIn Premium?",
      answer: "No. Your profile, network and messages stay. Your account goes back to free Basic and you lose Premium-only features and unused InMail credits.",
    },
    {
      question: "When does LinkedIn Premium end after cancelling?",
      answer: "A paid subscription runs until the end of the billing cycle you paid for. A free trial is different: cancelling it ends Premium straight away.",
    },
    {
      question: "Can I cancel LinkedIn Premium without signing in?",
      answer: "LinkedIn lets members in the United States and Germany cancel without signing in. Everywhere else, sign in to the account that pays and use Manage subscription.",
    },
    {
      question: "Who can cancel a Recruiter Lite subscription?",
      answer: "Only the admin who purchased it, from the Admin Center. Recruiter Lite bought through a LinkedIn account manager is cancelled through that account manager.",
    },
  ],
  sources: [
    { label: "LinkedIn Help: Cancel your Premium subscription", url: "https://www.linkedin.com/help/linkedin/answer/a545578" },
    { label: "LinkedIn Help: Premium cancellation FAQ", url: "https://www.linkedin.com/help/linkedin/answer/a551618" },
    { label: "LinkedIn Help: Cancel Recruiter Lite", url: "https://www.linkedin.com/help/recruiter/answer/a490194" },
  ],
  cta: "Job search over? Subveris keeps Premium and your other subscriptions in one list, so a monthly plan doesn't keep renewing unnoticed.",
};

export const nordvpnGuide: CancelGuide = {
  path: "/cancel-nordvpn",
  productName: "NordVPN",
  badge: "NordVPN auto-renewal and refunds",
  title: "How to Cancel NordVPN Auto-Renewal and Request a Refund",
  description: "Turn off NordVPN auto-renewal in Nord Account, then ask support for a refund within the 30-day money-back window. Card, PayPal, iPhone and Google Play.",
  h1: "How to cancel NordVPN and get a refund",
  quickAnswer: "Sign in to Nord Account, open Billing and cancel auto-renewal; the VPN keeps working until your plan ends. Cancelling does not refund you. For money back within 30 days of your first purchase, ask NordVPN support by live chat or email.",
  lastChecked: CHECKED,
  warning: {
    heading: "Cancelling and getting a refund are two separate steps",
    text: "Turning off auto-renewal only stops the next charge. To get money back you have to request a refund from NordVPN, and the 30-day money-back guarantee covers your first purchase, not renewals (unless local law says otherwise).",
  },
  methods: [
    {
      heading: "Cancel NordVPN auto-renewal in Nord Account",
      steps: [
        "Sign in to your Nord Account on the NordVPN website.",
        "Open Billing.",
        "Go to Auto-renewal and choose to cancel auto-renewal.",
        "Confirm. Your subscription stays active until the end of the paid period.",
      ],
    },
    {
      heading: "Cancel NordVPN on iPhone (Apple billing)",
      steps: iphoneSteps("NordVPN"),
    },
    {
      heading: "Cancel NordVPN on Android (Google Play billing)",
      steps: googlePlaySteps("NordVPN"),
      note: "Google Play purchases can be refunded by Google within 48 hours. After that, ask NordVPN support.",
    },
  ],
  afterCancel: {
    heading: "How to get a NordVPN refund",
    points: [
      "Contact NordVPN support by live chat at support.nordvpn.com or by email at support@nordvpn.com and ask for a refund within 30 days of your first purchase.",
      "On eligible payments, Nord Account may also show a Refund button next to the payment.",
      "NordVPN says refunds are processed quickly, but the money can take up to 10 business days to reach your account.",
      "Bought from a reseller or app store? Their refund policy applies.",
    ],
  },
  faqs: [
    {
      question: "Does cancelling NordVPN give me a refund automatically?",
      answer: "No. Cancelling auto-renewal only stops future charges. You must ask support for a refund, and only the first purchase is covered by the 30-day money-back guarantee.",
    },
    {
      question: "Can I get a refund on a NordVPN renewal?",
      answer: "Normally not. The 30-day guarantee is for the initial purchase only. Renewals are refunded only where local consumer law requires it.",
    },
    {
      question: "Does NordVPN stop working as soon as I cancel?",
      answer: "No. After you cancel auto-renewal, NordVPN keeps working until the end of the period you paid for. If you get a refund, access ends when the refund is processed.",
    },
  ],
  sources: [
    { label: "NordVPN: Cancellation and refund process", url: "https://nordvpn.com/blog/nordvpn-cancellation-and-refund-process/" },
    { label: "NordVPN Customer Service", url: "https://nordvpn.com/customer-service/" },
  ],
  cta: "Two-year VPN plans renew at full price. Add NordVPN to Subveris and see the renewal date long before it arrives.",
};

export const canvaGuide: CancelGuide = {
  path: "/cancel-canva-pro",
  productName: "Canva Pro",
  badge: "Canva Pro and Canva Teams",
  title: "How to Cancel Canva Pro (or Pause It Instead)",
  description: "Cancel Canva Pro or Teams in Settings > Billing, keep your designs on Canva Free, or pause for 3 months. App Store and Google Play steps included.",
  h1: "How to cancel Canva Pro",
  quickAnswer: "On canva.com open Settings > Billing & plans, choose your plan, select Cancel plan and confirm; Canva emails you a confirmation. Pro features stay until the billing period ends and your designs stay on Canva Free. Bought through the App Store or Google Play? Cancel there.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Cancel Canva Pro on the website",
      steps: [
        "Sign in at canva.com with the account that pays.",
        "Open Settings (the gear icon), then Billing & plans.",
        "Find your plan and choose Cancel plan.",
        "Follow the prompts and confirm. Check your email for Canva's confirmation.",
      ],
    },
    {
      heading: "Cancel Canva Teams",
      intro: "Only team owners and admins can cancel a team plan. Canva for Education plans are managed by the school's admin.",
      steps: [
        "Switch to the team in Canva (the account menu shows your teams).",
        "Open Settings > Billing & plans for that team.",
        "Choose Cancel plan and confirm.",
      ],
    },
    {
      heading: "Cancel Canva bought through Apple or Google Play",
      steps: [
        "iPhone or iPad: Settings > your name > Subscriptions > Canva > Cancel Subscription.",
        "Android: Play Store > profile picture > Payments & subscriptions > Subscriptions > Canva > Cancel subscription.",
      ],
    },
  ],
  afterCancel: {
    heading: "What happens after you cancel Canva Pro",
    points: [
      "Pro features stay until the end of the current billing period.",
      "Your designs stay in your account on Canva Free; only paid features and content stop being available.",
      "Removing your card or deleting your account does not cancel the plan. Use Cancel plan.",
    ],
  },
  extraSections: [
    {
      heading: "Pause Canva Pro instead of cancelling",
      paragraphs: [
        "Canva lets you pause a plan for 3 months. This is available on monthly plans, and on yearly plans with less than 2 months left. You are not charged during the pause and the plan restarts afterwards.",
      ],
    },
  ],
  faqs: [
    {
      question: "Will I lose my designs if I cancel Canva Pro?",
      answer: "No. Your designs stay in your Canva account on the free plan. You lose Pro-only features such as premium content once the billing period ends.",
    },
    {
      question: "Why am I still charged after cancelling Canva?",
      answer: "Check for a second Canva account or a team you pay for, and check whether the App Store or Google Play bills you. Removing your card does not cancel a plan.",
    },
    {
      question: "Can I pause Canva Pro?",
      answer: "Yes, for 3 months on monthly plans and on yearly plans with less than 2 months to go. Choose pause in Billing & plans instead of Cancel plan.",
    },
  ],
  sources: [
    { label: "Canva Help: Cancel your Canva plan", url: "https://www.canva.com/help/cancel-canva-plan/" },
    { label: "Canva Help: Pause your plan", url: "https://www.canva.com/help/pause-annual-canva-plan/" },
    { label: "Canva Help: Automatic subscription renewal", url: "https://www.canva.com/help/automatic-subscription-renewal/" },
  ],
  cta: "Canva Pro is often kept after the project that needed it. Subveris shows what you pay for it per month and per year next to your other tools.",
};

export const readlyGuide: CancelGuide = {
  path: "/cancel-readly",
  productName: "Readly",
  badge: "Readly magazine subscription",
  title: "How to Cancel Readly (Web, iPhone, Android, Amazon)",
  description: "Cancel your Readly subscription on the website, iPhone, Google Play or Amazon Appstore, see when access ends, and what to do if a partner bills you.",
  h1: "How to cancel Readly",
  quickAnswer: "If you pay Readly directly, sign in on the Readly website, go to My account > Subscriptions & Payments and click Cancel, then confirm until you get the confirmation email. If Apple, Google Play, Amazon or a partner bills you, cancel with them.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Cancel Readly on the website",
      steps: [
        "Sign in on the Readly website with the account that pays.",
        "Open My account, then Subscriptions & Payments.",
        "Click Cancel and go through the steps until Readly confirms.",
        "Check your email for the cancellation confirmation.",
      ],
    },
    {
      heading: "Cancel Readly on iPhone (Apple billing)",
      steps: iphoneSteps("Readly"),
    },
    {
      heading: "Cancel Readly on Android (Google Play billing)",
      steps: googlePlaySteps("Readly"),
    },
    {
      heading: "Cancel Readly through Amazon or a partner",
      steps: [
        "Amazon Appstore: open your Library, then Subscriptions, select Readly, choose Manage and click Cancel.",
        "Partner offer (for example a phone or bank deal): cancel on that partner's website.",
      ],
    },
  ],
  afterCancel: {
    heading: "What happens after you cancel Readly",
    points: [
      "You keep access until the end of the period you already paid for. Readly does not refund the rest of that period.",
      "A cancellation is only done when you get Readly's confirmation (on screen and by email). Keep the email. A cancellation sent through Readly support can take up to 2 business days to register.",
      "On a free trial, cancel before the trial ends to avoid the first charge.",
    ],
  },
  faqs: [
    {
      question: "Where do I cancel Readly if I signed up through a partner?",
      answer: "On the partner's website. Readly cannot stop a payment that a partner, Apple, Google Play or Amazon collects.",
    },
    {
      question: "When does Readly stop after I cancel?",
      answer: "At the end of the subscription period you already paid for. Until then you can keep reading everything as normal.",
    },
    {
      question: "How do I know my Readly cancellation worked?",
      answer: "Readly shows a confirmation and sends an email. If you got neither, go back to My account > Subscriptions & Payments and finish all the steps.",
    },
  ],
  sources: [
    { label: "Readly Support: Cancel your subscription", url: "https://gb.readly.com/support/topics/360003524020/articles" },
  ],
  cta: "Add Readly to Subveris and log when you read, so you can see what each magazine session really costs you.",
};

export const playstationGuide: CancelGuide = {
  path: "/cancel-playstation-plus",
  productName: "PlayStation Plus",
  badge: "PS Plus Essential, Extra and Premium",
  title: "How to Cancel PlayStation Plus on PS5, PS4 or Web",
  description: "Turn off PlayStation Plus auto-renew on PS5, PS4 or in your browser. What you keep after it ends, and how to reactivate before the next payment.",
  h1: "How to cancel PlayStation Plus",
  quickAnswer: "In a browser, sign in to PlayStation Account Management, open Subscription and select Cancel Subscription. On a PS5 go to Settings > Users and Accounts > Account > Payment and Subscriptions > Subscriptions > PlayStation Plus > Cancel Subscription. You keep PS Plus until the paid period ends.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Cancel PlayStation Plus in a browser",
      steps: [
        "Sign in to Account Management on the PlayStation website.",
        "Open Subscription.",
        "Select Cancel Subscription next to PlayStation Plus and confirm.",
      ],
    },
    {
      heading: "Cancel PlayStation Plus on PS5 or PS4",
      steps: [
        "Open Settings on the console.",
        "Go to Users and Accounts > Account > Payment and Subscriptions > Subscriptions.",
        "Select PlayStation Plus, then Cancel Subscription.",
      ],
      note: "Some subscriptions show Turn Off Auto-Renewal under Game and App Services instead of Cancel Subscription. Either way, it stops the next payment. Menu names can differ slightly on PS4.",
    },
  ],
  afterCancel: {
    heading: "What happens after you cancel PlayStation Plus",
    points: [
      "PS Plus stays active until the end of the period you paid for and deactivates from the next payment date.",
      "After that you cannot play the monthly PS Plus games or the game catalogue, and online multiplayer needs PS Plus again.",
      "You keep game packs and avatars you redeemed and games you bought at a PS Plus discount.",
      "Changed your mind? Choose Reactivate Subscription before the next payment date.",
    ],
  },
  faqs: [
    {
      question: "Do I lose my PlayStation Plus games if I cancel?",
      answer: "The monthly games and catalogue games stop working when PS Plus ends; they come back if you rejoin. Games you bought, including at a PS Plus discount, stay yours.",
    },
    {
      question: "Can I undo a PlayStation Plus cancellation?",
      answer: "Yes. Until the next payment date you can select Reactivate Subscription in Account Management or on the console, and PS Plus continues as before.",
    },
    {
      question: "Does cancelling PS Plus refund the current period?",
      answer: "No. Cancelling only stops the next payment. Refunds are handled under the PlayStation Store cancellation policy for your country.",
    },
  ],
  sources: [
    { label: "PlayStation Support: Cancel PlayStation Plus", url: "https://www.playstation.com/en-us/support/subscriptions/cancel-playstation-plus/" },
    { label: "PlayStation Support: Cancel a PlayStation Store subscription", url: "https://www.playstation.com/en-us/support/store/cancel-ps-store-subscription/" },
  ],
  cta: "Gaming subscriptions add up. Subveris puts PS Plus, Game Pass and the rest on one renewal calendar with your total per year.",
};

export const audibleGuide: CancelGuide = {
  path: "/cancel-audible",
  productName: "Audible",
  badge: "Audible Premium Plus and Audible Plus",
  title: "How to Cancel Audible and Keep Your Credits and Books",
  description: "Cancel your Audible membership on the website, keep the audiobooks you own, and use or save your credits first. App Store and Google Play steps too.",
  h1: "How to cancel Audible (and keep your credits)",
  quickAnswer: "Use your credits first, then sign in on the Audible website (not the app), open Membership details, choose Cancel membership and confirm; Audible emails you a confirmation. Books you bought or got with credits stay in your library. If Apple or Google Play bills you, cancel there.",
  lastChecked: CHECKED,
  warning: {
    heading: "Spend your credits before you cancel",
    text: "On a membership billed by Audible, unused credits are lost when the membership ends. Use them first, or switch to Audible Plus instead of cancelling, which keeps your credits.",
  },
  methods: [
    {
      heading: "Cancel Audible on the website",
      steps: [
        "Sign in on the Audible website in a browser with the account that pays.",
        "Open Account details, then Membership details.",
        "Choose Cancel membership and follow the steps.",
        "Confirm. Audible sends a confirmation email.",
      ],
      note: "No Cancel membership option? Check that you are signed in to the right account; some people have more than one Audible or Amazon account.",
    },
    {
      heading: "Cancel Audible on iPhone (Apple billing)",
      steps: iphoneSteps("Audible"),
    },
    {
      heading: "Cancel Audible on Android (Google Play billing)",
      steps: googlePlaySteps("Audible"),
    },
  ],
  afterCancel: {
    heading: "What happens to your books and credits",
    points: [
      "Audiobooks you bought or got with credits stay in your library, even after the membership ends.",
      "Audible Plus catalogue titles leave your library when membership ends.",
      "Credits on an Audible-billed membership expire when the membership ends, and in any case 12 months after they were issued.",
      "Memberships billed through Apple or Google Play work differently: Audible says those credits do not expire when you cancel.",
    ],
  },
  extraSections: [
    {
      heading: "Alternatives to cancelling Audible",
      points: [
        "Switch to Audible Plus: a cheaper plan without monthly credits, and you keep the credits you have.",
        "Pause a monthly membership for up to 90 days, once every 12 months. You keep your credits, but get no new ones while paused. Yearly plans cannot be paused.",
      ],
    },
  ],
  faqs: [
    {
      question: "Do I keep my Audible books after I cancel?",
      answer: "Yes. Titles you bought or redeemed with credits are yours to keep. Only Audible Plus catalogue titles disappear when the membership ends.",
    },
    {
      question: "What happens to unused Audible credits when I cancel?",
      answer: "On a membership billed by Audible they are lost at the end of the final billing cycle, so spend them first. Credits from Apple or Google Play billing do not expire on cancellation.",
    },
    {
      question: "Can I cancel Audible in the app?",
      answer: "Not for a membership billed by Audible; use the Audible website in a browser. If you subscribed through Apple or Google Play, cancel in that store's subscriptions list.",
    },
  ],
  sources: [
    { label: "Audible Help: Cancel your membership", url: "https://help.audible.com/s/article/cancel-membership?language=en_US" },
    { label: "Audible Help: Before you cancel", url: "https://help.audible.com/s/article/before-you-cancel-your-audible-membership?language=en_US" },
    { label: "Audible Help: Pause your membership", url: "https://help.audible.com/s/article/pause-your-membership?language=en_US" },
  ],
  cta: "Not using your credits every month? Log your listening in Subveris and see what each book actually costs you.",
};

export const spotifyGuide: CancelGuide = {
  path: "/cancel-spotify",
  productName: "Spotify Premium",
  badge: "Spotify Premium Individual, Duo, Family and Student",
  title: "How to Cancel Spotify Premium (Individual, Duo, Family)",
  description: "Cancel Spotify Premium on the Spotify website, through Apple or a partner, and keep your playlists. Family and Duo members: read this first.",
  h1: "How to cancel Spotify Premium",
  quickAnswer: "In a browser, go to your Spotify account page, open your plan, choose Change plan, then Cancel Premium and confirm. Premium lasts until your next billing date, then the account turns into Spotify Free and keeps your playlists. You cannot cancel Premium inside the Spotify app.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Cancel Spotify Premium on the website",
      steps: [
        "Go to spotify.com/account in a browser and sign in.",
        "Open your plan (Your plan / Manage your plan).",
        "Choose Change plan, then scroll to Cancel Premium.",
        "Select Cancel Premium and confirm.",
      ],
    },
    {
      heading: "Cancel Spotify billed through Apple (iTunes)",
      steps: iphoneSteps("Spotify"),
    },
    {
      heading: "Cancel Spotify billed by a partner",
      intro: "If your phone, internet or TV company pays for Premium, Spotify cannot cancel it for you.",
      steps: [
        "Open your Spotify account page and look under Payment for the partner's name.",
        "Use the contact link there to reach the partner and cancel with them.",
      ],
    },
  ],
  afterCancel: {
    heading: "What happens after you cancel Spotify Premium",
    points: [
      "Premium stays until your next billing date, then the account switches to Spotify Free.",
      "Your playlists and saved music stay. Downloaded songs are no longer available offline.",
      "Cancelling a free trial switches you to Spotify Free straight away.",
    ],
  },
  extraSections: [
    {
      heading: "On a Family or Duo plan?",
      paragraphs: [
        "Only the plan manager (the person who pays) can cancel Premium Family or Duo. If a member follows the cancel steps, they are only removed from the plan; the plan keeps running for everyone else. Ask the plan manager to cancel.",
      ],
    },
  ],
  faqs: [
    {
      question: "Will I lose my playlists if I cancel Spotify Premium?",
      answer: "No. Your playlists and liked songs stay on your free account. You lose offline downloads, ad-free listening and the other Premium features.",
    },
    {
      question: "Why can't I cancel Spotify in the app?",
      answer: "Spotify handles cancellations on its website. Open spotify.com/account in a browser on your phone or computer, or cancel with Apple or your partner if they bill you.",
    },
    {
      question: "Why was I charged by Spotify after cancelling?",
      answer: "Check whether you have a second Spotify account, or whether Apple or a partner still bills you. Spotify's account page shows who handles payment for each account.",
    },
  ],
  sources: [
    { label: "Spotify Support: Cancel Premium", url: "https://support.spotify.com/us/article/cancel-premium/" },
    { label: "Spotify Support: Canceled but still charged", url: "https://support.spotify.com/us/article/canceled-but-still-charged/" },
    { label: "Spotify Support: Refund policy", url: "https://support.spotify.com/us/article/refund-policy/" },
  ],
  cta: "Paying for Spotify and another music service? Subveris lists overlapping subscriptions and what you would save by keeping one.",
};

export const xboxGuide: CancelGuide = {
  path: "/cancel-xbox-game-pass",
  productName: "Xbox Game Pass",
  badge: "Xbox Game Pass (all plans)",
  title: "How to Cancel Xbox Game Pass on Xbox, PC or the Web",
  description: "Turn off recurring billing for Xbox Game Pass at account.microsoft.com or on your Xbox, keep the time you paid for, and check the 30-day refund rule.",
  h1: "How to cancel Xbox Game Pass",
  quickAnswer: "Sign in at account.microsoft.com/services, find Xbox Game Pass, select Manage and turn off recurring billing. On an Xbox, go to Profile & system > Settings > Account > Subscriptions. Game Pass stays active until the paid period ends.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Cancel Xbox Game Pass on the web (or PC)",
      steps: [
        "Go to account.microsoft.com/services and sign in with the Microsoft account that pays.",
        "Find Xbox Game Pass and select Manage.",
        "Select Cancel subscription or Turn off recurring billing.",
        "Confirm before your next billing date.",
      ],
    },
    {
      heading: "Cancel Xbox Game Pass on an Xbox console",
      steps: [
        "Press the Xbox button and go to Profile & system > Settings.",
        "Select Account > Subscriptions.",
        "Select Game Pass and turn off recurring billing.",
      ],
    },
  ],
  afterCancel: {
    heading: "Refunds and what happens after you cancel Game Pass",
    points: [
      "Game Pass benefits continue until the expiry date; then catalogue games stop launching.",
      "Games and add-ons you bought stay yours.",
      "Microsoft can refund your most recent recurring Game Pass charge if you cancel within 30 days of that payment. This is allowed once per account for each subscription product.",
      "If a renewal payment fails, the subscription is locked until the balance is paid, so turn off billing instead of removing your card.",
    ],
  },
  faqs: [
    {
      question: "Do I lose my Game Pass games if I cancel?",
      answer: "Catalogue games stop working when your paid time ends. Games you bought separately stay in your library and keep working.",
    },
    {
      question: "Can I get a refund on Xbox Game Pass?",
      answer: "Microsoft may refund the latest recurring charge if you turn off billing within 30 days of that payment, once per account per subscription product. Older charges are not refunded.",
    },
    {
      question: "Is cancelling Game Pass the same as turning off recurring billing?",
      answer: "Yes, in practice. Turning off recurring billing stops the next charge and lets the subscription end on its expiry date. You can turn billing back on before then.",
    },
  ],
  sources: [
    { label: "Xbox Support: Cancel recurring billing or a subscription", url: "https://support.xbox.com/en-US/help/subscriptions-billing/manage-subscriptions/cancel-recurring-billing-or-subscription" },
    { label: "Microsoft Support: Turn recurring billing on or off", url: "https://support.microsoft.com/en-us/accounts-billing/subscriptions/turn-recurring-billing-on-or-off-for-a-microsoft-subscription" },
  ],
  cta: "Play in bursts? Subveris tracks the months you actually use Game Pass, so you can pay only when you play.",
};

export const viaplayGuide: CancelGuide = {
  path: "/cancel-viaplay",
  productName: "Viaplay",
  badge: "Viaplay packages",
  title: "How to Cancel Viaplay (Web, iPhone or TV Provider)",
  description: "Cancel your Viaplay package under My account on the website, or through Apple or your TV provider. When the package ends and how to cancel a trial.",
  h1: "How to cancel your Viaplay subscription",
  quickAnswer: "If you pay Viaplay directly, sign in on the Viaplay website, open My account > Package information and choose Cancel package; you get a confirmation on screen and by email. If you pay through Apple or a TV or phone provider, cancel with them.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Cancel Viaplay on the website",
      steps: [
        "Sign in on the Viaplay website in a browser.",
        "Open My account, then Package information.",
        "Choose Cancel package and confirm.",
        "Check for the confirmation on screen and in your email.",
      ],
    },
    {
      heading: "Cancel Viaplay on iPhone (Apple billing)",
      intro: "Viaplay cannot cancel a subscription that Apple bills.",
      steps: iphoneSteps("Viaplay"),
    },
    {
      heading: "Viaplay through a TV or phone provider",
      steps: [
        "Check your bill: if your TV, internet or mobile provider (for example Telia, Tele2 or Telenor) charges you for Viaplay, contact that provider.",
        "Cancel the Viaplay package in the provider's customer portal or by phone.",
      ],
    },
  ],
  afterCancel: {
    heading: "When your Viaplay package ends",
    points: [
      "The cancellation takes effect on the last day of your current payment period.",
      "If you are on a campaign or commitment period, it ends on the last day of that period.",
      "On a free trial, cancel before the trial ends to avoid the first charge.",
    ],
  },
  faqs: [
    {
      question: "When does Viaplay stop after I cancel?",
      answer: "On the last day of the period you already paid for, or at the end of a campaign or commitment period if you signed up with one. You can watch until then.",
    },
    {
      question: "Why can't I cancel Viaplay on the website?",
      answer: "Your package is probably billed by Apple or a TV, internet or phone provider. Those packages can only be cancelled with the company that charges you.",
    },
    {
      question: "How do I know my Viaplay cancellation worked?",
      answer: "Viaplay confirms it on screen and by email. Keep that email until your package has ended and no new charge has appeared.",
    },
  ],
  sources: [
    { label: "Viaplay Help: Cancel your package", url: "https://help.viaplay.com/is/cancel-package/" },
  ],
  cta: "Sports packages often run for one season. Add Viaplay to Subveris and see the renewal coming before the next season's price kicks in.",
};

export const duolingoGuide: CancelGuide = {
  path: "/cancel-duolingo",
  productName: "Super Duolingo",
  badge: "Super Duolingo (formerly Duolingo Plus)",
  title: "How to Cancel Duolingo Plus / Super Duolingo",
  description: "Duolingo Plus is now called Super Duolingo. Cancel it in the app, on the website, or through the App Store or Google Play, and see when Super ends.",
  h1: "How to cancel Super Duolingo (formerly Duolingo Plus)",
  quickAnswer: "Cancel where you subscribed. In the app: tap the Super icon > Settings > Manage subscription > cancel. On the website: profile picture > Settings > Super Duolingo > cancel. You keep Super until the billing period ends. Deleting the app or your account does not cancel it.",
  lastChecked: CHECKED,
  warning: {
    heading: "Deleting Duolingo does not cancel Super",
    text: "Duolingo says removing the app or deleting your account does not stop the subscription. Cancel it first.",
  },
  methods: [
    {
      heading: "Cancel Super Duolingo in the app",
      steps: [
        "Open the Duolingo app and tap the Super icon.",
        "Go to Settings, then Manage subscription.",
        "Choose the cancel option. Your app store (App Store or Google Play) confirms the cancellation.",
      ],
    },
    {
      heading: "Cancel Super Duolingo on the website",
      intro: "Use this if you subscribed on duolingo.com.",
      steps: [
        "Sign in on duolingo.com in a browser.",
        "Click your profile picture and open Settings.",
        "Select Super Duolingo and cancel.",
      ],
    },
    {
      heading: "Cancel through the App Store or Google Play",
      steps: [
        "iPhone: Settings > your name > Subscriptions > Duolingo > Cancel Subscription.",
        "Android: Play Store > profile picture > Payments & subscriptions > Subscriptions > Duolingo > Cancel subscription.",
      ],
    },
  ],
  afterCancel: {
    heading: "What happens after you cancel Super Duolingo",
    points: [
      "Super stays active until the end of the current billing period and you are not charged again.",
      "Your courses, progress and streak stay on your free account.",
      "Duolingo does not refund payments already made when you cancel. You can subscribe again at any time.",
      "On someone else's Family Plan? The person who pays manages that subscription.",
    ],
  },
  faqs: [
    {
      question: "Is Duolingo Plus the same as Super Duolingo?",
      answer: "Yes. Duolingo renamed Duolingo Plus to Super Duolingo. Searching your app store or bank statement for either name finds the same subscription.",
    },
    {
      question: "Will I lose my streak if I cancel Super Duolingo?",
      answer: "No. Cancelling Super only removes the paid features. Your progress, courses and streak stay on the free version of Duolingo.",
    },
    {
      question: "Can I get a refund for Super Duolingo?",
      answer: "Cancelling does not refund past payments. For a web purchase you can ask through Duolingo's refund help page; App Store and Google Play purchases are refunded by Apple or Google.",
    },
  ],
  sources: [
    { label: "Duolingo Help: How do I cancel my Super Duolingo subscription?", url: "https://www.duolingo.com/help/cancel-my-super-duolingo-subscription" },
    { label: "Duolingo Help: How do I request a refund?", url: "https://www.duolingo.com/help/6/how-do-I-request-a-refund" },
  ],
  cta: "Learning in bursts? Log your Duolingo sessions in Subveris and see what each lesson costs before the next renewal.",
};

export const chatgptGuide: CancelGuide = {
  path: "/cancel-chatgpt-plus",
  productName: "ChatGPT Plus",
  badge: "ChatGPT Plus subscription",
  title: "How to Cancel ChatGPT Plus (Web, iPhone, Android)",
  description: "Cancel ChatGPT Plus in Settings > Billing on chatgpt.com, or through Apple or Google Play. When access ends, refund rules, and how to avoid a double charge.",
  h1: "How to cancel ChatGPT Plus",
  quickAnswer: "If you subscribed on chatgpt.com, select your profile icon > Settings > Billing, and under Cancel plan select Cancel. If you subscribed in the iPhone app, cancel in Apple Subscriptions; in the Android app, cancel in Google Play. Cancel at least 24 hours before the renewal date.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Cancel ChatGPT Plus on the website",
      steps: [
        "Sign in to ChatGPT on chatgpt.com.",
        "Select your profile icon, then Settings.",
        "Select Billing.",
        "Under Cancel plan, select Cancel and confirm.",
      ],
    },
    {
      heading: "Cancel ChatGPT Plus on iPhone (Apple billing)",
      steps: iphoneSteps("ChatGPT"),
    },
    {
      heading: "Cancel ChatGPT Plus on Android (Google Play billing)",
      steps: googlePlaySteps("ChatGPT"),
    },
  ],
  afterCancel: {
    heading: "What happens after you cancel ChatGPT Plus",
    points: [
      "Cancelling stops future renewals; Plus features stay until the end of the period you paid for.",
      "Cancel at least 24 hours before your renewal date to avoid the next charge.",
      "Deleting the app does not cancel an App Store or Google Play subscription. Deleting your ChatGPT account only cancels a subscription billed directly by OpenAI.",
      "Subscribed on more than one platform? Each one bills you separately, so cancel the ones you don't need.",
    ],
  },
  extraSections: [
    {
      heading: "ChatGPT Plus refunds",
      paragraphs: [
        "Payments are generally non-refundable and cancelling does not make you eligible for a refund. For web or Google Play purchases, sign in to the account that was charged and ask through the chat in OpenAI's Help Center; OpenAI says a discretionary refund may be possible within 7 days of the charge for an unused individual subscription. For Apple purchases, ask Apple. Approved refunds usually arrive within 5 to 7 business days.",
      ],
    },
  ],
  faqs: [
    {
      question: "Do I lose ChatGPT Plus straight away when I cancel?",
      answer: "No. Cancelling stops the next renewal and Plus stays active until the end of the billing period you already paid for.",
    },
    {
      question: "Can I get a refund for ChatGPT Plus?",
      answer: "Not usually. OpenAI may give a discretionary refund within 7 days of a charge if the subscription was unused; ask through the Help Center chat. Apple purchases are refunded by Apple.",
    },
    {
      question: "How do I avoid being charged twice for ChatGPT?",
      answer: "Subscriptions on the web, iPhone and Android are billed separately. Check Billing on chatgpt.com, Apple Subscriptions and Google Play, and cancel any duplicate.",
    },
  ],
  sources: [
    { label: "OpenAI Help: Canceling your ChatGPT subscription", url: "https://help.openai.com/en/articles/7232927-how-do-i-cancel-my-chatgpt-plus-subscription" },
    { label: "OpenAI Help: Requesting a refund", url: "https://help.openai.com/en/articles/7232895-how-do-i-request-a-refund-for-my-chatgpt-subscription" },
    { label: "OpenAI Help: Avoid being charged twice", url: "https://help.openai.com/en/articles/20001043-how-do-i-avoid-being-charged-twice-if-i-subscribe-to-chatgpt-on-ios-android-and-the-web" },
  ],
  cta: "AI subscriptions pile up fast. Subveris shows every AI tool you pay for, what it costs per year, and when each one renews.",
  showRelated: false,
};

export const googlePlayGuide: CancelGuide = {
  path: "/cancel-google-play-subscription",
  productName: "Google Play subscriptions",
  badge: "Any subscription billed by Google Play",
  title: "How to Cancel a Google Play Subscription (Phone or PC)",
  description: "Cancel, pause or restart any Google Play subscription on Android or a computer. Uninstalling the app does not stop billing; here is what does.",
  h1: "How to cancel a subscription on Google Play",
  quickAnswer: "Open the Play Store, tap your profile picture > Payments & subscriptions > Subscriptions, choose the subscription and tap Cancel subscription. On a computer, go to play.google.com, open your subscriptions page and choose Manage > Cancel subscription. Uninstalling the app does not cancel it.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Cancel on an Android phone or tablet",
      steps: [
        "Open the Google Play Store app and check you are on the Google account that pays.",
        "Tap your profile picture in the top-right corner.",
        "Tap Payments & subscriptions, then Subscriptions.",
        "Select the subscription and tap Cancel subscription.",
        "Follow the instructions to confirm.",
      ],
    },
    {
      heading: "Cancel on a computer",
      steps: [
        "Go to play.google.com/store/account/subscriptions and sign in with the Google account that pays.",
        "Find the subscription and select Manage.",
        "Select Cancel subscription and confirm.",
      ],
    },
  ],
  afterCancel: {
    heading: "What happens after you cancel on Google Play",
    points: [
      "You keep access until the end of the time you already paid for. A yearly plan stays active until the end of the year.",
      "Uninstalling the app does not cancel the subscription.",
      "Changed your mind? Use Resubscribe on the same page; some apps do not offer this.",
      "Google does not usually refund past subscription payments, with some exceptions. For a refund, contact the app's developer or request one through Google Play.",
    ],
  },
  extraSections: [
    {
      heading: "Pause instead of cancel",
      paragraphs: [
        "Some apps let you pause payments. Select the subscription, tap Manage, then Pause payments and choose how long, from one week up to three months depending on the app. The pause starts at the end of the current billing period, and you can resume at any time.",
      ],
    },
  ],
  faqs: [
    {
      question: "Does uninstalling an app cancel its Google Play subscription?",
      answer: "No. The subscription keeps billing until you cancel it in Google Play under Payments & subscriptions.",
    },
    {
      question: "Why can't I see my subscription in Google Play?",
      answer: "You may be signed in to a different Google account, or the app bills you directly or through Apple. Switch accounts in the Play Store and check your receipt email.",
    },
    {
      question: "What happens if my payment for a Google Play subscription fails?",
      answer: "If your card is declined or has insufficient funds, Google may cancel the subscription. Update the payment method under Manage > Update to keep it.",
    },
  ],
  sources: [
    { label: "Google Play Help: Cancel, pause or change a subscription", url: "https://support.google.com/googleplay/answer/7018481" },
  ],
  cta: "Google Play is only one place you pay. Subveris brings app-store, card and PayPal subscriptions into one list with every renewal date.",
  showRelated: false,
};

export const paypalGuide: CancelGuide = {
  path: "/cancel-paypal-automatic-payment",
  productName: "PayPal automatic payments",
  badge: "PayPal subscriptions and automatic payments",
  title: "How to Cancel a PayPal Automatic Payment or Subscription",
  description: "Stop a recurring PayPal payment to any merchant from Settings > Payments > Automatic payments on the website or in the PayPal app.",
  h1: "How to cancel a PayPal automatic payment",
  quickAnswer: "Sign in to PayPal, open Settings > Payments, choose Automatic payments (or Subscriptions and saved businesses), select the merchant and cancel. In the app, open Subscriptions or Linked Businesses, pick the merchant and choose Stop Paying with PayPal. Also cancel with the merchant so you don't owe them money.",
  lastChecked: CHECKED,
  warning: {
    heading: "Stopping PayPal is not the same as cancelling the service",
    text: "Cancelling an automatic payment stops PayPal from paying the merchant, but your account with the merchant may still be active. Cancel the subscription with the merchant too, or you could end up with a failed payment or a balance owed.",
  },
  methods: [
    {
      heading: "Cancel a PayPal automatic payment on the website",
      steps: [
        "Sign in to PayPal and open Settings (the gear icon).",
        "Click Payments.",
        "Select Automatic payments, or Subscriptions and saved businesses.",
        "Select the merchant and cancel the automatic payment.",
      ],
    },
    {
      heading: "Cancel in the PayPal app",
      steps: [
        "Open the PayPal app and go to the menu.",
        "Open Subscriptions, Linked Businesses or Pay Bills.",
        "Select the merchant, then Account or Manage.",
        "Tap Stop Paying with PayPal and confirm by tapping Unlink.",
      ],
    },
  ],
  afterCancel: {
    heading: "After you cancel a PayPal automatic payment",
    points: [
      "PayPal stops sending future payments to that merchant.",
      "The merchant's contact details are shown in the automatic payment record; use them to cancel the subscription itself.",
      "For a charge you didn't expect, ask the merchant first. If that fails, you can open a dispute in PayPal's Resolution Center.",
    ],
  },
  faqs: [
    {
      question: "Does cancelling a PayPal automatic payment cancel the subscription?",
      answer: "Not always. It stops PayPal paying, but the merchant may still treat you as a subscriber. Cancel in the merchant's own account settings as well.",
    },
    {
      question: "Where are automatic payments in the PayPal app?",
      answer: "Open the menu and look for Subscriptions, Linked Businesses or Pay Bills. The name depends on your country and app version.",
    },
    {
      question: "Can I get my money back for a PayPal subscription charge?",
      answer: "Ask the merchant for a refund first. If they refuse and the charge was not authorized or not as described, open a dispute in PayPal's Resolution Center.",
    },
  ],
  sources: [
    { label: "PayPal Help: What is an automatic payment and how do I cancel one?", url: "https://www.paypal.com/us/cshelp/article/what-is-an-automatic-payment-and-how-do-i-update-or-cancel-one-help240" },
  ],
  cta: "PayPal hides subscriptions behind merchant names. Add them to Subveris so you see every recurring payment and its next date in one list.",
  showRelated: false,
};

export const iphoneGuide: CancelGuide = {
  path: "/cancel-subscriptions-iphone",
  productName: "iPhone subscriptions",
  badge: "Any subscription billed by Apple",
  title: "How to Cancel Subscriptions on iPhone, iPad or Mac",
  description: "Cancel any App Store subscription in iPhone Settings, on a Mac, or on Android via account.apple.com. What a missing Cancel button means, and trial timing.",
  h1: "How to cancel a subscription on iPhone",
  quickAnswer: "Open Settings, tap your name, tap Subscriptions, choose the subscription and tap Cancel Subscription. If there is no Cancel button, or you see the expiry date in red, it is already cancelled. To stop a free trial from renewing, cancel at least 24 hours before it ends.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Cancel a subscription on iPhone or iPad",
      steps: [
        "Open the Settings app.",
        "Tap your name at the top.",
        "Tap Subscriptions.",
        "Tap the subscription you want to cancel.",
        "Tap Cancel Subscription and confirm.",
      ],
    },
    {
      heading: "Cancel a subscription on a Mac",
      steps: [
        "Open the App Store and click your name.",
        "Click Account Settings and sign in if asked.",
        "Scroll to Subscriptions and click Manage.",
        "Click Edit next to the subscription and choose Cancel Subscription.",
      ],
    },
    {
      heading: "Cancel an Apple subscription on Android or Windows",
      steps: [
        "Go to account.apple.com in a browser and sign in with your Apple Account.",
        "Follow the on-screen steps to view and cancel your subscriptions.",
      ],
    },
  ],
  afterCancel: {
    heading: "What happens after you cancel on iPhone",
    points: [
      "Your subscription stays active until the end of the period you paid for; the date is shown under Subscriptions.",
      "A missing Cancel button or a red expiry message means the subscription is already cancelled.",
      "The subscription has to be cancelled from the Apple Account that bought it, even with Family Sharing.",
      "Want a refund? Request it from Apple at reportaproblem.apple.com; the app maker cannot refund Apple purchases.",
    ],
  },
  faqs: [
    {
      question: "Why is there no Cancel button for my iPhone subscription?",
      answer: "Apple shows no Cancel button when a subscription is already cancelled; you'll see the expiry date in red instead. If the subscription is missing entirely, it is billed by another Apple Account or by the company directly.",
    },
    {
      question: "When should I cancel a free trial on iPhone?",
      answer: "Apple advises cancelling at least 24 hours before the trial ends so it does not renew into a paid subscription.",
    },
    {
      question: "Can I cancel a family member's subscription?",
      answer: "No. A subscription can only be cancelled by the Apple Account that bought it. Ask that family member to cancel it on their own device.",
    },
  ],
  sources: [
    { label: "Apple Support: Cancel a subscription from Apple", url: "https://support.apple.com/en-us/118428" },
    { label: "Apple Support: How to cancel a subscription on your iPhone", url: "https://support.apple.com/en-us/122021" },
  ],
  cta: "Apple only shows what Apple bills. Subveris adds your card, PayPal and Google Play subscriptions so nothing renews unnoticed.",
  showRelated: false,
};
