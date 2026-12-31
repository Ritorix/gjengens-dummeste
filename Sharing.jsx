import React, { useEffect, useState } from "react";

const amountText = (n) => `${n} ${n === 1 ? "slurk" : "slurker"}`;

function Summary({ g }) {
  const { gifts = {}, totals: anonymous } = g.sharing;
  const totals = g.players.map((p) => {
    const from = g.players.filter((giver) => gifts[giver.id]?.includes(p.id));
    const total = from.reduce(
      (n, giver) => n + gifts[giver.id].filter((id) => id === p.id).length,
      0,
    );
    return { ...p, total: anonymous?.[p.id] ?? total, from };
  });
  const mine = totals.find((p) => p.id === g.me);
  if (mine)
    return (
      <>
        <h3>Du fikk {amountText(mine.total)}</h3>
        {mine.from.length > 0 && (
          <p>Fra {mine.from.map((p) => p.name).join(", ")}</p>
        )}
      </>
    );
  return (
    <>
      <h3>Utdelte slurker</h3>
      <div className="ranking">
        {totals
          .sort((a, b) => b.total - a.total)
          .map((p) => (
            <div className="player" key={p.id}>
              <b>
                {p.avatar} {p.name}
              </b>
              <strong>{amountText(p.total)}</strong>
            </div>
          ))}
      </div>
    </>
  );
}

export default function Sharing({ g, act, offset, online }) {
  const { deadline, amount, givers = [], sent, count } = g.sharing;
  const [recipients, select] = useState([]);
  const [now, tick] = useState(Date.now());
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => tick(Date.now()), 200);
    return () => clearInterval(timer);
  }, [deadline]);
  const seconds = Math.max(0, Math.ceil((deadline - now - offset) / 1000));
  const winner = g.players.find((p) => p.id === givers[0]);
  const choosing = givers.includes(g.me) && !sent;
  const full = recipients.length === amount;
  const title = {
    prepare: "Fordel 10 slurker i hemmelighet",
    round:
      givers.length === 1
        ? "Rundevinneren deler ut 3 slurker"
        : "Rundevinnerne deler ut 3 slurker hver",
    done: "Gjengens Smarteste deler ut 5 slurker",
    reveal:
      amount === 1
        ? "Alle har rett! Del ut én slurk hver."
        : `${winner?.id === g.me ? "Du" : winner?.name} var raskest!`,
  }[g.phase];
  return (
    <div className="panel stack sharing">
      {!deadline ? (
        <Summary g={g} />
      ) : (
        <>
          <h3>{title}</h3>
          <small>
            {givers.length === 1
              ? `${winner.id === g.me ? "Du" : winner.name} deler ut ${amountText(amount)}`
              : `${count} av ${givers.length} har delt ut`}{" "}
            · {seconds} sek
          </small>
          {sent && <b className="good">Utdelingen er bekreftet!</b>}
          {choosing && (
            <>
              <div className="ranking recipients">
                {g.players
                  .filter((p) => p.id !== g.me)
                  .map((p) => {
                    const n = recipients.filter((id) => id === p.id).length;
                    return (
                      <div className="player" key={p.id}>
                        <b>
                          {p.avatar} {p.name}
                        </b>
                        <button
                          className="secondary"
                          aria-label={`Fjern én fra ${p.name}`}
                          disabled={!n}
                          onClick={() =>
                            select(
                              recipients.filter(
                                (_, i) => i !== recipients.indexOf(p.id),
                              ),
                            )
                          }
                        >
                          −
                        </button>
                        <strong>{n}</strong>
                        <button
                          aria-label={`Gi én til ${p.name}`}
                          disabled={full}
                          onClick={() => select([...recipients, p.id])}
                        >
                          +
                        </button>
                      </div>
                    );
                  })}
              </div>
              <button
                disabled={!full || !online || !seconds}
                onClick={() => act("share", { turn: g.turn, recipients })}
              >
                Bekreft utdeling ({recipients.length}/{amount})
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
