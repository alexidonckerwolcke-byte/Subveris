/**
 * Labelled email fixtures for the Gmail detection benchmark.
 *
 * SYNTHETIC DATA. Every email below was written by the Subveris team to resemble the
 * format of real receipts, renewal notices and non-subscription mail in English, Dutch
 * and French. They are not real emails of real people. The set was written by the same
 * team that wrote the detector, so results on it are an engineering regression measure,
 * not an independent estimate of real-world accuracy (see docs/grant-evidence).
 *
 * Label fields: `subscription` says whether a person would want this email turned into a
 * subscription suggestion. Other fields are only checked when given.
 */
export interface EmailFixture {
  id: string;
  lang: "en" | "nl" | "fr";
  subject: string;
  from: string;
  body: string;
  label: {
    subscription: boolean;
    service?: string;
    amount?: number;
    currency?: string;
    frequency?: "monthly" | "yearly" | "weekly" | "quarterly";
    renewalDate?: string;
  };
  note?: string;
}

export const EMAIL_FIXTURES: EmailFixture[] = [
  // ---- Subscription receipts and renewal notices: English ----
  { id: "en-netflix-receipt", lang: "en", subject: "Your Netflix payment receipt", from: "Netflix <info@account.netflix.com>",
    body: "Thanks for your payment. Standard plan. Amount charged: $19.99. Your next billing date is January 14, 2027.",
    label: { subscription: true, service: "Netflix", amount: 19.99, currency: "USD", frequency: "monthly", renewalDate: "2027-01-14" } },
  { id: "en-spotify-monthly", lang: "en", subject: "Your Spotify Premium receipt", from: "Spotify <no-reply@spotify.com>",
    body: "Premium Individual. Total $12.99. Your subscription renews on 3 February 2027.",
    label: { subscription: true, service: "Spotify Premium", amount: 12.99, currency: "USD", frequency: "monthly", renewalDate: "2027-02-03" } },
  { id: "en-youtube-premium", lang: "en", subject: "Your YouTube Premium membership receipt", from: "YouTube <noreply-purchases@youtube.com>",
    body: "Membership: YouTube Premium Individual. Price $15.99/month. Next billing date: Jan 9, 2027.",
    label: { subscription: true, service: "YouTube Premium", amount: 15.99, currency: "USD", frequency: "monthly", renewalDate: "2027-01-09" } },
  { id: "en-adobe-annual", lang: "en", subject: "Your Adobe Creative Cloud annual plan has renewed", from: "Adobe <message@adobe.com>",
    body: "Creative Cloud Photography plan, paid yearly. Total charged: $239.88. Your plan renews on November 30, 2027.",
    label: { subscription: true, service: "Adobe", amount: 239.88, currency: "USD", frequency: "yearly", renewalDate: "2027-11-30" } },
  { id: "en-nordvpn-yearly", lang: "en", subject: "NordVPN subscription renewal confirmation", from: "NordVPN <support@nordvpn.com>",
    body: "Your 1-year plan was renewed. Amount: $99.00 per year. Next renewal: 2027-12-02.",
    label: { subscription: true, service: "NordVPN", amount: 99, currency: "USD", frequency: "yearly", renewalDate: "2027-12-02" } },
  { id: "en-disney-uk", lang: "en", subject: "Your Disney+ subscription receipt", from: "Disney+ <disneyplus@mail.disneyplus.com>",
    body: "Disney+ Standard. You paid £5.99. We'll charge you again on 21 January 2027.",
    label: { subscription: true, service: "Disney Plus", amount: 5.99, currency: "GBP", frequency: "monthly", renewalDate: "2027-01-21" } },
  { id: "en-audible", lang: "en", subject: "Your Audible membership has renewed", from: "Audible <donotreply@audible.com>",
    body: "Audible Premium Plus monthly membership. Charged: $14.95. 1 credit added.",
    label: { subscription: true, service: "Audible", amount: 14.95, currency: "USD", frequency: "monthly" } },
  { id: "en-microsoft365", lang: "en", subject: "Your Microsoft 365 Family subscription renewed", from: "Microsoft <microsoft-noreply@microsoft.com>",
    body: "Thanks for renewing. Microsoft 365 Family, annual subscription. Total: $129.99. Renews on December 1, 2027.",
    label: { subscription: true, service: "Microsoft 365", amount: 129.99, currency: "USD", frequency: "yearly", renewalDate: "2027-12-01" } },
  { id: "en-canva-ca", lang: "en", subject: "Canva Pro invoice", from: "Canva <no-reply@canva.com>",
    body: "Invoice for your Canva Pro subscription. Amount due: CA$16.99. Billing period: monthly.",
    label: { subscription: true, service: "Canva Pro", amount: 16.99, currency: "CAD", frequency: "monthly" } },
  { id: "en-duolingo-trial", lang: "en", subject: "Your Duolingo Super free trial ends soon", from: "Duolingo <hello@duolingo.com>",
    body: "Your trial ends on January 2, 2027. After that your Super subscription renews at $84.99 per year.",
    label: { subscription: true, service: "Duolingo Plus", amount: 84.99, currency: "USD", frequency: "yearly", renewalDate: "2027-01-02" } },
  { id: "en-dropbox", lang: "en", subject: "Your Dropbox Plus receipt", from: "Dropbox <no-reply@dropbox.com>",
    body: "Dropbox Plus monthly subscription. Payment of $11.99 received. Next payment: Jan 18, 2027.",
    label: { subscription: true, service: "Dropbox", amount: 11.99, currency: "USD", frequency: "monthly", renewalDate: "2027-01-18" } },
  { id: "en-unknown-saas", lang: "en", subject: "Receipt for your Linear subscription", from: "Linear <billing@linear.app>",
    body: "Linear Standard plan. Total paid: $8.00. Your subscription renews monthly on January 7, 2027.",
    label: { subscription: true, service: "Linear", amount: 8, currency: "USD", frequency: "monthly", renewalDate: "2027-01-07" } },
  { id: "en-paramount", lang: "en", subject: "Thanks for your Paramount+ payment", from: "Paramount+ <paramountplus@paramountplus.com>",
    body: "Paramount+ Essential. Charged $8.99 on your card. Your membership continues monthly.",
    label: { subscription: true, service: "Paramount", amount: 8.99, currency: "USD", frequency: "monthly" } },
  { id: "en-grammarly-quarterly", lang: "en", subject: "Grammarly Premium receipt", from: "Grammarly <billing@grammarly.com>",
    body: "Your quarterly Grammarly Premium subscription. Total: $59.95. Next charge on 2027-03-15.",
    label: { subscription: true, service: "Grammarly", amount: 59.95, currency: "USD", frequency: "quarterly", renewalDate: "2027-03-15" } },
  { id: "en-hellofresh-weekly", lang: "en", subject: "Your HelloFresh order and weekly plan", from: "HelloFresh <hello@hellofresh.com>",
    body: "Your weekly meal plan box is on its way. Total charged: $79.96 per week.",
    label: { subscription: true, service: "HelloFresh", amount: 79.96, currency: "USD", frequency: "weekly" } },
  { id: "en-icloud", lang: "en", subject: "Your receipt from Apple", from: "Apple <no_reply@email.apple.com>",
    body: "iCloud+ with 200 GB (Monthly). Total $2.99. Renews January 25, 2027.",
    label: { subscription: true, service: "iCloud", amount: 2.99, currency: "USD", frequency: "monthly", renewalDate: "2027-01-25" } },

  // ---- Dutch ----
  { id: "nl-spotify-jaar", lang: "nl", subject: "Je Spotify Premium jaarabonnement is verlengd", from: "Spotify <no-reply@spotify.com>",
    body: "Bedankt! Totaal: €143,88. Volgende betaling op 12 november 2027.",
    label: { subscription: true, service: "Spotify Premium", amount: 143.88, currency: "EUR", frequency: "yearly", renewalDate: "2027-11-12" } },
  { id: "nl-netflix", lang: "nl", subject: "Je betaling voor Netflix", from: "Netflix <info@account.netflix.com>",
    body: "Bedankt voor je betaling. Abonnement: Standaard. Bedrag: €16,99. Volgende factuurdatum: 14 januari 2027.",
    label: { subscription: true, service: "Netflix", amount: 16.99, currency: "EUR", frequency: "monthly", renewalDate: "2027-01-14" } },
  { id: "nl-streamz", lang: "nl", subject: "Je Streamz factuur", from: "Streamz <noreply@streamz.be>",
    body: "Factuur voor je Streamz Premium abonnement. Totaal € 14,99 per maand. Je abonnement wordt verlengd op 20/01/2027.",
    label: { subscription: true, service: "Streamz", amount: 14.99, currency: "EUR", frequency: "monthly", renewalDate: "2027-01-20" } },
  { id: "nl-disney", lang: "nl", subject: "Ontvangstbewijs Disney+", from: "Disney+ <disneyplus@mail.disneyplus.com>",
    body: "Je Disney+ Standard abonnement is verlengd. Betaald: 10,99 EUR. Volgende betaling: 8 januari 2027.",
    label: { subscription: true, service: "Disney Plus", amount: 10.99, currency: "EUR", frequency: "monthly", renewalDate: "2027-01-08" } },
  { id: "nl-proximus", lang: "nl", subject: "Uw factuur van Proximus is beschikbaar", from: "Proximus <factuur@proximus.be>",
    body: "Uw maandelijkse factuur voor internet en tv. Te betalen bedrag: € 87,50. Vervaldatum: 05/01/2027.",
    label: { subscription: true, service: "Proximus", amount: 87.5, currency: "EUR", frequency: "monthly" },
    note: "Telecom bill: a recurring contract. Vervaldatum is the payment due date, not a renewal." },
  { id: "nl-standaard-krant", lang: "nl", subject: "Bevestiging van je digitaal abonnement De Standaard", from: "De Standaard <abonnementen@standaard.be>",
    body: "Je digitaal jaarabonnement is verlengd. Bedrag: €229,00 per jaar. Je abonnement loopt tot 31 december 2027.",
    label: { subscription: true, service: "De Standaard", amount: 229, currency: "EUR", frequency: "yearly" } },
  { id: "nl-basic-fit", lang: "nl", subject: "Je lidmaatschap Basic-Fit: betaling ontvangen", from: "Basic-Fit <noreply@basic-fit.com>",
    body: "We hebben je betaling van €29,99 ontvangen voor je lidmaatschap. Deze wordt elke 4 weken afgeschreven.",
    label: { subscription: true, service: "Basic-Fit", amount: 29.99, currency: "EUR" },
    note: "Every 4 weeks: no frequency label checked." },
  { id: "nl-chatgpt", lang: "nl", subject: "Je ontvangstbewijs van OpenAI", from: "OpenAI <noreply@tm.openai.com>",
    body: "ChatGPT Plus abonnement. Totaal betaald: €23,00. Je abonnement wordt maandelijks verlengd.",
    label: { subscription: true, service: "OpenAI", amount: 23, currency: "EUR", frequency: "monthly" } },
  { id: "nl-youtube", lang: "nl", subject: "Je YouTube Premium lidmaatschap is verlengd", from: "YouTube <noreply-purchases@youtube.com>",
    body: "YouTube Premium Gezin. Prijs: €17,99 per maand. Volgende betaling: 2 februari 2027.",
    label: { subscription: true, service: "YouTube Premium", amount: 17.99, currency: "EUR", frequency: "monthly", renewalDate: "2027-02-02" } },
  { id: "nl-telenet", lang: "nl", subject: "Telenet: je nieuwe factuur", from: "Telenet <noreply@telenet.be>",
    body: "Je factuur voor je abonnement staat klaar. Bedrag: €62,00. Het bedrag wordt via domiciliëring afgehouden.",
    label: { subscription: true, service: "Telenet", amount: 62, currency: "EUR" } },

  // ---- French ----
  { id: "fr-netflix", lang: "fr", subject: "Votre facture Netflix", from: "Netflix <info@account.netflix.com>",
    body: "Montant : 13,49 €. Votre abonnement mensuel sera renouvelé le 4 janvier 2027.",
    label: { subscription: true, service: "Netflix", amount: 13.49, currency: "EUR", frequency: "monthly", renewalDate: "2027-01-04" } },
  { id: "fr-spotify", lang: "fr", subject: "Votre reçu Spotify Premium", from: "Spotify <no-reply@spotify.com>",
    body: "Premium Individual. Total : 13,99 €. Prochain paiement le 3 février 2027.",
    label: { subscription: true, service: "Spotify Premium", amount: 13.99, currency: "EUR", frequency: "monthly", renewalDate: "2027-02-03" } },
  { id: "fr-canal", lang: "fr", subject: "Confirmation de renouvellement de votre abonnement Canal+", from: "CANAL+ <noreply@canalplus.com>",
    body: "Votre abonnement annuel a été renouvelé. Montant prélevé : 239,88 € par an.",
    label: { subscription: true, service: "CANAL+", amount: 239.88, currency: "EUR", frequency: "yearly" } },
  { id: "fr-orange", lang: "fr", subject: "Votre facture Orange est disponible", from: "Orange <facture@orange.be>",
    body: "Facture mensuelle de votre abonnement mobile. Montant à payer : 25,00 €. Prélèvement automatique le 10/01/2027.",
    label: { subscription: true, service: "Orange", amount: 25, currency: "EUR", frequency: "monthly" } },
  { id: "fr-amazon-prime", lang: "fr", subject: "Votre abonnement Amazon Prime", from: "Amazon.fr <prime@amazon.fr>",
    body: "Merci d'être membre Prime. Votre abonnement annuel a été renouvelé pour 69,90 €. Prochain renouvellement : 12 décembre 2027.",
    label: { subscription: true, service: "Amazon Prime", amount: 69.9, currency: "EUR", frequency: "yearly", renewalDate: "2027-12-12" } },
  { id: "fr-deezer", lang: "fr", subject: "Votre paiement Deezer Premium", from: "Deezer <noreply@deezer.com>",
    body: "Paiement de 11,99 € reçu pour votre abonnement Deezer Premium. Prochain prélèvement le 19 janvier 2027.",
    label: { subscription: true, service: "Deezer", amount: 11.99, currency: "EUR", frequency: "monthly", renewalDate: "2027-01-19" } },
  { id: "fr-claude", lang: "fr", subject: "Votre reçu d'Anthropic", from: "Anthropic <invoice+statements@mail.anthropic.com>",
    body: "Claude Pro. Total payé : 21,78 €. Votre abonnement est renouvelé chaque mois.",
    label: { subscription: true, service: "Anthropic", amount: 21.78, currency: "EUR", frequency: "monthly" } },

  // ---- Not subscriptions (should produce no suggestion) ----
  { id: "neg-password-reset", lang: "en", subject: "Reset your password", from: "Accounts <no-reply@accounts.example.com>",
    body: "Someone asked to reset the password for your account. Click the link to choose a new password.", label: { subscription: false } },
  { id: "neg-netflix-newsletter", lang: "en", subject: "New on Netflix this week", from: "Netflix <info@mailer.netflix.com>",
    body: "Check out the new series and films arriving on Netflix this week.", label: { subscription: false } },
  { id: "neg-promo-spotify", lang: "en", subject: "Try 3 months of Premium for $0", from: "Spotify <no-reply@spotify.com>",
    body: "Get Premium free for 3 months. After that it's $12.99/month. Cancel anytime. Offer ends soon.", label: { subscription: false },
    note: "Marketing offer for a plan the person does not have." },
  { id: "neg-amazon-order", lang: "en", subject: "Your Amazon.com order #112-4455 has shipped", from: "Amazon.com <shipment-tracking@amazon.com>",
    body: "Your package with 1 item is on the way. Order total: $34.17. Arriving Tuesday.", label: { subscription: false } },
  { id: "neg-uber-trip", lang: "en", subject: "Your Thursday evening trip with Uber", from: "Uber Receipts <noreply@uber.com>",
    body: "Thanks for riding. Total €12.40. Trip fare and booking fee. Download your receipt.", label: { subscription: false },
    note: "One-off ride receipt." },
  { id: "neg-bank-statement", lang: "en", subject: "Your monthly statement is ready", from: "Your Bank <statements@bank.example.com>",
    body: "Your credit card statement for November is available. New balance: $1,204.33. Payment due January 5, 2027.", label: { subscription: false } },
  { id: "neg-flight", lang: "en", subject: "Booking confirmation: Brussels to Lisbon", from: "Airline <booking@airline.example.com>",
    body: "Your flight is confirmed. Total paid: €189.40. Departure 14 March 2027.", label: { subscription: false } },
  { id: "neg-github-security", lang: "en", subject: "[GitHub] A new SSH key was added to your account", from: "GitHub <noreply@github.com>",
    body: "A new public key was added to your account. If you did not do this, remove it.", label: { subscription: false } },
  { id: "neg-cancelled", lang: "en", subject: "Your Hulu subscription has been cancelled", from: "Hulu <hulu@hulumail.com>",
    body: "We're sorry to see you go. You will not be charged again. You can watch until January 3, 2027.", label: { subscription: false },
    note: "A cancellation, not a running subscription." },
  { id: "neg-friend-email", lang: "en", subject: "Dinner on Friday?", from: "Sam <sam.example@gmail.com>",
    body: "Hey, are we still on for Friday? I booked the table for 8.", label: { subscription: false } },
  { id: "neg-webinar", lang: "en", subject: "Webinar: grow your membership business", from: "Events <events@saas.example.com>",
    body: "Join our free webinar on subscription pricing and membership growth. Register today.", label: { subscription: false } },
  { id: "neg-refund", lang: "en", subject: "Your refund has been processed", from: "Store <support@store.example.com>",
    body: "We refunded $45.00 to your card for order 7781. It can take 5 days to appear.", label: { subscription: false } },
  { id: "neg-nl-bol-order", lang: "nl", subject: "Je bestelling bij bol is verzonden", from: "bol <noreply@bol.com>",
    body: "Je pakket is onderweg. Totaal bedrag bestelling: €24,99. Bezorging morgen.", label: { subscription: false } },
  { id: "neg-nl-promo-streamz", lang: "nl", subject: "Nu 1 maand gratis Streamz", from: "Streamz <noreply@streamz.be>",
    body: "Probeer Streamz Premium 1 maand gratis. Daarna €14,99 per maand. Altijd opzegbaar.", label: { subscription: false } },
  { id: "neg-nl-afspraak", lang: "nl", subject: "Bevestiging van je afspraak bij de tandarts", from: "Praktijk <noreply@tandarts.example.be>",
    body: "Je afspraak staat gepland op 12 januari 2027 om 9:30.", label: { subscription: false } },
  { id: "neg-nl-nieuwsbrief", lang: "nl", subject: "Nieuwsbrief: 5 tips om te besparen op je abonnementen", from: "Spaarblog <nieuws@spaarblog.example.be>",
    body: "Lees onze tips om minder te betalen voor Netflix, Spotify en je gsm-abonnement.", label: { subscription: false } },
  { id: "neg-nl-boete", lang: "nl", subject: "Betalingsherinnering parkeerboete", from: "Stad <parkeren@stad.example.be>",
    body: "Gelieve het bedrag van €58,00 te betalen voor 20/01/2027.", label: { subscription: false } },
  { id: "neg-fr-commande", lang: "fr", subject: "Votre commande a été expédiée", from: "Boutique <commandes@boutique.example.fr>",
    body: "Votre colis est en route. Montant total de la commande : 39,90 €.", label: { subscription: false } },
  { id: "neg-fr-promo", lang: "fr", subject: "Offre spéciale : -50 % sur Deezer Premium", from: "Deezer <noreply@deezer.com>",
    body: "Profitez de 50 % de réduction sur votre abonnement Premium pendant 3 mois. Offre valable jusqu'au 31 décembre.", label: { subscription: false } },
  { id: "neg-fr-rdv", lang: "fr", subject: "Rappel de votre rendez-vous", from: "Cabinet <rdv@cabinet.example.be>",
    body: "Nous vous rappelons votre rendez-vous du 7 janvier 2027 à 14h.", label: { subscription: false } },
  { id: "neg-fr-securite", lang: "fr", subject: "Nouvelle connexion à votre compte", from: "Compte <securite@service.example.fr>",
    body: "Une nouvelle connexion a été détectée sur votre compte. Si ce n'était pas vous, changez votre mot de passe.", label: { subscription: false } },
];
