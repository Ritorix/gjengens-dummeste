import { randomUUID } from "node:crypto";
import { hanoiDefaults } from "./hanoi.js";

const alternatives = new Map([
  ["gul", ["grønn", "oransje", "rød"]],
  ["potato", ["carrot", "tomato", "onion"]],
  ["fossekall", ["havørn", "kjøttmeis", "dompap"]],
  ["Oslo", ["Bergen", "Trondheim", "Stavanger"]],
  ["ku", ["geit", "sau", "hest"]],
  ["fredag", ["onsdag", "lørdag", "søndag"]],
  ["mai", ["juni", "mars", "februar"]],
  ["Melkeveien", ["Andromedagalaksen", "Triangelgalaksen", "Virvelgalaksen"]],
  ["Jupiter", ["Saturn", "Neptun", "Uranus"]],
  ["yen", ["yuan", "won", "baht"]],
  ["2469", ["2283", "2561", "2405"]],
  ["1905", ["1814", "1901", "1914"]],
  ["86400", ["84600", "60480", "96000"]],
  ["1969", ["1961", "1967", "1972"]],
  ["42195", ["42000", "42150", "42295"]],
  ["206", ["186", "216", "226"]],
  ["10080", ["10800", "9800", "10200"]],
  ["1912", ["1908", "1914", "1921"]],
  ["1000", ["100", "10000", "500"]],
  ["1994", ["1988", "1992", "1998"]],
]);

// Only update known defaults, including the first multiple-choice conversion.
function refineDefault(q) {
  if (q.pack !== "Gjengens favoritter" || q.type !== "choice") return false;
  if (q.text === "Norges nasjonalfugl" && q.answer === "fossekall") {
    q.text = "Hvilken fugl er Norges nasjonalfugl?";
  } else if (q.text === "Hovedstaden i Norge" && q.answer === "Oslo") {
    q.text = "Hva er hovedstaden i Norge?";
  } else if (
    q.text === "Hva er et hattrick i fotball?" &&
    q.answer === "Tre mål av samme spiller"
  ) {
    q.text = "Hva må til for å få et hattrick i én og samme fotballkamp?";
  } else if (q.category === "Klokka") {
    const match = /^Hvor mange minutter er (\d+) t og (\d+) min\?$/.exec(
      q.text,
    );
    if (!match) return false;
    const hours = Number(match[1]),
      minutes = Number(match[2]);
    const n = hours * 60 + minutes;
    const old =
      hours < 10 ? [n, n + 1, n + 3, n - 2] : [n, n - 2, n - 1, n - 3];
    if (
      hours < 1 ||
      hours > 15 ||
      minutes !== ((hours % 7) + 3) * 5 ||
      q.answer !== String(n) ||
      !q.options?.length ||
      q.options.length !== 4 ||
      !old.every((value, i) => q.options[i] === String(value))
    )
      return false;
    const offsets = [
      [-60, -5, 10],
      [-10, 5, 60],
      [-30, -10, -5],
      [5, 15, 30],
    ];
    q.options = [n, ...offsets[hours % 4].map((delta) => n + delta)].map(
      String,
    );
  } else return false;
  return true;
}

// Convert legacy banks in place so presets, overrides and sources retain their IDs.
export function upgradeChoices(q) {
  if (q.type === "choice") return refineDefault(q);
  if (q.type === "closest" && q.options?.length >= 2) return false;
  if (!["text", "number", "order", "closest"].includes(q.type)) return false;
  const aliases =
    q.type === "text"
      ? q.answer
          .split(";")
          .map((s) => s.trim())
          .filter(Boolean)
      : [q.answer];
  const answer = aliases[0] ?? "";
  let wrong = alternatives.get(answer);
  if (q.type === "order") {
    const parts = q.ordered ?? q.options;
    wrong = parts.slice(1, 4).map((_, i) => {
      const list = [...parts];
      [list[0], list[i + 1]] = [list[i + 1], list[0]];
      return list.join(" → ");
    });
  } else if (q.type === "number" || (q.type === "closest" && !wrong)) {
    const n = Number(answer.replace(",", "."));
    const step = Math.max(1, Math.ceil((Number(q.tolerance) || 0) + 1));
    const offsets =
      n >= step * 3
        ? [
            [-1, 2, -3],
            [1, 3, -2],
            [-2, -1, -3],
            [1, -1, 2],
          ][q.text.length % 4]
        : [1, 2, 4];
    wrong = offsets.map((k) =>
      String(Number((n + step * k).toPrecision(12))).replace(".", ","),
    );
  } else if (q.type === "text") {
    if (aliases.length > 1) q.answerVariants = aliases;
    wrong = wrong ?? [
      ...(q.options ?? []),
      "Ingen av disse",
      "Alle alternativene",
      "Ukjent",
    ];
  }
  q.options = [
    answer,
    ...[...new Set(wrong)].filter((s) => s && !aliases.includes(s)).slice(0, 3),
  ];
  q.answer = answer;
  if (q.type !== "closest") q.type = "choice";
  refineDefault(q);
  return true;
}

export function hanoiQuestion() {
  return {
    ...hanoiDefaults,
    id: randomUUID(),
    pack: "Hanois tårn",
    category: "Praktisk oppgave",
    enabled: true,
    difficulty: "Middels",
  };
}

export function maxMission() {
  return {
    id: randomUUID(),
    name: "Planer med Max",
    event: "wrong",
    display: "phone",
    text: "Planlegg noe med Max, men kanseller når han ikke jobber",
    enabled: true,
    drink: false,
  };
}

export function seed() {
  const questions = [];
  function add(
    category,
    text,
    answer,
    options = [],
    type = "choice",
    explanation = "",
  ) {
    questions.push({
      id: randomUUID(),
      pack: "Gjengens favoritter",
      category,
      text,
      answer: String(answer),
      options: options.map(String),
      type,
      explanation,
      enabled: true,
      shuffle: true,
      difficulty: "Middels",
      seconds: 0,
      tolerance: 0,
    });
  }
  for (const line of `Hvor mange måneder har minst 28 dager?|12|1|2|11
Du løper forbi den som ligger på andreplass. Hvilken plass har du nå?|Andre|Første|Tredje|Siste
Hva veier mest av en kilo fjær og en kilo bly?|Like mye|Bly|Fjær
Hvor mange dyr av hver art tok Moses med i arken i Første Mosebok?|Ingen|To|Fire
Hvor mange ganger kan du trekke 10 fra 100 før du har et annet tall?|Én|Ti|Ni
Hvilket dyr legger de største eggene på land i dag?|Struts|Elefant|Pingvin|Krokodille
Hva heter Norges lengste elv?|Glomma|Numedalslågen|Tanaelva|Nidelva
Hvilket fylke ligger Tromsø i?|Troms|Finnmark|Nordland|Trøndelag
Hva heter Norges høyeste fjell?|Galdhøpiggen|Glittertind|Snøhetta|Gaustatoppen
Hvilken by kalles ofte rosenes by?|Molde|Bergen|Stavanger|Ålesund
Hvor er Nidarosdomen?|Trondheim|Bodø|Oslo|Hamar
Hva heter Norges største innsjø?|Mjøsa|Røssvatnet|Femunden|Tyrifjorden
Hvor ble Grunnloven vedtatt i 1814?|Eidsvoll|Oslo|Bergen|Kiel
Hvilken sekundærfarge får du av blått og gult i den tradisjonelle RYB-modellen?|Grønn|Rød|Lilla|Rosa
Hvem malte Skrik?|Edvard Munch|Pablo Picasso|Henrik Ibsen|Claude Monet
Hva er hovedingrediensen i guacamole?|Avokado|Erter|Agurk|Spinat
Hvilket instrument har vanligvis 88 tangenter?|Piano|Trompet|Fiolin|Gitar
Hvilket land kommer fetaost fra?|Hellas|Italia|Spania|Frankrike
Hva måler et barometer?|Lufttrykk|Temperatur|Vindstyrke|Lydnivå
Hvilken planet kalles den røde planeten?|Mars|Venus|Jupiter|Saturn
Hvilket grunnstoff har symbolet Au?|Gull|Sølv|Argon|Aluminium
Hva er verdens største hav?|Stillehavet|Atlanterhavet|Indiahavet|Sørishavet
Hvilken gass er det mest av i lufta?|Nitrogen|Oksygen|Argon|Karbondioksid
Hva heter verdens raskeste landdyr?|Gepard|Løve|Leopard|Hest
Hvor på kroppen sitter hammeren, ambolten og stigbøylen?|Øret|Foten|Kneet|Ryggen
Hvor mange hjerter har en åttearmet blekksprut?|3|1|2|8
Hvor mange ruter har et vanlig sjakkbrett?|64|32|81|100
Hvilken sport forbindes med Wimbledon?|Tennis|Golf|Cricket|Fotball
Hvilket land arrangerte sommer-OL i 2016?|Brasil|Japan|Kina|USA
Hva er et hattrick i fotball?|Tre mål av samme spiller|Tre gule kort|To selvmål|Fire hjørnespark`.split(
    "\n",
  )) {
    const [text, ...options] = line.split("|");
    add(
      questions.length < 5
        ? "Lurespørsmål"
        : questions.length < 13
          ? "Norge rundt"
          : "Allmennkunnskap",
      text,
      options[0],
      options,
    );
  }
  const countries =
    `Australia:Canberra,Sverige:Stockholm,Danmark:København,Finland:Helsingfors,Island:Reykjavík,Frankrike:Paris,Spania:Madrid,Portugal:Lisboa,Italia:Roma,Tyskland:Berlin,Polen:Warszawa,Hellas:Aten,Belgia:Brussel,Østerrike:Wien,Irland:Dublin,Japan:Tokyo,Kina:Beijing,Canada:Ottawa,Brasil:Brasília,Argentina:Buenos Aires,Peru:Lima,Chile:Santiago,Colombia:Bogotá,Egypt:Kairo,Kenya:Nairobi,Thailand:Bangkok,India:New Delhi,New Zealand:Wellington,Tyrkia:Ankara,Ungarn:Budapest,Tsjekkia:Praha,Estland:Tallinn,Latvia:Riga,Litauen:Vilnius,Kroatia:Zagreb,Slovenia:Ljubljana,Slovakia:Bratislava,Romania:București,Bulgaria:Sofia,Serbia:Beograd`
      .split(",")
      .map((x) => x.split(":"));
  countries.find(([country]) => country === "Hellas")[1] = "Athen";
  countries.forEach(([country, city], i) =>
    add(
      "Hovedsteder",
      `Hva er hovedstaden i ${country}?`,
      city,
      [0, 3, 7, 12].map((j) => countries[(i + j) % countries.length][1]),
    ),
  );
  for (const entry of `Hvilken farge har skallet på en vanlig moden sitron?|gul;gult
Hva heter potet på engelsk?|potato
Norges nasjonalfugl|fossekall;fossekallen
Hovedstaden i Norge|Oslo
Hvilket dyr gir oss kumelk?|ku;kua;ei ku
Hvilken ukedag følger etter torsdag?|fredag
Hvilken måned kommer etter april?|mai
Hva heter galaksen vår?|Melkeveien;Mjølkevegen
Hva heter den største planeten i solsystemet?|Jupiter
Hva heter valutaen i Japan?|yen`.split("\n"))
    add("Kort og godt", ...entry.split("|"), [], "text");
  for (const entry of `Hvor høy er Galdhøpiggen i meter?|2469
Hvilket år gikk Norge ut av unionen med Sverige?|1905
Hvor mange sekunder er det i et døgn?|86400
Når landet det første mennesket på månen (årstall)?|1969
Hvor mange meter er et maraton?|42195
Hvor mange bein har et voksent menneske vanligvis i skjelettet?|206
Hvor mange minutter er det i en uke?|10080
Hvilket år sank Titanic?|1912
Hvor mange liter rommer en kubikkmeter?|1000
Hvilket år var vinter-OL på Lillehammer?|1994`.split("\n"))
    add("Nærmest vinner", ...entry.split("|"), [], "closest");
  for (const entry of `Sola er en stjerne.|Sant
Pingviner kan fly.|Usant
Haier er pattedyr.|Usant
Et skuddår har 366 dager.|Sant
En edderkopp har seks bein.|Usant
Lyn kan slå ned på samme sted flere ganger.|Sant
Venus er nærmere sola enn jorda.|Sant
En trekant har fire hjørner.|Usant
En delfin puster med gjeller.|Usant
Lyd går raskere i vann enn i luft.|Sant`.split("\n"))
    add("Sant eller usant", ...entry.split("|"), ["Sant", "Usant"]);
  for (let i = 1; i <= 15; i++) {
    const a = i + 3,
      b = (i % 7) + 3;
    add(
      "Hoderegning",
      `Hva er ${a} + ${b} × 2?`,
      a + b * 2,
      [],
      "number",
      "Gang før du legger sammen.",
    );
    add("Hoderegning", `Hva er ${a * b} delt på ${b}?`, a, [], "number");
    add("Prosent", `Hva er ${i * 5} % av ${20 * b}?`, i * b, [], "number");
    add(
      "Klokka",
      `Hvor mange minutter er ${i} t og ${b * 5} min?`,
      60 * i + b * 5,
      [],
      "number",
    );
  }
  const wiki = (topic) => "https://en.wikipedia.org/wiki/" + topic;
  const topics = [
    "Gregorian_calendar",
    "Running",
    "Kilogram",
    "Noah%27s_Ark",
    "Subtraction",
    "Ostrich",
    "Glomma",
    "Tromsø",
    "Galdhøpiggen",
    "Molde",
    "Nidaros_Cathedral",
    "Mjøsa",
    "Constitution_of_Norway",
    "RYB_color_model",
    "The_Scream",
    "Guacamole",
    "Piano",
    "Feta",
    "Barometer",
    "Mars",
    "Gold",
    "Pacific_Ocean",
    "Atmosphere_of_Earth",
    "Cheetah",
    "Ossicles",
    "Octopus",
    "Chessboard",
    "Wimbledon_Championships",
    "2016_Summer_Olympics",
    "Hat-trick",
  ];
  const others = [
    "Lemon",
    "Potato",
    "White-throated_dipper",
    "Oslo",
    "Dairy_cattle",
    "Friday",
    "May",
    "Milky_Way",
    "Jupiter",
    "Japanese_yen",
    "Galdhøpiggen",
    "Dissolution_of_the_union_between_Norway_and_Sweden",
    "Day",
    "Apollo_11",
    "Marathon",
    "Human_skeleton",
    "Week",
    "Titanic",
    "Cubic_metre",
    "1994_Winter_Olympics",
    "Sun",
    "Penguin",
    "Shark",
    "Leap_year",
    "Spider",
    "Lightning",
    "Venus",
    "Triangle",
    "Dolphin",
    "Speed_of_sound",
  ];
  for (const [i, q] of questions.entries()) {
    q.source =
      i < 30
        ? wiki(topics[i])
        : i < 70
          ? "https://no.wikipedia.org/wiki/Liste_over_hovedsteder_etter_land"
          : i < 100
            ? wiki(others[i - 70])
            : wiki(
                [
                  "Order_of_operations",
                  "Division_(mathematics)",
                  "Percentage",
                  "Hour",
                ][i % 4],
              );
    if (i >= 100) {
      const [x, y] = q.text.match(/\d+/g);
      q.explanation =
        [
          `${x} + (${y} × 2)`,
          `${x} ÷ ${y}`,
          `${x}/100 × ${y}`,
          `${x} × 60 + ${y}`,
        ][i % 4] + ` = ${q.answer}`;
    }
  }
  questions[1].explanation =
    "Du overtar plassen til den du passerer. Løperen på førsteplass er fortsatt foran deg.";
  questions[3].explanation = "Det var Noah, ikke Moses. Se Første Mosebok 6–7.";
  questions[4].explanation = "100 − 10 = 90. Neste gang trekker du fra 90.";
  questions[71].source = "https://en.wiktionary.org/wiki/potet";
  questions[82].explanation = "24 × 60 × 60 = 86 400";
  questions[86].explanation = "7 × 24 × 60 = 10 080";
  for (const tiles of [4, 5, 6, 7]) {
    questions.push({
      id: randomUUID(),
      pack: "Fingerferdig",
      category: "Praktisk oppgave",
      text: `Husk ${tiles} ruter!`,
      tiles,
      answer: "",
      type: "grid",
      source: "",
      options: [],
      enabled: true,
      difficulty: "Middels",
      seconds: 15,
      preview: 5,
    });
  }
  questions.push(hanoiQuestion());
  questions.forEach(upgradeChoices);
  return {
    questions,
    rules: [
      ["Feil svar", "wrong", "{player}: Ta en slurk!"],
      [
        "Radiostemme",
        "wrong",
        "{player}: Les neste spørsmål som en sportskommentator.",
      ],
      [
        "Mimespill",
        "wrong",
        "{player}: Vis et dyr uten å lage lyd. Klarer gjengen å gjette hvilket?",
      ],
      ["Felles fiasko", "all", "Ingen traff! Alle tar en slurk!"],
      ["Tregingen", "timeout", "{player}: Fortell en vits."],
      ["Rundevinner", "escape", "{player}: Hold en seierstale!"],
      ["Skammens tale", "final", "{player}: Takk for utmerkelsen!"],
      ["Vannpause", "round", "Vannpause for hele gjengen!"],
    ]
      .map(([name, event, text]) => ({
        id: randomUUID(),
        name,
        event,
        text,
        drink: name === "Feil svar" || event === "all",
        enabled: true,
        display: "both",
      }))
      .concat(maxMission()),
    presets: [
      ["Standard", 5, 15],
      ["Hyttetur", 7, 20],
      ["Hurtigspill", 3, 10],
    ].map(([name, count, seconds]) => ({
      id: randomUUID(),
      name,
      count,
      seconds,
      final: 5,
      social: false,
      explain: true,
      random: true,
      practical: true,
    })),
  };
}
