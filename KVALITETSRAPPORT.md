# Gjengens Dummeste – kvalitetssjekk 30. desember 2026

Kjør `npm run test:docker` for å gjenta testene i isolerte containere og
Chrome. Alle 22 tester besto etter rettelsene på `dev`.

## Rettelser

- «Bytt spørsmål» beholder plasseringen og velger et annet spørsmål.
  Testen dekker også gjentakelse og en reservert finale.
- I «Nærmest vinner» får spillere utenfor konkurransen bare registrert
  eksakte treff. Fasit og poengvinnere vises separat.
- Alle 15 klokkeoppgaver har nå fire alternativer som er delelige med fem.
  Egne alternativer beholdes når den gamle banken oppgraderes.
- Tre standardspørsmål har fått tydeligere formuleringer.
- Kontroller utrullingen ved å sammenligne nettleserens JavaScript-fil med
  Docker-bygget og sjekke at `/api/options` ikke har `number` eller `text`.

## Opprinnelige funn før rettelsene

1. **Høy – produksjon viser eldre spørsmålstyper.** Ved kontroll av
   `https://gd.vikingpeak.io/api/options` oppga tjenesten 60 `number` og
   10 `text`. Lokal versjon konverterer disse ved oppstart. Kontroller hvilken
   Docker-versjon som kjører og verifiser at alle 160 quizspørsmål har valg
   etter utrulling. Det offentlige API-et viser ikke fasit eller spørsmålstekst.
2. **Middels – «Bytt spørsmål» kan gjenta samme spørsmål.** Velg ett
   håndplukket spørsmål i spillbyggeren. Bytt det i vertskontrollene.
   `server.js` reduserer spørsmålsnummeret og `game.js` henter samme faste ID.
   Bruk et annet spørsmål fra kategorien ved bytte, slik omspill allerede gjør.
   Behold antall oppgaver og reserverte spørsmål.
3. **Middels – «Nærmest vinner» kan vise feil til trygge spillere.**
   Med tre spillere: La én bli trygg. I finalen svarer bare den trygge
   spilleren, med feil årstall. Vis fasit. `reveal()` sammenligner avstanden
   med `Infinity` når ingen finalister svarer. Spilleren får «Riktig!» og
   økt antall riktige, men ingen finalepoeng. Avklar hvordan svar utenfor
   konkurransen skal vurderes når ingen aktive svar finnes.
4. **Middels – klokkeoppgavene røper svaret.** Alle 15 har bare ett alternativ
   som er delelig med fem. Bruk plausible regnefeil som å glemme én time,
   legge til fem minutter eller blande timer og minutter. Bevar egendefinerte
   alternativer i eksisterende spillbanker.
5. **Lav – formuleringer.** «Norges nasjonalfugl» og «Hovedstaden i Norge»
   kan skrives som hele spørsmål. Presiser «i én og samme kamp» i spørsmålet
   om hattrick. For «Nærmest vinner» bør fasitvisningen skille mellom å ha
   valgt riktig tall og å ha kommet nærmest.

## Dekning og begrensninger

- 100 spill i spillmotoren: 1–20 spillere med hver av tre standardoppsett og
  to egendefinerte oppsett. 3 441 oppgaver inkludert 655 fremprovoserte
  omspill. Kontroll av svarrekkefølger, poeng, runder, finale og taper.
  Dette er kontrollerte svarmønstre, ingen belastningstest.
- Chrome med TV og tre simulerte mobiler: svarvalg, omlasting, automatisk
  fasit, mønsteroppgave, frakobling, Hanoi, spillbygger og administrasjon.
  Egen test med 20 tilkoblede klienter, to rom og serveromstart.
- Lokal standardbank: 160 unike spørsmålstekster etter normalisering,
  60 regnefasiter kontrollert med separate beregninger. Øvrige spørsmål og
  alternativer gjennomlest. Ingen åpenbare fasitfeil funnet. Kildenes innhold
  er ikke verifisert enkeltvis. Ingen endringer i produksjonsdata.
