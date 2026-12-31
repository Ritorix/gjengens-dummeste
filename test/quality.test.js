import test from "node:test";
import assert from "node:assert/strict";
import { seed } from "../seed.js";
import {
  advanceTimedPhase,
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
          const before = g.players.map((p) => p.score);
          next(g);
          assert.deepEqual(
            g.players.map((p) => p.beforeRound),
            before,
          );
          continue;
        }
        if (["prepare", "podium"].includes(g.phase)) {
          advanceTimedPhase(g);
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
          const original = bank.questions.find((q) => q.id === g.q.id);
          assert.deepEqual(
            [...g.q.options].sort(),
            [...original.options].sort(),
          );
        }
        // Force ties in multiplayer, then give the first player the deciding point.
        const competitors = playing(g);
        const before = g.players.map((p) => p.score);
        for (const p of competitors) {
          if (g.tie && p !== competitors[0]) continue;
          if (!g.tie && !g.solo && isTask(g.q)) continue;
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
      if (n > 1) {
        assert.deepEqual(g.winners, ["0"]);
        assert.equal(
          g.loser,
          new Intl.ListFormat("nb").format(
            g.players.slice(1).map((p) => p.name),
          ),
        );
      } else assert.equal(g.loser, undefined);
      games++;
    }
  assert.equal(games, 100);
  t.diagnostic(`${games} games, ${turns} turns including ${ties} tiebreakers`);
});
