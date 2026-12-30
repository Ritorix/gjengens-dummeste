import test from "node:test";
import assert from "node:assert/strict";
import { seed } from "../seed.js";
import {
  active,
  playing,
  start,
  submit,
  reveal,
  next,
  hideGrid,
  confirmTask,
  beginQuestion,
} from "../game.js";
import { isTask, roundCount } from "../setup.js";

test("unique prompts and independently calculated arithmetic answers", () => {
  const quiz = seed().questions.filter((q) => !isTask(q));
  const prompts = quiz.map((q) =>
    q.text.trim().replace(/\s+/g, " ").toLowerCase(),
  );
  assert.equal(new Set(prompts).size, quiz.length);
  let checked = 0;
  for (const q of quiz) {
    if (!["Hoderegning", "Prosent", "Klokka"].includes(q.category)) continue;
    const [a, b, c] = q.text.match(/\d+/g).map(Number);
    const expected =
      q.category === "Klokka"
        ? 60 * a + b
        : q.category === "Prosent"
          ? (a * b) / 100
          : q.text.includes("delt på")
            ? a / b
            : a + b * c;
    assert.equal(Number(q.answer), expected, q.text);
    assert.equal(q.options.filter((x) => Number(x) === expected).length, 1);
    checked++;
  }
  assert.equal(checked, 60);
});

test("100 full games: 1–20 players, five setups, ties, scoring and finals", (t) => {
  const bank = seed();
  const block = (slot, count = 1) => ({ slot, count });
  const setups = [
    ...bank.presets,
    {
      ...bank.presets[0],
      stages: [
        [block("cat:Hovedsteder", 3), block("task")],
        [block("cat:Klokka", 2)],
        [block("q:" + bank.questions[0].id), block("quiz", 2)],
      ],
    },
    {
      ...bank.presets[0],
      random: false,
      stages: [
        [block("cat:Sant eller usant", 3)],
        [block("cat:Nærmest vinner", 2)],
      ],
    },
  ];
  let turns = 0,
    ties = 0,
    games = 0;
  for (const setup of setups)
    for (let n = 1; n <= 20; n++) {
      const g = {
        players: Array.from({ length: n }, (_, i) => ({
          id: String(i),
          name: `P${i}`,
        })),
      };
      start(g, bank, setup);
      let steps = 0;
      while (g.phase !== "done") {
        assert(
          ++steps < 250,
          `${setup.name}, ${n} players: stalled in ${g.phase}`,
        );
        if (g.phase === "round") {
          next(g);
          assert(g.solo || active(g).every((p) => p.score === 0));
          continue;
        }
        if (isTask(g.q)) {
          assert.equal(g.phase, "instructions");
          for (const p of playing(g)) confirmTask(g, p, g.turn);
          assert.equal(g.phase, "countdown");
          beginQuestion(g);
        }
        if (g.phase === "preview") hideGrid(g);
        assert.equal(g.phase, "question");
        turns++;
        if (g.tie) ties++;
        if (!isTask(g.q)) {
          const orders = Object.values(g.optionOrders);
          assert.equal(orders.length, n);
          const permutations = g.q.options.reduce((v, _, i) => v * (i + 1), 1);
          assert.equal(
            new Set(orders.map((o) => JSON.stringify(o))).size,
            Math.min(n, permutations),
          );
          for (const order of orders)
            assert.deepEqual([...order].sort(), [...g.q.options].sort());
        }
        // Identical scores force a tiebreaker. Only the remaining slots answer
        // in the tiebreaker, even when all non-competing phones also respond.
        const competitors = playing(g);
        const winners = competitors.slice(0, g.slots - g.winners.length);
        const before = g.players.map((p) => p.score);
        for (const p of g.players) {
          if (g.tie && competitors.includes(p) && !winners.includes(p))
            continue;
          if (!g.tie && !g.solo && g.q.type === "hanoi") continue;
          submit(g, p, g.turn, g.q.answer);
        }
        reveal(g, () => true);
        for (const [i, p] of g.players.entries()) {
          if (!competitors.includes(p)) assert.equal(p.score, before[i]);
          else if (g.answers[p.id]) assert(p.score > before[i]);
          else assert.equal(p.score, before[i]);
        }
        next(g);
      }
      assert.equal(g.round, roundCount(setup, n) + 1);
      assert(g.final);
      assert.equal(active(g).length, 1);
      assert.equal(g.loser, n === 1 ? undefined : `P${n - 1}`);
      games++;
    }
  assert.equal(games, 100);
  t.diagnostic(`${games} games, ${turns} turns including ${ties} tiebreakers`);
});
