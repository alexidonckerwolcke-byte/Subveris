# VLAIO Innovatieve starterssteun: business- en validatieplan (ontwerp)

> **Eerst lezen.**
> - De starterssteun van VLAIO is een vast bedrag van € 50.000, uitbetaald in 2 schijven van
>   € 25.000, voor een proof of concept of een proof of business.
> - Controleer deze voorwaarden op de actuele VLAIO-pagina voor je indient:
>   - een kleine onderneming met zetel in Vlaanderen, jonger dan 2 jaar;
>   - minstens € 5.000 eigen vermogen;
>   - projectkosten van minstens € 70.000 of één persoonsjaar;
>   - de onderneming speelt een voortrekkersrol.
> - De aanvraag loopt via een erkende VLAIO-partner, en er volgt een pitch van 15 minuten voor
>   een jury.
> - `[TE BEVESTIGEN]` staat bij feiten die alleen de oprichter kent.
> - Dit is een vertaling van `vlaio-business-validation-plan.md`. Hou beide versies gelijk.

---

## 1. Onderneming en project in het kort

- **Onderneming:** `[TE BEVESTIGEN: juridische naam, rechtsvorm, oprichtingsdatum, zetel (Vlaamse
  gemeente), ondernemingsnummer. VLAIO heeft ze nodig, maar zet ze niet in de publieke
  repository.]`
- **Projecttitel:** "Subveris: bewijzen dat abonnementsadvies op basis van gebruik gezinnen geld
  bespaart".
- **Looptijd:** 12 maanden.
- **Doel:** met 30 tot 50 echte Belgische gezinnen aantonen dat Subveris:
  - hun abonnementen juist herkent;
  - hun gebruik juist meet;
  - advies geeft waarmee ze akkoord gaan en waarnaar ze handelen, met besparingen die in euro
    bevestigd zijn.

## 2. Het probleem en de kans

- Europese consumenten verliezen het overzicht over wat hun abonnementen kosten. In een bevraging
  van 20.000 consumenten in 20 landen was 45% verrast door het totaal van hun abonnementen
  (Intrum, 2023).
- Bestaande tools vertrekken van betalingen. Die tonen wat je betaalt, maar niet of je het
  gebruikt.
- In november 2026 stelde de Europese Commissie de Digital Fairness Act voor, tegen
  abonnementsvallen. Opzeggen wordt eenvoudiger, maar weten *wat* je opzegt blijft het probleem
  van de consument.
- Subveris beantwoordt die vraag met gemeten gebruik, in het Nederlands, Frans en Engels. Dat past
  bij België als eerste markt.

## 3. Wat er vandaag al bestaat (technische haalbaarheid tot nu toe)

Subveris draait live op subveris.com, met een webapp, een browserextensie (Chrome, Edge, Firefox)
en een API. Bewijs uit de code (details in `docs/grant-evidence/`):

| Onderdeel | Status | Bewijs |
|---|---|---|
| Gebruiksmeting in de browser | Werkt | Herhaling van de echte tracker: gemiddelde fout 4,4 min per situatie (synthetisch) |
| Herkenning in e-mail, NL/FR/EN | Werkt, enkel synthetisch getest | Precisie 91,7%, recall 100% op 54 gelabelde e-mails (synthetisch) |
| Waardescore, besparingsmotor, bevestigde besparingen | Werkt | 837 geautomatiseerde tests; 10 soorten besparingen; verwachte tegenover behaalde besparing |
| Gezinsabonnement | Werkt | Voegt de abonnementen van gezinsleden samen in één munt |
| Gegevensbescherming | Deels klaar | Gmail-tokens versleuteld (AES-GCM); beveiliging per rij (row-level security); export en verwijdering van gegevens. Nog niet gedaan: CASA-beoordeling van Google, DPIA, externe penetratietest |

**Wat niet bewezen is:** niets hiervan is gemeten bij echte gezinnen. Alle cijfers over
nauwkeurigheid zijn synthetisch. Dit project dicht die kloof.

## 4. Projectplan (12 maanden)

| Maanden | Werk | Resultaat |
|---|---|---|
| 1–2 | Voorbereiding van de pilot: toestemmingsformulier, korte DPIA, onderzoekslogging achter een opt-in (log van nagekeken suggesties, feedback op advies, wekelijkse check-in; zie `pilot-protocol.md`, deel 7), werving | Pilot klaar; logging getest |
| 2–4 | Verificatie van Google voor de beperkte scope en CASA-beveiligingsbeoordeling opgestart voor Gmail-toegang | Gmail beschikbaar voor alle pilotdeelnemers, niet alleen voor testgebruikers |
| 3–8 | Pilot 1: 30 tot 50 gezinnen, 8 weken per gezin, België, NL/FR/EN | Echte precisie en recall van de herkenning; overeenkomst van de gebruiksmeting; juistheid van het advies; bevestigde besparingen |
| 6–10 | Verbeteringen op basis van pilotgegevens: herkenningsregels voor echte facturen; eerste versie van de methode voor gebruik buiten de browser (wekelijkse check-in plus optionele export van schermtijd) | Gemeten verbetering op pilotgegevens |
| 9–12 | Proof of business: overstap van Free naar Premium of Family bij pilotdeelnemers en nieuwe gebruikers; prijstest | Conversiegraad, betalingsbereidheid, terugverdientijd per gebruiker |
| 12 | Eindrapport | Go/no-go voor een aanvraag bij de EIC Accelerator op TRL 6 |

### Succescriteria (vast te leggen voor de start van de pilot)

- Minstens 30 gezinnen maken de pilot af.
- Precisie van de e-mailherkenning van minstens 85% in echte mailboxen.
- Minstens 60% van het advies "niet gebruikt" wordt door de deelnemers als juist bevestigd.
- De mediane bevestigde besparing per gezin wordt gerapporteerd, samen met het aandeel gezinnen
  van wie de bevestigde besparing hoger is dan de prijs van Premium (€ 7,99 per maand).
- Minstens `[TE BEVESTIGEN]`% van de pilotgebruikers stapt over naar een betalend abonnement, of
  zegt dat te willen doen.

## 5. Waarom dit onderzoek en ontwikkeling met een hoog risico is

1. **De nauwkeurigheid in de praktijk is onbekend.**
   - De synthetische tests zijn geschreven door het team dat de herkenning bouwde. Echte
     mailboxen zijn rommeliger: andere talen, pdf-facturen, bundels, gezinsabonnementen.
   - De echte precisie kan veel lager liggen, en dat weten we pas als we het meten.
2. **Gebruik buiten de browser.**
   - Onze eigen simulatie toont dat de precisie van het advies "niet gebruikt" daalt van 100%
     naar 57,7% wanneer 90% van het gebruik in apps op tv of gsm gebeurt. Belgische gezinnen
     kijken veel op tv.
   - Het is een open vraag of een licht signaal waarvoor de gebruiker zelf toestemming geeft (een
     wekelijkse check-in van 10 seconden of een export van schermtijd) die kloof kan dichten.
3. **Toegang tot e-mail.**
   - Om Gmail voor veel gebruikers te lezen zijn de verificatie van Google voor de beperkte scope
     en een CASA-beveiligingsbeoordeling nodig. De uitkomst en de timing hebben we niet in
     handen.
4. **Gedrag.**
   - Ook juist advies leidt misschien niet tot opzeggen. De waarde van het product hangt af van
     bevestigde besparingen, en die kan alleen een pilot aantonen.

## 6. Waarom het commerciële potentieel hoog is

- **Terugkerende inkomsten**, met prijzen die al live staan:
  - Premium: € 7,99 per maand of € 79,99 per jaar;
  - Family: € 14,99 per maand of € 149,99 per jaar.
- **Een ingebouwd bewijs van waarde.** Het product toont elke gebruiker of de bevestigde
  besparingen hoger zijn dan wat Subveris kost. Dat maakt de waarde makkelijk te controleren,
  voor gebruikers en voor investeerders.
- **Kanalen met lage acquisitiekosten zijn al in gebruik:**
  - 54 publieke gids- en prijspagina's, waaronder Nederlandstalige pagina's;
  - pagina's die geoptimaliseerd zijn voor zoekmachines en AI-assistenten;
  - een affiliateprogramma voor creators, met referralcodes.
- **Wind in de rug door regelgeving:** de Digital Fairness Act maakt opzeggen in de hele EU
  eenvoudiger.
- **Een pad naar schaal:** na België delen Nederland en Frankrijk de talen die Subveris al
  ondersteunt. De EIC Accelerator is de volgende financieringsstap, zodra de pilot TRL 6 aantoont.
- **Tractie vandaag:** `[TE BEVESTIGEN: gebruikers, betalende klanten, omzet. Niet schatten.]`

## 7. Voortrekkersrol

- Subveris meet het **gebruik** van abonnementen, niet alleen de betalingen, en houdt "geen
  gegevens" gescheiden van "geen gebruik".
- Het bevestigt besparingen achteraf in plaats van ze te beloven.
- Het leest facturen op het toestel zelf, in drie talen.
- `[TE BEVESTIGEN: controleer dat geen Vlaamse of Belgische onderneming abonnementsadvies op
  basis van gebruik aanbiedt. De jury zal ernaar vragen.]`

## 8. Budget (structuur; bedragen te bevestigen)

| Kost | Bedrag |
|---|---|
| Tijd van de oprichter op het project `[TE BEVESTIGEN: maanden × kost]` | `[€]` |
| Data/ML-engineer, deeltijds, maanden 6–12 `[TE BEVESTIGEN]` | `[€]` |
| CASA-beveiligingsbeoordeling van Google `[offerte van een erkend labo]` | `[€]` |
| Externe penetratietest `[offerte]` | `[€]` |
| DPIA en juridische nalezing van het toestemmingsformulier `[offerte]` | `[€]` |
| Vergoeding voor pilotdeelnemers (bijvoorbeeld 45 × één jaar Premium, of waardebonnen) | `[€]` |
| Infrastructuur (Supabase, Render, Gemini API) voor 12 maanden `[uit facturen]` | `[€]` |
| **Totaal (minstens € 70.000 of één persoonsjaar)** | `[€]` |
| VLAIO-starterssteun | € 50.000 |
| Eigen middelen, andere bronnen | `[€]` |

## 9. Team

`[TE BEVESTIGEN: oprichter(s), achtergrond, tijd op het project, adviseurs, geplande
aanwerving.]`

## 10. Pitch voor de jury (15 minuten)

1. Het probleem in één voorbeeld: een gezin dat voor zes diensten betaalt en er drie gebruikt
   (1 min).
2. Live demo: extensie, gebruiksdagen, score, een Nederlandstalige factuur die herkend wordt,
   bevestigde besparingen (5 min).
3. Wat bewezen is en wat niet, met de synthetische cijfers duidelijk als synthetisch aangegeven
   (2 min).
4. Het pilotplan en de succescriteria (3 min).
5. De risico's, en waarom die overheidssteun verantwoorden (2 min).
6. Het businessmodel en de volgende stap na VLAIO: de EIC Accelerator (2 min).

## Bronnen

- Intrum, European Consumer Payment Report 2023, zoals besproken door [Yahoo Finance](https://finance.yahoo.com/news/intrum-millions-lose-sight-spending-073500072.html?.tsrc=rss)
- Europese Commissie, [Making your online experience fairer](https://commission.europa.eu/news-and-media/news/making-your-online-experience-fairer-2026-11-11_en) (voorstel voor de Digital Fairness Act)
- Subveris: `docs/grant-evidence/` (architectuur, benchmark, TRL-roadmap, pilotprotocol)
