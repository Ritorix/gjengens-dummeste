import { randomInt, randomUUID } from "node:crypto";
import { replay, shortest } from "./hanoi.js";

import {
  schedule,
  isTask,
  escapeCount,
  stageError,
  stageFor,
  soloRounds,
  plannedStages,
} from "./setup.js";

export class ValidationError extends Error {}
export function check(ok, msg = "Ugyldig valg") {
  if (!ok) throw new ValidationError(msg);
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

// Rotate a shuffled list for each group of N players. Permuting the tail
// between groups gives N! distinct orders before a layout is reused.
export function dealOptions(g) {
  g.optionOrders = {};
  if (!["choice", "closest"].includes(g.q?.type)) return;
  const base = shuffle(g.q.options);
  const n = base.length;
  // The shared screen takes the next layout after the phones.
  [...shuffle(g.players), null].forEach((player, i) => {
    const order = [...base];
    let rank = Math.floor(i / n);
    for (let j = 1; j < n - 1 && rank; j++) {
      const k = j + (rank % (n - j));
      [order[j], order[k]] = [order[k], order[j]];
      rank = Math.floor(rank / (n - j));
    }
    const offset = i % n;
    const options = order.slice(offset).concat(order.slice(0, offset));
    if (player) g.optionOrders[player.id] = options;
    else g.q.options = options;
  });
}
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
    typeof q.source === "string" &&
      URL.canParse(q.source) &&
      ["http:", "https:"].includes(new URL(q.source).protocol),
    "Oppgi en gyldig kildelenke for hvert svar.",
  );
  check(
    typeof q.text === "string" &&
      q.text.trim() &&
      typeof q.answer === "string" &&
      q.answer.trim() &&
      q.category &&
      q.pack,
    "Fyll ut spørsmål, svar, kategori og pakke.",
  );
  check(
    ["choice", "closest"].includes(q.type),
    "Bruk flervalg for quizspørsmål.",
  );
  check(
    Array.isArray(q.options) &&
      q.options.length >= 2 &&
      q.options.every((x) => typeof x === "string" && x.trim()) &&
      new Set(q.options.map(normalize)).size === q.options.length,
    "Bruk minst to ulike svar.",
  );
  check(q.options.includes(q.answer), "Velg et riktig svar.");
  if (q.type === "closest")
    check(
      q.options.every((x) => Number.isFinite(numeric(x))) &&
        new Set(q.options.map(numeric)).size === q.options.length,
      "Bruk ulike tall som svaralternativer.",
    );
  if (q.seconds)
    check(
      Number.isInteger(q.seconds) && q.seconds >= 3 && q.seconds <= 300,
      "Velg 3–300 sekunder.",
    );
}
export function validateSetup(options) {
  for (const key of ["shareAllCorrect", "shareTask"])
    check(options[key] === undefined || typeof options[key] === "boolean");
  check(
    options.avoidPrevious === undefined ||
      typeof options.avoidPrevious === "boolean",
    "Ugyldig valg for forrige spill.",
  );
  if (options.stages !== undefined) {
    const error = stageError(options.stages);
    check(!error, error);
  }
  for (const key of ["count", "seconds", "final"])
    check(
      Number.isInteger(options[key]) &&
        options[key] >= (key === "seconds" ? 3 : 1) &&
        options[key] <= (key === "seconds" ? 300 : 20),
    );
  for (const key of [
    "packs",
    "categories",
    "taskIds",
    "ruleIds",
    "roundOrder",
    "finalOrder",
  ]) {
    const list = options[key];
    check(
      list === undefined ||
        (Array.isArray(list) &&
          list.every((v) => typeof v === "string") &&
          list.length <= (key.endsWith("Order") ? 20 : 500)),
      "Ugyldig spilloppsett.",
    );
  }
}
export function start(g, content, options) {
  check(g.players.length >= 1, "Minst én spiller må bli med.");
  g.solo = g.players.length === 1;
  validateSetup(options);
  const { quiz, tasks, round, final, choices } = schedule(
    content.questions.filter((q) => q.enabled),
    options,
  );
  check(quiz.length || tasks.length, "Ingen aktive spørsmål.");
  if (options.stages) {
    const error = stageError(options.stages, choices);
    check(!error, error);
  }
  g.orders = { round, final };
  g.tasks = options.random ? shuffle(tasks) : tasks;
  g.config = options;
  // Keep the original order for blocks where random drawing is disabled.
  g.deck = quiz;
  g.drawCounts = [];
  g.previousIds =
    options.avoidPrevious === false ? [] : (g.lastGame?.ids ?? []);
  g.rules = content.rules.filter(
    (r) =>
      r.enabled &&
      (options.ruleIds
        ? options.ruleIds.includes(r.id)
        : !options.social || !r.drink),
  );
  g.players.forEach((p) => {
    p.safe = false;
    p.total = 0;
  });
  g.round = 0;
  newRound(g);
}
function newRound(g) {
  g.round++;
  g.number = 0;
  g.tie = null;
  g.winners = [];
  if (!g.solo || g.round === 1) g.players.forEach((p) => (p.score = 0));
  const n = active(g).length;
  g.final = g.solo ? g.round > soloRounds(g.config) : n === 2;
  if (g.config.stages) {
    g.sequence = stageFor(g.config, g.round, g.final).flatMap((b) =>
      Array(b.count).fill(b),
    );
  }
  g.slots = escapeCount(n);
  ask(g);
}

// Remaining hand-picked slots take priority over random ones. For a wildcard
// draw, also leave enough unused questions for upcoming category blocks.
function reservations(g) {
  const fixed = new Set(),
    needed = new Map();
  if (g.config.stages) {
    const stages = plannedStages(g.config, g.players.length);
    for (let i = g.round - 1; i < stages.length; i++) {
      let skip = i === g.round - 1 ? g.number : 0;
      for (const { slot, count } of stages[i]) {
        const left = count - Math.min(count, skip);
        skip -= count - left;
        if (!left) continue;
        if (slot.startsWith("q:")) fixed.add(slot.slice(2));
        if (slot.startsWith("cat:")) {
          const category = slot.slice(4);
          needed.set(category, (needed.get(category) ?? 0) + left);
        }
      }
    }
  }
  return { fixed, needed };
}

function drawQuestion(g, slot, random, exclude) {
  // JSON-safe counters, in last-seen order, survive disconnects and restarts.
  const counts = new Map(g.drawCounts);
  let question;
  if (slot.startsWith("q:")) {
    question = g.deck.find((q) => q.id === slot.slice(2));
  } else {
    const { fixed, needed } = reservations(g);
    const previous = new Set(g.previousIds);
    // An extra question must not exhaust the next scheduled category.
    const category = slot.slice(4);
    const any =
      slot === "quiz" ||
      (g.tie &&
        g.deck.filter(
          (q) =>
            q.category === category && !counts.has(q.id) && !fixed.has(q.id),
        ).length <= (needed.get(category) ?? 0));
    const pool = any ? g.deck : g.deck.filter((q) => q.category === category);
    check(pool.length, "Oppgaven finnes ikke lenger.");
    const free = new Map();
    for (const q of pool) {
      if (!counts.has(q.id) && !fixed.has(q.id))
        free.set(q.category, (free.get(q.category) ?? 0) + 1);
    }
    let candidates = pool;
    // Relax a preference only when every available choice violates it.
    function prefer(test) {
      const subset = candidates.filter(test);
      if (subset.length) candidates = subset;
    }
    prefer((q) => q.id !== exclude);
    prefer((q) => !fixed.has(q.id));
    const min = candidates.reduce(
      (n, q) => Math.min(n, counts.get(q.id) ?? 0),
      Infinity,
    );
    prefer((q) => (counts.get(q.id) ?? 0) === min);
    if (any)
      prefer((q) => free.get(q.category) > (needed.get(q.category) ?? 0));
    const eligible = new Set(pool.map((q) => q.id));
    const last = [...counts.keys()].reverse().find((id) => eligible.has(id));
    prefer((q) => q.id !== last);
    prefer((q) => !previous.has(q.id));
    if (!counts.size) prefer((q) => q.id !== g.previousIds?.at(-1));
    question = candidates[random ? randomInt(candidates.length) : 0];
  }
  check(question, "Oppgaven finnes ikke lenger.");
  const n = counts.get(question.id) ?? 0;
  counts.delete(question.id);
  counts.set(question.id, n + 1);
  g.drawCounts = [...counts];
  return question;
}

export function ask(g, repeat = false, replace = false) {
  if (!repeat) {
    g.number++;
    // Older saved games have the original deck and no explicit slot order.
    const tasks = g.tasks ?? g.grids ?? [];
    const order = g.final ? g.orders?.final : g.orders?.round;
    const fallback =
      !g.deck.length ||
      (!order &&
        tasks.length &&
        g.number === (g.final ? g.config.final : g.config.count))
        ? "task"
        : "quiz";
    const block = g.sequence?.[(g.number - 1) % g.sequence.length];
    let slot = block?.slot ?? order?.[g.number - 1] ?? fallback;
    // A swap or tiebreaker replaces only this turn, never the saved block.
    if ((g.tie || replace) && slot.startsWith("q:")) {
      const category = g.deck.find((q) => q.id === slot.slice(2))?.category;
      const { fixed } = reservations(g);
      slot = g.deck.some(
        (q) => q.category === category && q.id !== g.q?.id && !fixed.has(q.id),
      )
        ? "cat:" + category
        : "quiz";
    }
    // Swapping a fixed task is a one-turn override. Leave its block intact.
    if (replace && (slot === "task" || slot.startsWith("id:"))) {
      const other = tasks.find((t) => t.id !== g.q.id);
      if (other) slot = "id:" + other.id;
      else if (g.deck.length) slot = "quiz";
      else
        check(
          g.q.type === "grid",
          "Det finnes ingen andre oppgaver i utvalget.",
        );
    }
    let q;
    if (slot === "task" || slot.startsWith("id:")) {
      const index =
        slot === "task" ? 0 : tasks.findIndex((x) => x.id === slot.slice(3));
      check(index >= 0 && tasks.length, "Oppgaven finnes ikke lenger.");
      [q] = tasks.splice(index, 1);
      tasks.push(q);
    } else {
      q = drawQuestion(
        g,
        slot,
        block?.random ?? g.config.random ?? true,
        replace ? g.q?.id : undefined,
      );
      if (replace)
        check(q.id !== g.q?.id, "Det finnes ingen andre spørsmål i utvalget.");
    }
    const previous = g.q?.answer;
    g.q = {
      ...q,
      seconds: block?.seconds ?? q.seconds,
      options: q.options,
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
  g.ready = [];
  g.sharing = null;
  g.taskWinner = null;
  dealOptions(g);
  g.turn = randomUUID();
  g.answers = {};
  g.finishes = [];
  g.absent = [];
  g.correct = [];
  g.prompts = [];
  g.paused = null;
  if (isTask(g.q)) {
    g.phase = "instructions";
    g.duration = g.deadline = null;
  } else beginQuestion(g);
}
export function confirmTask(g, p, turn) {
  check(turn === g.turn && playing(g).includes(p));
  if (g.ready.includes(p.id)) return;
  check(g.phase === "instructions");
  g.ready.push(p.id);
  if (playing(g).every((x) => g.ready.includes(x.id))) {
    g.phase = "countdown";
    g.duration = 3500; // Three seconds, then half a second for “START!”
    g.deadline = Date.now() + g.duration;
  }
}
export function beginQuestion(g) {
  g.phase = g.q.type === "grid" ? "preview" : "question";
  g.duration =
    (g.phase === "preview" ? g.q.preview : g.q.seconds || g.config.seconds) *
    1000;
  g.deadline = Date.now() + g.duration;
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
  const q = g.q;
  check(
    typeof value === "string" &&
      (value.trim() || (q.type === "grid" && value === "")) &&
      value.length <= 4096,
  );
  if (q.type === "hanoi")
    check(
      replay(q.disks, value)?.C.length === q.disks,
      "Flytt hele tårnet til C med lovlige trekk.",
    );
  if (q.type === "choice" || q.type === "closest")
    check(q.options.includes(value), "Velg et av svaralternativene.");
  if (q.type === "grid" && value === q.answer && playing(g).includes(p))
    g.taskWinner ??= p.id;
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
  const rules = g.rules.filter((r) => r.event === event);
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
    (!g.config.ruleIds && ["wrong", "timeout"].includes(event)
      ? {
          display: "both",
          text: "{player}: Fortell en vits.",
        }
      : null);
  if (!r) return false;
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
    template: p
      ? r.text.replace(/\{(\w+)\}/g, (s, key) =>
          key === "player" ? s : (vars[key] ?? s),
        )
      : undefined,
    text: r.text.replace(/\{(\w+)\}/g, (s, key) => vars[key] ?? s),
  });
  return true;
}
const names = new Intl.ListFormat("nb", { type: "conjunction" });
export function screenPrompts(g) {
  const result = [];
  const groups = new Map();
  for (const r of g.prompts ?? []) {
    if (r.display === "phone") continue;
    if (!r.id || !r.template) {
      result.push({ text: r.text });
      continue;
    }
    if (!groups.has(r.template)) {
      const group = { template: r.template, players: [] };
      groups.set(r.template, group);
      result.push(group);
    }
    groups
      .get(r.template)
      .players.push(g.players.find((p) => p.id === r.id).name);
  }
  return result.map(({ text, template, players }) => {
    if (!template) return { text };
    const list = names.format(players);
    return {
      text: template.includes("{player}")
        ? template.replaceAll("{player}", () => list)
        : `${list}: ${template}`,
    };
  });
}

function startSharing(g) {
  if (g.solo) return;
  const task = isTask(g.q);
  const enabled = task ? g.config.shareTask : g.config.shareAllCorrect;
  if (!(enabled ?? !g.config.social)) return;
  let givers;
  if (task) {
    const winner = g.q.type === "hanoi" ? g.finishes[0]?.id : g.taskWinner;
    if (!winner) return;
    givers = [winner];
  } else {
    // A nearest guess earns points, but only an exact answer counts here.
    if (!g.players.every((p) => g.answers[p.id] === g.q.answer)) return;
    givers = g.players.map((p) => p.id);
  }
  g.sharing = {
    givers,
    amount: task ? 3 : 1,
    deadline: Date.now() + 15000,
    gifts: {},
  };
}

export function share(g, p, turn, recipients, now = Date.now()) {
  const s = g.sharing;
  check(
    g.phase === "reveal" && turn === g.turn && s?.givers.includes(p.id),
    "Du kan ikke dele ut nå.",
  );
  if (s.gifts[p.id]) return;
  check(s.deadline > now, "Tiden er ute.");
  check(
    Array.isArray(recipients) &&
      recipients.length === s.amount &&
      recipients.every(
        (id) => id !== p.id && g.players.some((x) => x.id === id),
      ),
    "Velg hvem som skal få slurkene.",
  );
  s.gifts[p.id] = recipients;
  if (s.givers.every((id) => s.gifts[id])) s.deadline = null;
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
          ? diff(p) === 0 || (eligible.includes(p) && diff(p) === best)
          : value === q.answer;
    if (ok) {
      g.correct.push(p.id);
      p.total++;
      p.score += award(g, p);
    }
  }
  g.phase = "reveal";
  g.paused = null;
  startSharing(g);
  if (
    !g.solo &&
    g.players.every((p) => answered(g, p) && !g.correct.includes(p.id)) &&
    prompt(g, "all")
  )
    return;
  for (const p of g.players) {
    if (!answered(g, p)) {
      if (
        (!g.tie || eligible.includes(p)) &&
        online(p) &&
        !g.absent.includes(p.id)
      )
        prompt(g, "timeout", p);
    } else if (!g.correct.includes(p.id)) prompt(g, "wrong", p);
  }
}
export function next(g) {
  if (g.phase === "round") return newRound(g);
  check(g.phase === "reveal");
  g.sharing = null;
  if (
    g.number <
    (g.sequence?.length ?? (g.final ? g.config.final : g.config.count))
  )
    return ask(g);
  if (g.solo) {
    g.prompts = [];
    g.phase = g.final ? "done" : "round";
    return;
  }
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
