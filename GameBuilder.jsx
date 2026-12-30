import React, { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  GripVertical,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { estimate, schedule, stageError, questionUsage } from "./setup.js";
import { EstimatePlayers } from "./SetupFields.jsx";

const title = (index, stages) =>
  index === stages.length - 1 ? "Finale" : `Runde ${index + 1}`;
const size = (blocks) => blocks.reduce((sum, b) => sum + b.count, 0);

function initialPlan(initial, data) {
  if (initial.stages) return initial;
  const plan = schedule(
    data.questions.filter((q) => q.enabled),
    initial,
  );
  function group(slots) {
    const blocks = [];
    for (const slot of slots) {
      if (blocks.at(-1)?.slot === slot) blocks.at(-1).count++;
      else blocks.push({ slot, count: 1, random: initial.random !== false });
    }
    return blocks;
  }
  return {
    ...initial,
    stages: [group(plan.round), group(plan.final)],
    ruleIds: data.rules
      .filter((r) => r.enabled && (!initial.social || !r.drink))
      .map((r) => r.id),
  };
}

export default function GameBuilder({ initial, data, events, save, close }) {
  const [draft, set] = useState(() => initialPlan(initial, data));
  const [target, focus] = useState(0);
  const [query, search] = useState("");
  const [players, choosePlayers] = useState(6);
  const [section, show] = useState("content");
  const [drag, setDrag] = useState(null);
  const { stages, ruleIds = [] } = draft;
  const items = data.questions.filter((q) => q.enabled);
  const rules = data.rules.filter((r) => r.enabled);
  const { choices } = schedule(items, draft);
  const error = stageError(stages, choices);
  const time = estimate(items, draft, players);
  const repeats = [...questionUsage(draft, players, choices)].filter(
    ([slot, stats]) =>
      stats.count > stats.available &&
      (slot !== "quiz" ||
        stages.some((row) => row.some((b) => b.slot === "quiz"))),
  );
  const patch = (changes) => set({ ...draft, ...changes });
  const update = (fn) => {
    const next = stages.map((row) => [...row]);
    fn(next);
    patch({ stages: next });
  };
  function insert(source, to, index = stages[to].length) {
    if (!source) return;
    update((next) => {
      let block = { slot: source.slot, count: 1 };
      if (source.from != null) {
        [block] = next[source.from].splice(source.index, 1);
        if (source.from === to && source.index < index) index--;
      }
      next[to].splice(index, 0, block);
    });
    focus(to);
    setDrag(null);
  }
  function drop(to, index) {
    return {
      onDragOver: (e) => {
        if (drag) e.preventDefault();
      },
      onDrop: (e) => {
        e.preventDefault();
        e.stopPropagation();
        insert(drag, to, index);
      },
    };
  }
  function startDrag(e, source) {
    e.dataTransfer.setData("text/plain", "oppgave");
    setDrag(source);
  }
  function addRound(copy) {
    const i = copy == null ? stages.length - 1 : copy + 1;
    update((next) => next.splice(i, 0, copy == null ? [] : [...next[copy]]));
    focus(i);
  }
  function library(label, match, open = false) {
    const entries = [...choices].filter(
      ([slot, c]) =>
        match(slot) &&
        c.name.toLowerCase().includes(query.toLowerCase().trim()),
    );
    if (!entries.length) return null;
    return (
      <details open={open || !!query}>
        <summary>
          {label} · {entries.length}
        </summary>
        {entries.map(([slot, c]) => (
          <button
            key={slot}
            type="button"
            className="plain pick"
            draggable
            onDragStart={(e) => startDrag(e, { slot })}
            onClick={() => insert({ slot }, target)}
          >
            <Plus size={18} />
            <span>{c.name}</span>
            <small>
              {slot.startsWith("q:")
                ? c.items[0].category
                : slot.startsWith("id:")
                  ? `${c.items[0].seconds}s`
                  : c.items.length}
            </small>
          </button>
        ))}
      </details>
    );
  }
  const all = stages.flat();
  const practical = size(
    all.filter((b) => b.slot === "task" || b.slot.startsWith("id:")),
  );
  const selected = rules.filter((r) => ruleIds.includes(r.id));
  function submit(e) {
    e.preventDefault();
    if (error || !draft.name.trim()) return;
    save({
      id: draft.id,
      name: draft.name.trim(),
      seconds: draft.seconds,
      explain: draft.explain,
      random: true,
      avoidPrevious: draft.avoidPrevious !== false,
      practical: true,
      shareAllCorrect: draft.shareAllCorrect ?? !draft.social,
      shareTask: draft.shareTask ?? !draft.social,
      stages,
      ruleIds: selected.map((r) => r.id),
      count: size(stages[0]),
      final: size(stages.at(-1)),
    });
  }
  return (
    <div className="overlay" onDragEnd={() => setDrag(null)}>
      <form
        className="panel editor stack builder"
        onSubmit={submit}
        aria-label="Spillbygger"
      >
        <div className="split">
          <h2>Spillbygger</h2>
          <button
            type="button"
            className="plain"
            aria-label="Lukk"
            onClick={close}
          >
            <X />
          </button>
        </div>
        <div className="builder-settings">
          <label>
            Navn på spillet
            <input
              value={draft.name}
              required
              placeholder="F.eks. Familiekveld"
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          <label>
            Svartid (sek.)
            <input
              type="number"
              min="3"
              max="300"
              required
              value={draft.seconds || ""}
              onChange={(e) => patch({ seconds: +e.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={!!draft.explain}
              onChange={(e) => patch({ explain: e.target.checked })}
            />{" "}
            Vis forklaring
          </label>
          <label>
            <input
              type="checkbox"
              checked={draft.avoidPrevious !== false}
              onChange={(e) => patch({ avoidPrevious: e.target.checked })}
            />{" "}
            Unngå spørsmål fra forrige spill
          </label>
        </div>
        <small>
          Valget gjelder også når tilfeldig trekking er slått av. Spillet husker
          forrige fullførte spill på denne skjermen. Håndplukkede spørsmål
          beholder plassen sin.
        </small>
        <div className="row">
          {Object.entries({
            content: "Rekkefølge",
            rules: `Straffer · ${selected.length}`,
          }).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={section === key ? "" : "secondary"}
              onClick={() => show(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="build-columns" hidden={section !== "content"}>
          <aside className="library stack">
            <label>
              Legg til i
              <select value={target} onChange={(e) => focus(+e.target.value)}>
                {stages.map((_, i) => (
                  <option key={i} value={i}>
                    {title(i, stages)}
                  </option>
                ))}
              </select>
            </label>
            <input
              type="search"
              aria-label="Søk i innhold"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="Søk i spørsmål og oppgaver …"
            />
            {library(
              "Kategorier",
              (s) => s.startsWith("cat:") || s === "quiz",
              true,
            )}
            {library(
              "Praktiske oppgaver",
              (s) => s.startsWith("id:") || s === "task",
              true,
            )}
            {library("Enkeltspørsmål", (s) => s.startsWith("q:"))}
            {query &&
              ![...choices.values()].some((c) =>
                c.name.toLowerCase().includes(query.toLowerCase().trim()),
              ) && <small>Ingen treff</small>}
          </aside>
          <div className="stack stages">
            <small>
              Trykk + eller dra innhold inn i en runde. Tom svartid bruker
              oppgavens egen tid eller spillets standard. Rundene gjentas til to
              spillere er igjen.
            </small>
            {stages.map((blocks, i) => (
              <React.Fragment key={i}>
                {i === stages.length - 1 && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={stages.length >= 19}
                    onClick={() => addRound()}
                  >
                    <Plus /> Legg til runde
                  </button>
                )}
                <section
                  className={`stage-card ${i === target ? "current" : ""}`}
                  {...drop(i)}
                >
                  <div className="row">
                    <button
                      type="button"
                      className="plain"
                      aria-pressed={target === i}
                      onClick={() => focus(i)}
                    >
                      {title(i, stages)} · {size(blocks)}
                    </button>
                    {i !== stages.length - 1 && (
                      <>
                        <button
                          type="button"
                          className="plain"
                          title="Dupliser runde"
                          disabled={stages.length >= 19}
                          onClick={() => addRound(i)}
                        >
                          <Copy />
                        </button>
                        <button
                          type="button"
                          className="plain"
                          title="Slett runde"
                          disabled={stages.length === 2}
                          onClick={() => {
                            update((next) => next.splice(i, 1));
                            focus(Math.max(0, i - 1));
                          }}
                        >
                          <Trash2 />
                        </button>
                      </>
                    )}
                  </div>
                  {!blocks.length && (
                    <button
                      type="button"
                      className="empty-stage"
                      onClick={() => focus(i)}
                    >
                      Velg {title(i, stages).toLowerCase()} og legg til innhold
                    </button>
                  )}
                  {blocks.map((b, j) => {
                    const choice = choices.get(b.slot);
                    const source = { from: i, index: j };
                    const change = (values) =>
                      update((next) => {
                        next[i][j] = { ...b, ...values };
                      });
                    const fixed =
                      b.slot.startsWith("q:") || b.slot.startsWith("id:");
                    const draw = b.slot === "quiz" || b.slot.startsWith("cat:");
                    return (
                      <div
                        className="build-block"
                        key={j}
                        draggable
                        onDragStart={(e) => startDrag(e, source)}
                        onDragOver={(e) => {
                          if (drag) e.preventDefault();
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          insert(
                            drag,
                            i,
                            j + Number(e.clientY > rect.top + rect.height / 2),
                          );
                        }}
                      >
                        <div className="row">
                          <GripVertical />
                          <b>{choice?.name || "Utilgjengelig oppgave"}</b>
                          <button
                            type="button"
                            className="plain"
                            title="Fjern"
                            onClick={() =>
                              update((next) => next[i].splice(j, 1))
                            }
                          >
                            <X />
                          </button>
                        </div>
                        {draw && (
                          <div className="draw-settings">
                            <label>
                              <input
                                type="checkbox"
                                checked={b.random !== false}
                                onChange={(e) =>
                                  change({ random: e.target.checked })
                                }
                              />{" "}
                              Tilfeldig trekking
                            </label>
                            <small>
                              {b.count} av {choice?.items.length ?? 0} spørsmål
                              valgt
                            </small>
                          </div>
                        )}
                        <div className="block-tools">
                          {!fixed && (
                            <label>
                              Antall
                              <input
                                type="number"
                                min="1"
                                max="20"
                                required
                                value={b.count || ""}
                                onChange={(e) =>
                                  change({ count: +e.target.value })
                                }
                              />
                            </label>
                          )}
                          <label>
                            Sek.
                            <input
                              type="number"
                              min="3"
                              max="300"
                              placeholder={
                                (fixed && choice?.items[0].seconds) ||
                                draft.seconds
                              }
                              value={b.seconds ?? ""}
                              onChange={(e) =>
                                change({
                                  seconds: e.target.value
                                    ? +e.target.value
                                    : undefined,
                                })
                              }
                            />
                          </label>
                          <label>
                            Flytt til
                            <select
                              value={i}
                              onChange={(e) => insert(source, +e.target.value)}
                            >
                              {stages.map((_, k) => (
                                <option key={k} value={k}>
                                  {title(k, stages)}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button
                            type="button"
                            className="plain"
                            disabled={!j}
                            title="Flytt opp"
                            onClick={() => insert(source, i, j - 1)}
                          >
                            <ArrowUp />
                          </button>
                          <button
                            type="button"
                            className="plain"
                            disabled={j === blocks.length - 1}
                            title="Flytt ned"
                            onClick={() => insert(source, i, j + 2)}
                          >
                            <ArrowDown />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </section>
              </React.Fragment>
            ))}
            {repeats.length > 0 && (
              <section className="repeat-summary" role="status">
                <b>
                  Hele spillet med {players}{" "}
                  {players === 1 ? "spiller" : "spillere"}
                </b>
                <p>
                  Enkelte spørsmål vil gjentas når vi teller med alle runder og
                  finalen.
                </p>
                {repeats.map(([slot, stats]) => (
                  <small className="repeat-warning" key={slot}>
                    {slot.startsWith("q:")
                      ? `«${stats.name}» er med ${stats.count} ganger.`
                      : `${slot === "quiz" ? "Alle kategorier" : stats.name}: ${stats.count} spørsmål totalt, ${stats.available} tilgjengelig.`}
                  </small>
                ))}
              </section>
            )}
          </div>
        </div>
        {section === "rules" && (
          <>
            <section className="stage-card stack">
              <h3>Utdeling av slurker</h3>
              <label>
                <input
                  type="checkbox"
                  checked={draft.shareAllCorrect ?? !draft.social}
                  onChange={(e) => patch({ shareAllCorrect: e.target.checked })}
                />{" "}
                Alle svarer riktig på quiz: Alle deler ut én slurk hver
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={draft.shareTask ?? !draft.social}
                  onChange={(e) => patch({ shareTask: e.target.checked })}
                />{" "}
                Praktisk oppgave: Den raskeste med riktig løsning deler ut tre
                slurker
              </label>
            </section>
            <p>
              Velg straffer per hendelse. Spillet trekker blant de valgte. Ingen
              kryss betyr ingen straff.
            </p>
            <div className="row">
              <button
                type="button"
                className="secondary"
                onClick={() => patch({ ruleIds: rules.map((r) => r.id) })}
              >
                Velg alle
              </button>
              <button
                type="button"
                className="plain"
                onClick={() => patch({ ruleIds: [] })}
              >
                Fjern alle
              </button>
            </div>
            <div className="rule-list">
              {Object.entries(events).map(([key, name]) => {
                const group = rules.filter((r) => r.event === key);
                return (
                  <section className="stage-card stack" key={key}>
                    <h3>{name}</h3>
                    {!group.length && <small>Ingen aktive straffer</small>}
                    {group.map((r) => (
                      <label key={r.id}>
                        <input
                          type="checkbox"
                          checked={ruleIds.includes(r.id)}
                          onChange={(e) =>
                            patch({
                              ruleIds: e.target.checked
                                ? [...ruleIds, r.id]
                                : ruleIds.filter((id) => id !== r.id),
                            })
                          }
                        />{" "}
                        {r.name}
                        <small>{r.text}</small>
                      </label>
                    ))}
                  </section>
                );
              })}
            </div>
          </>
        )}
        <footer className="builder-footer">
          <div>
            <b>
              {size(all) - practical} spørsmål · {practical} praktiske ·{" "}
              {selected.length} {selected.length === 1 ? "straff" : "straffer"}
            </b>
            {error ? (
              <small role="alert">{error}</small>
            ) : (
              <small>
                Ca. {time?.minutes} min ·{" "}
                {time?.rounds
                  ? `${time.rounds} ${time.rounds === 1 ? "runde" : "runder"} + finale`
                  : "kun finale"}
              </small>
            )}
          </div>
          <EstimatePlayers players={players} change={choosePlayers} />
          <button disabled={!!error || !draft.name.trim()}>
            Lagre spilloppsett
          </button>
        </footer>
      </form>
    </div>
  );
}
