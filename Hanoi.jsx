import React, { useState } from "react";
import { replay, pegs, hanoiDefaults } from "./hanoi.js";
import { RotateCcw, Undo2 } from "lucide-react";

function Tower({ stacks, selected, tap }) {
  return (
    <div className="tower">
      {pegs.map((peg) => (
        <button
          type="button"
          key={peg}
          disabled={!tap}
          aria-pressed={peg === selected}
          aria-label={`Stolpe ${peg}`}
          onClick={() => tap(peg)}
        >
          <span className="post">
            {stacks[peg].map((d) => (
              <span
                key={d}
                className={`disk disk${d}`}
                style={{
                  width: `${22 + (72 * d) / (stacks.A.length + stacks.B.length + stacks.C.length)}%`,
                }}
              >
                {d}
              </span>
            ))}
          </span>
          <span>
            {peg}
            {peg === "C" ? " · Mål" : ""}
          </span>
        </button>
      ))}
    </div>
  );
}

export function HanoiExample({ step }) {
  return (
    <>
      <Tower stacks={replay(2, "ABACBC".slice(0, step * 2))} />
      <b>{["Start på A", "1. A → B", "2. A → C", "3. B → C · Løst!"][step]}</b>
    </>
  );
}

export function HanoiPractice() {
  const [disks, set] = useState(3);
  return (
    <main className="narrow center stack">
      <a href="/">← Gjengens Dummeste</a>
      <span className="eyebrow">Øvelse · uten tidspress</span>
      <h2>Hanois tårn</h2>
      <select
        aria-label="Antall skiver"
        value={disks}
        onChange={(e) => set(+e.target.value)}
      >
        {[2, 3, 4, 5].map((n) => (
          <option key={n} value={n}>
            {n} skiver · minst {2 ** n - 1} trekk
          </option>
        ))}
      </select>
      <Hanoi key={disks} disks={disks} />
      <a
        className="source"
        href={hanoiDefaults.source}
        target="_blank"
        rel="noopener noreferrer"
      >
        Kilde
      </a>
    </main>
  );
}

export function Hanoi({ disks, turn, submit, spectator = false }) {
  const key = turn && `hanoi:${turn}`;
  const [moves, set] = useState(() => {
    const saved = key && localStorage.getItem(key);
    return saved && replay(disks, saved) ? saved : "";
  });
  const [selected, select] = useState(null);
  const [error, warn] = useState("");
  const stacks = replay(disks, moves);
  if (!stacks) return null;
  const solved = stacks.C.length === disks;
  function update(next) {
    set(next);
    select(null);
    warn("");
    if (key) localStorage.setItem(key, next);
    if (submit && replay(disks, next).C.length === disks) submit(next);
  }
  function tap(peg) {
    warn("");
    if (!selected) {
      if (!stacks[peg].length) return warn("Velg en stolpe med skiver.");
      select(peg);
    } else if (peg === selected) select(null);
    else if (!replay(disks, moves + selected + peg))
      warn("En større skive kan ikke ligge på en mindre.");
    else update(moves + selected + peg);
  }
  return (
    <div className="stack center hanoi">
      <p>
        Flytt alle skivene fra A til C. Flytt bare den øverste skiven, og legg
        aldri en større på en mindre.
      </p>
      <Tower
        stacks={stacks}
        selected={selected}
        tap={spectator || solved ? null : tap}
      />
      {spectator ? (
        <b>Spill på mobilen</b>
      ) : (
        <>
          <b aria-live="polite" className={error ? "invalid" : "good"}>
            {error ||
              (solved
                ? "Tårnet er på plass!"
                : selected
                  ? `Flytt fra ${selected} til …`
                  : "Trykk på en stolpe for å velge en skive")}
          </b>
          <div className="row">
            {!solved && (
              <button
                type="button"
                className="secondary"
                disabled={!moves}
                onClick={() => update(moves.slice(0, -2))}
              >
                <Undo2 />
                Angre
              </button>
            )}
            <b>{moves.length / 2} trekk</b>
            <button
              type="button"
              className="secondary"
              disabled={!moves && !selected}
              onClick={() => update("")}
            >
              <RotateCcw />
              På nytt
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function HanoiSolution({ q, mine }) {
  const [step, set] = useState(0);
  const moves = q.answer.match(/../g);
  return (
    <>
      <b className="good">
        {mine ? `Du brukte ${mine.length / 2} trekk. ` : ""}Minst {moves.length}{" "}
        trekk
      </b>
      <Tower stacks={replay(q.disks, q.answer.slice(0, step * 2))} />
      <div className="row">
        <button
          className="secondary"
          disabled={!step}
          onClick={() => set(step - 1)}
        >
          Forrige
        </button>
        <b>
          {step ? `${step}. ${moves[step - 1].split("").join(" → ")}` : "Start"}
        </b>
        <button
          className="secondary"
          disabled={step === moves.length}
          onClick={() => set(step + 1)}
        >
          Neste trekk
        </button>
      </div>
    </>
  );
}
