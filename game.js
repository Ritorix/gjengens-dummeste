import { randomInt, randomUUID } from "node:crypto";
import { replay, shortest } from "./hanoi.js";

import { schedule, isTask, roundCount, stageError } from "./setup.js";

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
export const playing = (g) =>
  g.players.filter((p) => !g.tie || g.tie.includes(p.id));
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
  // Older presets can restrict the deck by pack or category.
  const selected = new Set(quiz.map((q) => q.id));
  g.reserve = content.questions.filter(
    (q) => q.enabled && !isTask(q) && !selected.has(q.id),
  );
  g.drawCounts = [];
  g.usedMissions = [];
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
    p.score = 0;
    p.total = 0;
  });
  g.round = 0;
  newRound(g);
}
function newRound(g) {
  g.missions = [];
  g.round++;
  g.number = 0;
  g.tie = null;
  g.winners = [];
  g.sharing = null;
  g.prompts = [];
  g.final = g.round > roundCount(g.config);
  if (g.config.stages) {
    const stage = g.final
      ? g.config.stages.at(-1)
      : g.config.stages[g.round - 1];
    g.sequence = stage.flatMap((b) => Array(b.count).fill(b));
  }
  for (const p of g.players) p.beforeRound = p.score;
  if (g.final && !g.solo) {
    for (const p of g.players) {
      p.qualifying = p.beforeRound;
      const ahead = g.players.filter(
        (x) => x.beforeRound > p.beforeRound,
      ).length;
      p.bonus = Math.max(0, 3 - ahead);
      p.score = p.bonus;
    }
    if (!g.config.social) {
      const leaders = g.players.filter((p) => p.bonus === 3);
      g.leader = leaders[randomInt(leaders.length)].id;
      g.phase = "prepare";
      g.turn = randomUUID();
      g.deadline = Date.now() + 20000;
      return;
    }
  }
  ask(g);
}

// Remaining hand-picked slots take priority over random ones. For a wildcard
// draw, also leave enough unused questions for upcoming category blocks.
function reservations(g) {
  const fixed = new Set(),
    needed = new Map();
  if (g.config.stages) {
    const stages = g.config.stages;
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
  // In the finale an unused question takes precedence over a fixed selection.
  if (g.final && slot.startsWith("q:") && counts.has(slot.slice(2))) {
    const fixed = g.deck.find((q) => q.id === slot.slice(2));
    slot = fixed ? "cat:" + fixed.category : "quiz";
  }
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
    let pool = any ? g.deck : g.deck.filter((q) => q.category === category);
    if (g.final) {
      const unused = (q) => !counts.has(q.id);
      if (!pool.some(unused)) pool = g.deck;
      if (!pool.some(unused)) pool = [...g.deck, ...(g.reserve ?? [])];
      if (pool.some(unused)) pool = pool.filter(unused);
    }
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

function lengthOfRound(g) {
  return g.sequence?.length ?? (g.final ? g.config.final : g.config.count);
}

export function canRepeat(g) {
  return (
    !g.final ||
    isTask(g.q) ||
    (g.drawCounts?.length ?? 0) >= g.deck.length + (g.reserve?.length ?? 0)
  );
}

export function ask(g, repeat = false, replace = false) {
  if (repeat) check(canRepeat(g), "Det finnes fortsatt ubrukte spørsmål.");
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
    const block = g.sequence?.[g.number - 1];
    let slot = block?.slot ?? order?.[g.number - 1] ?? fallback;
    if (g.tie && (g.deck.length || g.reserve?.length))
      slot = isTask(g.q) ? "quiz" : "cat:" + g.q.category;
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
  g.double = g.final && !g.solo && !g.tie && g.number > lengthOfRound(g) - 3;
  g.sharing = null;
  if (!isTask(g.q)) g.q.options = shuffle(g.q.options);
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
  check(
    !g.tie || g.tie.includes(p.id),
    "Bare de som står likt deltar i omspillet.",
  );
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
  if (q.type === "hanoi" || (q.type === "grid" && value === q.answer)) {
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
    finishes.push({ id: p.id, rank, points: points * (g.double ? 2 : 1), ms });
  }
  g.answers[p.id] = value;
}
export function award(g, p) {
  if (!playing(g).includes(p) || !g.correct.includes(p.id)) return 0;
  return g.finishes?.find((f) => f.id === p.id)?.points ?? (g.double ? 2 : 1);
}
export function undoReveal(g) {
  g.missions = (g.missions ?? []).filter((m) => m.turn !== g.turn);
  for (const p of g.players)
    if (g.correct.includes(p.id)) {
      p.total--;
      p.score -= award(g, p);
    }
}

function missionsDue(g) {
  return (
    g.phase === "round" ||
    g.phase === "done" ||
    (g.phase === "reveal" && g.number >= lengthOfRound(g))
  );
}

function blocksProgress(g, mission) {
  return !mission.received || (missionsDue(g) && !mission.completed);
}

export function waitingForMissions(g) {
  return (g.missions ?? []).some((m) => blocksProgress(g, m));
}

export function personalMissions(g, player) {
  if (!player) return [];
  return (g.missions ?? [])
    .filter((m) => m.player === player.id && !m.completed)
    .map(({ id, text, received }) => ({
      id,
      text,
      received,
      due: missionsDue(g),
    }));
}

export function confirmMission(g, player, id, action) {
  const mission = g.missions?.find(
    (m) => m.id === id && m.player === player.id,
  );
  check(mission, "Oppdraget finnes ikke lenger.");
  if (action === "receiveMission") mission.received = true;
  else {
    check(
      action === "completeMission" && mission.received,
      "Bekreft mottak først.",
    );
    mission.completed = true;
  }
}

export function overrideMissions(g) {
  check(waitingForMissions(g));
  g.missions = g.missions.filter((m) => !blocksProgress(g, m));
}

function prompt(g, event, p) {
  const allowPrivate =
    g.phase !== "reveal" || (!g.tie && g.number <= lengthOfRound(g) - 2);
  const rules = g.rules.filter((r) => r.event === event);
  const override = event === "wrong" && rules.find((r) => r.id === g.q.rule);
  const matches = rules.filter(
    (r) =>
      (!r.category || r.category === g.q.category) &&
      (!r.round || r.round === g.round),
  );
  // Track the template before substituting names, across all rounds.
  const available = (rule) =>
    rule.display !== "phone" ||
    (allowPrivate && !g.usedMissions?.includes(normalize(rule.text)));
  const eligible = matches.filter(available);
  if (override ? !available(override) : matches.length && !eligible.length)
    return false;
  const r =
    override ||
    shuffle(eligible).sort(
      (a, b) => !!b.category + !!b.round - (!!a.category + !!a.round),
    )[0] ||
    (!g.config.ruleIds && ["wrong", "timeout"].includes(event)
      ? {
          display: "both",
          text: "{player}: Fortell en vits.",
        }
      : null);
  if (!r) return false;
  if (r.display === "phone") {
    (g.usedMissions ??= []).push(normalize(r.text));
    // A group event still issues the mission to just one phone.
    p ??= g.players[randomInt(g.players.length)];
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
  const text = r.text.replace(/\{(\w+)\}/g, (s, key) => vars[key] ?? s);
  if (r.display === "phone") {
    (g.missions ??= []).push({
      id: randomUUID(),
      player: p.id,
      turn: g.turn,
      text,
      received: false,
      completed: false,
    });
    return true;
  }
  g.prompts.push({
    id: p?.id,
    display: r.display,
    template: p
      ? r.text.replace(/\{(\w+)\}/g, (s, key) =>
          key === "player" ? s : (vars[key] ?? s),
        )
      : undefined,
    text,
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
  if (g.solo || g.tie) return;
  const task = isTask(g.q);
  const enabled = task ? g.config.shareTask : g.config.shareAllCorrect;
  if (!(enabled ?? !g.config.social)) return;
  let givers;
  if (task) {
    const winner = g.finishes[0]?.id;
    if (!winner) return;
    givers = [winner];
  } else {
    // A nearest guess earns points, but only an exact answer counts here.
    if (!g.players.every((p) => g.answers[p.id] === g.q.answer)) return;
    givers = g.players.map((p) => p.id);
  }
  distribute(g, givers, task ? 3 : 1);
}

function distribute(g, givers, amount) {
  g.sharing = {
    givers,
    amount,
    deadline: Date.now() + 15000,
    gifts: {},
  };
}

export function share(g, p, turn, recipients, now = Date.now()) {
  const s = g.sharing;
  check(turn === g.turn && s?.givers.includes(p.id), "Du kan ikke dele ut nå.");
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
  if (g.phase === "prepare") {
    g.chaos = true;
    p.bonus = p.score = 0;
    g.phase = "chaos";
    g.deadline = null;
  }
}

export function chooseFinal(g, p, turn, choice, now = Date.now()) {
  check(
    g.phase === "prepare" &&
      turn === g.turn &&
      p.id === g.leader &&
      !g.sharing &&
      g.deadline > now,
    "Valget er avsluttet.",
  );
  check(["bonus", "chaos"].includes(choice));
  if (choice === "bonus") return ask(g);
  distribute(g, [p.id], 10);
  g.deadline = g.sharing.deadline;
}

export function sharingView(g, me) {
  const s = g.sharing;
  if (!s || (g.phase === "prepare" && me?.id !== g.leader)) return;
  if (g.phase === "chaos") {
    const totals = {};
    for (const id of s.gifts[g.leader]) totals[id] = (totals[id] ?? 0) + 1;
    return { totals };
  }
  return {
    amount: s.amount,
    givers: s.givers,
    deadline: s.deadline,
    count: Object.keys(s.gifts).length,
    sent: !!s.gifts[me?.id],
    gifts: s.deadline == null ? s.gifts : undefined,
  };
}

export function advanceTimedPhase(g) {
  if (g.phase === "prepare") return ask(g);
  check(g.phase === "podium");
  if (g.place > 1) {
    g.place = g.podium[g.place - 1] ? g.place - 1 : 1;
    g.deadline = Date.now() + 2000;
    return;
  }
  g.phase = "done";
  g.deadline = null;
  const last = Math.min(...g.players.map((p) => p.score));
  const losers = g.players.filter((p) => p.score === last);
  g.loser = names.format(losers.map((p) => p.name));
  for (const p of losers) prompt(g, "final", p);
  if (!g.config.social) distribute(g, g.winners, 5);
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
  const recipients = g.rules.some((r) => r.display === "phone")
    ? shuffle(g.players)
    : g.players;
  for (const p of recipients) {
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
  check(!waitingForMissions(g), "Venter på at alle er klare.");
  if (g.phase === "round") return newRound(g);
  if (g.phase === "chaos") return ask(g);
  check(g.phase === "reveal");
  g.sharing = null;
  if (g.number < lengthOfRound(g)) return ask(g);
  g.missions = [];
  g.prompts = [];
  g.turn = randomUUID();
  g.deadline = null;
  if (g.solo) {
    g.phase = g.final ? "done" : "round";
    return;
  }
  if (!g.final) {
    g.phase = "round";
    const best = Math.max(...g.players.map((p) => p.score - p.beforeRound));
    if (best > 0) {
      const leaders = g.players.filter((p) => p.score - p.beforeRound === best);
      g.winners = leaders.map((p) => p.id);
      for (const p of leaders) prompt(g, "escape", p);
      if (!g.config.social) distribute(g, g.winners, 3);
    }
    prompt(g, "round");
    return;
  }
  const best = Math.max(...g.players.map((p) => p.score));
  const leaders = g.players.filter((p) => p.score === best);
  if (leaders.length > 1) {
    g.tie = leaders.map((p) => p.id);
    return ask(g);
  }
  g.tie = null;
  g.winners = [leaders[0].id];
  g.phase = "podium";
  g.podium = {};
  for (const p of g.players) {
    const place = 1 + g.players.filter((x) => x.score > p.score).length;
    if (place <= 3) (g.podium[place] ??= []).push(p.id);
  }
  g.place = g.podium[3] ? 3 : 2;
  g.deadline = Date.now() + 2000;
}
