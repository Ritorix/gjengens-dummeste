import React from "react";
import { estimate, schedule } from "./setup.js";

const playerLabel = (n) => `${n} ${n === 1 ? "spiller" : "spillere"}`;

export function EstimatePlayers({ players, change }) {
  return (
    <label>
      Beregn spilletid for
      <select value={players} onChange={(e) => change(+e.target.value)}>
        {Array.from({ length: 20 }, (_, i) => (
          <option key={i} value={i + 1}>
            {playerLabel(i + 1)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TimeEstimate({ items, config, players }) {
  const time = estimate(items, config, players);
  return (
    <span className="estimate" aria-live="polite">
      {time
        ? `Ca. ${time.minutes} min med ${playerLabel(players)}`
        : "Sjekk innholdet i spilloppsettet"}
    </span>
  );
}

export function SetupFields({ items, config, change, presets }) {
  const { choices } = schedule(items, config);
  return (
    <div className="stack">
      <select
        aria-label="Velg spilloppsett"
        value={config.id}
        onChange={(e) => change(presets.find((p) => p.id === e.target.value))}
      >
        {presets.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {config.stages ? (
        config.stages.map((blocks, i) => (
          <div key={i}>
            <b>
              {i === config.stages.length - 1 ? "Finale" : `Runde ${i + 1}`}
            </b>
            <div>
              <small>
                {blocks
                  .map(
                    (b) =>
                      `${b.count > 1 ? b.count + " × " : ""}${choices.get(b.slot)?.name ?? "Mangler"}`,
                  )
                  .join(" → ")}
              </small>
            </div>
          </div>
        ))
      ) : (
        <small>
          {config.count} oppgaver per runde · {config.final} i finalen
        </small>
      )}
      <small>
        Standard svartid: {config.seconds} sek.
        {config.ruleIds &&
          ` · ${config.ruleIds.length} ${config.ruleIds.length === 1 ? "straff" : "straffer"}`}
      </small>
    </div>
  );
}
