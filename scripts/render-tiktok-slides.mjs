// Renders the TikTok photo-post slides that Autopilot sends to the TikTok inbox.
// Output: client/public/marketing/tiktok/{en,nl,fr}-{1..6}.jpg (1080x1920 JPEG).
// The slides use real app screenshots from client/public/images/app.
// Needs Playwright with Chromium: node scripts/render-tiktok-slides.mjs
// Slide numbers matter: marketing-social.ts matches topics to slides 2-5.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

// Loaded with require so a globally installed Playwright works too.
const { chromium } = createRequire(import.meta.url)("playwright");

const root = process.cwd();
const outDir = path.join(root, "client/public/marketing/tiktok");
const dataUrl = (file, type) => `data:${type};base64,${readFileSync(path.join(root, file)).toString("base64")}`;
const font = dataUrl("client/public/fonts/inter/inter-latin-ext-variable.woff2", "font/woff2");
const fontLatin = dataUrl("client/public/fonts/inter/inter-latin-variable.woff2", "font/woff2");
const logo = dataUrl("client/public/assets/logo.png", "image/png");
const shot = (name) => dataUrl(`client/public/images/app/${name}.webp`, "image/webp");

const TEXT = {
  en: [
    { title: "What do your subscriptions really cost you?", body: "What you pay, what you use and what to change.", image: "dashboard-mobile" },
    { title: "Find the subscriptions you forgot about", body: "Every subscription in one list, with what it costs per month and per year.", image: "dashboard" },
    { title: "See what each day of real use costs", body: "Cost per use shows which subscriptions you pay for but hardly use.", image: "usage" },
    { title: "Which subscriptions are worth it?", body: "Each one gets a value score from what it costs and how often you use it.", image: "scores" },
    { title: "Know what to cancel, and how", body: "Each saving names the reason and the amount. Cancellation guides show the steps.", image: "savings-engine" },
    { title: "No bank login. Free plan.", body: "Track your subscriptions at", image: null },
  ],
  nl: [
    { title: "Wat kosten je abonnementen je echt?", body: "Wat je betaalt, wat je gebruikt en wat je kunt veranderen.", image: "dashboard-mobile" },
    { title: "Vind de abonnementen die je vergeten bent", body: "Al je abonnementen in één lijst, met wat ze per maand en per jaar kosten.", image: "dashboard" },
    { title: "Zie wat elke dag echt gebruik kost", body: "Kost per gebruik toont waarvoor je betaalt maar wat je amper gebruikt.", image: "usage" },
    { title: "Welke abonnementen zijn het waard?", body: "Elk abonnement krijgt een score op basis van wat het kost en hoe vaak je het gebruikt.", image: "scores" },
    { title: "Weet wat je opzegt, en hoe", body: "Elke besparing noemt de reden en het bedrag. Opzeggidsen tonen de stappen.", image: "savings-engine" },
    { title: "Geen bankkoppeling. Gratis plan.", body: "Volg je abonnementen op", image: null },
  ],
  fr: [
    { title: "Combien vous coûtent vraiment vos abonnements ?", body: "Ce que vous payez, ce que vous utilisez et ce qu'il faut changer.", image: "dashboard-mobile" },
    { title: "Retrouvez les abonnements oubliés", body: "Tous vos abonnements dans une seule liste, avec leur coût par mois et par an.", image: "dashboard" },
    { title: "Voyez ce que coûte chaque jour d'utilisation", body: "Le coût par utilisation montre ce que vous payez sans presque l'utiliser.", image: "usage" },
    { title: "Quels abonnements en valent la peine ?", body: "Chacun reçoit un score selon son coût et la fréquence à laquelle vous l'utilisez.", image: "scores" },
    { title: "Sachez quoi résilier, et comment", body: "Chaque économie indique la raison et le montant. Les guides de résiliation montrent les étapes.", image: "savings-engine" },
    { title: "Sans connexion bancaire. Plan gratuit.", body: "Suivez vos abonnements sur", image: null },
  ],
};

const WIDE = new Set(["dashboard", "usage", "scores", "savings-engine"]);

function page(slide) {
  const close = slide.image === null;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Inter; src: url(${fontLatin}) format("woff2"); font-weight: 100 900; unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC; }
@font-face { font-family: Inter; src: url(${font}) format("woff2"); font-weight: 100 900; }
* { box-sizing: border-box; margin: 0; }
html, body { width: 1080px; height: 1920px; }
body { font-family: Inter, sans-serif; background: ${close ? "#0059b3" : "#f4f7fb"}; color: ${close ? "#fff" : "#0f172a"};
  display: flex; flex-direction: column; padding: 150px 90px 120px; }
.brand { display: flex; align-items: center; gap: 22px; font-size: 40px; font-weight: 650; letter-spacing: -0.01em; }
.brand img { width: 72px; height: 72px; border-radius: 18px; }
h1 { font-size: ${close ? 104 : 84}px; line-height: 1.06; font-weight: 750; letter-spacing: -0.03em; margin-top: ${close ? 360 : 90}px; text-wrap: balance; }
p { font-size: 42px; line-height: 1.35; margin-top: 40px; color: ${close ? "rgba(255,255,255,0.88)" : "#475569"}; text-wrap: pretty; }
.shot { flex: 0 1 auto; min-height: 0; margin-top: 80px; border-radius: 36px; overflow: hidden; border: 2px solid #dbe4ef; background: #fff; box-shadow: 0 30px 80px rgba(15, 23, 42, 0.12); }
/* Wide desktop screenshots are zoomed in and cropped from the top left, so the text stays readable on a phone. */
.shot img { display: block; width: ${WIDE.has(slide.image) ? 175 : 100}%; max-width: none; }
.url { font-size: 76px; font-weight: 750; margin-top: 28px; color: #fff; }
</style></head><body>
<div class="brand"><img src="${logo}" alt="">Subveris</div>
<h1>${slide.title}</h1>
<p>${slide.body}</p>
${close ? `<div class="url">subveris.com</div>` : `<div class="shot"><img src="${shot(slide.image)}" alt=""></div>`}
</body></html>`;
}

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
const tab = await context.newPage();
for (const [lang, slides] of Object.entries(TEXT)) {
  for (const [index, slide] of slides.entries()) {
    await tab.setContent(page(slide), { waitUntil: "load" });
    await tab.evaluate(() => document.fonts.ready);
    const jpeg = await tab.screenshot({ type: "jpeg", quality: 84 });
    const file = path.join(outDir, `${lang}-${index + 1}.jpg`);
    writeFileSync(file, jpeg);
    console.log(`${path.relative(root, file)} ${Math.round(jpeg.length / 1024)} KB`);
  }
}
await browser.close();
