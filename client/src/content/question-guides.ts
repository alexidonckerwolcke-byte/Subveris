import type { CancelGuide } from "@/components/cancel-guide-layout";
import type { QuestionGuidePath } from "@/content/question-paths";

/**
 * Answers to subscription questions people were asking in October to December
 * 2026. Every fact comes from a source dated in that window (listed under
 * `sources`); where sources disagreed, the page says so instead of picking one.
 * Re-check these pages when `lastChecked` is more than a few months old.
 */
const CHECKED = "2026-12-17";
const newsNote = "Checked on 17 December 2026 against the reporting below, all published between October and December 2026. Where sources disagreed, this page says so. Prices and rules change; the company's own page or the official text is the final word.";

const checkedNote = "Checked against reporting from October to December 2026, listed under Sources.";

type QuestionGuide = CancelGuide & { path: QuestionGuidePath };

const link = (label: string, href: QuestionGuidePath | string) => ({ label, href });

export const euDigitalFairnessActGuide: QuestionGuide = {
  path: "/eu-digital-fairness-act-subscriptions",
  productName: "EU Digital Fairness Act",
  badge: "Europe: proposed law",
  title: "EU Digital Fairness Act: What Changes for Subscriptions",
  description: "The EU proposed the Digital Fairness Act on 11 November 2026: easier cancelling, consent before a free trial turns paid, renewal reminders. What is law today.",
  h1: "What the EU Digital Fairness Act would change for your subscriptions",
  quickAnswer: "On 11 November 2026 the European Commission proposed the Digital Fairness Act. It would make online subscriptions easier to cancel with a clearly labelled cancel function, require your express agreement before a free trial becomes a paid subscription, and add reminders before paid renewals. It is a proposal, not law yet: the European Parliament and the Council still have to agree on it, so nothing changes for your subscriptions today.",
  lastChecked: CHECKED,
  warning: {
    heading: "Not in force yet",
    text: "The Digital Fairness Act is a proposal. Until it is adopted and starts to apply, companies only have to follow the rules that exist today. Reported summaries say the new rules would apply 12 months after the law enters into force.",
  },
  methods: [
    {
      heading: "What the proposal would change for subscriptions",
      steps: [
        "Cancelling online gets easier: companies would have to offer a clearly labelled cancellation function, reported as \"terminate the contract here\" or a clear equivalent, followed by a confirmation.",
        "Free trials need your yes: a free trial could only continue as a paid subscription with your express agreement. Letting the trial run out without cancelling would no longer count as agreeing.",
        "Reminders before you pay: companies would have to remind you before a paid renewal, and you could end a subscription that was extended automatically at short notice.",
        "Streaming and music subscriptions: for digital media such as audio and video, the 14-day withdrawal right would become a right to cancel during the first month, with that month's fee still payable.",
        "A human to talk to: you would get the right to reach a person in customer service.",
        "No obstacle courses: unnecessarily complicated steps to refuse or change a choice, and false scarcity claims, would be banned.",
      ],
    },
    {
      heading: "What happens next",
      steps: [
        "The European Parliament and the Council (the member states) discuss the proposal and can change it.",
        "Once both agree, the text is adopted and published.",
        "According to reported summaries, the rules would then apply 12 months after the law enters into force. No adoption date has been confirmed.",
        "A separate proposal would let the Commission investigate large cross-border cases and fine companies up to 6% of their worldwide annual turnover.",
      ],
    },
  ],
  afterCancel: {
    heading: "What you can do today",
    points: [
      "Cancel a few days before the renewal date and keep the confirmation email or a screenshot.",
      "Set a reminder for the last day of every free trial when you start it.",
      "If a subscription took money by SEPA direct debit, your bank refunds it if you ask within 8 weeks of the debit date (see our SEPA direct debit refund guide).",
      "Keep one list of what you pay and when each subscription renews, so a renewal never surprises you.",
    ],
  },
  faqs: [
    {
      question: "Is the EU Digital Fairness Act law?",
      answer: "No. The European Commission proposed it on 11 November 2026. The European Parliament and the Council still have to agree on a text before it becomes law.",
    },
    {
      question: "Will free trials stop charging automatically in the EU?",
      answer: "That is what the proposal asks: a free trial could only turn into a paid subscription with your express agreement. It applies only once the law is adopted and in force.",
    },
    {
      question: "When would the new subscription rules apply?",
      answer: "No date is fixed. Reported summaries say the rules would apply 12 months after the law enters into force, and it first has to be adopted by the Parliament and the Council.",
    },
  ],
  sources: [
    { label: "European Commission press release (11 November 2026)", url: "https://ec.europa.eu/commission/presscorner/detail/en/ip_26_2407" },
    { label: "European Commission: Making your online experience fairer (11 November 2026)", url: "https://commission.europa.eu/news-and-media/news/making-your-online-experience-fairer-2026-11-11_en" },
    { label: "Proposal for a Digital Fairness Act (Commission document)", url: "https://commission.europa.eu/document/download/0575d59f-554f-4a9e-b54b-e6b717175809_en?filename=Proposal+for+a+Digital+Fairness+Act.pdf" },
    { label: "EU Perspectives: EU targets online subscription traps (November 2026)", url: "https://euperspectives.eu/2026/11/eu-digital-fairness-act-subscription-traps/" },
    { label: "TechRepublic: EU proposes crackdown on subscription traps", url: "https://www.techrepublic.com/article/news-eu-digital-fairness-subscription-traps-emea/" },
  ],
  sourcesNote: newsNote,
  checkedNote,
  published: "2026-12-17",
  howTo: false,
  cta: "Until the new rules apply, the best protection is knowing every renewal date. Subveris keeps them in one place and reminds you before you pay.",
  relatedLinks: [
    link("Free trial charged? Get a refund", "/free-trial-charged-refund"),
    link("SEPA direct debit refund", "/sepa-direct-debit-refund"),
    link("Telecom price increase in Belgium 2027", "/belgium-telecom-price-increase-2027"),
    link("Your January subscription check", "/january-subscription-check"),
  ],
};

const belgiumTelecomAlternates = [
  { hreflang: "en", href: "https://subveris.com/belgium-telecom-price-increase-2027", label: "Read in English" },
  { hreflang: "nl-BE", href: "https://subveris.com/nl/telecom-prijsverhoging-2027", label: "Lees in het Nederlands" },
  { hreflang: "x-default", href: "https://subveris.com/belgium-telecom-price-increase-2027", label: "English" },
];

export const belgiumTelecomGuide: QuestionGuide = {
  path: "/belgium-telecom-price-increase-2027",
  alternates: belgiumTelecomAlternates,
  productName: "Telecom price increase Belgium 2027",
  badge: "Belgium: telecom",
  title: "Telecom Price Increase in Belgium 2027: Can I Cancel?",
  description: "Proximus, Scarlet, Orange and VOO raise prices in January 2027. How much, from when, and how to cancel or switch without paying a cancellation fee.",
  h1: "Telecom prices go up in Belgium in January 2027: can you cancel for free?",
  quickAnswer: "Yes. Proximus and Scarlet raise most bundles and internet subscriptions by up to €4 a month from 1 January 2027, VOO raises internet and bundles by up to €5.35 a month from 1 January, and Orange raises mobile and internet by €1 to €3 a month from 10 January. When your operator raises its price, you can cancel without fees. With Proximus you can do so until the first day of the month after the price change. If you got a phone or other device through a promotion, its remaining value is still due.",
  lastChecked: CHECKED,
  findBiller: {
    heading: "Which operators raise their prices",
    points: [
      "Proximus and Scarlet: most bundles and internet subscriptions go up by at most €4 a month from 1 January 2027. Test-Aankoop reports that mobile subscriptions stay the same, but not every source agrees, so check the letter or email you received.",
      "VOO: internet and bundle prices go up by up to €5.35 a month from 1 January 2027.",
      "Orange: mobile and internet subscriptions go up by €1 to €3 a month from 10 January 2027.",
      "Telenet: we found no confirmed Telenet price increase for January 2027. Kiesslim notes that Telenet customers can cancel without fees after the first six months of their contract anyway.",
    ],
  },
  methods: [
    {
      heading: "Check what changes for you",
      steps: [
        "Find the letter, email or bill message from your operator about the new prices.",
        "Note the new monthly price and the date it starts.",
        "Check whether you got a phone, modem or other device through a promotion: its remaining value stays due if you leave.",
      ],
    },
    {
      heading: "Compare and switch or cancel",
      steps: [
        "Compare your new price with other operators for the same internet speed, mobile data and TV you actually use.",
        "If you switch, ask the new operator to start your new subscription before you cancel the old one, so you are never without internet.",
        "Cancel with your current operator before the deadline in its letter. With Proximus, Test-Aankoop says you can cancel without fees until the first day of the month after the price change.",
        "Keep the confirmation of your cancellation.",
      ],
      note: "Cancelling is free because of the price change, but device promotions are not: the remaining value of a device you received through a promotion is still charged.",
    },
  ],
  afterCancel: {
    heading: "If you stay with your operator",
    points: [
      "Ask whether a cheaper plan fits what you use; operators often have newer bundles at a lower price than the one you are on.",
      "Remove options you no longer use, like extra TV packs or a second mobile line.",
      "Put the new monthly amount in your budget so the higher bill does not surprise you in February.",
    ],
  },
  faqs: [
    {
      question: "Can I cancel Proximus for free after the 2027 price increase?",
      answer: "Yes. According to Test-Aankoop, Proximus customers can cancel without fees until the first day of the month after the price change. The remaining value of a device from a promotion is still due.",
    },
    {
      question: "How much more will Orange cost in 2027?",
      answer: "Test-Aankoop reports an increase of €1 to €3 a month for both mobile and internet subscriptions, from 10 January 2027.",
    },
    {
      question: "Is Telenet getting more expensive in January 2027?",
      answer: "We found no confirmed Telenet increase for January 2027 in the reporting we checked. Check any message from Telenet itself.",
    },
  ],
  sources: [
    { label: "Test-Aankoop: Proximus en Scarlet maken abonnementen tot €4 duurder vanaf 2027", url: "https://www.test-aankoop.be/hightech/telecom/nieuws/prijsverhogingen-bij-proximus" },
    { label: "Test-Aankoop: Prijsstijging Orange internet & mobiel in 2027", url: "https://www.test-aankoop.be/hightech/telecom/nieuws/orange-nieuwe-prijsverhoging" },
    { label: "Test-Aankoop: VOO verhoogt prijzen in 2027", url: "https://www.test-aankoop.be/hightech/telecom/nieuws/voo-verhoogt-prijzen-2027" },
    { label: "Kiesslim: Prijsverhoging telecom 2027, nieuwe prijzen en je rechten", url: "https://www.kiesslim.be/prijsverhoging-telecom-2027/" },
    { label: "CallMePower: Eindejaarspromo Proximus, onder welke voorwaarden?", url: "https://callmepower.be/nl/telecom/nieuws/proximus-eindejaarspromo-cadeau-99-euro-voorwaarden-24-maanden" },
  ],
  sourcesNote: newsNote,
  checkedNote,
  published: "2026-12-17",
  howTo: false,
  cta: "Add your internet, mobile and TV to Subveris with their new prices, and see in one place what your household pays every month.",
  relatedLinks: [
    link("Your January subscription check", "/january-subscription-check"),
    link("SEPA direct debit refund", "/sepa-direct-debit-refund"),
    link("EU Digital Fairness Act and subscriptions", "/eu-digital-fairness-act-subscriptions"),
    link("Streaming price increases of 2026", "/streaming-price-increases-2026"),
  ],
};

export const blackFridayRenewalGuide: QuestionGuide = {
  path: "/black-friday-subscription-renewal",
  productName: "Black Friday subscription renewal",
  badge: "Deals",
  title: "Black Friday Subscription Deal: Will It Renew at Full Price?",
  description: "Most Black Friday 2026 subscription deals only discount the first term, then renew at the regular price. How to find the renewal price and stop it in time.",
  h1: "Will your Black Friday subscription deal renew at full price?",
  quickAnswer: "Usually, yes. Most Black Friday and Cyber Monday 2026 subscription discounts only cover the first term. After that the subscription renews automatically at the regular price unless you cancel or turn off auto-renew. The renewal price is in the offer terms, often right after the word \"then\". If the regular price goes up during your promo, you renew at the new price.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Find out what you will pay after the deal",
      steps: [
        "Open the confirmation email or the offer page and look for the word \"then\": for example \"€1 a month for 3 months, then €11.99 a month\".",
        "Check the length of the deal: a month, three months, six months or a year.",
        "Check the subscription page in your account (or Settings > your name > Subscriptions on an iPhone) for the renewal date.",
        "Write down the renewal date and the regular price.",
      ],
    },
    {
      heading: "Stop the full-price renewal",
      steps: [
        "Decide whether you want to keep the service at the regular price.",
        "If not, turn off auto-renew or cancel now. On Apple and Google Play you keep access until the end of the period you already paid for.",
        "If you want to decide later, set a reminder a few days before the renewal date, not on the day itself.",
        "After the renewal date, check your statement to make sure no full-price charge came through.",
      ],
      note: "Annual plans carry the biggest risk: a discounted year often renews at the full yearly price in one payment.",
    },
  ],
  afterCancel: {
    heading: "What the 2026 deals showed",
    points: [
      "Reporting on YouTube's Black Friday 2026 streaming deals found that every one of these subscriptions renews at full price automatically when the promo ends.",
      "Apple's own subscription rules say an offer period ends with the subscription renewing at the standard price unless the subscriber cancels.",
      "A guide to the 2026 streaming deals notes that if prices rise during your promo year, you renew at the new price, not the one you remember.",
      "Black Friday was on 27 November 2026 and Cyber Monday on 30 November 2026, so many one-month deals renew around the end of December.",
    ],
  },
  faqs: [
    {
      question: "Do Black Friday streaming deals renew at full price?",
      answer: "Most do. The discount usually covers the first term only, and the subscription then renews automatically at the regular price unless you cancel or turn off auto-renew.",
    },
    {
      question: "If I cancel a Black Friday deal now, do I lose it straight away?",
      answer: "On Apple and Google Play you keep access until the end of the period you paid for. Other services have their own rules, so check the cancellation screen before you confirm.",
    },
    {
      question: "Where do I find the renewal price of a deal?",
      answer: "In the offer terms or confirmation email, usually right after the word \"then\", and on the subscription page of your account.",
    },
  ],
  sources: [
    { label: "Rolling Out: YouTube streaming deals for Black Friday and the catch (26 November 2026)", url: "https://rollingout.com/2026/11/26/youtube-streaming-deals-black-friday/" },
    { label: "Renood: Black Friday streaming deals 2026, what really comes back", url: "https://renood.com/guides/streaming-deals/" },
    { label: "Built by Foundry: Black Friday membership discounts in 2026 and the renewal test", url: "https://www.builtbyfoundry.io/blog/black-friday-membership-discounts-2026-4-platforms-renewal-test" },
    { label: "SubTracker: Black Friday subscription deals, the renewal trap", url: "https://subtracker.io/best/black-friday-subscription-deals" },
  ],
  sourcesNote: newsNote,
  checkedNote,
  published: "2026-12-17",
  howTo: false,
  cta: "Add your Black Friday deals to Subveris with their renewal dates and regular prices, and get a reminder before the full price kicks in.",
  relatedLinks: [
    link("Do gift subscriptions auto-renew?", "/gift-subscription-auto-renew"),
    link("Your January subscription check", "/january-subscription-check"),
    link("Charged after cancelling?", "/charged-after-cancelling-subscription"),
    link("Streaming price increases of 2026", "/streaming-price-increases-2026"),
  ],
};

export const giftSubscriptionGuide: QuestionGuide = {
  path: "/gift-subscription-auto-renew",
  productName: "Gift subscriptions",
  badge: "Christmas gifts",
  title: "Do Gift Subscriptions Auto-Renew? Avoid a January Charge",
  description: "Gift codes usually just end, but a subscription bought with your card can keep charging you. How Xbox Game Pass, Netflix, PlayStation Plus and others handle it.",
  h1: "Do gift subscriptions renew automatically when the gift ends?",
  quickAnswer: "It depends on how the gift was bought. A prepaid gift code or gift card usually just ends when its value is used up, unless the person who received it has a payment method on their account: then the service can start charging that card at the regular price. A subscription you started with your own card for someone else keeps billing you until someone turns off auto-renew.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "If you give a subscription",
      steps: [
        "Prefer a prepaid gift code or gift card over starting a subscription with your own card on someone else's account.",
        "If you did pay with your card, set a reminder before the gift period ends and turn off auto-renew in the account that pays.",
        "Tell the person how to turn off auto-renew, so they decide themselves whether to keep it.",
      ],
    },
    {
      heading: "If you received a subscription",
      steps: [
        "Open the subscription page in your account and check the end date of the gift.",
        "Check whether your account has a card or other payment method saved. If it does, the subscription may continue on that card after the gift.",
        "If you do not want to pay afterwards, turn off auto-renew now. The gifted time stays yours until it ends.",
      ],
    },
  ],
  afterCancel: {
    heading: "How some services handle gifts (2026)",
    points: [
      "Xbox Game Pass: one guide says that after a gifted or prepaid term ends, it continues at $22.99 a month on the payment method on file unless cancelled. Another says a new code or a payment method is needed once the period ends.",
      "Netflix: Netflix gift cards do not charge anything automatically and do not expire. Paying for someone else's account with your card is different: your card keeps paying.",
      "PlayStation Plus and Nintendo Switch Online: memberships continue or renew after the first term, so tell the person how to turn renewal off.",
      "Spotify: sources disagree on whether Spotify gift cards are still sold, so check Spotify's own help page before buying one.",
    ],
  },
  faqs: [
    {
      question: "Will a gift card subscription charge my card when it runs out?",
      answer: "Not the giver's card. It can charge the receiver's card if a payment method is saved on their account. Without one, the subscription usually just ends.",
    },
    {
      question: "I paid for someone's subscription as a gift. How do I stop it?",
      answer: "Turn off auto-renew in the account that pays, or ask the person to cancel it, before the next billing date.",
    },
    {
      question: "Do Netflix gift cards expire or renew?",
      answer: "2026 gift guides say Netflix gift cards do not expire and do not charge anything automatically. They are non-refundable and only work for Netflix.",
    },
  ],
  sources: [
    { label: "Kill the Sub: How to give (and cancel) subscription gifts (2026)", url: "https://killthesub.com/guides/subscription-gifting-guide" },
    { label: "SubHome: Christmas subscription gifts that keep charging (2026)", url: "https://subhome.app/blog/christmas-subscription-gifts-avoid-january-bills-2026" },
    { label: "Virtwave: Paying for subscriptions with gift card balance, 2026 rules", url: "https://www.virtwave.com/blog/pay-subscriptions-with-gift-card-balance-2026" },
    { label: "Cancel Subscriptions App: Gifted subscription auto-renewal", url: "https://cancelsubscriptionsapp.com/blog/gifted-subscription-auto-renewal" },
  ],
  sourcesNote: newsNote,
  checkedNote,
  published: "2026-12-17",
  howTo: false,
  cta: "Add gifted subscriptions to Subveris with the date the gift ends, so a full-price renewal never surprises you or the person you gave it to.",
  relatedLinks: [
    link("Black Friday deals that renew at full price", "/black-friday-subscription-renewal"),
    link("Your January subscription check", "/january-subscription-check"),
    link("Free trial charged? Get a refund", "/free-trial-charged-refund"),
    link("Unknown subscription charge", "/unknown-subscription-charge"),
  ],
};

export const wasteStatisticsGuide: QuestionGuide = {
  path: "/subscription-waste-statistics",
  productName: "Subscription waste statistics",
  badge: "2026 survey",
  title: "How Much Do People Waste on Subscriptions? 2026 Survey",
  description: "81% of subscribers paid for a forgotten, unused or duplicate subscription last year, a December 2026 survey of 1,000 people found. The numbers and what to do.",
  h1: "How much money do people waste on subscriptions? The 2026 numbers",
  quickAnswer: "A lot. In DealSeek's Subscription Creep Report, a survey of 1,000 US adults who pay for at least one subscription published in December 2026, 81% said they paid for a forgotten, unused or duplicate subscription in the past year. 46% are paying right now for something they rarely or never use, and 36% had a subscription payment overdraw their bank account.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "The key numbers from the December 2026 survey",
      steps: [
        "81% paid for a forgotten, unused or duplicate subscription in the past year.",
        "46% are currently paying for a subscription they rarely or never use.",
        "59% pay for four or more subscriptions, and 29% for six or more.",
        "36% had a subscription payment overdraw their account.",
        "41% say subscription costs forced noticeable cuts to other spending or made saving, paying off debt or covering essentials harder.",
        "25% were charged after forgetting to cancel a free trial, and 63% worry a service will renew before they manage to cancel it.",
        "75% of those who tried to cancel ran into difficulty.",
        "Netflix is the most regretted subscription (16%), followed by Amazon Prime (10%). Price increases were the top frustration (34%).",
        "Gen Z found an active subscription they had forgotten about nearly three times as often as baby boomers (35% against 13%).",
      ],
      note: "These are self-reported answers from US subscribers, collected by a deals company. Read them as a clear direction rather than exact figures for your country.",
    },
    {
      heading: "Find your own wasted subscriptions",
      steps: [
        "Go through your last three bank and card statements and list every recurring charge.",
        "Check the subscription lists in your Apple account, Google Play and PayPal automatic payments; those charges often hide behind one name on your statement.",
        "For each subscription, ask: did I use it in the last 30 days?",
        "Cancel what you did not use, and note the renewal date of what you keep.",
      ],
    },
  ],
  afterCancel: {
    heading: "Why subscriptions get forgotten",
    points: [
      "Free trials turn into paid subscriptions without a clear moment of choice.",
      "Small monthly amounts are easy to overlook on a statement.",
      "Charges through Apple, Google Play or PayPal show the store's name instead of the service.",
      "Prices go up quietly, so a subscription you chose at one price now costs more.",
    ],
  },
  faqs: [
    {
      question: "What percentage of people pay for subscriptions they don't use?",
      answer: "In DealSeek's December 2026 survey of 1,000 US subscribers, 46% were paying for a subscription they rarely or never use, and 81% had paid for a forgotten, unused or duplicate subscription in the past year.",
    },
    {
      question: "How many subscriptions does the average person have?",
      answer: "The same survey found 59% of subscribers pay for four or more subscriptions and 29% for six or more.",
    },
    {
      question: "Which subscription do people regret most?",
      answer: "Netflix, named by 16% of subscribers in the December 2026 survey, followed by Amazon Prime at 10%.",
    },
  ],
  sources: [
    { label: "DealSeek: The Subscription Creep Report, 2026 survey of 1,000 subscribers", url: "https://dealseek.com/research/subscription-creep-report" },
    { label: "EIN Presswire: 81% of subscribers wasted money in the past year", url: "https://www.einnews.com/pr_news/958099394/study-81-of-subscribers-wasted-money-in-the-past-year-36-had-a-subscription-overdraw-their-account" },
    { label: "Cord Cutters News: 81% of subscribers have wasted money on forgotten services", url: "https://cordcuttersnews.com/are-you-paying-for-streaming-services-you-dont-use-81-of-subscribers-have-wasted-money-on-forgotten-services/" },
    { label: "KHTS: What the survey means heading into January", url: "https://www.hometownstation.com/featured-stories/survey-81-of-subscribers-paid-for-a-subscription-they-forgot-or-didnt-use-last-year-what-it-means-for-scv-households-heading-into-january-621263" },
  ],
  sourcesNote: newsNote,
  checkedNote,
  published: "2026-12-17",
  howTo: false,
  cta: "Subveris shows what you pay, what you actually use and what to cancel, so you are not part of the 81% next year.",
  relatedLinks: [
    link("Your January subscription check", "/january-subscription-check"),
    link("Find all my subscriptions", "/find-all-my-subscriptions"),
    link("Streaming price increases of 2026", "/streaming-price-increases-2026"),
    link("AI subscription prices compared", "/ai-subscription-prices"),
  ],
};

export const clickToCancelGuide: QuestionGuide = {
  path: "/ftc-click-to-cancel-status",
  productName: "FTC click-to-cancel rule",
  badge: "United States",
  title: "Is the FTC Click-to-Cancel Rule in Effect? (Dec 2026)",
  description: "The FTC click-to-cancel rule was struck down in July 2025 and no new rule exists as of December 2026. What still protects US subscribers and what to do.",
  h1: "Is the FTC click-to-cancel rule in effect?",
  quickAnswer: "No. A federal appeals court (the Eighth Circuit) vacated the FTC's click-to-cancel rule on 8 July 2025, because the FTC had skipped a required rulemaking step. The FTC started the process again in March 2026, but as of mid-December 2026 it has not published a new proposed rule. Other protections still apply: the federal ROSCA law, the FTC Act, and click-to-cancel laws in several states.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Where the rule stands",
      steps: [
        "8 July 2025: the Eighth Circuit Court of Appeals vacated the 2024 click-to-cancel amendments in full, on procedural grounds. It did not rule on whether the policy itself is good.",
        "11 March 2026: the FTC published an advance notice of proposed rulemaking to restart the process. Comments closed on 13 April 2026.",
        "December 2026: no new proposed rule has been published. One analysis expects a revived federal rule would not be final before 2027.",
      ],
    },
    {
      heading: "What to do if a US company makes cancelling hard",
      steps: [
        "Try to cancel the same way you signed up, and save screenshots of every step and any confirmation.",
        "If the company keeps charging, ask your card issuer to dispute the charges and send them your proof.",
        "Report the company to the FTC at reportfraud.ftc.gov and to your state attorney general.",
      ],
    },
  ],
  afterCancel: {
    heading: "What still protects you",
    points: [
      "ROSCA (the Restore Online Shoppers' Confidence Act) requires clear disclosure of the terms and your express informed consent before an online subscription or free-trial conversion charges you.",
      "Section 5 of the FTC Act still applies, and the FTC still brings cases over cancellation practices.",
      "Several states have their own binding click-to-cancel rules; reporting in 2026 names California, New York and Minnesota.",
    ],
  },
  faqs: [
    {
      question: "Was the click-to-cancel rule struck down?",
      answer: "Yes. The Eighth Circuit vacated it on 8 July 2025 because the FTC skipped a required step in the rulemaking process.",
    },
    {
      question: "Is the FTC making a new click-to-cancel rule?",
      answer: "The FTC restarted the process with an advance notice on 11 March 2026. As of December 2026 no new proposed rule has been published.",
    },
    {
      question: "Do companies still have to let me cancel easily?",
      answer: "Federal law (ROSCA) still requires clear terms and your consent before an online subscription charges you, and some states, such as California, have their own click-to-cancel laws.",
    },
  ],
  sources: [
    { label: "ToS-TLDR: Is click-to-cancel still law? The 2026 status", url: "https://tosanalyzer.com/blog/ftc-click-to-cancel-rule-status" },
    { label: "TermReceipt: The FTC click-to-cancel rule in 2026", url: "https://termreceipt.com/guides/ftc-click-to-cancel-rule" },
    { label: "Certified Letter Online: FTC click-to-cancel rule status 2026", url: "https://certifiedletteronline.com/guides/ftc-click-to-cancel-rule-status" },
    { label: "Churnfree: Where the FTC rule stands in 2026", url: "https://churnfree.com/blog/ftc-click-to-cancel-rule/" },
  ],
  sourcesNote: newsNote,
  checkedNote,
  published: "2026-12-17",
  howTo: false,
  cta: "Whatever the rules, cancelling on time is easier when you know every renewal date. Subveris keeps them in one place.",
  relatedLinks: [
    link("EU Digital Fairness Act and subscriptions", "/eu-digital-fairness-act-subscriptions"),
    link("Charged after cancelling?", "/charged-after-cancelling-subscription"),
    link("Free trial charged? Get a refund", "/free-trial-charged-refund"),
    link("How much people waste on subscriptions", "/subscription-waste-statistics"),
  ],
};

export const aiSubscriptionPricesGuide: QuestionGuide = {
  path: "/ai-subscription-prices",
  productName: "AI subscription prices",
  badge: "AI subscriptions",
  title: "ChatGPT, Claude and Gemini Prices: December 2026",
  description: "What ChatGPT Go, Plus and Pro, Claude Pro, Max and Ultra and Google AI Plus, Pro and Ultra cost in December 2026, and how to avoid paying for two AI plans.",
  h1: "What do ChatGPT, Claude and Gemini subscriptions cost in December 2026?",
  quickAnswer: "The main paid plans all cost about $20 a month in December 2026: ChatGPT Plus $20, Claude Pro $20 (or $17 a month paid yearly) and Google AI Pro $19.99. Cheaper plans are ChatGPT Go at $8 and Google AI Plus at $4.99. The top plans start at $100 a month or more. Prices are in US dollars; in Europe local prices and VAT differ.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Prices per plan (US dollars, December 2026)",
      steps: [
        "ChatGPT: Go $8 a month, Plus $20 a month, Pro from $100 a month. OpenAI does not offer yearly billing for these plans.",
        "Claude (from Anthropic's pricing page): Free $0, Pro $20 a month or $17 a month billed yearly ($200 up front), Max $100 a month, Ultra $200 a month.",
        "Google AI: AI Plus $4.99 a month, AI Pro $19.99 a month or $199.99 a year, AI Ultra $99.99 or $199.99 a month depending on the usage level.",
      ],
      note: "In December 2026 the companies changed what some plans include, but not the monthly prices of these plans. Check the official pricing page in your country before you buy.",
    },
    {
      heading: "Check you are not paying for AI twice",
      steps: [
        "List every AI plan you pay for: search your email for receipts from OpenAI, Anthropic and Google, and check the subscriptions in your Apple account and Google Play.",
        "A plan bought in the iPhone or Android app is billed by Apple or Google, not by the AI company, so cancel it there.",
        "Check whether an AI plan comes with something you already pay for, such as a Google storage plan.",
        "Keep the one you actually use most and cancel the rest before their next renewal date.",
      ],
    },
  ],
  afterCancel: {
    heading: "Tips before you subscribe",
    points: [
      "Start with the free plan for a week and upgrade only when you hit its limits.",
      "Pay yearly only for a tool you have used every week for a few months; Claude Pro and Google AI Pro offer a yearly price, ChatGPT does not.",
      "Note the renewal date the day you subscribe.",
    ],
  },
  faqs: [
    {
      question: "How much is ChatGPT Plus in December 2026?",
      answer: "$20 a month in the US. ChatGPT Go costs $8 a month and Pro starts at $100 a month.",
    },
    {
      question: "Is Claude Pro cheaper if I pay yearly?",
      answer: "Yes. Anthropic lists Claude Pro at $20 a month billed monthly, or $17 a month with the annual subscription ($200 billed up front).",
    },
    {
      question: "What does Google AI Pro cost?",
      answer: "$19.99 a month or $199.99 a year in the US. Google AI Plus costs $4.99 a month.",
    },
  ],
  sources: [
    { label: "Anthropic: Claude plans and pricing (official)", url: "https://claude.com/pricing" },
    { label: "Digialps: AI plan prices, December 2026", url: "https://digialps.com/ai-plan-prices-chatgpt-claude-gemini-december-2026/" },
    { label: "Howply: ChatGPT, Claude and Gemini individual plans, December 2026", url: "https://howply.com/blog/chatgpt-claude-gemini-plans-compared/" },
    { label: "Growthcab: AI pricing compared (December 2026)", url: "https://www.growthcab.com/ai-pricing" },
  ],
  sourcesNote: newsNote,
  checkedNote,
  published: "2026-12-17",
  howTo: false,
  cta: "AI subscriptions add up fast. Add yours to Subveris and see which ones you actually use.",
  relatedLinks: [
    link("How to cancel ChatGPT Plus", "/cancel-chatgpt-plus"),
    link("How much people waste on subscriptions", "/subscription-waste-statistics"),
    link("Streaming price increases of 2026", "/streaming-price-increases-2026"),
    link("Your January subscription check", "/january-subscription-check"),
  ],
};

export const streamingIncreasesGuide: QuestionGuide = {
  path: "/streaming-price-increases-2026",
  productName: "Streaming price increases 2026",
  badge: "Streaming prices",
  title: "Every Streaming Price Increase of 2026 (US)",
  description: "Netflix, Disney+, YouTube Premium, YouTube TV, Peacock, Paramount+, Apple TV and Prime Video all cost more in 2026. Old price, new price and how to pay less.",
  h1: "Every streaming price increase of 2026",
  quickAnswer: "Most big US streaming services raised prices in 2026. Netflix Standard went from $17.99 to $19.99, Disney+ Premium from $18.99 to $21.49, YouTube Premium from $13.99 to $15.99, and YouTube TV's main plan goes from $82.99 to $89.99, for existing members from their first bill on or after 6 January 2027. If several of your services went up, now is a good moment to check which ones you really use.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "Old and new prices (US, 2026)",
      steps: [
        "Netflix (March): Standard with ads $7.99 to $8.99, Standard $17.99 to $19.99, Premium $24.99 to $26.99.",
        "Disney+ (announced September): Premium without ads $18.99 to $21.49.",
        "YouTube Premium (10 April): Individual $13.99 to $15.99, Family $22.99 to $26.99.",
        "YouTube TV (announced 3 December): $82.99 to $89.99 for new members; existing members pay it from their first bill on or after 6 January 2027.",
        "Peacock (18 August): Premium $10.99 to $12.99, Premium Plus $16.99 to $19.99.",
        "Paramount+ (15 January): Essential $7.99 to $8.99, Premium $12.99 to $13.99.",
        "Apple TV (28 August): $12.99 to $14.99 a month.",
        "Prime Video ad-free (10 April): the add-on on top of Prime went from $2.99 to $4.99 a month.",
        "Spotify Premium now costs $12.99 for Individual, $18.99 for Duo, $21.99 for Family and $6.99 for Student; sources differ on when in 2026 the increase came.",
      ],
      note: "HBO Max is left out on purpose: the sources we checked disagree on whether it raised prices in 2026. These are US prices; prices in Europe are set per country.",
    },
    {
      heading: "How to pay less",
      steps: [
        "List the streaming services you pay for and when you last watched each one.",
        "Cancel the ones you did not watch in the last month; you can come back when a show you want returns.",
        "Consider a plan with ads for services you only watch now and then.",
        "Rotate: keep one or two services at a time instead of all of them at once.",
      ],
    },
  ],
  afterCancel: {
    heading: "Before you cancel",
    points: [
      "Most services let you watch until the end of the period you already paid for.",
      "If you pay through Apple, Google Play or your TV or internet provider, cancel there; cancelling in the app alone may not stop the payment.",
      "Downloaded shows and watch history may disappear after the paid period ends.",
    ],
  },
  faqs: [
    {
      question: "How much did Netflix go up in 2026?",
      answer: "In the US, Netflix Standard with ads went from $7.99 to $8.99, Standard from $17.99 to $19.99 and Premium from $24.99 to $26.99 in March 2026.",
    },
    {
      question: "When does the YouTube TV price increase start for existing members?",
      answer: "The main plan goes from $82.99 to $89.99. New members pay it from 3 December 2026; existing members from their first bill on or after 6 January 2027.",
    },
    {
      question: "Which streaming service raised prices the most in 2026?",
      answer: "It depends on the plan. Among the changes listed here, Disney+ Premium rose about 13% and YouTube Premium Family went from $22.99 to $26.99. The Prime Video ad-free add-on went from $2.99 to $4.99.",
    },
  ],
  sources: [
    { label: "Yahoo Finance: All the major streaming price hikes of 2026", url: "https://uk.finance.yahoo.com/news/major-streaming-price-hikes-2026-211206594.html" },
    { label: "How-To Geek: 8 streaming services got more expensive in 2026", url: "https://www.howtogeek.com/streaming-services-prices-more-expensive-2026/" },
    { label: "The Tech Hacker: Every streaming price increase in 2026 (23 November 2026)", url: "https://thetechhacker.com/2026/11/23/streaming-price-increases-2026-how-to-pay-less/" },
    { label: "Nerdist: Every streaming cost increase in 2026", url: "https://nerdist.com/article/every-streaming-price-increase-in-2026/" },
    { label: "NerdWallet: How much did TV streaming prices climb in 2026?", url: "https://www.nerdwallet.com/finance/news/tv-streaming-costs-2026" },
    { label: "Visual Capitalist: How much streaming prices have risen since launch", url: "https://www.visualcapitalist.com/cost-of-streaming-services-2026/" },
  ],
  sourcesNote: newsNote,
  checkedNote,
  published: "2026-12-17",
  howTo: false,
  cta: "Subveris tracks the price of every subscription and tells you when one goes up, so a price increase never slips by.",
  relatedLinks: [
    link("How to cancel Netflix", "/cancel-netflix"),
    link("How to cancel YouTube Premium", "/cancel-youtube-premium"),
    link("Black Friday deals that renew at full price", "/black-friday-subscription-renewal"),
    link("HBO Max password sharing in the UK", "/hbo-max-extra-member-uk"),
  ],
};

export const hboMaxExtraMemberGuide: QuestionGuide = {
  path: "/hbo-max-extra-member-uk",
  productName: "HBO Max Extra Member (UK)",
  badge: "UK: HBO Max",
  title: "HBO Max Password Sharing in the UK: What Changes in 2027",
  description: "HBO Max's new UK terms start on 2 January 2027 and add a paid Extra Member for one person outside your household. What we know about price, timing and Sky.",
  h1: "HBO Max password sharing in the UK: what changes on 2 January 2027",
  quickAnswer: "HBO Max has emailed UK subscribers about new terms that take effect on 2 January 2027. They add an Extra Member upgrade: for an extra fee, one person outside your household can get their own account on your subscription. HBO Max has not announced the UK price or the date you can buy it, so nothing changes on your bill on 2 January.",
  lastChecked: CHECKED,
  methods: [
    {
      heading: "What the new UK terms say",
      steps: [
        "The revised terms take effect on 2 January 2027, and subscribers have been emailed about them.",
        "A new clause (2.28) lets one person outside your household get their own account under your subscription, as a paid upgrade on top of your plan.",
        "The account holder is responsible for everything the extra member does on the account.",
        "Availability \"may vary by Subscription Provider\", so people who get HBO Max through Sky or NOW may not be able to buy it, at least at first.",
      ],
    },
    {
      heading: "What is not known yet",
      steps: [
        "The UK price: HBO Max has not announced it. One report mentioned £5.99 a month with adverts or £6.99 without, but that is not confirmed.",
        "The launch date: the option does not go on sale on 2 January; no date has been given.",
        "For comparison, a similar option costs €5.99 in Spain, and in the US the add-on was introduced in April 2025 at $7.99 a month.",
      ],
    },
  ],
  afterCancel: {
    heading: "What you can do now",
    points: [
      "Check who outside your home uses your HBO Max login, and decide whether you want to pay for them once the option arrives.",
      "If you pay HBO Max through Sky, NOW or another provider, check that provider's messages, since the option may differ there.",
      "If you mainly kept HBO Max for someone else, this is a good moment to decide whether to keep it at all.",
    ],
  },
  faqs: [
    {
      question: "Can I still share my HBO Max password in the UK?",
      answer: "The new terms from 2 January 2027 introduce a paid Extra Member for one person outside your household. HBO Max has not yet said when the option goes on sale or how strictly sharing will be checked.",
    },
    {
      question: "How much does an HBO Max Extra Member cost in the UK?",
      answer: "Not announced as of mid-December 2026. In Spain a similar option costs €5.99, and in the US $7.99 a month.",
    },
    {
      question: "Can Sky customers add an HBO Max Extra Member?",
      answer: "Maybe not at first. The terms say availability may vary by subscription provider, and when Netflix launched its equivalent in the UK, Sky customers could not buy it at first.",
    },
  ],
  sources: [
    { label: "ISPreview: HBO Max targets password sharing crackdown for UK (December 2026)", url: "https://www.ispreview.co.uk/index.php/2026/12/hbo-max-streaming-service-target-password-sharing-crackdown-for-uk.html" },
    { label: "Selectra: HBO Max UK Extra Member and the 2 January terms", url: "https://selectra.co.uk/tv-broadband/news/hbo-max-uk-extra-member-password-sharing-terms-2-january-sky-now" },
    { label: "Broadband TV News: HBO Max prepares ground for UK password-sharing crackdown (7 December 2026)", url: "https://www.broadbandtvnews.com/2026/12/07/hbo-max-prepares-ground-for-uk-password-sharing-crackdown/" },
    { label: "Cord Busters: HBO Max UK gets ready for password sharing crackdown", url: "https://www.cordbusters.co.uk/hbo-max-uk-gets-ready-password-sharing-crackdown/" },
  ],
  sourcesNote: newsNote,
  checkedNote,
  published: "2026-12-17",
  howTo: false,
  cta: "Sharing costs are changing everywhere. Subveris shows what each streaming service really costs your household.",
  relatedLinks: [
    link("How to cancel HBO Max", "/cancel-hbo-max"),
    link("Streaming price increases of 2026", "/streaming-price-increases-2026"),
    link("Your January subscription check", "/january-subscription-check"),
    link("How much people waste on subscriptions", "/subscription-waste-statistics"),
  ],
};

export const januaryCheckGuide: QuestionGuide = {
  path: "/january-subscription-check",
  productName: "January subscription check",
  badge: "New year",
  title: "January Subscription Check: What to Cancel Before It Renews",
  description: "Black Friday deals end, gifts run out and prices rise in January 2027. A 20-minute check of every subscription before the next renewals hit your account.",
  h1: "Your January subscription check: what to cancel before it renews",
  quickAnswer: "January is when many subscriptions change at once: Black Friday deals and gifted subscriptions end and renew at full price, and several prices go up, such as Belgian telecom bills from 1 and 10 January 2027 and YouTube TV for existing members from 6 January. Spend 20 minutes listing what you pay, what each costs from January, and what you actually used.",
  lastChecked: CHECKED,
  findBiller: {
    heading: "What changes in January 2027",
    points: [
      "Belgium: Proximus and Scarlet (up to €4 a month) and VOO (up to €5.35 a month) raise prices from 1 January, Orange (€1 to €3 a month) from 10 January. You can cancel without fees after a price increase.",
      "YouTube TV: existing members pay $89.99 instead of $82.99 from their first bill on or after 6 January 2027.",
      "HBO Max UK: new terms with a paid Extra Member start on 2 January 2027.",
      "Black Friday and Cyber Monday deals from late November 2026 start renewing at the regular price, many of them after one, three or twelve months.",
      "Gifted subscriptions from Christmas may continue on a saved card when the gift ends.",
    ],
  },
  methods: [
    {
      heading: "The 20-minute check",
      steps: [
        "List every recurring charge from your last three bank and card statements.",
        "Add the subscriptions in your Apple account, Google Play and PayPal automatic payments; they often appear under one store name on your statement.",
        "Next to each one, write its price from January and its next renewal date.",
        "Mark each one: used in the last 30 days, or not.",
        "Cancel what you did not use, starting with the ones that renew soonest. Keep the confirmation.",
        "Set a reminder a few days before each remaining renewal.",
      ],
    },
  ],
  afterCancel: {
    heading: "Why it is worth it",
    points: [
      "In a December 2026 survey of 1,000 US subscribers, 81% had paid for a forgotten, unused or duplicate subscription in the past year.",
      "In the same survey, 25% had been charged after forgetting to cancel a free trial.",
      "Price increases were the top subscription frustration, named by 34%.",
    ],
  },
  faqs: [
    {
      question: "Which subscriptions get more expensive in January 2027?",
      answer: "Among others: Proximus, Scarlet and VOO in Belgium from 1 January, Orange from 10 January, and YouTube TV for existing members from their first bill on or after 6 January.",
    },
    {
      question: "What is the fastest way to find all my subscriptions?",
      answer: "Go through three months of bank and card statements, then check your Apple and Google Play subscription lists and PayPal automatic payments.",
    },
    {
      question: "Should I cancel a subscription I might use again later?",
      answer: "If you did not use it in the last month, usually yes. Most services let you come back any time, and you keep access until the end of the period you already paid for.",
    },
  ],
  sources: [
    { label: "Test-Aankoop: Proximus and Scarlet price increases from 2027", url: "https://www.test-aankoop.be/hightech/telecom/nieuws/prijsverhogingen-bij-proximus" },
    { label: "Test-Aankoop: Orange price increase 2027", url: "https://www.test-aankoop.be/hightech/telecom/nieuws/orange-nieuwe-prijsverhoging" },
    { label: "Test-Aankoop: VOO price increase 2027", url: "https://www.test-aankoop.be/hightech/telecom/nieuws/voo-verhoogt-prijzen-2027" },
    { label: "Nerdist: Every streaming cost increase in 2026", url: "https://nerdist.com/article/every-streaming-price-increase-in-2026/" },
    { label: "ISPreview: HBO Max targets password sharing crackdown for UK (December 2026)", url: "https://www.ispreview.co.uk/index.php/2026/12/hbo-max-streaming-service-target-password-sharing-crackdown-for-uk.html" },
    { label: "DealSeek: The Subscription Creep Report, 2026 survey", url: "https://dealseek.com/research/subscription-creep-report" },
  ],
  sourcesNote: newsNote,
  checkedNote,
  published: "2026-12-17",
  howTo: false,
  cta: "Do this check once in Subveris and it stays done: every subscription, its price and its renewal date in one place, with a reminder before each one.",
  relatedLinks: [
    link("Telecom price increase in Belgium 2027", "/belgium-telecom-price-increase-2027"),
    link("Black Friday deals that renew at full price", "/black-friday-subscription-renewal"),
    link("Do gift subscriptions auto-renew?", "/gift-subscription-auto-renew"),
    link("Find all my subscriptions", "/find-all-my-subscriptions"),
  ],
};

export const belgiumTelecomGuideNl: QuestionGuide = {
  path: "/nl/telecom-prijsverhoging-2027",
  locale: "nl",
  alternates: belgiumTelecomAlternates,
  productName: "Prijsverhoging telecom 2027",
  badge: "België: telecom",
  title: "Prijsverhoging telecom 2027: kan ik gratis opzeggen?",
  description: "Proximus, Scarlet, VOO en Orange worden duurder in januari 2027. Hoeveel, vanaf wanneer, en hoe je zonder opzegkosten opzegt of overstapt.",
  h1: "Proximus, Orange en VOO worden duurder in januari 2027: kun je gratis opzeggen?",
  quickAnswer: "Ja. Proximus en Scarlet verhogen de prijs van de meeste bundels en internetabonnementen met maximaal €4 per maand vanaf 1 januari 2027, VOO verhoogt internet en bundels met maximaal €5,35 per maand vanaf 1 januari, en Orange verhoogt gsm- en internetabonnementen met €1 tot €3 per maand vanaf 10 januari. Bij een prijsverhoging mag je zonder kosten opzeggen. Bij Proximus kan dat tot de eerste dag van de maand na de prijswijziging. Kreeg je een gsm of ander toestel via een promotie, dan blijft de restwaarde ervan verschuldigd.",
  lastChecked: CHECKED,
  findBiller: {
    heading: "Welke operatoren verhogen hun prijzen",
    points: [
      "Proximus en Scarlet: de meeste bundels en internetabonnementen worden maximaal €4 per maand duurder vanaf 1 januari 2027. Volgens Test-Aankoop blijven de mobiele abonnementen ongewijzigd, maar niet alle bronnen zijn het daarover eens. Controleer dus de brief of e-mail die je kreeg.",
      "VOO: internet en bundels worden tot €5,35 per maand duurder vanaf 1 januari 2027.",
      "Orange: gsm- en internetabonnementen worden €1 tot €3 per maand duurder vanaf 10 januari 2027.",
      "Telenet: we vonden geen bevestigde prijsverhoging bij Telenet voor januari 2027. Kiesslim wijst erop dat je bij Telenet na de eerste zes maanden van je contract sowieso kosteloos kunt opzeggen.",
    ],
  },
  methods: [
    {
      heading: "Kijk wat er voor jou verandert",
      steps: [
        "Zoek de brief, e-mail of melding op je factuur van je operator over de nieuwe prijzen.",
        "Noteer je nieuwe maandprijs en de datum waarop die ingaat.",
        "Kijk na of je een gsm, modem of ander toestel kreeg via een promotie: de restwaarde daarvan blijft verschuldigd als je vertrekt.",
      ],
    },
    {
      heading: "Vergelijk en stap over of zeg op",
      steps: [
        "Vergelijk je nieuwe prijs met andere operatoren voor dezelfde internetsnelheid, mobiele data en tv die je echt gebruikt.",
        "Stap je over, laat je nieuwe abonnement dan eerst starten voor je het oude opzegt, zodat je nooit zonder internet zit.",
        "Zeg op bij je huidige operator voor de termijn in zijn brief. Bij Proximus kan dat volgens Test-Aankoop zonder kosten tot de eerste dag van de maand na de prijswijziging.",
        "Bewaar de bevestiging van je opzegging.",
      ],
      note: "Opzeggen is gratis door de prijsverhoging, maar toestelpromoties niet: de restwaarde van een toestel dat je via een promotie kreeg, wordt nog aangerekend.",
    },
  ],
  afterCancel: {
    heading: "Als je bij je operator blijft",
    points: [
      "Vraag of een goedkoper abonnement past bij wat je gebruikt; operatoren hebben vaak nieuwere bundels die goedkoper zijn dan die van jou.",
      "Schrap opties die je niet meer gebruikt, zoals extra tv-pakketten of een tweede gsm-lijn.",
      "Zet het nieuwe maandbedrag in je budget, zodat de hogere factuur je in februari niet verrast.",
    ],
  },
  faqs: [
    {
      question: "Kan ik Proximus gratis opzeggen na de prijsverhoging van 2027?",
      answer: "Ja. Volgens Test-Aankoop kunnen klanten van Proximus zonder kosten opzeggen tot de eerste dag van de maand na de prijswijziging. De restwaarde van een toestel uit een promotie blijft wel verschuldigd.",
    },
    {
      question: "Hoeveel duurder wordt Orange in 2027?",
      answer: "Test-Aankoop meldt een stijging van €1 tot €3 per maand, voor zowel gsm- als internetabonnementen, vanaf 10 januari 2027.",
    },
    {
      question: "Wordt Telenet duurder in januari 2027?",
      answer: "In de berichtgeving die we nakeken, vonden we geen bevestigde prijsverhoging bij Telenet voor januari 2027. Kijk na of Telenet je zelf een bericht stuurde.",
    },
    {
      question: "Hoeveel duurder wordt VOO in 2027?",
      answer: "Volgens Test-Aankoop worden internet en bundels bij VOO tot €5,35 per maand duurder vanaf 1 januari 2027, en ook bij VOO kun je kosteloos opzeggen.",
    },
  ],
  sources: belgiumTelecomGuide.sources,
  sourcesNote: "Gecontroleerd op 17 december 2026 aan de hand van de berichtgeving hieronder, gepubliceerd tussen oktober en december 2026. Waar bronnen elkaar tegenspraken, staat dat op deze pagina. Prijzen en voorwaarden kunnen veranderen; de pagina en de brief van je operator zijn het laatste woord.",
  checkedNote: "Gecontroleerd aan de hand van berichtgeving van oktober tot december 2026, onderaan opgesomd.",
  published: "2026-12-17",
  howTo: false,
  cta: "Zet je internet, gsm en tv met hun nieuwe prijzen in Subveris, en zie op één plek wat je gezin elke maand betaalt.",
  relatedLinks: [
    link("SEPA-domiciliëring terugvorderen (Engels)", "/sepa-direct-debit-refund"),
    link("Je abonnementen nakijken in januari (Engels)", "/january-subscription-check"),
    link("Europese Digital Fairness Act (Engels)", "/eu-digital-fairness-act-subscriptions"),
    link("Prijsstijgingen van streamingdiensten (Engels)", "/streaming-price-increases-2026"),
  ],
};

const priceSources = [
  { label: "Spotify Premium België (official prices)", url: "https://www.spotify.com/be-nl/premium/" },
  { label: "TechPulse: Spotify maakt Premium flink duurder in België (August 2026)", url: "https://techpulse.be/nieuws/503488/spotify-maakt-premium-flink-duurder-in-belgie/" },
  { label: "Martia: prijzen digitale abonnementen in België (Netflix prices checked 21 October 2026)", url: "https://martia.be/prijzen-digitale-abonnementen" },
  { label: "Callmepower: Netflix in België, prijzen 2026", url: "https://callmepower.be/nl/telecom/gids/vergelijken/netflix" },
  { label: "Telecompaper: Streamz-abonnementen worden EUR 1 duurder (April 2026)", url: "https://www.telecompaper.com/news/streamz-abonnementen-worden-eur-1-duurder-vanaf-26-april--1565848" },
  { label: "FWD: Streamz verhoogt de prijzen van alle abonnementen met een euro", url: "https://fwd.nl/entertainment/streamz-verhoogt-de-prijzen-van-alle-abonnementen-met-een-euro/" },
  { label: "Anthropic: Claude plans and pricing (official)", url: "https://claude.com/pricing" },
  { label: "Digialps: AI plan prices, December 2026", url: "https://digialps.com/ai-plan-prices-chatgpt-claude-gemini-december-2026/" },
  { label: "Yahoo Finance: All the major streaming price hikes of 2026", url: "https://uk.finance.yahoo.com/news/major-streaming-price-hikes-2026-211206594.html" },
  { label: "NerdWallet: How much did TV streaming prices climb in 2026?", url: "https://www.nerdwallet.com/finance/news/tv-streaming-costs-2026" },
];

const subscriptionPricesAlternates = [
  { hreflang: "en", href: "https://subveris.com/subscription-prices", label: "Read in English" },
  { hreflang: "nl-BE", href: "https://subveris.com/nl/abonnementsprijzen", label: "Lees in het Nederlands" },
  { hreflang: "x-default", href: "https://subveris.com/subscription-prices", label: "" },
];

export const subscriptionPricesGuide: QuestionGuide = {
  path: "/subscription-prices",
  alternates: subscriptionPricesAlternates,
  productName: "Subscription prices",
  badge: "Price list",
  title: "Subscription Prices in December 2026: Streaming, Music, AI",
  description: "What Netflix, Spotify, YouTube Premium, Disney+, Streamz, ChatGPT, Claude and Gemini cost per month in December 2026, in the US and Belgium, with sources.",
  h1: "What do the popular subscriptions cost in December 2026?",
  quickAnswer: "In December 2026 Netflix Standard costs $19.99 a month in the US and €16.99 in Belgium. Spotify Premium Individual costs $12.99 in the US and €13.99 in Belgium since September 2026. ChatGPT Plus, Claude Pro and Google AI Pro all cost about $20 a month. The tables below list every plan with its price and where the number comes from.",
  lastChecked: CHECKED,
  tables: [
    {
      heading: "Prices in Belgium (euro, December 2026)",
      columns: ["Service", "Plan", "Price per month", "Note"],
      rows: [
        ["Netflix", "Basic", "€10.99", "No plan with ads in Belgium yet; Netflix says one comes in 2027"],
        ["Netflix", "Standard", "€16.99", ""],
        ["Netflix", "Premium", "€21.99", ""],
        ["Spotify", "Premium Individual", "€13.99", "Was €11.99 until September 2026"],
        ["Spotify", "Premium Duo", "€19.99", "Was €16.99"],
        ["Spotify", "Premium Family", "€23.99", "Was €20.99; up to 6 people at one address"],
        ["Spotify", "Premium Student", "€6.99", "Unchanged"],
        ["Streamz", "Basic", "€9.99", "€1 more since April 2026"],
        ["Streamz", "Premium", "€14.99", "€1 more since April 2026"],
        ["Streamz", "Premium+", "€22.99", "€1 more since April 2026"],
      ],
      note: "Disney+ and HBO Max are left out for Belgium: the sources we checked give different prices. Prices bought through Proximus, Telenet or another provider can differ.",
    },
    {
      heading: "Streaming and music prices in the US (December 2026)",
      columns: ["Service", "Plan", "Price per month", "Since"],
      rows: [
        ["Netflix", "Standard with ads", "$8.99", "March 2026"],
        ["Netflix", "Standard", "$19.99", "March 2026"],
        ["Netflix", "Premium", "$26.99", "March 2026"],
        ["Disney+", "Premium (no ads)", "$21.49", "Announced September 2026"],
        ["YouTube Premium", "Individual", "$15.99", "10 April 2026"],
        ["YouTube Premium", "Family", "$26.99", "10 April 2026"],
        ["YouTube TV", "Base plan", "$89.99", "New members from 3 December 2026; existing members from 6 January 2027"],
        ["Peacock", "Premium / Premium Plus", "$12.99 / $19.99", "18 August 2026"],
        ["Paramount+", "Essential / Premium", "$8.99 / $13.99", "15 January 2026"],
        ["Apple TV", "Monthly", "$14.99", "28 August 2026"],
        ["Prime Video", "Ad-free add-on", "$4.99", "10 April 2026, on top of Prime"],
        ["Spotify", "Individual / Duo / Family / Student", "$12.99 / $18.99 / $21.99 / $6.99", "2026; sources differ on the month"],
      ],
    },
    {
      heading: "AI subscription prices (US dollars, December 2026)",
      columns: ["Service", "Plan", "Price per month", "Yearly option"],
      rows: [
        ["ChatGPT", "Go", "$8", "No"],
        ["ChatGPT", "Plus", "$20", "No"],
        ["ChatGPT", "Pro", "From $100", "No"],
        ["Claude", "Pro", "$20", "$17 a month billed yearly ($200)"],
        ["Claude", "Max", "$100", ""],
        ["Claude", "Ultra", "$200", ""],
        ["Google AI", "AI Plus", "$4.99", ""],
        ["Google AI", "AI Pro", "$19.99", "$199.99 a year"],
        ["Google AI", "AI Ultra", "$99.99 or $199.99", "Depends on usage level"],
      ],
    },
  ],
  methods: [
    {
      heading: "How to check what you pay",
      steps: [
        "Open your bank or card statements of the last two months and write down every recurring payment.",
        "Compare each amount with the tables above: a higher amount usually means a more expensive plan or extra members.",
        "Check subscriptions billed by Apple, Google Play, Amazon or your telecom provider too; they do not show the service's name on your statement.",
        "Cancel or downgrade what you did not use last month, before the next renewal date.",
      ],
    },
  ],
  afterCancel: {
    heading: "When a price goes up",
    points: [
      "Services must tell you before a price increase; check the email and the date the new price starts.",
      "In Belgium you can cancel a telecom contract for free after a price increase; see the telecom guide below.",
      "A cheaper plan with ads or a yearly plan can lower the price if you keep the service.",
    ],
  },
  faqs: [
    {
      question: "How much is Netflix in Belgium in December 2026?",
      answer: "Basic costs €10.99, Standard €16.99 and Premium €21.99 a month. Netflix has no plan with ads in Belgium yet; it has announced one for 2027.",
    },
    {
      question: "How much is Spotify Premium in Belgium?",
      answer: "Since September 2026 Individual costs €13.99, Duo €19.99, Family €23.99 and Student €6.99 a month.",
    },
    {
      question: "How much is Netflix in the US in December 2026?",
      answer: "Standard with ads costs $8.99, Standard $19.99 and Premium $26.99 a month, since March 2026.",
    },
    {
      question: "Which AI subscription is cheapest?",
      answer: "Google AI Plus at $4.99 a month, then ChatGPT Go at $8. The main plans, ChatGPT Plus, Claude Pro and Google AI Pro, cost about $20 a month.",
    },
  ],
  sources: priceSources,
  sourcesNote: newsNote,
  checkedNote,
  published: "2026-12-17",
  howTo: false,
  cta: "Add your subscriptions to Subveris: it shows what each one costs you per month and per use, and warns you before renewals.",
  relatedLinks: [
    link("Streaming price increases of 2026", "/streaming-price-increases-2026"),
    link("AI subscription prices", "/ai-subscription-prices"),
    link("Telecom price increase in Belgium 2027", "/belgium-telecom-price-increase-2027"),
    link("How much people waste on subscriptions", "/subscription-waste-statistics"),
  ],
};

export const subscriptionPricesGuideNl: QuestionGuide = {
  path: "/nl/abonnementsprijzen",
  locale: "nl",
  alternates: subscriptionPricesAlternates,
  productName: "Abonnementsprijzen",
  badge: "Prijslijst",
  title: "Abonnementsprijzen december 2026: Netflix, Spotify, Streamz",
  description: "Wat Netflix, Spotify, Streamz, YouTube Premium, ChatGPT, Claude en Gemini per maand kosten in december 2026, in België en de VS, met bronnen.",
  h1: "Wat kosten de populaire abonnementen in december 2026?",
  quickAnswer: "In België kost Netflix Standaard €16,99 per maand en Spotify Premium Individual €13,99 sinds september 2026. Streamz kost €9,99 (Basic), €14,99 (Premium) of €22,99 (Premium+) sinds april 2026. ChatGPT Plus, Claude Pro en Google AI Pro kosten elk ongeveer $20 per maand. De tabellen hieronder geven elk abonnement met prijs en bron.",
  lastChecked: CHECKED,
  tables: [
    {
      heading: "Prijzen in België (euro, december 2026)",
      columns: ["Dienst", "Abonnement", "Prijs per maand", "Opmerking"],
      rows: [
        ["Netflix", "Basis", "€10,99", "Nog geen abonnement met reclame in België; Netflix kondigt het aan voor 2027"],
        ["Netflix", "Standaard", "€16,99", ""],
        ["Netflix", "Premium", "€21,99", ""],
        ["Spotify", "Premium Individual", "€13,99", "Was €11,99 tot september 2026"],
        ["Spotify", "Premium Duo", "€19,99", "Was €16,99"],
        ["Spotify", "Premium Family", "€23,99", "Was €20,99; tot 6 personen op één adres"],
        ["Spotify", "Premium Student", "€6,99", "Ongewijzigd"],
        ["Streamz", "Basic", "€9,99", "€1 duurder sinds april 2026"],
        ["Streamz", "Premium", "€14,99", "€1 duurder sinds april 2026"],
        ["Streamz", "Premium+", "€22,99", "€1 duurder sinds april 2026"],
      ],
      note: "Disney+ en HBO Max staan er niet in: de bronnen die we nakeken geven verschillende Belgische prijzen. Via Proximus, Telenet of een andere operator kan de prijs anders zijn.",
    },
    {
      heading: "AI-abonnementen (Amerikaanse dollar, december 2026)",
      intro: "Prijzen in de VS. In België komen er lokale prijzen en btw bij; kijk de officiële prijspagina na voor je koopt.",
      columns: ["Dienst", "Abonnement", "Prijs per maand", "Jaarlijks betalen"],
      rows: [
        ["ChatGPT", "Go", "$8", "Nee"],
        ["ChatGPT", "Plus", "$20", "Nee"],
        ["ChatGPT", "Pro", "Vanaf $100", "Nee"],
        ["Claude", "Pro", "$20", "$17 per maand bij jaarlijkse betaling ($200)"],
        ["Claude", "Max", "$100", ""],
        ["Claude", "Ultra", "$200", ""],
        ["Google AI", "AI Plus", "$4,99", ""],
        ["Google AI", "AI Pro", "$19,99", "$199,99 per jaar"],
        ["Google AI", "AI Ultra", "$99,99 of $199,99", "Hangt af van het gebruik"],
      ],
    },
    {
      heading: "Streaming in de VS (december 2026)",
      columns: ["Dienst", "Abonnement", "Prijs per maand", "Sinds"],
      rows: [
        ["Netflix", "Standard met reclame / Standard / Premium", "$8,99 / $19,99 / $26,99", "Maart 2026"],
        ["Disney+", "Premium (zonder reclame)", "$21,49", "Aangekondigd in september 2026"],
        ["YouTube Premium", "Individual / Family", "$15,99 / $26,99", "10 april 2026"],
        ["Spotify", "Individual / Duo / Family / Student", "$12,99 / $18,99 / $21,99 / $6,99", "2026"],
      ],
    },
  ],
  methods: [
    {
      heading: "Zo controleer je wat je betaalt",
      steps: [
        "Open je bank- of kaartafschriften van de laatste twee maanden en noteer elke terugkerende betaling.",
        "Vergelijk elk bedrag met de tabellen hierboven: een hoger bedrag betekent meestal een duurder abonnement of extra leden.",
        "Kijk ook naar abonnementen die via Apple, Google Play, Amazon of je telecomoperator betaald worden; daar staat de naam van de dienst niet op je afschrift.",
        "Zeg op of kies een goedkoper abonnement voor wat je vorige maand niet gebruikte, vóór de volgende verlengingsdatum.",
      ],
    },
  ],
  afterCancel: {
    heading: "Als een prijs stijgt",
    points: [
      "Een dienst moet je vooraf verwittigen bij een prijsverhoging; kijk in de e-mail vanaf welke datum de nieuwe prijs geldt.",
      "In België mag je een telecomcontract gratis opzeggen na een prijsverhoging; zie de gids over de prijsverhoging van 2027 hieronder.",
      "Een goedkoper abonnement met reclame of een jaarabonnement kan de prijs verlagen als je de dienst houdt.",
    ],
  },
  faqs: [
    {
      question: "Hoeveel kost Netflix in België in december 2026?",
      answer: "Basis kost €10,99, Standaard €16,99 en Premium €21,99 per maand. Een abonnement met reclame bestaat in België nog niet; Netflix kondigde het aan voor 2027.",
    },
    {
      question: "Hoeveel kost Spotify Premium in België?",
      answer: "Sinds september 2026 kost Individual €13,99, Duo €19,99, Family €23,99 en Student €6,99 per maand.",
    },
    {
      question: "Hoeveel kost Streamz in 2026?",
      answer: "Sinds april 2026 kost Basic €9,99, Premium €14,99 en Premium+ €22,99 per maand, telkens €1 meer dan daarvoor.",
    },
    {
      question: "Welk AI-abonnement is het goedkoopst?",
      answer: "Google AI Plus aan $4,99 per maand, daarna ChatGPT Go aan $8. De gewone abonnementen ChatGPT Plus, Claude Pro en Google AI Pro kosten ongeveer $20 per maand.",
    },
  ],
  sources: priceSources,
  sourcesNote: "Nagekeken op 17 december 2026 aan de hand van de bronnen hieronder, gepubliceerd tussen april en december 2026. Waar bronnen elkaar tegenspraken, laten we de prijs weg. Prijzen veranderen; de officiële pagina van de dienst heeft altijd het laatste woord.",
  checkedNote: "Nagekeken aan de hand van berichtgeving van april tot december 2026, zie Bronnen.",
  published: "2026-12-17",
  howTo: false,
  cta: "Zet je abonnementen in Subveris: je ziet wat elk abonnement per maand en per gebruik kost, en je krijgt een seintje vóór elke verlenging.",
  relatedLinks: [
    link("Prijsverhoging telecom 2027: kan ik gratis opzeggen?", "/nl/telecom-prijsverhoging-2027"),
    link("Streaming price increases of 2026 (Engels)", "/streaming-price-increases-2026"),
    link("AI subscription prices (Engels)", "/ai-subscription-prices"),
  ],
};

export const QUESTION_GUIDES: QuestionGuide[] = [
  euDigitalFairnessActGuide,
  belgiumTelecomGuide,
  blackFridayRenewalGuide,
  giftSubscriptionGuide,
  wasteStatisticsGuide,
  clickToCancelGuide,
  aiSubscriptionPricesGuide,
  streamingIncreasesGuide,
  hboMaxExtraMemberGuide,
  januaryCheckGuide,
  subscriptionPricesGuide,
  belgiumTelecomGuideNl,
  subscriptionPricesGuideNl,
];

/** Short labels for the guides hub and other lists. */
export const QUESTION_GUIDE_LINKS: Array<[string, QuestionGuidePath, string]> = [
  ["EU Digital Fairness Act", "/eu-digital-fairness-act-subscriptions", "What the November 2026 proposal would change for subscriptions."],
  ["Telecom price increase in Belgium 2027", "/belgium-telecom-price-increase-2027", "Proximus, Scarlet, Orange and VOO: amounts, dates and free cancelling."],
  ["Black Friday deal renewing at full price?", "/black-friday-subscription-renewal", "Find the renewal price and stop it in time."],
  ["Do gift subscriptions auto-renew?", "/gift-subscription-auto-renew", "Gift codes, gift cards and subscriptions paid with your card."],
  ["How much people waste on subscriptions", "/subscription-waste-statistics", "The December 2026 survey numbers."],
  ["Is FTC click-to-cancel in effect?", "/ftc-click-to-cancel-status", "Where the US rule stands in December 2026."],
  ["AI subscription prices", "/ai-subscription-prices", "ChatGPT, Claude and Gemini plans in December 2026."],
  ["Streaming price increases of 2026", "/streaming-price-increases-2026", "Old and new prices of the big US services."],
  ["HBO Max password sharing in the UK", "/hbo-max-extra-member-uk", "The Extra Member terms from 2 January 2027."],
  ["January subscription check", "/january-subscription-check", "A 20-minute check before the new year's renewals."],
  ["Subscription prices in December 2026", "/subscription-prices", "Netflix, Spotify, Streamz, YouTube and AI plans in the US and Belgium."],
];
