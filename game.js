import { randomInt, randomUUID } from "node:crypto";
import { replay, shortest } from "./hanoi.js";

const isTask = (q) => q.type === "hanoi" || q.type === "grid";

export function check(ok, msg = "Ugyldig valg") {
  if (!ok) throw Error(msg);
}
export function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
export const active = (g) => g.players.filter((p) => !p.safe);
export const playing = (g) =>
  active(g).filter((p) => !g.tie || g.tie.includes(p.id));
export const answered = (g, p) => Object.hasOwn(g.answers, p.id);
const normalize = (s) => s.trim().toLowerCase().normalize();
const numeric = (s) => Number(s.replace(",", "."));
export function validate(q) {
  check(
    [q.text, q.category, q.pack, q.type].every(
      (v) => typeof v === "string" && v.trim(),
    ) && Array.isArray(q.options),
    "Kontroller tekst, kategori, pakke og svaralternativer.",
  );
  check(
    !q.image || /^\/images\/[\da-f-]+\.(png|jpeg|webp)$/.test(q.image),
    "Ugyldig bilde.",
  );
  if (q.type === "grid") {
    check(
      q.text &&
        q.category &&
        q.pack &&
        q.source === "original:grid" &&
        Number.isInteger(q.tiles) &&
        q.tiles >= 1 &&
        q.tiles <= 15,
      "Velg 1–15 ruter i mønsteret.",
    );
    check(
      Number.isInteger(q.preview) &&
        q.preview >= 2 &&
        q.preview <= 15 &&
        Number.isInteger(q.seconds) &&
        q.seconds >= 3 &&
        q.seconds <= 300,
      "Velg 2–15 sekunder til visning og 3–300 sekunder til svar.",
    );
    return;
  }
  check(
    typeof q.source === "string" &&
      URL.canParse(q.source) &&
      ["http:", "https:"].includes(new URL(q.source).protocol),
    "Oppgi en gyldig kildelenke for hvert svar.",
  );
  if (q.type === "hanoi") {
    if (q.rankPoints) {
      const points = String(q.rankPoints)
        .split(",")
        .map((s) => s.trim());
      check(
        points.length <= 20 &&
          points.every(
            (s, i) =>
              /^[1-9]\d{0,3}$/.test(s) &&
              (!i || Number(s) <= Number(points[i - 1])),
          ),
        "Oppgi synkende poeng fra 1 til 9999, skilt med komma.",
      );
    }
    check(
      Number.isInteger(q.disks) && q.disks >= 2 && q.disks <= 5,
      "Velg 2–5 skiver.",
    );
    check(
      Number.isInteger(q.seconds) && q.seconds >= 3 && q.seconds <= 300,
      "Velg 3–300 sekunder.",
    );
    return;
  }
  check(
    typeof q.text === "string" &&
      q.text.trim() &&
      typeof q.answer === "string" &&
      q.answer.trim() &&
      q.category &&
      q.pack,
    "Fyll ut spørsmål, svar, kategori og pakke.",
  );
  check(["choice", "text", "closest", "number", "order"].includes(q.type));
  if (["choice", "order"].includes(q.type)) {
    check(
      Array.isArray(q.options) &&
        q.options.length >= 2 &&
        q.options.every((x) => typeof x === "string" && x.trim()) &&
        new Set(q.options).size === q.options.length,
      "Bruk minst to ulike svar.",
    );
    if (q.type === "choice")
      check(q.options.includes(q.answer), "Velg et riktig svar.");
    else
      check(
        q.answer === q.options.join(" → "),
        "Fasiten må følge den angitte rekkefølgen.",
      );
  }
  if (["closest", "number"].includes(q.type))
    check(Number.isFinite(numeric(q.answer)), "Svaret må være et tall.");
  if (q.seconds)
    check(
      Number.isInteger(q.seconds) && q.seconds >= 3 && q.seconds <= 300,
      "Velg 3–300 sekunder.",
    );
}
export function start(g, content, options) {
  check(g.players.length >= 3, "Minst tre spillere må bli med.");
  for (const key of ["count", "seconds", "final"])
    check(
      Number.isInteger(options[key]) &&
        options[key] >= (key === "seconds" ? 3 : 1) &&
        options[key] <= (key === "seconds" ? 300 : 20),
    );
  const pool = content.questions.filter(
    (q) =>
      q.enabled && (!options.packs?.length || options.packs.includes(q.pack)),
  );
  const list = pool.filter((q) => !isTask(q));
  const tasks = options.practical ? pool.filter(isTask) : [];
  g.tasks = options.random ? shuffle(tasks) : tasks;
  if (!list.length) list.push(...g.tasks);
  check(list.length, "Ingen aktive spørsmål.");
  g.config = options;
  g.deck = options.random ? shuffle(list) : list;
  g.rules = content.rules.filter(
    (r) => r.enabled && (!options.social || !r.drink),
  );
  g.cursor = 0;
  g.players.forEach((p) => {
    p.safe = false;
    p.total = 0;
    p.lastDrink = 0;
  });
  g.round = 0;
  newRound(g);
}
function newRound(g) {
  g.round++;
  g.number = 0;
  g.tie = null;
  g.winners = [];
  g.players.forEach((p) => (p.score = 0));
  const n = active(g).length;
  g.final = n === 2;
  g.slots = g.final ? 1 : Math.min(n - 2, Math.max(1, Math.floor(n / 4)));
  ask(g);
}
export function ask(g, repeat = false) {
  if (!repeat) {
    g.number++;
    const tasks = g.tasks ?? g.grids; // rooms saved before multiple task types
    const practical =
      tasks?.length &&
      g.number === (g.final ? g.config.final : g.config.count) &&
      !g.tie &&
      !isTask(g.deck[0]);
    const q = practical
      ? tasks[(g.round - 1) % tasks.length]
      : g.deck[g.cursor++ % g.deck.length];
    const previous = g.q?.answer;
    g.q = {
      ...q,
      options: q.shuffle || q.type === "order" ? shuffle(q.options) : q.options,
    };
    if (q.type === "hanoi") g.q.answer = shortest(q.disks);
    if (q.type === "grid") {
      do {
        g.q.answer = shuffle(Array.from({ length: 16 }, (_, i) => i + 1))
          .slice(0, q.tiles)
          .sort((a, b) => a - b)
          .join(",");
      } while (g.q.answer === previous);
    }
  }
  g.phase = g.q.type === "grid" ? "preview" : "question";
  g.turn = randomUUID();
  g.answers = {};
  g.finishes = [];
  g.absent = [];
  g.correct = [];
  g.prompts = [];
  g.duration =
    (g.phase === "preview" ? g.q.preview : g.q.seconds || g.config.seconds) *
    1000;
  g.deadline = Date.now() + g.duration;
  g.paused = null;
}
export function hideGrid(g) {
  g.phase = "question";
  g.duration = g.q.seconds * 1000;
  g.deadline = Date.now() + g.duration;
}
export function submit(g, p, turn, value, receivedAt = Date.now()) {
  check(turn === g.turn, "Spørsmålet er avsluttet.");
  if (answered(g, p)) return;
  check(
    g.phase === "question" && g.paused == null && g.deadline > receivedAt,
    "Svarfristen er ute eller spillet er satt på pause.",
  );
  check(typeof value === "string" && value.trim() && value.length <= 4096);
  const q = g.q;
  if (q.type === "hanoi")
    check(
      replay(q.disks, value)?.C.length === q.disks,
      "Flytt hele tårnet til C med lovlige trekk.",
    );
  if (q.type === "choice") check(q.options.includes(value));
  if (q.type === "order")
    check(
      JSON.stringify(JSON.parse(value).sort()) ===
        JSON.stringify([...q.options].sort()),
    );
  if (["closest", "number"].includes(q.type))
    check(Number.isFinite(numeric(value)), "Skriv et tall.");
  if (q.type === "hanoi" && playing(g).includes(p)) {
    // The order of accepted submissions is authoritative, even within one millisecond.
    const finishes = (g.finishes ??= []);
    const rank = finishes.length + 1;
    const table = q.rankPoints
      ? String(q.rankPoints).split(",").map(Number)
      : [];
    const points =
      table[rank - 1] ??
      Math.max(
        1,
        (table.at(-1) ?? playing(g).length + 1) - (rank - table.length),
      );
    const ms = Math.max(0, g.duration - (g.deadline - receivedAt));
    finishes.push({ id: p.id, rank, points, ms });
  }
  g.answers[p.id] = value;
}
export function award(g, p) {
  if (!playing(g).includes(p) || !g.correct.includes(p.id)) return 0;
  return g.finishes?.find((f) => f.id === p.id)?.points ?? 1;
}
export function undoReveal(g) {
  for (const p of g.players)
    if (g.correct.includes(p.id)) {
      p.total--;
      p.score -= award(g, p);
    }
}
function prompt(g, event, p) {
  const people = p ? [p] : g.players;
  const cooldown = people.some((x) => Date.now() - x.lastDrink < 300000);
  const rules = g.rules.filter(
    (r) => r.event === event && !(r.drink && cooldown),
  );
  const override = event === "wrong" && rules.find((r) => r.id === g.q.rule);
  const matches = rules.filter(
    (r) =>
      (!r.category || r.category === g.q.category) &&
      (!r.round || r.round === g.round),
  );
  const r =
    override ||
    shuffle(matches).sort(
      (a, b) => !!b.category + !!b.round - (!!a.category + !!a.round),
    )[0] ||
    (["wrong", "timeout"].includes(event)
      ? {
          display: "both",
          text: "{player}: Fortell en vits.",
        }
      : null);
  if (!r) return false;
  if (r.drink) {
    people.forEach((x) => (x.lastDrink = Date.now()));
  }
  const vars = {
    player: p?.name || "Alle",
    round: g.round,
    answer:
      g.q.type === "hanoi" ? g.q.answer.match(/../g).join(" · ") : g.q.answer,
    category: g.q.category,
    winner: g.winners
      .map((id) => g.players.find((p) => p.id === id)?.name)
      .join(", "),
  };
  g.prompts.push({
    id: p?.id,
    display: r.display,
    text: r.text.replace(/\{(\w+)\}/g, (s, key) => vars[key] ?? s),
  });
  return true;
}
export function reveal(g, online) {
  const q = g.q;
  const eligible = playing(g);
  const diff = (p) => Math.abs(numeric(g.answers[p.id]) - numeric(q.answer));
  const best = Math.min(
    ...eligible
      .filter((p) => answered(g, p))
      .map((p) => (q.type === "closest" ? diff(p) : Infinity)),
  );
  for (const p of g.players) {
    if (!answered(g, p)) continue;
    const value = g.answers[p.id];
    const ok =
      q.type === "hanoi"
        ? replay(q.disks, value)?.C.length === q.disks
        : q.type === "closest"
          ? diff(p) <= best
          : q.type === "number"
            ? diff(p) <= (q.tolerance || 0)
            : q.type === "order"
              ? value ===
                JSON.stringify(g.deck[(g.cursor - 1) % g.deck.length].options)
              : q.type === "text"
                ? q.answer
                    .split(";")
                    .some((a) => normalize(a) === normalize(value))
                : value === q.answer;
    if (ok) {
      g.correct.push(p.id);
      p.total++;
      p.score += award(g, p);
    }
  }
  g.phase = "reveal";
  g.paused = null;
  if (
    g.players.every((p) => answered(g, p) && !g.correct.includes(p.id)) &&
    prompt(g, "all")
  )
    return;
  for (const p of g.players) {
    if (!answered(g, p)) {
      if (online(p) && !g.absent.includes(p.id)) prompt(g, "timeout", p);
    } else if (!g.correct.includes(p.id)) prompt(g, "wrong", p);
  }
}
export function next(g) {
  if (g.phase === "round") return newRound(g);
  check(g.phase === "reveal");
  if (g.number < (g.final ? g.config.final : g.config.count)) return ask(g);
  const players = playing(g).sort((a, b) => b.score - a.score);
  const slots = g.slots - g.winners.length;
  const cutoff = players[slots - 1].score;
  const tied = players.filter((p) => p.score === cutoff);
  g.winners.push(...players.filter((p) => p.score > cutoff).map((p) => p.id));
  if (tied.length + g.winners.length > g.slots) {
    g.tie = tied.map((p) => p.id);
    return ask(g);
  }
  g.winners.push(...tied.map((p) => p.id));
  g.prompts = [];
  g.tie = null;
  for (const p of active(g))
    if (g.winners.includes(p.id)) {
      p.safe = true;
      if (!g.final) prompt(g, "escape", p);
    }
  if (g.final) {
    g.phase = "done";
    g.loser = active(g)[0].name;
    prompt(g, "final", active(g)[0]);
  } else {
    g.phase = "round";
    prompt(g, "round");
  }
}
