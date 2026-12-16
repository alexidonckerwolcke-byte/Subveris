import type { CancelGuide } from "@/components/cancel-guide-layout";

/**
 * Guides for the subscription problems people ask about most in Apple, Google
 * Play and other help communities. Facts come from the official pages under
 * `sources`; update `lastChecked` when you re-check them.
 */
const CHECKED = "2026-12-16";
const officialNote = "These pages were checked against the official help pages and payment rules below. Policies can differ by country and change over time; the official page is the final word.";

export const chargedAfterCancellingGuide: CancelGuide = {
  path: "/charged-after-cancelling-subscription",
  productName: "Charged after cancelling",
  badge: "Subscription problem",
  title: "Charged After Cancelling a Subscription? What to Do",
  description: "Still charged after you cancelled? See why it happens, check your cancellation worked, and get a refund from Apple, Google Play, the company or your bank.",
  h1: "Charged after cancelling a subscription? Here's what to do",
  quickAnswer: "First check who took the money and whether your cancellation really went through. Most cases are a renewal that was already on its way, a second subscription on another account or app store, or a cancellation that was never confirmed. Then ask whoever charged you for a refund: Apple, Google Play or the company itself, with your bank as the last resort.",
  lastChecked: CHECKED,
  findBiller: {
    heading: "Why you can be charged after cancelling",
    points: [
      "The renewal was already on its way. Payments are prepared shortly before the renewal date, so cancelling right before it can be too late for that charge. Apple asks you to cancel trials at least 24 hours before they end.",
      "You have a second subscription. The same service on another Apple ID, Google account or email address, or bought both in the app and on the website, is billed separately.",
      "The cancellation was never finished. Many services show several screens of offers; without a confirmation screen or email, it probably did not go through.",
      "Someone else bought it. On Apple, purchases by family members using your card also show as apple.com/bill.",
      "A partner bills you. Phone, internet and TV companies often bill streaming services, and only they can cancel them.",
    ],
  },
  methods: [
    {
      heading: "Step 1: Check the cancellation really went through",
      steps: [
        "Open the subscriptions list where you paid: iPhone Settings > your name > Subscriptions, the Google Play Store's Subscriptions page, or the service's own account page.",
        "Look for an end or expiry date. If it still shows a next billing date, the subscription is still active; cancel it again and wait for the confirmation.",
        "Search your email for the confirmation. On Apple, a missing Cancel button or a red expiry date means it is cancelled.",
        "Compare the charge on your statement with the receipt email to see which account and which store it came from.",
      ],
    },
    {
      heading: "Step 2: Ask for a refund from whoever charged you",
      steps: [
        "Apple: go to reportaproblem.apple.com, choose I'd like to > Request a refund, pick a reason and the subscription. Apple replies within 24 to 48 hours.",
        "Google Play: cancel the subscription first. Within 48 hours of the charge you can request a refund through Google Play; after 48 hours, contact the app's developer.",
        "Paid the company directly: contact its support with the date, the amount and your cancellation confirmation, and ask for the charge to be refunded.",
      ],
      note: "A refund is not automatic. Cancelling only stops the next renewal, so you have to ask for the money back.",
    },
    {
      heading: "Step 3: If nobody helps, go to your bank or PayPal",
      steps: [
        "Card payment: ask your bank or card issuer to dispute the charge. Send them your cancellation confirmation and the company's reply.",
        "SEPA direct debit (Europe): your bank refunds a direct debit within 8 weeks of the debit date without asking for a reason.",
        "PayPal: open a dispute in PayPal's Resolution Center if the company refuses to refund.",
      ],
    },
  ],
  afterCancel: {
    heading: "How to avoid it next time",
    points: [
      "Cancel a few days before the renewal date, not on the day itself.",
      "Keep the confirmation email or a screenshot of the end date until the subscription has really ended.",
      "Check your statement after the end date to make sure no new charge arrived.",
      "Keep one list of what you pay and when each subscription renews, so you are never surprised by a renewal.",
    ],
  },
  faqs: [
    {
      question: "Why was I charged the day after I cancelled?",
      answer: "The renewal payment was probably already being processed when you cancelled, or the charge is from a second subscription. Check the receipt to see which account and store it came from, then ask that company for a refund.",
    },
    {
      question: "Will I get a refund automatically if I'm charged after cancelling?",
      answer: "Usually not. Cancelling stops future renewals but does not undo a charge. Ask Apple, Google Play or the company for a refund, and keep your cancellation confirmation as proof.",
    },
    {
      question: "Can my bank stop a subscription charge?",
      answer: "Your bank can dispute a card charge and, in Europe, refund a SEPA direct debit within 8 weeks. That gets your money back but does not cancel the subscription, so cancel with the company as well.",
    },
  ],
  sources: [
    { label: "Apple Support: Request a refund for apps or content", url: "https://support.apple.com/en-us/118223" },
    { label: "Google Play Help: Refund policies", url: "https://support.google.com/googleplay/answer/2479637" },
    { label: "Google Play Community: Why you were charged after cancelling", url: "https://support.google.com/googleplay/community-guide/469520226/why-you-were-charged-after-canceling-a-subscription?hl=en" },
    { label: "European Payments Council: SEPA Direct Debit", url: "https://www.europeanpaymentscouncil.eu/what-we-do/sepa-direct-debit" },
  ],
  sourcesNote: officialNote,
  cta: "Subveris keeps every subscription and its renewal date in one place, so you can cancel in time instead of chasing refunds.",
};

export const appleBillGuide: CancelGuide = {
  path: "/apple-com-bill-charge",
  productName: "apple.com/bill charge",
  badge: "Unknown charge",
  title: "What Is the apple.com/bill Charge on My Statement?",
  description: "Seeing apple.com/bill on your bank statement? Find out which Apple purchase or subscription it is, cancel it, or request a refund from Apple.",
  h1: "What is apple.com/bill on my bank statement?",
  quickAnswer: "apple.com/bill is how Apple's charges appear on a bank statement. It can be an app or in-app purchase, a subscription renewal (Apple's own, like iCloud+ or Apple Music, or another app billed through Apple, like Tinder or ChatGPT), or a purchase by a family member. Find it at reportaproblem.apple.com or by searching your email for \"receipt from Apple\".",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Find the charge in your Apple purchase history",
      steps: [
        "Go to reportaproblem.apple.com and sign in with your Apple Account.",
        "Look through your recent purchases and subscription renewals.",
        "If you know the amount, search for it. Apple can group several purchases into one charge, so the total may not match a single item.",
      ],
    },
    {
      heading: "Search your email for the receipt",
      steps: [
        "Search your inbox for \"receipt from Apple\" or \"invoice from Apple\".",
        "Find the receipt with the same amount as the charge.",
        "Check which Apple Account is on the receipt. If it isn't the one you signed in with, the purchase was made on another Apple Account; sign in to that one to manage it.",
      ],
    },
    {
      heading: "Cancel the subscription behind the charge",
      steps: [
        "On your iPhone open Settings and tap your name.",
        "Tap Subscriptions and find the subscription from the receipt.",
        "Tap Cancel Subscription and confirm.",
      ],
    },
    {
      heading: "Request a refund from Apple",
      steps: [
        "Go to reportaproblem.apple.com and sign in.",
        "Choose I'd like to, then Request a refund.",
        "Pick a reason, select the item or subscription, and submit.",
      ],
      note: "Apple updates you within 24 to 48 hours. If approved, store credit returns in about 48 hours, cards and other payment methods can take up to 30 days, and phone-bill payments 30 to 60 days. A pending charge can only be refunded once its receipt arrives.",
    },
  ],
  afterCancel: {
    heading: "Still can't find the apple.com/bill charge?",
    points: [
      "Ask family members who use your card or share purchases with you through Family Sharing; their purchases show as apple.com/bill too.",
      "Check old Apple Accounts you may have created with another email address.",
      "Contact Apple Support if purchase history and receipts don't explain the charge.",
      "If nobody you know made the purchase and only you use the card, contact your bank: it may be card fraud.",
    ],
  },
  faqs: [
    {
      question: "Why does apple.com/bill appear when I didn't buy anything?",
      answer: "It usually is a subscription renewing in the background, such as iCloud+ storage or an app you subscribed to through Apple, or a purchase by a family member. Check reportaproblem.apple.com for the renewal.",
    },
    {
      question: "Why is the apple.com/bill amount higher than any single purchase?",
      answer: "Apple can combine several purchases and renewals into one charge on your statement. Your purchase history and the matching receipt email show what the total contains.",
    },
    {
      question: "How long does an Apple refund take?",
      answer: "Apple answers a refund request within 24 to 48 hours. Approved refunds take about 48 hours as store credit, up to 30 days to a card, and 30 to 60 days for phone-bill payments.",
    },
  ],
  sources: [
    { label: "Apple Support: Get help with charges from apple.com/bill", url: "https://support.apple.com/en-us/120164" },
    { label: "Apple Support: View your purchase history", url: "https://support.apple.com/en-us/118212" },
    { label: "Apple Support: Request a refund", url: "https://support.apple.com/en-us/118223" },
    { label: "Apple Support: Check the status of a refund", url: "https://support.apple.com/en-us/118224" },
  ],
  sourcesNote: officialNote,
  cta: "Many apple.com/bill charges are subscriptions people forgot. Add yours to Subveris and see every renewal coming.",
};

export const freeTrialGuide: CancelGuide = {
  path: "/free-trial-charged-refund",
  productName: "Free trial charged",
  badge: "Subscription problem",
  title: "Forgot to Cancel a Free Trial? How to Get Your Money Back",
  description: "Charged when a free trial ended? Cancel now, then ask Apple, Google Play or the company for a refund. What works, and how to avoid it next time.",
  h1: "Forgot to cancel a free trial? How to get a refund",
  quickAnswer: "Cancel the subscription straight away so it can't charge you again, then ask for a refund quickly from whoever charged you. Google Play can refund within 48 hours of the charge; after that the app's developer decides. Apple handles requests at reportaproblem.apple.com. A refund isn't guaranteed, because the trial said it would renew, but it is worth asking.",
  lastChecked: CHECKED,
  warning: {
    heading: "Cancel first, then ask for the refund",
    text: "Google Play requires you to cancel a subscription before requesting a refund, and cancelling first also stops the next charge if the refund is refused.",
  },
  methods: [
    {
      heading: "Free trial through Apple (iPhone, iPad, Mac)",
      steps: [
        "Cancel: Settings > your name > Subscriptions > the subscription > Cancel Subscription.",
        "Go to reportaproblem.apple.com and sign in.",
        "Choose I'd like to > Request a refund, pick the reason that fits and select the subscription.",
        "Wait 24 to 48 hours for Apple's answer.",
      ],
    },
    {
      heading: "Free trial through Google Play (Android)",
      steps: [
        "Cancel: Play Store > profile picture > Payments & subscriptions > Subscriptions > the subscription > Cancel subscription.",
        "Within 48 hours of the charge, request a refund through Google Play from your order history.",
        "After 48 hours, contact the app's developer; their contact details are on the app's Play Store page.",
      ],
    },
    {
      heading: "Free trial with the company directly",
      steps: [
        "Cancel in your account settings on the company's website.",
        "Contact its support: give the date and amount, say you meant to cancel the trial and haven't used the paid period, and ask for a refund.",
        "Keep the answer in writing.",
      ],
    },
    {
      heading: "If the refund is refused",
      steps: [
        "Card payment: you can ask your bank to dispute the charge, but because the trial terms said it would renew, a dispute may not succeed.",
        "SEPA direct debit (Europe): your bank refunds a direct debit within 8 weeks without needing a reason. You may still owe the company the money if the charge was valid.",
      ],
    },
  ],
  afterCancel: {
    heading: "How to never get caught by a free trial again",
    points: [
      "Write down the trial end date the moment you sign up, and set a reminder two days before.",
      "Apple asks you to cancel at least 24 hours before a trial ends.",
      "Cancelling early isn't always free of cost: Spotify and LinkedIn Premium end a trial straight away when you cancel, while Amazon Prime lets you keep the trial until its end date.",
      "Use a payment method you check often, so a surprise charge is spotted inside refund windows like Google Play's 48 hours.",
    ],
  },
  faqs: [
    {
      question: "Can I get a refund if I forgot to cancel a free trial?",
      answer: "Sometimes. Apple, Google Play and most companies treat it as a normal renewal, so a refund is a goodwill decision. Asking quickly, before you use the paid period, gives you the best chance.",
    },
    {
      question: "Does cancelling a free trial end it immediately?",
      answer: "It depends on the service. Amazon Prime lets you keep the trial until it ends, while Spotify and LinkedIn Premium switch you to the free version as soon as you cancel the trial.",
    },
    {
      question: "How long do I have to ask Google Play for a refund?",
      answer: "Google Play itself can refund within 48 hours of the purchase. After 48 hours it sends you to the app's developer, who refunds according to their own policy and local law.",
    },
  ],
  sources: [
    { label: "Google Play Help: Refund policies", url: "https://support.google.com/googleplay/answer/2479637" },
    { label: "Google Play Help: Refunds for apps, games and subscriptions", url: "https://support.google.com/googleplay/answer/15574908" },
    { label: "Apple Support: Request a refund", url: "https://support.apple.com/en-us/118223" },
    { label: "Apple Support: Cancel a subscription from Apple", url: "https://support.apple.com/en-us/118428" },
    { label: "Spotify Support: Cancel Premium", url: "https://support.spotify.com/us/article/cancel-premium/" },
  ],
  sourcesNote: officialNote,
  cta: "Add a free trial to Subveris with its end date and it shows up on your renewal calendar before the first charge.",
};

export const unknownChargeGuide: CancelGuide = {
  path: "/unknown-subscription-charge",
  productName: "Unknown subscription charge",
  badge: "Unknown charge",
  title: "Unknown Subscription Charge on Your Bank Statement?",
  description: "Found a recurring charge you don't recognise? Identify the company behind it, find the account, cancel it, and what to do if it could be fraud.",
  h1: "How to identify an unknown subscription charge",
  quickAnswer: "Search your email for the exact amount and the merchant name, then check your Apple, Google Play, PayPal and Amazon subscriptions. Most unknown charges are a forgotten trial, a family member's purchase, or a subscription billed under a different company name. If you still can't match it, call your bank: it can dispute the charge and block the card.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Read the name on your statement",
      steps: [
        "APPLE.COM/BILL: an Apple purchase or a subscription billed through Apple.",
        "A name starting with GOOGLE: Google Play or another Google service.",
        "PAYPAL followed by a name: a PayPal automatic payment to that merchant.",
        "Other names: the billing name is often the parent company, not the app. Search the exact name with the word \"subscription\".",
      ],
    },
    {
      heading: "Search your inbox",
      steps: [
        "Search for the exact amount, for example 9.99.",
        "Search for the merchant name and for words like receipt, invoice, trial, renewal and welcome.",
        "Repeat in any other email addresses you use, including old ones.",
      ],
    },
    {
      heading: "Check the big subscription lists",
      steps: [
        "Apple: Settings > your name > Subscriptions, or reportaproblem.apple.com.",
        "Google Play: Play Store > profile picture > Payments & subscriptions > Subscriptions.",
        "PayPal: Settings > Payments > Automatic payments.",
        "Amazon: Account & Lists > Memberships & Subscriptions.",
      ],
    },
    {
      heading: "Found it but can't log in?",
      steps: [
        "Try the password reset on the company's website with each email address you use.",
        "If that fails, contact the company's support with the date, amount and last four digits of the card; they can find the account from the payment.",
        "Ask them to cancel and to confirm the cancellation in writing.",
      ],
    },
  ],
  afterCancel: {
    heading: "If you think the charge is fraud",
    points: [
      "Contact your bank or card issuer straight away, dispute the charge and ask for the card to be blocked and replaced.",
      "Change the passwords of accounts that store your card and turn on two-step verification.",
      "Remove payment methods you don't recognise from your Apple, Google and PayPal accounts.",
      "A new card stops future charges to the old one, but it does not cancel a real subscription; cancel those properly too.",
    ],
  },
  faqs: [
    {
      question: "Why does the charge show a different name than the app?",
      answer: "Many subscriptions are billed by an app store, PayPal or the parent company, so the statement shows their name. The receipt email or the store's purchase history shows which app it really is.",
    },
    {
      question: "Can I cancel a subscription if I can't log in?",
      answer: "Usually yes. Contact the company's support with the payment date, amount and last four card digits so they can find the account, and ask for written confirmation of the cancellation.",
    },
    {
      question: "Will cancelling my card stop the subscription?",
      answer: "It stops payments from that card, but the subscription itself may stay active and the company can ask you to pay. Cancel the subscription with the company as well.",
    },
  ],
  sources: [
    { label: "Apple Support: Get help with charges from apple.com/bill", url: "https://support.apple.com/en-us/120164" },
    { label: "Google Play Help: Cancel, pause or change a subscription", url: "https://support.google.com/googleplay/answer/7018481" },
    { label: "PayPal Help: Automatic payments", url: "https://www.paypal.com/us/cshelp/article/what-is-an-automatic-payment-and-how-do-i-update-or-cancel-one-help240" },
  ],
  sourcesNote: officialNote,
  cta: "Once you know what every charge is, add them to Subveris. Your next statement won't have any surprises.",
};

export const sepaRefundGuide: CancelGuide = {
  path: "/sepa-direct-debit-refund",
  productName: "SEPA direct debit refund",
  badge: "Europe: SEPA direct debit",
  title: "SEPA Direct Debit Refund: Get Money Back in 8 Weeks",
  description: "In the EU you can get a SEPA direct debit back within 8 weeks, no reason needed, or 13 months if unauthorised. How to reverse and stop a subscription debit.",
  h1: "How to get a SEPA direct debit refund for a subscription",
  quickAnswer: "If a subscription took money by SEPA direct debit, your bank refunds it if you ask within 8 weeks of the debit date, without needing a reason. If you never authorised the debit, the limit is 13 months. A refund does not cancel the subscription, so also cancel with the company.",
  lastChecked: CHECKED,
  warning: {
    heading: "A refund does not end the contract",
    text: "Reversing a direct debit gets your money back, but if you really owe the company the money it can ask for it again and add reminder costs. Use it for charges that were wrong, and cancel the subscription with the company.",
  },
  methods: [
    {
      heading: "Reverse a direct debit within 8 weeks",
      intro: "This works for any SEPA Core direct debit, the kind most subscriptions use.",
      steps: [
        "Open your banking app or online banking and find the direct debit.",
        "Choose the option to refund or reverse it (in Dutch often \"terugboeken\" or \"terugvorderen\"), or ask your bank to do it.",
        "Your bank refunds the amount. Within 8 weeks of the debit date it does not ask for a reason.",
      ],
    },
    {
      heading: "Unauthorised direct debit (up to 13 months)",
      intro: "Use this if you never signed a mandate for the company, or the debit doesn't match what you agreed.",
      steps: [
        "Contact your bank and say the direct debit was not authorised.",
        "The bank checks the mandate with the company's bank.",
        "If there is no valid mandate, you get the money back, up to 13 months after the debit.",
      ],
    },
    {
      heading: "Stop future direct debits",
      steps: [
        "Cancel the subscription with the company and keep the confirmation.",
        "Tell the company you withdraw the direct debit mandate; a mandate is cancelled between you and the company.",
        "Ask your bank whether it can block direct debits from that company; many banks offer this in their app.",
      ],
    },
  ],
  afterCancel: {
    heading: "Direct debit, card or PayPal: which rule applies?",
    points: [
      "SEPA direct debit (money taken from your IBAN): 8-week refund without a reason, 13 months if unauthorised.",
      "Card payment: no 8-week rule. Ask your bank or card issuer to dispute the charge.",
      "PayPal: open a dispute in PayPal's Resolution Center.",
      "Apple or Google Play: request a refund from Apple or Google, because they took the payment.",
    ],
  },
  faqs: [
    {
      question: "Do I need a reason to reverse a SEPA direct debit?",
      answer: "No. Under the SEPA Core rules your bank refunds any direct debit you ask about within 8 weeks of the debit date, without asking why.",
    },
    {
      question: "Does reversing a direct debit cancel my subscription?",
      answer: "No. The subscription and any amount you owe stay. Cancel with the company and withdraw the mandate so it can't debit you again.",
    },
    {
      question: "Can I reverse a card payment the same way?",
      answer: "No. The 8-week rule is only for SEPA direct debits from your bank account. For a card payment, ask your card issuer to open a dispute.",
    },
  ],
  sources: [
    { label: "European Payments Council: SEPA Direct Debit", url: "https://www.europeanpaymentscouncil.eu/what-we-do/sepa-direct-debit" },
    { label: "European Payments Council: SEPA Direct Debit Core Rulebook (2025)", url: "https://www.europeanpaymentscouncil.eu/sites/default/files/kb/file/2025-10/EPC016-06%202025%20SDD%20Core%20Rulebook%20version%201.1.pdf" },
    { label: "European Banking Authority: refunds of unauthorised SEPA direct debits", url: "https://www.eba.europa.eu/single-rule-book-qa/qna/view/publicId/2019_4573" },
  ],
  sourcesNote: officialNote,
  cta: "Subveris shows every subscription that debits your account and when, so you notice a wrong charge well inside the 8 weeks.",
};

export const problemGuides = [chargedAfterCancellingGuide, unknownChargeGuide, appleBillGuide, freeTrialGuide, sepaRefundGuide];
