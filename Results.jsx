import React, { useEffect, useState } from "react";
import Sharing from "./Sharing.jsx";

const names = new Intl.ListFormat("nb");

function Decision({ g, act, offset, online }) {
  const [now, tick] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 200);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((g.deadline - offset - now) / 1000));
  const choose = (choice) => act("chooseFinal", { choice, turn: g.turn });
  return (
    <div className="panel stack">
      <span className="eyebrow">Bare du ser dette · {seconds} sek</span>
      <h2>En hemmelig fordel 🤫</h2>
      <p>
        Du ligger i tet! Vil du beholde forspranget eller bytte det mot en
        hemmelig utdeling?
      </p>
      <button disabled={!online || !seconds} onClick={() => choose("bonus")}>
        🏆 Ære · Behold 3 bonuspoeng
      </button>
      <button
        disabled={!online || !seconds}
        className="secondary"
        onClick={() => choose("chaos")}
      >
        😈 Kaos · Del ut 10 slurker
      </button>
      <small>
        Du beholder poengene hvis tiden går ut før du bekrefter. Valget avsløres
        etter finalen.
      </small>
    </div>
  );
}

export default function Results(props) {
  const { g } = props;
  const list = (ids) =>
    names.format(
      g.players.filter((p) => ids.includes(p.id)).map((p) => p.name),
    );
  const done = g.phase === "done";
  if (g.phase === "prepare") {
    if (g.decision) return <Decision {...props} />;
    if (g.sharing) return <Sharing {...props} />;
    return (
      <>
        <img className="mascot" src="/brain.svg" alt="" />
        <h2>Gjør dere klare for finalen!</h2>
        <p>Finalen starter snart. Følg med på mobilen.</p>
      </>
    );
  }
  if (g.phase === "chaos")
    return (
      <>
        <h2>😈 Noen har valgt kaos!</h2>
        <p>En spiller har ofret tre bonuspoeng for å dele ut ti slurker.</p>
        <Sharing {...props} />
      </>
    );
  if (g.phase === "podium")
    return (
      <div className="stack center" key={g.place} role="status">
        <h2>
          {
            ["", "🥇 Gjengens Smarteste", "🥈 Andreplass", "🥉 Tredjeplass"][
              g.place
            ]
          }
        </h2>
        <h1 className="good">{list(g.podium)}</h1>
      </div>
    );
  if (g.solo)
    return (
      <>
        <h2>{done ? "Spill fullført!" : "Runde fullført!"}</h2>
        <h1 className="good">{g.players[0].score} poeng</h1>
      </>
    );
  const standings = [...g.players].sort((a, b) => b.score - a.score);
  return (
    <>
      <span className="eyebrow">
        {done ? "🏆 Gjengens Smarteste" : `Runde ${g.round} fullført`}
      </span>
      <h2 className="good">{list(g.winners) || "Ingen fikk poeng"}</h2>
      {g.sharing && <Sharing {...props} />}
      {done && <h3>Gjengens Dummeste: {g.loser}</h3>}
      {g.choice && (
        <p>
          {list([g.choice.player])}{" "}
          {g.choice.chaos
            ? "valgte kaos og delte ut 10 slurker!"
            : "beholdt de 3 bonuspoengene."}
        </p>
      )}
      <div className="ranking panel">
        <h3>{done ? "Sluttresultat" : "Sammenlagt"}</h3>
        {standings.map((p) => (
          <div key={p.id} className={"player" + (p.id === g.me ? " good" : "")}>
            <strong>
              {1 + standings.findIndex((other) => other.score === p.score)}.
            </strong>
            <b>
              {p.avatar} {p.name}
            </b>
            <small>
              {done
                ? `${p.qualifying} p før finalen · +${p.bonus} bonus`
                : `+${p.roundScore} i runden`}
            </small>
            <strong>{p.score} p</strong>
          </div>
        ))}
      </div>
    </>
  );
}
