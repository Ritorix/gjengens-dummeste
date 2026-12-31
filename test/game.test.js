import test from "node:test";
import assert from "node:assert/strict";
import { seed, upgradeChoices } from "../seed.js";
import { catalog, estimate, questionUsage, schedule } from "../setup.js";
import { replay, shortest } from "../hanoi.js";
import {
  start,
  submit,
  undoReveal,
  reveal,
  next,
  validate,
  hideGrid,
  playing,
  confirmTask,
  beginQuestion,
  share,
  chooseFinal,
  sharingView,
  advanceTimedPhase,
  screenPrompts,
  confirmMission,
  personalMissions,
  waitingForMissions,
  overrideMissions,
  ask,
} from "../game.js";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { io } from "socket.io-client";
import { chromium } from "playwright-core";

const config = {
  seconds: 60,
  count: 1,
  final: 1,
  random: false,
  explain: true,
  practical: false,
};
function readyAll(g) {
  assert.equal(g.phase, "instructions");
  assert.equal(g.deadline, null);
  for (const p of playing(g)) confirmTask(g, p, g.turn);
  assert.equal(g.phase, "countdown");
  beginQuestion(g);
}
test("practical tasks wait for each competitor and reset on repeat", () => {
  for (const pack of ["Fingerferdig", "Hanois tårn"]) {
    const g = { players: ["a", "b", "c"].map((id) => ({ id })) };
    start(g, seed(), { ...config, practical: true, packs: [pack] });
    const [a, b, c] = g.players;
    g.tie = [a.id, b.id];
    const turn = g.turn;
    assert.throws(() => confirmTask(g, c, turn));
    confirmTask(g, a, turn);
    confirmTask(g, a, turn);
    assert.deepEqual(g.ready, ["a"]);
    assert.equal(g.phase, "instructions");
    assert.throws(() => submit(g, a, turn, g.q.answer));
    confirmTask(g, b, turn);
    assert.equal(g.phase, "countdown");
    assert.throws(() => submit(g, a, turn, g.q.answer));
    beginQuestion(g);
    assert.equal(g.phase, g.q.type === "grid" ? "preview" : "question");
    ask(g, true);
    assert.throws(() => confirmTask(g, a, turn));
    assert.deepEqual(g.ready, []);
    readyAll(g);
  }
});
test("random category draws cycle without repeats and keep a fixed finale reserved", () => {
  const bank = seed();
  bank.questions = bank.questions.slice(0, 4);
  const [fixed, ...others] = bank.questions;
  const category = { slot: "cat:" + fixed.category, count: 3 };
  const settings = {
    ...config,
    random: true,
    ruleIds: [],
    stages: [[category], [category], [{ slot: "q:" + fixed.id, count: 1 }]],
  };
  const stats = questionUsage(
    settings,
    schedule(bank.questions, settings).choices,
  );
  assert.equal(stats.get(category.slot).count, 7);
  assert.equal(stats.get(category.slot).available, 4);
  const g = { players: [{ id: "a" }] };
  start(g, bank, settings);
  const drawn = [];
  while (!g.final) {
    drawn.push(g.q.id);
    const snapshot = structuredClone(g.drawCounts);
    ask(g, true);
    assert.deepEqual(g.drawCounts, snapshot);
    reveal(g, () => true);
    next(g);
    if (g.phase === "round") next(g);
  }
  for (const i of [0, 3])
    assert.deepEqual(
      new Set(drawn.slice(i, i + 3)),
      new Set(others.map((q) => q.id)),
    );
  assert.notEqual(drawn[2], drawn[3]);
  assert.equal(g.q.id, fixed.id);
});
test("wildcards respect future categories and previous game avoidance is best effort", () => {
  const bank = seed();
  bank.questions = bank.questions.slice(0, 5);
  const [a, b, c, d, e] = bank.questions;
  d.category = e.category = "Andre";
  const settings = {
    ...config,
    random: true,
    stages: [
      [
        { slot: "quiz", count: 1 },
        { slot: "cat:" + a.category, count: 2 },
      ],
      [{ slot: "q:" + c.id, count: 1 }],
    ],
  };
  const g = { players: [{ id: "a" }], lastGame: { ids: [a.id, d.id] } };
  start(g, bank, settings);
  assert.equal(g.q.id, e.id);
  ask(g);
  assert.equal(g.q.id, b.id);
  ask(g);
  assert.equal(g.q.id, a.id);
  const ordered = { players: [{ id: "a" }], lastGame: g.lastGame };
  start(ordered, bank, {
    ...settings,
    avoidPrevious: false,
    stages: [
      [{ slot: "cat:" + a.category, count: 2, random: false }],
      settings.stages[1],
    ],
  });
  assert.equal(ordered.q.id, a.id);
  assert.deepEqual(ordered.previousIds, []);
  ask(ordered);
  assert.equal(ordered.q.id, b.id);
});
test("ordered seven-question finals avoid the last game on the same TV", () => {
  const bank = seed();
  const ordered = [{ slot: "quiz", count: 7, random: false }];
  const settings = {
    ...config,
    random: true,
    avoidPrevious: true,
    stages: [ordered, ordered],
  };
  function play(ids) {
    const g = {
      players: [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
      ],
      lastGame: { ids },
    };
    start(g, bank, settings);
    for (let i = 0; i < 14; i++) {
      assert.equal(g.final, i >= 7);
      assert(g.number <= 7);
      submit(g, g.players[0], g.turn, g.q.answer);
      reveal(g, () => true);
      next(g);
      if (g.phase === "round") next(g);
      if (g.phase === "prepare") advanceTimedPhase(g);
    }
    assert.equal(g.phase, "podium");
    return g.drawCounts.map(([id]) => id);
  }
  const first = play([]);
  assert.deepEqual(
    first,
    bank.questions.slice(0, 14).map((q) => q.id),
  );
  assert.deepEqual(
    play(first),
    bank.questions.slice(14, 28).map((q) => q.id),
  );
  settings.avoidPrevious = false;
  assert.deepEqual(play(first), first);
});
test("finale and tiebreakers use the entire bank before repeating", () => {
  const bank = seed();
  const category = bank.questions[0].category;
  const reserved = bank.questions[5];
  const g = { players: ["a", "b", "c"].map((id) => ({ id, name: id })) };
  start(g, bank, {
    ...config,
    stages: [
      [{ slot: "cat:" + category, count: 1 }],
      [{ slot: "q:" + reserved.id, count: 1 }],
    ],
  });
  const seen = new Set([g.q.id]);
  reveal(g, () => true);
  next(g);
  next(g);
  advanceTimedPhase(g);
  assert.equal(g.q.id, reserved.id);
  for (let i = 1; i < 160; i++) {
    assert(!seen.has(g.q.id));
    seen.add(g.q.id);
    if (i < 159) assert.throws(() => ask(g, true), /ubrukte/);
    reveal(g, () => true);
    next(g);
  }
  assert(seen.has(g.q.id));
  submit(g, g.players[0], g.turn, g.q.answer);
  reveal(g, () => true);
  next(g);
  assert.equal(g.phase, "podium");
});
test("swapping Hanoi changes the task but leaves the next fixed Hanoi intact", () => {
  const bank = seed();
  const hanoi = bank.questions.find((q) => q.type === "hanoi");
  const block = { slot: "id:" + hanoi.id, count: 1 };
  const g = { players: [{ id: "a" }] };
  start(g, bank, { ...config, stages: [[block], [block]] });
  assert.equal(g.q.id, hanoi.id);
  g.number--;
  ask(g, false, true);
  assert.equal(g.q.type, "grid");
  assert.equal(g.number, 1);
  readyAll(g);
  hideGrid(g);
  reveal(g, () => true);
  next(g);
  next(g);
  assert.equal(g.q.id, hanoi.id);
});
test("all quiz questions provide choices, including upgraded free text, numbers and sequences", () => {
  const quiz = seed().questions.filter(
    (q) => !["hanoi", "grid"].includes(q.type),
  );
  assert.equal(quiz.length, 160);
  for (const q of quiz) {
    assert.ok(["choice", "closest"].includes(q.type));
    assert.ok(q.options.length >= 2 && q.options.includes(q.answer));
    assert.equal(upgradeChoices(q), false);
  }
  for (const item of [
    { type: "text", answer: "gul;gult", options: [] },
    { type: "number", answer: "13", options: [] },
    { type: "closest", answer: "1905", options: [] },
    { type: "order", answer: "A → B → C", options: ["A", "B", "C"] },
  ]) {
    const q = { ...quiz[0], ...item };
    assert(upgradeChoices(q));
    validate(q);
    assert.equal(q.id, quiz[0].id);
    assert.equal(q.answer, item.answer.split(";")[0]);
    assert.equal(upgradeChoices(q), false);
  }
});
test("nearest wins only accepts the displayed values and still scores by distance", () => {
  const q = seed().questions.find((q) => q.type === "closest");
  const g = { players: [{ id: "a" }, { id: "b" }] };
  start(g, { questions: [q], rules: [] }, config);
  assert.throws(
    () => submit(g, g.players[0], g.turn, "999999"),
    /svaralternativ/,
  );
  const wrong = q.options
    .filter((x) => x !== q.answer)
    .sort((a, b) => Math.abs(a - q.answer) - Math.abs(b - q.answer));
  submit(g, g.players[0], g.turn, wrong[0]);
  submit(g, g.players[1], g.turn, wrong.at(-1));
  reveal(g, () => true);
  assert.deepEqual(g.correct, ["a"]);
});
test("solo plays each round and final once without elimination or a loser", () => {
  const bank = seed();
  const block = { slot: "quiz", count: 1 };
  for (const stages of [undefined, [[block], [block], [block]]]) {
    const options = { ...config, stages, ruleIds: [] };
    const rounds = stages ? 2 : 1;
    assert.equal(estimate(catalog(bank.questions), options, 1).rounds, rounds);
    const g = { players: [{ id: "a", name: "Ada" }] };
    start(g, bank, options);
    for (let n = 1; n <= rounds + 1; n++) {
      assert.equal(g.final, n > rounds);
      submit(g, g.players[0], g.turn, g.q.answer);
      reveal(g, () => true);
      next(g);
      assert.equal(g.players[0].score, n);
      if (n <= rounds) {
        assert.equal(g.phase, "round");
        next(g);
      }
    }
    assert.equal(g.phase, "done");
    assert.equal(g.loser, undefined);
  }
});
test("no players cannot start and two play a full round before the final", () => {
  const bank = seed();
  assert.throws(() => start({ players: [] }, bank, config), /Minst én/);
  const g = {
    players: [
      { id: "a", name: "Ada" },
      { id: "b", name: "Bo" },
    ],
  };
  start(g, bank, config);
  assert.equal(g.final, false);
  assert.equal(estimate(catalog(bank.questions), config, 2).rounds, 1);
  reveal(g, () => true);
  next(g);
  next(g);
  assert.equal(g.phase, "prepare");
  advanceTimedPhase(g);
  submit(g, g.players[0], g.turn, g.q.answer);
  reveal(g, () => true);
  next(g);
  assert.equal(g.place, 2);
  advanceTimedPhase(g);
  advanceTimedPhase(g);
  assert.equal(g.loser, "Bo");
  assert.deepEqual(g.winners, ["a"]);
  assert.equal(g.sharing.amount, 5);
});
test("custom rounds play once, accumulate points and use a separate timed finale", () => {
  const bank = seed();
  const game = {
    players: ["a", "b", "c", "d", "e"].map((id) => ({ id, name: id })),
  };
  const exact = bank.questions[0];
  const second = bank.questions[6];
  const settings = {
    ...config,
    ruleIds: [],
    stages: [
      [{ slot: "cat:" + exact.category, count: 2, seconds: 19 }],
      [{ slot: "q:" + second.id, count: 1 }],
      [{ slot: "q:" + exact.id, count: 1, seconds: 42 }],
    ],
  };
  start(game, bank, settings);
  const answer = () => {
    submit(game, game.players[0], game.turn, game.q.answer);
    reveal(game, () => true);
    assert.deepEqual(game.prompts, []);
    next(game);
  };
  for (let round = 1; round <= 2; round++) {
    if (round === 2) assert.equal(game.q.id, second.id);
    else {
      assert.equal(game.duration, 19000);
      const id = game.q.id;
      answer();
      assert.notEqual(game.q.id, id);
    }
    answer();
    assert.equal(game.phase, "round");
    assert.equal(game.players[0].score, round + 1);
    assert.deepEqual(game.sharing.givers, ["a"]);
    assert.equal(game.sharing.amount, 3);
    assert.deepEqual(game.prompts, []);
    next(game);
  }
  assert.equal(game.final, true);
  assert.equal(game.phase, "prepare");
  assert.deepEqual(
    game.players.map((p) => p.score),
    [3, 2, 2, 2, 2],
  );
  chooseFinal(game, game.players[0], game.turn, "bonus");
  assert.equal(game.q.id, exact.id);
  assert.equal(game.duration, 42000);
  answer();
  assert.equal(game.players[0].score, 5);
  while (game.phase === "podium") advanceTimedPhase(game);
  assert.equal(game.phase, "done");
  assert.equal(game.loser, "b, c, d og e");
});
test("a preset restricts penalties, validates references and times practical tasks", () => {
  const bank = seed();
  const game = { players: ["a", "b", "c"].map((id) => ({ id, name: id })) };
  const grid = bank.questions.find((q) => q.type === "grid");
  const rule = bank.rules.find((r) => r.event === "wrong");
  const settings = {
    ...config,
    ruleIds: [rule.id],
    stages: [
      [{ slot: "id:" + grid.id, count: 1, seconds: 21 }],
      [{ slot: "quiz", count: 1 }],
    ],
  };
  start(game, bank, settings);
  assert.deepEqual(game.rules, [rule]);
  readyAll(game);
  assert.equal(game.duration, grid.preview * 1000);
  hideGrid(game);
  assert.equal(game.duration, 21000);
  grid.enabled = false;
  assert.throws(() => start(game, bank, settings), /mangler/);
  assert.equal(estimate(catalog(bank.questions), settings, 3), null);
  assert.throws(
    () => start(game, bank, { ...settings, stages: [[], []] }),
    /mangler/,
  );
});
test("nearest wins still awards points to a former round winner in the finale", () => {
  for (const exact of [false, true]) {
    const g = { players: ["a", "b", "c"].map((id) => ({ id, name: id })) };
    start(g, seed(), { ...config, categories: ["Nærmest vinner"] });
    const p = g.players[0];
    submit(g, p, g.turn, g.q.answer);
    reveal(g, () => true);
    next(g);
    next(g);
    advanceTimedPhase(g);
    assert(g.final);
    submit(
      g,
      p,
      g.turn,
      exact ? g.q.answer : g.q.options.find((x) => x !== g.q.answer),
    );
    reveal(g, () => true);
    assert.deepEqual(g.correct, ["a"]);
    assert.equal(p.total, 2);
    assert.equal(p.score, 5);
  }
});
test("default clock options migrate once without overwriting custom choices", () => {
  const clocks = seed().questions.filter((q) => q.category === "Klokka");
  assert.equal(clocks.length, 15);
  for (const q of clocks) {
    assert(q.options.every((x) => Number(x) % 5 === 0));
    const legacy = { ...q, type: "number", options: [] };
    assert(upgradeChoices(legacy));
    assert.deepEqual(legacy.options, q.options);
    assert(!upgradeChoices(legacy));
  }
  const old = { ...clocks[0], options: ["80", "81", "83", "78"] };
  assert(upgradeChoices(old));
  assert.deepEqual(old.options, clocks[0].options);
  const edited = { ...old, options: ["80", "65", "83", "78"] };
  assert(!upgradeChoices(edited));
  assert.equal(edited.options[1], "65");
});
test("a tie after a hand-picked question draws a fresh question from its category", () => {
  const bank = seed();
  const game = { players: ["a", "b", "c"].map((id) => ({ id, name: id })) };
  const q = bank.questions[0];
  const block = { slot: "q:" + q.id, count: 1 };
  start(game, bank, { ...config, ruleIds: [], stages: [[block], [block]] });
  reveal(game, () => true);
  next(game);
  next(game);
  advanceTimedPhase(game);
  assert.notEqual(game.q.id, q.id);
  const second = game.q.id;
  reveal(game, () => true);
  next(game);
  assert.ok(game.tie);
  assert.notEqual(game.q.id, q.id);
  assert.notEqual(game.q.id, second);
  assert.equal(game.q.category, q.category);
});
test("only quiz questions require a valid source", () => {
  const { questions } = seed();
  assert.equal(questions.length, 165);
  questions.forEach(validate);
  for (const q of questions.filter((q) => ["grid", "hanoi"].includes(q.type)))
    validate({ ...q, source: undefined });
  for (const source of ["", null, "file:///test"])
    assert.throws(() => validate({ ...questions[0], source }));
});
test("category filters, ordered tasks and a separate finale drive both play and duration", () => {
  const bank = seed();
  const items = catalog(bank.questions);
  assert(items.every((x) => !("answer" in x) && !("source" in x)));
  const grid = items.find((q) => q.type === "grid");
  const hanoi = items.find((q) => q.type === "hanoi");
  const category = items[0].category;
  const setup = {
    ...config,
    count: 3,
    final: 1,
    seconds: 10,
    practical: true,
    taskIds: [grid.id, hanoi.id],
    categories: [category],
    roundOrder: ["cat:" + category, "id:" + grid.id, "quiz"],
    finalOrder: ["id:" + hanoi.id],
  };
  assert.deepEqual(estimate(items, setup, 3), { rounds: 1, minutes: 5 });
  assert.equal(estimate(items, setup, 8).minutes, 5);
  assert(estimate(items, { ...setup, practical: false }, 3).minutes < 5);
  const g = { players: ["a", "b", "c"].map((id) => ({ id, name: id })) };
  start(g, bank, setup);
  assert.equal(g.q.category, category);
  submit(g, g.players[0], g.turn, g.q.answer);
  reveal(g, () => true);
  next(g);
  assert.equal(g.q.id, grid.id);
  readyAll(g);
  hideGrid(g);
  reveal(g, () => true);
  next(g);
  assert.equal(g.q.category, category);
  reveal(g, () => true);
  next(g);
  next(g);
  assert(g.final);
  advanceTimedPhase(g);
  assert.equal(g.q.id, hanoi.id);
});
test("Hanoi: legal solutions, invalid moves and scoring", () => {
  for (let n = 2; n <= 5; n++) {
    const solution = shortest(n);
    assert.equal(solution.length / 2, 2 ** n - 1);
    assert.equal(replay(n, solution).C.length, n);
  }
  const g = { players: ["a", "b", "c"].map((id) => ({ id, name: id })) };
  start(g, seed(), { ...config, practical: true, packs: ["Hanois tårn"] });
  readyAll(g);
  assert.equal(g.duration, 60000);
  for (const moves of ["AC", "CA", "ACAC", "AA", "XY", "ABC", "ACACAC"]) {
    assert.throws(() => submit(g, g.players[0], g.turn, moves));
  }
  submit(g, g.players[0], g.turn, "ABBA" + shortest(3));
  reveal(g, () => true);
  assert.deepEqual(g.correct, ["a"]);
  assert.equal(g.players[0].score, 3);
});
test("Hanoi places survive retries and pauses, and repeat cancels exact points", () => {
  for (const custom of [false, true]) {
    const g = {
      players: ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, name: id })),
    };
    const bank = seed();
    const q = bank.questions.find((q) => q.type === "hanoi");
    if (custom) q.rankPoints = "10, 7, 5";
    validate(q);
    start(g, bank, { ...config, practical: true, packs: [q.pack] });
    const [a, b, c, d, e, f] = g.players;
    g.tie = [a, b, c, d, e].map((p) => p.id);
    readyAll(g);
    const finish = (p, ms) =>
      submit(g, p, g.turn, shortest(3), g.deadline - g.duration + ms);
    assert.throws(() => finish(f, 1000));
    finish(d, 2000);
    finish(d, 2300);
    g.deadline += 6000;
    finish(b, 3000);
    finish(a, 3000);
    finish(c, 4000);
    assert.deepEqual(
      g.finishes.map((x) => x.id),
      ["d", "b", "a", "c"],
    );
    assert.deepEqual(
      g.finishes.map((x) => x.ms),
      [2000, 3000, 3000, 4000],
    );
    reveal(g, () => true);
    assert.deepEqual(
      g.players.map((p) => p.score),
      custom ? [5, 7, 4, 10, 0, 0] : [3, 4, 2, 5, 0, 0],
    );
    undoReveal(g);
    ask(g, true);
    assert(g.players.every((p) => p.total === 0 && p.score === 0));
    assert.deepEqual(g.finishes, []);
  }
});
test("the leader alone can trade the bonus, with a safe default on both timeouts", () => {
  for (const action of ["timeout", "incomplete", "bonus", "chaos"]) {
    const g = { players: ["a", "b", "c", "d"].map((id) => ({ id, name: id })) };
    start(g, seed(), { ...config, count: 3, final: 5 });
    for (let i = 3; i >= 1; i--) {
      for (const p of g.players.slice(0, i)) submit(g, p, g.turn, g.q.answer);
      reveal(g, () => true);
      next(g);
    }
    next(g);
    assert.equal(g.phase, "prepare");
    const [a, b] = g.players;
    const { turn } = g;
    assert.equal(g.leader, "a");
    assert.deepEqual(
      g.players.map((p) => p.score),
      [3, 2, 1, 0],
    );
    assert.throws(() => chooseFinal(g, b, turn, "chaos"));
    assert.throws(() => chooseFinal(g, a, turn, "chaos", g.deadline));
    assert.throws(() => chooseFinal(g, a, "old", "chaos"));
    if (action === "timeout") advanceTimedPhase(g);
    else if (action === "bonus") chooseFinal(g, a, turn, action);
    else {
      chooseFinal(g, a, turn, "chaos");
      assert.equal(sharingView(g, b), undefined);
      assert.equal(sharingView(g, a).amount, 10);
      assert.throws(() => share(g, a, turn, ["b"]));
      assert.throws(() => share(g, a, turn, Array(10).fill("a")));
      if (action === "incomplete") advanceTimedPhase(g);
      else {
        share(g, a, turn, [...Array(7).fill("b"), "c", "c", "c"]);
        assert.deepEqual(sharingView(g), { totals: { b: 7, c: 3 } });
        next(g);
      }
    }
    assert.equal(g.phase, "question");
    assert.equal(a.score, action === "chaos" ? 0 : 3);
    assert.equal(g.sharing, null);
    assert.throws(() => chooseFinal(g, a, turn, "chaos"));
    for (let i = 1; i <= 5; i++) {
      assert.equal(g.double, i > 2);
      submit(g, b, g.turn, g.q.answer);
      reveal(g, () => true);
      next(g);
    }
    assert.equal(b.score, 10);
    assert.equal(g.phase, "podium");
    while (g.phase === "podium") advanceTimedPhase(g);
    assert.deepEqual(g.winners, ["b"]);
    share(g, b, g.turn, Array(5).fill("c"));
    assert.equal(g.sharing.deadline, null);
  }
});
test("only finalists tied for first play sudden death", () => {
  const g = { players: ["a", "b", "c"].map((name) => ({ name, id: name })) };
  start(g, seed(), config);
  for (const winners of ["ab", "ab", "a"]) {
    if (g.tie) assert.throws(() => submit(g, g.players[2], g.turn, g.q.answer));
    for (const p of playing(g))
      submit(
        g,
        p,
        g.turn,
        winners.includes(p.name)
          ? g.q.answer
          : g.q.options.find((x) => x !== g.q.answer),
      );
    reveal(g, () => true);
    next(g);
    if (winners === "ab" && g.final) assert.deepEqual(g.tie, ["a", "b"]);
    if (g.phase === "round") {
      next(g);
      advanceTimedPhase(g);
    }
  }
  while (g.phase === "podium") advanceTimedPhase(g);
  assert.equal(g.loser, "c");
  assert.equal(g.players[0].total, 3);
});
test("grid accepts any selection size, but only scores an exact match", () => {
  const g = { players: ["a", "b", "c", "d"].map((id) => ({ id })) };
  start(g, seed(), { ...config, practical: true, packs: ["Fingerferdig"] });
  readyAll(g);
  hideGrid(g);
  const all = Array.from({ length: 16 }, (_, i) => i + 1).join(",");
  const answers = ["", "1", all, g.q.answer];
  g.players.forEach((p, i) => submit(g, p, g.turn, answers[i]));
  reveal(g, () => true);
  assert.deepEqual(Object.values(g.answers), answers);
  assert.deepEqual(g.correct, ["d"]);
  assert.deepEqual(g.sharing.givers, ["d"]);
});
test("random grid is shared, repeatable and scored only after preview", () => {
  const g = { players: ["a", "b", "c"].map((name) => ({ name, id: name })) };
  start(g, seed(), { ...config, practical: true, packs: ["Fingerferdig"] });
  for (let i = 0; i < 30; i++) {
    const answer = g.q.answer;
    assert.equal(new Set(answer.split(",")).size, g.q.tiles);
    assert.throws(() => submit(g, g.players[0], g.turn, answer));
    ask(g, true);
    assert.equal(g.q.answer, answer);
    readyAll(g);
    hideGrid(g);
    for (const p of g.players) submit(g, p, g.turn, answer);
    reveal(g, () => true);
    assert.equal(g.correct.length, 3);
    ask(g);
    assert.notEqual(g.q.answer, answer);
  }
});
test("a group challenge never blocks the next challenge", () => {
  const g = {
    players: ["a", "b", "c"].map((id) => ({ id, name: id, skip: true })),
  };
  const content = seed();
  content.rules = content.rules.filter((r) => r.drink);
  content.rules.find((r) => r.event === "wrong").text = "{player}: Mim et dyr.";
  start(g, content, { ...config, party: false });
  const wrong = () => g.q.options.find((x) => x !== g.q.answer);
  for (const p of g.players) submit(g, p, g.turn, wrong());
  reveal(g, () => true);
  assert.equal(g.prompts.length, 1);
  assert.equal(g.prompts[0].id, undefined);
  ask(g);
  for (const p of g.players)
    submit(g, p, g.turn, p.id === "b" ? g.q.answer : wrong());
  reveal(g, () => true);
  assert.deepEqual(
    g.prompts.map((r) => r.id),
    ["a", "c"],
  );
  assert.deepEqual(
    g.prompts.map((r) => r.text),
    ["a: Mim et dyr.", "c: Mim et dyr."],
  );
  assert.deepEqual(screenPrompts(g), [{ text: "a og c: Mim et dyr." }]);
  g.prompts.push({ ...g.prompts[0], id: "b" });
  assert.deepEqual(screenPrompts(g), [{ text: "a, c og b: Mim et dyr." }]);
  g.prompts[0].display = "phone";
  assert.deepEqual(screenPrompts(g), [{ text: "c og b: Mim et dyr." }]);
});
test("private missions require receipt per turn and completion before results", () => {
  const bank = seed();
  const rule = {
    id: "hidden",
    event: "wrong",
    display: "phone",
    enabled: true,
    text: "{player}: Mim et dyr.",
  };
  bank.rules = Array.from({ length: 8 }, (_, i) => ({
    ...rule,
    id: `hidden-${i}`,
    text: `${rule.text} (${i})`,
  }));
  const g = { players: ["a", "b"].map((id) => ({ id, name: id })) };
  const [a, b] = g.players;
  start(g, bank, {
    ...config,
    count: 4,
    final: 4,
    ruleIds: bank.rules.map((r) => r.id),
  });
  for (const final of [false, true]) {
    assert.equal(g.final, final);
    for (let i = 1; i <= 4; i++) {
      g.q.rule = bank.rules[(final ? 4 : 0) + i - 1].id;
      submit(
        g,
        a,
        g.turn,
        g.q.options.find((x) => x !== g.q.answer),
      );
      submit(g, b, g.turn, g.q.answer);
      reveal(g, () => true);
      assert.deepEqual(screenPrompts(g), []);
      assert.deepEqual(personalMissions(g, b), []);
      assert.deepEqual(personalMissions(g, null), []);
      const mine = personalMissions(g, a);
      assert.equal(mine.length, Math.min(2, i));
      const { id } = mine.at(-1);
      if (i <= 2) {
        assert.throws(() => next(g), /Venter/);
        assert.throws(() => confirmMission(g, b, id, "receiveMission"));
        assert.throws(() => confirmMission(g, a, id, "completeMission"));
        confirmMission(g, a, id, "receiveMission");
        confirmMission(g, a, id, "receiveMission");
        assert.equal(waitingForMissions(g), false);
      } else if (i === 4) {
        assert(mine.every((m) => m.due && m.received));
        confirmMission(g, a, id, "completeMission");
        assert.throws(() => next(g), /Venter/);
        confirmMission(g, a, mine[0].id, "completeMission");
      }
      next(g);
    }
    assert.deepEqual(g.missions, []);
    if (!final) {
      next(g);
      advanceTimedPhase(g);
    }
  }
  assert.equal(g.phase, "podium");
});
test("group events select one recipient; undo and override do not recycle missions", () => {
  const bank = seed();
  bank.rules = [
    {
      id: "group",
      event: "all",
      display: "phone",
      enabled: true,
      text: "Skål!",
    },
  ];
  bank.rules.push({ ...bank.rules[0], id: "second", text: "Syng!" });
  const g = { players: [{ id: "a" }, { id: "b" }] };
  start(g, bank, { ...config, count: 4, ruleIds: ["group", "second"] });
  function miss() {
    for (const p of g.players)
      submit(
        g,
        p,
        g.turn,
        g.q.options.find((x) => x !== g.q.answer),
      );
    reveal(g, () => true);
  }
  miss();
  assert.equal(g.missions.length, 1);
  const { id: first, player } = g.missions[0];
  confirmMission(
    g,
    g.players.find((p) => p.id === player),
    first,
    "receiveMission",
  );
  next(g);
  miss();
  assert.equal(g.missions.length, 2);
  assert.notEqual(g.missions[0].text, g.missions[1].text);
  undoReveal(g);
  ask(g, true);
  assert.deepEqual(
    g.missions.map((m) => m.id),
    [first],
  );
  miss();
  assert(!waitingForMissions(g));
  next(g);
  miss();
  next(g);
  miss();
  assert.equal(g.missions.length, 1);
  assert.throws(() => next(g), /Venter/);
  overrideMissions(g);
  next(g);
  assert.equal(g.phase, "round");
  assert.equal(g.usedMissions.length, 2);
});
test("Max mission is unique across players, rounds, reload and finale; new game resets it", () => {
  const bank = seed();
  const mission = bank.rules.find((r) => r.name === "Planer med Max");
  const duplicate = { ...mission, id: "duplicate" };
  bank.rules.push(duplicate);
  const block = [{ slot: "quiz", count: 4 }];
  const options = {
    ...config,
    stages: [block, block, block],
    ruleIds: [mission.id, duplicate.id],
  };
  const g = {
    players: ["Nik", "Emil", "Kari"].map((id) => ({ id, name: id })),
  };
  const miss = () => {
    const wrong = g.q.options.find((x) => x !== g.q.answer);
    for (const p of g.players) submit(g, p, g.turn, wrong);
    reveal(g, () => true);
  };
  start(g, bank, options);
  for (let i = 0; i < 12; i++) {
    miss();
    if (!i) {
      assert.equal(g.missions.length, 1);
      const m = g.missions[0];
      assert.equal(m.text, mission.text);
      const owner = g.players.find((p) => p.id === m.player);
      confirmMission(g, owner, m.id, "receiveMission");
      confirmMission(g, owner, m.id, "completeMission");
      Object.assign(g, JSON.parse(JSON.stringify(g)));
    } else {
      assert.equal(g.players.flatMap((p) => personalMissions(g, p)).length, 0);
      assert.equal(g.usedMissions.length, 1);
    }
    next(g);
    if (g.phase === "round") next(g);
    if (g.phase === "prepare") advanceTimedPhase(g);
  }
  const fresh = { players: g.players };
  start(fresh, bank, options);
  assert.equal(fresh.usedMissions.length, 0);
  submit(
    fresh,
    fresh.players[0],
    fresh.turn,
    fresh.q.options.find((x) => x !== fresh.q.answer),
  );
  reveal(fresh, () => true);
  assert.equal(fresh.missions.length, 1);
});
test("all correct gives one each, validated once per player and turn", () => {
  const g = { players: ["a", "b", "c"].map((id) => ({ id })) };
  const [a, b, c] = g.players;
  start(g, seed(), config);
  submit(g, a, g.turn, g.q.answer);
  reveal(g, () => true);
  assert.equal(g.sharing, null);
  ask(g);
  for (const p of g.players) submit(g, p, g.turn, g.q.answer);
  reveal(g, () => true);
  const { turn, sharing } = g;
  assert.equal(sharing.amount, 1);
  for (const invalid of [[], ["a"], ["d"], ["b", "c"], null])
    assert.throws(() => share(g, a, turn, invalid));
  assert.throws(() => share(g, a, "old", ["b"]));
  assert.throws(() => share(g, a, turn, ["b"], sharing.deadline));
  share(g, a, turn, ["b"]);
  share(g, a, turn, ["c"]);
  assert.deepEqual(sharing.gifts.a, ["b"]);
  share(g, b, turn, ["a"]);
  assert(sharing.deadline);
  share(g, c, turn, ["a"]);
  assert.equal(sharing.deadline, null);
  ask(g, true);
  assert.equal(g.sharing, null);
  assert.throws(() => share(g, a, turn, ["b"]));
  g.config.shareAllCorrect = false;
  for (const p of g.players) submit(g, p, g.turn, g.q.answer);
  reveal(g, () => true);
  assert.equal(g.sharing, null);
});
test("only the fastest correct competitor distributes three, even when all solve", () => {
  for (const pack of ["Fingerferdig", "Hanois tårn"]) {
    const g = { players: ["a", "b", "c"].map((id) => ({ id })) };
    const [a, b, c] = g.players;
    start(g, seed(), { ...config, practical: true, packs: [pack] });
    readyAll(g);
    if (g.phase === "preview") hideGrid(g);
    for (const p of [b, c, a]) submit(g, p, g.turn, g.q.answer);
    reveal(g, () => true);
    assert.deepEqual(
      g.players.map((p) => p.score),
      [1, 3, 2],
    );
    assert.deepEqual(g.sharing.givers, ["b"]);
    assert.equal(g.sharing.amount, 3);
    assert.throws(() => share(g, a, g.turn, ["c", "c", "c"]));
    share(g, b, g.turn, ["a", "c", "a"]);
    assert.equal(g.sharing.deadline, null);
    assert.deepEqual(g.sharing.gifts.b, ["a", "c", "a"]);
  }
});
async function dockerServer(t) {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  listener.close();
  await once(listener, "close");
  const url = `http://127.0.0.1:${port}`;
  const docker = (...args) =>
    execFileSync("docker", args, { encoding: "utf8", timeout: 15000 }).trim();
  // Isolate destructive content changes and restarts from the Compose game.
  const id = docker(
    "run",
    "-d",
    "--read-only",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "-p",
    `127.0.0.1:${port}:3000`,
    "-v",
    "/app/data",
    "-e",
    `PUBLIC_URL=${url}`,
    "-e",
    "ADMIN_PASSWORD=test-only-password",
    "gjengens-dummeste:test",
  );
  t.after(() => docker("rm", "-fv", id));
  async function ready() {
    for (let i = 0; i < 50; i++) {
      const response = await fetch(url + "/health", {
        signal: AbortSignal.timeout(800),
      }).catch(() => null);
      if (response?.ok) return;
      await delay(100);
    }
    throw Error("Container did not start: " + docker("logs", id));
  }
  await ready();
  return {
    url,
    restart: async () => {
      docker("restart", id);
      await ready();
    },
  };
}
async function server(t) {
  if (process.env.DOCKER_TEST) return dockerServer(t);
  const dir = mkdtempSync(tmpdir() + "/gd-");
  let child;
  async function stop() {
    if (child?.exitCode === null) {
      child.kill();
      await once(child, "exit");
    }
  }
  t.after(async () => {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  });
  async function run(port = 0) {
    child = spawn(process.execPath, ["server.js"], {
      env: {
        ...process.env,
        PORT: port,
        DATA_DIR: dir,
        PUBLIC_URL: "",
        ADMIN_PASSWORD: "test-only-password",
        ADMIN_USERNAME: "admin",
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const [out] = await Promise.race([
      once(child.stdout, "data"),
      once(child, "exit").then(() => {
        throw Error("Server stopped");
      }),
    ]);
    return out.toString().trim();
  }
  const url = await run();
  return {
    url,
    restart: async () => {
      await stop();
      await run(new URL(url).port);
    },
  };
}
test("browser policy, admin session lifecycle and image formats", async (t) => {
  const { url } = await server(t);
  const page = await fetch(url);
  assert.match(
    page.headers.get("content-security-policy"),
    /script-src 'self';/,
  );
  assert.equal(page.headers.get("referrer-policy"), "no-referrer");
  const session = await fetch(url + "/api/session");
  assert.equal(session.headers.get("cache-control"), "no-store");
  const device = session.headers.get("set-cookie").split(";")[0];
  const post = (path, body, cookie = device) =>
    fetch(url + "/api/" + path, {
      method: "POST",
      headers: {
        Origin: url,
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  const login = async (cookie) => {
    const response = await post(
      "login",
      { name: "admin", password: "test-only-password" },
      cookie,
    );
    assert.equal(response.status, 200);
    const header = response.headers.get("set-cookie");
    assert.match(header, /HttpOnly; SameSite=Strict/);
    return device + "; " + header.split(";")[0];
  };
  const first = await login(device);
  const second = await login(first);
  const who = async (Cookie) =>
    (await (await fetch(url + "/api/session", { headers: { Cookie } })).json())
      .admin;
  assert.equal(await who(first), null);
  assert.equal(await who(second), "admin");
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const upload = (type) =>
    post("admin/image", { image: `data:image/${type};base64,${png}` }, second);
  assert.equal((await upload("jpeg")).status, 400);
  const { path } = await (await upload("png")).json();
  assert.equal(
    (await fetch(url + path)).headers.get("content-type"),
    "image/png",
  );
  assert.equal((await post("logout", {}, second)).status, 200);
  assert.equal(await who(second), null);
});
test(
  "20 players, two rooms, duplicates, disconnect, TV restart and private sources",
  { timeout: 30000 },
  async (t) => {
    const { url, restart } = await server(t);
    async function client(cookie) {
      cookie ??= (await fetch(url + "/api/session")).headers
        .get("set-cookie")
        .split(";")[0];
      const s = io(url, {
        extraHeaders: { Cookie: cookie },
        transports: ["websocket"],
        reconnection: false,
      });
      t.after(() => s.close());
      await once(s, "connect");
      return {
        cookie,
        s,
        send: async (type, code, extra = {}) => {
          const result = await s
            .timeout(4000)
            .emitWithAck("action", { type, code, ...extra });
          assert(!result.error, result.error);
          return result.state || result;
        },
      };
    }
    const tv = await client();
    const { code } = await tv.send("create");
    const other = await client();
    const b = await other.send("create");
    await tv.send("watch", code);
    const players = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        const c = await client();
        await c.send("watch", code);
        await c.send("join", code, { name: `Name ${i}`, avatar: "🐸" });
        return c;
      }),
    );
    assert.equal((await other.send("watch", b.code)).players.length, 0);
    const lobby = await tv.send("watch", code);
    assert.equal(lobby.players.length, 20);
    const auth = await fetch(url + "/api/admin/content");
    assert.equal(auth.status, 401);
    const login = await fetch(url + "/api/login", {
      method: "POST",
      headers: {
        Origin: url,
        Cookie: tv.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "admin", password: "test-only-password" }),
    });
    const headers = {
      Cookie: login.headers.get("set-cookie").split(";")[0],
      Origin: url,
      "Content-Type": "application/json",
    };
    const content = await (
      await fetch(url + "/api/admin/content", { headers })
    ).json();
    content.presets[0] = { ...content.presets[0], ...config };
    const preset = {
      ...config,
      random: true,
      avoidPrevious: true,
      ruleIds: [],
      id: "replay",
      name: "Replay",
      categories: [content.questions[0].category],
    };
    const fixed = {
      ...config,
      id: "fixed",
      name: "Fixed",
      stages: content.questions
        .slice(0, 2)
        .map((q) => [{ slot: "q:" + q.id, count: 1 }]),
    };
    content.presets.push(preset, fixed);
    assert.equal(
      (
        await fetch(url + "/api/admin/content", {
          headers,
          method: "POST",
          body: JSON.stringify(content),
        })
      ).status,
      200,
    );
    await tv.send("start", code, {
      config: content.presets[0],
      rev: lobby.rev,
    });
    const one = players[0];
    const game = await one.send("watch", code);
    const layouts = await Promise.all(
      players.map(async (p) => (await p.send("watch", code)).q.options),
    );
    const screen = await tv.send("watch", code);
    for (const answers of layouts) assert.deepEqual(answers, screen.q.options);
    assert.equal(game.q.source, null);
    assert.equal(game.q.answer, null);
    await one.send("answer", code, { turn: game.turn, value: "12" });
    await one.send("answer", code, { turn: game.turn, value: "1" });
    one.s.close();
    await restart();
    const back = await client(one.cookie);
    const restored = await back.send("watch", code);
    assert.equal(restored.me, game.me);
    assert.deepEqual(restored.q.options, game.q.options);
    assert.equal(restored.mine, "12");
    assert(restored.paused > 0);
    const host = await client(tv.cookie);
    const state = await host.send("watch", code);
    assert(state.host);
    await host.send("reveal", code, { rev: state.rev });
    const result = await back.send("watch", code);
    assert.equal(result.q.answer, "12");
    assert.match(result.q.source, /Gregorian_calendar/);
    assert.deepEqual(result.correct, [game.me]);
    const replacement = await client();
    await replacement.send("watch", code);
    await replacement.send("request", code, { name: "Byttet telefon" });
    const pending = await host.send("watch", code);
    await host.send("approve", code, {
      request: pending.requests[0].id,
      id: game.me,
      rev: pending.rev,
    });
    assert.equal((await back.send("watch", code)).me, undefined);
    const recovered = await replacement.send("watch", code);
    assert.equal(recovered.me, game.me);
    assert.equal(recovered.mine, "12");

    // Two players tie while a third connected phone sits out the tiebreaker.
    const room = await host.send("create");
    await host.send("watch", room.code);
    const trio = await Promise.all([client(), client(), client()]);
    for (const [i, c] of trio.entries()) {
      await c.send("watch", room.code);
      await c.send("join", room.code, { name: `Tie ${i}`, avatar: "🐸" });
    }
    const watch = () => host.send("watch", room.code);
    await host.send("start", room.code, {
      config: content.presets[0],
      rev: (await watch()).rev,
    });
    const initial = await watch();
    for (const [i, c] of trio.entries())
      await c.send("answer", room.code, {
        turn: initial.turn,
        value: i === 2 ? "1" : "12",
      });
    await host.send("next", room.code, { rev: (await watch()).rev });
    const round = await watch();
    assert.equal(round.phase, "round");
    assert.equal(round.sharing.amount, 3);
    await host.send("finishSharing", room.code, { rev: round.rev });
    await host.send("next", room.code, { rev: (await watch()).rev });
    const waiting = await watch();
    assert.equal(waiting.phase, "prepare");
    assert(!waiting.decision && !waiting.choice && !waiting.deadline);
    const views = await Promise.all(
      trio.map((c) => c.send("watch", room.code)),
    );
    assert.equal(views.filter((s) => s.decision).length, 1);
    assert(!views[2].decision);
    const owner = trio[views.findIndex((s) => s.decision)];
    for (const s of [waiting, ...views]) {
      assert(!s.leader && !s.winners && !s.sharing);
      assert(
        s.players.every(
          (p) => p.score == null && p.bonus == null && p.total == null,
        ),
      );
    }
    await owner.send("chooseFinal", room.code, {
      turn: waiting.turn,
      choice: "bonus",
    });
    const finalQuestion = await watch();
    assert(finalQuestion.final && finalQuestion.double);
    assert(!finalQuestion.choice && !finalQuestion.winners);
    await host.send("reveal", room.code, { rev: finalQuestion.rev });
    await host.send("next", room.code, { rev: (await watch()).rev });
    const tie = await watch();
    assert.equal(tie.tie.length, 2);
    const correct = content.questions.find((q) => q.text === tie.q.text).answer;
    await trio[0].send("answer", room.code, { turn: tie.turn, value: correct });
    assert.equal((await watch()).phase, "question");
    await trio[1].send("answer", room.code, {
      turn: tie.turn,
      value: tie.q.options.find((x) => x !== correct),
    });
    const shown = await watch();
    assert.equal(shown.phase, "reveal");
    assert(!shown.prompts.some((p) => p.id === shown.players[2].id));
    assert(shown.players.every((p) => p.score == null));

    // A fresh game with an anonymous distribution. No other client gets giver IDs.
    await host.send("reset", room.code, { rev: shown.rev });
    await host.send("start", room.code, {
      config: fixed,
      rev: (await watch()).rev,
    });
    await host.send("reveal", room.code, { rev: (await watch()).rev });
    for (let i = 0; i < 2; i++)
      await host.send("next", room.code, { rev: (await watch()).rev });
    const choices = await Promise.all(
      trio.map((c) => c.send("watch", room.code)),
    );
    const index = choices.findIndex((s) => s.decision);
    const secret = trio[index];
    const receiver = choices[(index + 1) % 3].me;
    const turn = choices[index].turn;
    await secret.send("chooseFinal", room.code, { turn, choice: "chaos" });
    assert.equal((await secret.send("watch", room.code)).sharing.amount, 10);
    assert(!(await watch()).sharing);
    assert(!(await trio[(index + 1) % 3].send("watch", room.code)).sharing);
    await secret.send("share", room.code, {
      turn,
      recipients: Array(10).fill(receiver),
    });
    const chaos = await watch();
    assert.deepEqual(chaos.sharing, { totals: { [receiver]: 10 } });
    assert(!chaos.choice && !chaos.leader && !chaos.winners);
    await host.send("next", room.code, { rev: chaos.rev });
    const hidden = await watch();
    assert(
      !hidden.sharing &&
        !hidden.choice &&
        hidden.players.every((p) => p.score == null),
    );
    await host.send("reset", room.code, { rev: hidden.rev });

    // Finish a short game, restart the server, then replay on the same TV.
    const single = await host.send("create");
    const solo = await client();
    await host.send("watch", single.code);
    await solo.send("watch", single.code);
    await solo.send("join", single.code, { name: "Solo", avatar: "🐸" });
    async function act(c, type, extra = {}) {
      const { rev } = await c.send("watch", single.code);
      await c.send(type, single.code, { rev, ...extra });
      return c.send("watch", single.code);
    }
    const original = await act(host, "start", { config: fixed });
    await act(host, "reveal");
    const swapped = await act(host, "skipQuestion");
    assert.equal(swapped.number, original.number);
    assert.equal(swapped.q.category, original.q.category);
    assert.notEqual(swapped.q.text, original.q.text);
    assert.notEqual(swapped.q.text, content.questions[1].text);
    assert.equal((await act(host, "repeat")).q.text, swapped.q.text);
    await act(host, "reveal");
    await act(host, "next");
    assert.equal((await act(host, "next")).q.text, content.questions[1].text);
    await act(host, "reset");
    const first = await act(host, "start", { config: preset });
    await act(host, "reveal");
    await act(host, "next");
    const final = await act(host, "next");
    await act(host, "reveal");
    assert.equal((await act(host, "next")).phase, "done");
    await restart();
    const again = await client(tv.cookie);
    await act(again, "reset");
    const replayed = await act(again, "start", { config: preset });
    assert(![first.q.text, final.q.text].includes(replayed.q.text));
    assert(!("previousIds" in replayed));
    assert(!("drawCounts" in replayed));
  },
);
test(
  "Chrome: TV, phones, reload, answer reveal, admin editing",
  { skip: !process.env.BROWSER_TEST, timeout: 60000 },
  async (t) => {
    const { url } = await server(t);
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const errors = [];
    async function page(path) {
      const p = await browser.newPage({
        viewport:
          path === "/"
            ? { width: 1280, height: 800 }
            : { width: 390, height: 844 },
      });
      p.setDefaultTimeout(9000);
      p.on("pageerror", (err) => errors.push(err.message));
      p.on("console", (msg) => {
        if (
          msg.type() === "error" &&
          /content security policy/i.test(msg.text())
        )
          errors.push(msg.text());
      });
      await p.goto(url + path);
      return p;
    }
    const builder = await page("/admin/presets");
    await builder.getByPlaceholder("Brukernavn").fill("admin");
    await builder.getByPlaceholder("Passord").fill("test-only-password");
    await builder.getByText("Logg inn").click();
    for (const [name, match] of [
      ["Norgesspill", /Norge rundt/],
      ["Mønsterspill", /Mønster · 4/],
      ["Tårnspill", /Hanois tårn · 3/],
    ]) {
      await builder.getByText("Opprett spilloppsett").click();
      await builder.getByLabel("Navn på spillet").fill(name);
      await builder.locator(".pick").filter({ hasText: match }).first().click();
      await builder.getByLabel("Legg til i").selectOption({ label: "Finale" });
      await builder
        .locator(".pick")
        .filter({ hasText: /Norge rundt/ })
        .first()
        .click();
      await builder.getByText("Straffer · 0").click();
      await builder.getByLabel(/Mimespill/).check();
      await builder.getByText("Lagre spilloppsett").click();
      await builder.locator(".builder").waitFor({ state: "hidden" });
    }
    await builder.setViewportSize({ width: 1280, height: 900 });
    await builder.getByText("Opprett spilloppsett").click();
    await builder.getByLabel("Beregn spilletid for").selectOption("4");
    await builder.getByRole("button", { name: /^Lurespørsmål/ }).click();
    await builder.getByLabel("Antall").fill("5");
    await builder.getByLabel("Legg til i").selectOption({ label: "Finale" });
    await builder.getByRole("button", { name: /^Norge rundt/ }).click();
    const counter = builder.locator(".draw-settings small").first();
    assert.equal(await counter.innerText(), "5 av 5 spørsmål valgt");
    assert.equal(await builder.locator(".repeat-warning").count(), 0);
    await builder.getByLabel("Beregn spilletid for").selectOption("3");
    assert.equal(await counter.innerText(), "5 av 5 spørsmål valgt");
    assert.equal(await builder.locator(".repeat-warning").count(), 0);
    await builder.getByLabel("Lukk", { exact: true }).click();
    await builder.getByTitle("Dupliser").first().click();
    await builder.getByLabel("Navn på spillet").fill("Blandet");
    await builder.getByTitle("Dupliser runde").click();
    const cards = builder.locator(".stage-card");
    const avoid = builder.getByLabel("Unngå spørsmål fra forrige spill");
    assert(await avoid.isChecked());
    await avoid.uncheck();
    const random = builder.getByLabel("Tilfeldig trekking").first();
    assert(await random.isChecked());
    await random.uncheck();
    await cards.last().getByLabel("Antall").fill("20");
    await builder
      .getByText(/Du har valgt flere spørsmål/)
      .first()
      .waitFor();
    await cards.last().getByLabel("Antall").fill("1");
    await builder.getByLabel("Søk i innhold").fill("minst 28 dager");
    await builder
      .locator(".pick")
      .first()
      .dragTo(cards.nth(1).locator(".row").first());
    await cards.nth(1).getByTitle("Flytt opp").last().click();
    await cards.nth(1).getByLabel("Sek.").first().fill("23");
    await builder.getByText("Straffer · 1").click();
    await builder.getByText("Fjern alle").click();
    await builder.getByText("Lagre spilloppsett").click();
    await builder.locator(".builder").waitFor({ state: "hidden" });
    await builder.reload();
    await builder
      .locator(".item")
      .filter({ hasText: "Blandet" })
      .getByTitle("Rediger")
      .click();
    assert.equal(await cards.count(), 3);
    assert.equal(await avoid.isChecked(), false);
    assert.equal(await random.isChecked(), false);
    assert.match(
      await cards.nth(1).locator(".build-block").first().innerText(),
      /minst 28 dager/,
    );
    assert.equal(
      await cards.nth(1).getByLabel("Sek.").first().inputValue(),
      "23",
    );
    await builder.getByText("Straffer · 0").waitFor();
    await builder.evaluate(async () => {
      const bank = await (await fetch("/api/admin/content")).json();
      const mission = bank.rules.find((r) => r.name === "Planer med Max");
      bank.presets.push({
        ...bank.presets[0],
        id: "private",
        name: "Oppdrag",
        ruleIds: [mission.id],
        stages: [
          bank.questions
            .slice(0, 3)
            .map((q) => ({ slot: "q:" + q.id, count: 1 })),
          [{ slot: "quiz", count: 1 }],
        ],
      });
      const res = await fetch("/api/admin/content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bank),
      });
      if (!res.ok) throw Error(await res.text());
    });
    const tv = await page("/");
    const time = tv.locator("footer .estimate");
    const initial = await time.innerText();
    assert.match(initial, /6 spillere/);
    await tv.getByText(/Spilloppsett ·/).click();
    await tv.getByLabel("Beregn spilletid for").selectOption("1");
    assert.match(await time.innerText(), /1 spiller$/);
    await tv.getByLabel("Beregn spilletid for").selectOption("9");
    await tv
      .getByLabel("Velg spilloppsett")
      .selectOption({ label: "Norgesspill" });
    await tv.getByText("Ferdig", { exact: true }).click();
    assert.match(await time.innerText(), /9 spillere/);
    await tv.reload();
    await tv.getByText("Spilloppsett · Norgesspill").waitFor();
    await tv.getByText("Opprett spill", { exact: true }).click();
    const code = await tv.locator(".pin").textContent();
    await tv.getByLabel("Vis i fullskjerm").click();
    await tv.getByLabel("Avslutt fullskjerm").click();
    await tv.getByLabel("Vis i fullskjerm").waitFor();
    const phones = await Promise.all(
      ["Ola", "Emil", "Kari"].map(async (name) => {
        const p = await page("/join/" + code);
        await p.getByPlaceholder("Kallenavn").fill(name);
        await p.getByText("Bli med", { exact: true }).click();
        await p.getByText("Venter på spillstart …").waitFor();
        return p;
      }),
    );
    await phones[1].addInitScript(() => {
      Object.defineProperty(document, "fullscreenEnabled", { value: false });
    });
    await phones[1].reload();
    await phones[1].getByText("Venter på spillstart …").waitFor();
    assert.equal(await phones[1].getByLabel(/fullskjerm/).count(), 0);
    await phones[2].addInitScript(() => {
      Element.prototype.requestFullscreen = () =>
        Promise.reject(new DOMException("Blocked", "NotAllowedError"));
    });
    await phones[2].reload();
    await phones[2].getByText("Venter på spillstart …").waitFor();
    await phones[2].getByLabel("Vis i fullskjerm").click();
    await phones[2].getByLabel(/fullskjerm/).waitFor({ state: "detached" });
    await tv.locator("summary").first().click();
    assert.match(await tv.locator(".estimate").innerText(), /3 spillere/);
    await tv.getByText(/1 straff/).waitFor();
    await tv.getByText("Start spillet").click();
    await phones[0].locator(".question").waitFor();
    const options = await Promise.all(
      phones.map((p) => p.locator(".choices button").allTextContents()),
    );
    const screenOptions = await tv.locator(".choices .panel").allTextContents();
    assert(screenOptions.length >= 2);
    for (const answers of options)
      assert.deepEqual(
        answers.map((text) => text.slice(1)),
        screenOptions,
      );
    const colors = (p) =>
      p
        .locator(".choices > *")
        .evaluateAll(
          (nodes) =>
            new Set(nodes.map((n) => getComputedStyle(n).backgroundColor)).size,
        );
    assert.equal(await colors(tv), 1);
    assert((await colors(phones[0])) > 1);
    assert.equal(await phones[0].locator("form input").count(), 0);
    assert.match(
      await phones[0].locator(".eyebrow").innerText(),
      /Norge rundt/i,
    );
    await phones[0].reload();
    await phones[0].locator(".question").waitFor();
    assert.deepEqual(
      await phones[0].locator(".choices button").allTextContents(),
      options[0],
    );
    const prompt = await phones[0].locator(".question").innerText();
    const question = seed().questions.find(
      (q) => q.category === "Norge rundt" && prompt.includes(q.text),
    );
    assert.ok(question, prompt);
    for (const [i, p] of phones.entries()) {
      const choice =
        i === 2
          ? question.options.find((x) => x !== question.answer)
          : question.answer;
      await p.locator(".choices button").filter({ hasText: choice }).click();
      if (i < 2) await p.getByText("Svar registrert!").waitFor();
    }
    // The last submission automatically reveals the answer on every screen.
    await tv.getByText("2 av 3 svarte riktig").waitFor();
    assert.equal(await tv.locator(".sharing").count(), 0);
    await phones[2].getByText("Feil svar", { exact: true }).waitFor();
    for (const p of phones) await p.locator(".source").waitFor();
    for (const p of [tv, ...phones]) {
      const source = p.getByRole("link", { name: "Kilde", exact: true });
      assert.match(await source.getAttribute("href"), /^https?:\/\//);
    }
    const proceed = () =>
      tv.getByRole("button", { name: "Fortsett", exact: true }).click();
    await proceed();
    await tv.getByText("Sammenlagt", { exact: true }).waitFor();
    await tv.getByText("Avslutt utdeling").click();
    await proceed();
    await tv.getByText("Gjør dere klare for finalen!").waitFor();
    await Promise.all(
      phones.map((p) =>
        p.getByText(/En hemmelig fordel|Gjør dere klare/).waitFor(),
      ),
    );
    const privatePhones = [];
    for (const p of phones)
      if (await p.getByText(/En hemmelig fordel/).isVisible())
        privatePhones.push(p);
    assert.equal(privatePhones.length, 1);
    const leader = privatePhones[0];
    await leader.getByText(/Kaos · Del ut/).click();
    await leader.reload();
    for (let i = 0; i < 10; i++)
      await leader.getByLabel("Gi én til Kari").click();
    await leader.getByText("Bekreft utdeling").click();
    await tv.getByText(/Noen har valgt kaos/).waitFor();
    await phones[2].getByText("Du fikk 10 slurker").waitFor();
    assert.equal(await phones[2].getByText(/^Fra /).count(), 0);
    await proceed();
    await tv.getByText(/Doble poeng/).waitFor();
    const finalText = await tv.locator(".question").innerText();
    const finalQ = seed().questions.find((q) => finalText.includes(q.text));
    assert(finalQ && finalQ.text !== question.text);
    const otherLeader = phones.slice(0, 2).find((p) => p !== leader);
    await otherLeader
      .locator(".choices button")
      .filter({ hasText: finalQ.answer })
      .click();
    await otherLeader.getByText("Svar registrert!").waitFor();
    await tv.getByText("Vis svar").click();
    await proceed();
    await tv.getByText("Sluttresultat").waitFor();
    await tv.getByText(/valgte kaos og delte ut/).waitFor();
    await tv.getByText(/Gjengens Smarteste deler ut 5/).waitFor();
    await tv.getByText("Avslutt utdeling").click();
    await tv.getByText("Spill igjen", { exact: true }).click();
    await tv.getByText(/Spilloppsett ·/).click();
    await tv.getByLabel("Velg spilloppsett").selectOption({ label: "Oppdrag" });
    await tv.getByText("Start spillet").click();
    const missionText =
      "Planlegg noe med Max, men kanseller når han ikke jobber";
    const miss = async (i) => {
      const q = seed().questions[i];
      const wrong = q.options.find((x) => x !== q.answer);
      const buttons = phones[0].locator(".choices button");
      await buttons.first().waitFor();
      const index = (await buttons.allTextContents()).findIndex(
        (s) => s.slice(1) === wrong,
      );
      assert(index >= 0);
      await buttons.nth(index).click();
      await phones[0].getByText("Svar registrert!").waitFor();
    };
    await miss(0);
    await tv.getByText("Vis svar").click();
    const waiting = tv.getByText("Venter på at alle er klare …");
    await waiting.waitFor();
    assert(
      await tv
        .getByRole("button", { name: "Fortsett", exact: true })
        .isDisabled(),
    );
    for (const p of [tv, ...phones.slice(1)])
      assert.equal(await p.getByText(missionText).count(), 0);
    await phones[0].getByText(missionText).waitFor();
    await phones[0].getByText("Jeg har mottatt oppdraget").click();
    await proceed();
    await phones[0].reload();
    await phones[0].getByText(/Mine oppdrag/).click();
    await phones[0].getByText(missionText).waitFor();
    await miss(1);
    await tv.getByText("Vis svar").click();
    await proceed();
    await miss(2);
    await tv.getByText("Vis svar").click();
    await waiting.waitFor();
    assert.equal(await phones[0].getByText(missionText).count(), 1);
    await phones[0].getByText("Jeg har gjennomført oppdraget").click();
    await proceed();
    await tv.getByText("Sammenlagt", { exact: true }).waitFor();
    await tv.getByText("Vertskontroller").click();
    tv.once("dialog", (d) => d.accept());
    await tv.getByText("Tilbake til lobby").click();
    await tv.getByText(/Spilloppsett ·/).click();
    await tv
      .getByLabel("Velg spilloppsett")
      .selectOption({ label: "Mønsterspill" });
    await tv.getByText("Start spillet").click();
    async function acceptInstructions() {
      await tv.getByText("0 av 3 er klare").waitFor();
      for (const p of phones.slice(0, 2))
        await p.getByText("Jeg har forstått – jeg er klar!").click();
      await tv.getByText("2 av 3 er klare").waitFor();
      await phones[0].reload();
      await phones[0].getByText(/Du er klar!/).waitFor();
      await phones[2].getByText("Jeg har forstått – jeg er klar!").click();
      await tv.getByText("Se på mobilen!").waitFor();
    }
    await acceptInstructions();
    const pattern = async (p) =>
      p
        .locator(".tiles [aria-pressed=true]")
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label")));
    await phones[0].locator(".tiles").waitFor();
    const tiles = await pattern(phones[0]);
    assert(tiles.length >= 4);
    assert.deepEqual(await pattern(phones[1]), tiles);
    assert.equal(await tv.locator(".tiles").count(), 0);
    const phone = phones[0];
    await phone.getByLabel(tiles[0], { exact: true }).click();
    await phones[1].getByText("Lås mønster").click();
    await phones[1].getByText("Svar registrert!").waitFor();
    await phone.reload();
    await phone.locator(".tiles").waitFor();
    assert.deepEqual(await pattern(phone), [tiles[0]]);
    for (const name of tiles.slice(1))
      await phone.getByLabel(name, { exact: true }).click();
    await phone.context().setOffline(true);
    await phone.getByText("Kobler til …").waitFor();
    await phone.getByText("Lås mønster").click();
    await phone.getByText("Sender svar …").waitFor();
    await phone.context().setOffline(false);
    await phone.getByText("Svar registrert!").waitFor();
    await tv.getByText("Vis svar").click();
    await phone.getByText("Riktig!").waitFor();
    await phones[1].getByText("Feil svar", { exact: true }).waitFor();
    await tv.locator(".tiles").waitFor();
    assert.deepEqual(await pattern(tv), tiles);
    assert.equal(await tv.locator(".source").count(), 0);
    await phone.getByLabel("Gi én til Emil").click();
    await phone.getByLabel("Gi én til Emil").click();
    await phone.getByLabel("Gi én til Kari").click();
    await phone.getByText("Bekreft utdeling").click();
    await phones[1].getByText("Du fikk 2 slurker").waitFor();
    await phones[2].getByText("Du fikk 1 slurk").waitFor();
    await tv
      .locator(".sharing .player")
      .filter({ hasText: "Emil" })
      .getByText("2 slurker")
      .waitFor();
    await tv
      .locator("summary")
      .filter({ hasText: "Vertskontroller" })
      .evaluate((el) => (el.parentElement.open = true));
    tv.once("dialog", (d) => d.accept());
    await tv.getByText("Tilbake til lobby").click();
    await tv.getByText(/Spilloppsett ·/).click();
    await tv
      .getByLabel("Velg spilloppsett")
      .selectOption({ label: "Tårnspill" });
    await tv.getByText("Start spillet").click();
    await acceptInstructions();
    const tap = async (peg) => phone.getByLabel("Stolpe " + peg).click();
    await tap("A");
    await tap("C");
    await phone.reload();
    await phone.getByText("1 trekk", { exact: true }).waitFor();
    await tap("A");
    await tap("C");
    await phone.locator(".invalid").waitFor();
    await tap("A");
    for (const peg of shortest(3).slice(2)) await tap(peg);
    await phone.getByText("Løst på 7 trekk!").waitFor();
    await phone.getByText("+3 p", { exact: true }).waitFor();
    await tv.locator(".ranking").getByText("+3 p", { exact: true }).waitFor();
    await tv.getByText("Vis svar").click();
    await phone.getByText("Riktig!").waitFor();
    assert.equal(await phone.locator(".source").count(), 0);
    await phone.getByText("Du var raskest!").waitFor();
    await tv.getByText("Avslutt utdeling").click();
    await tv.getByText("Utdelte slurker").waitFor();
    await phone.getByText("Neste trekk").click();
    await phone.getByText("1. A → C").waitFor();
    const admin = await page("/admin");
    await admin.addInitScript(() => {
      Object.defineProperty(crypto, "randomUUID", { value: undefined });
    });
    await admin.getByPlaceholder("Brukernavn").fill("admin");
    await admin.getByPlaceholder("Passord").fill("test-only-password");
    await admin.getByText("Logg inn").click();
    await admin.getByTitle("Rediger").first().click();
    assert.match(
      await admin.locator("input[type=url]").inputValue(),
      /^https:/,
    );
    await admin.getByText("Lagre", { exact: true }).click();
    await admin.getByText("Lagret", { exact: true }).waitFor();
    await admin.getByRole("button", { name: "Ny", exact: true }).click();
    await admin.locator(".editor").waitFor();
    assert.deepEqual(errors, []);
  },
);
