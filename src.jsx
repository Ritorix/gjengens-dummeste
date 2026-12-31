import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import {
  ArrowRight,
  Tv,
  Settings,
  BookOpen,
  Users,
  Copy,
  Maximize,
  Minimize,
  Pause,
  Play,
  Volume2,
  VolumeX,
  Check,
  X,
  RotateCcw,
  ChevronRight,
  WifiOff,
} from "lucide-react";
import "@fontsource/barlow-condensed/800-italic.css";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/700.css";
import "./style.css";
import Admin from "./admin.jsx";
import Sharing from "./Sharing.jsx";
import Results from "./Results.jsx";
import { Hanoi, HanoiSolution, HanoiPractice, HanoiExample } from "./Hanoi.jsx";
import { SetupFields, TimeEstimate, EstimatePlayers } from "./SetupFields.jsx";
import { estimate } from "./setup.js";

export async function api(path, body) {
  const res = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}
const [, route, code] = location.pathname.split("/");
const socket = io({ autoConnect: false, reconnectionDelayMax: 3000 });
const avatars = Array.from("🐸🦆🐙🐵🦄🐼🐣🦊🐷🐨🤠🤡👽🤖");
const go = (path) => location.assign(path);
function send(type, props = {}) {
  return new Promise((resolve, reject) => {
    if (!socket.connected) return reject(Error("Kobler til igjen …"));
    socket
      .timeout(4000)
      .emit("action", { code, type, ...props }, (err, res) => {
        if (err || res?.error)
          reject(Error(res?.error || "Ingen bekreftelse. Prøv igjen."));
        else resolve(res);
      });
  });
}
function Logo() {
  return (
    <div className="logo">
      <img src="/brain.svg" />
      <h1>
        Gjengens
        <br />
        <em>Dummeste</em>
      </h1>
    </div>
  );
}
function Home({ online }) {
  const [opts, setOpts] = useState();
  const [config, choose] = useState();
  const [players, count] = useState(Number(localStorage.plannedPlayers) || 6);
  const [editing, edit] = useState(false);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    api("options")
      .then((o) => {
        setOpts(o);
        const saved = JSON.parse(localStorage.gameSetup || "null");
        const preset = o.presets.find((p) => p.id === saved?.config?.id);
        choose(preset || o.presets[0]);
      })
      .catch(() => setLoadError(true));
  }, []);
  function change(next) {
    choose(next);
    localStorage.gameSetup = JSON.stringify({
      version: opts.version,
      config: next,
    });
  }
  const ready = config && estimate(opts.items, config, players);
  const [pin, setPin] = useState("");
  const [info, setInfo] = useState(false);
  const [busy, setBusy] = useState(false);
  const last = localStorage.lastRoom;
  async function create() {
    setBusy(true);
    try {
      const res = await send("create", { config: { id: config.id } });
      go("/screen/" + res.code);
    } catch (e) {
      alert(e.message);
      setBusy(false);
    }
  }
  return (
    <main className="home">
      <nav>
        <button className="plain" onClick={() => setInfo(true)}>
          <BookOpen /> Spilleregler
        </button>
        <a href="/admin">
          <Settings /> Admin
        </a>
      </nav>
      <section>
        <Logo />
        <p className="tag">Hvem i gjengen er egentlig dummest?</p>
        <div className="panel stack">
          {route === "host" ? (
            <button disabled={!online || busy || !ready} onClick={create}>
              <Tv /> Opprett spill
            </button>
          ) : (
            <>
              <form
                className="join"
                onSubmit={(e) => {
                  e.preventDefault();
                  go("/join/" + pin);
                }}
              >
                <input
                  placeholder="Spillkode"
                  aria-label="Spillkode"
                  inputMode="numeric"
                  pattern="[0-9]{4}"
                  required
                  value={pin}
                  onChange={(e) =>
                    setPin(e.target.value.replace(/\D/g, "").slice(0, 4))
                  }
                />
                <button>
                  Bli med <ArrowRight />
                </button>
              </form>
              <div className="divider">eller</div>
              <button
                className="secondary"
                disabled={!online || busy || !ready}
                onClick={create}
              >
                <Tv /> Opprett spill
              </button>
            </>
          )}
          {config && (
            <button className="plain" onClick={() => edit(true)}>
              <Settings /> Spilloppsett · {config.name}
            </button>
          )}
          {loadError && (
            <button className="plain" onClick={() => location.reload()}>
              Last spilloppsett på nytt
            </button>
          )}
        </div>
        {last && (
          <a className="resume" href={last}>
            <RotateCcw /> Fortsett spill {last.split("/").pop()}
          </a>
        )}
      </section>
      <footer>
        <Users /> 1–20 spillere
        {config && (
          <>
            <span>•</span>
            <TimeEstimate
              items={opts.items}
              config={config}
              players={players}
            />
          </>
        )}
      </footer>
      {editing && (
        <div className="overlay">
          <article
            className="panel stack setup-dialog"
            role="dialog"
            aria-label="Spilloppsett"
          >
            <div className="split">
              <h2>Spilloppsett</h2>
              <button
                className="plain"
                aria-label="Lukk"
                onClick={() => edit(false)}
              >
                <X />
              </button>
            </div>
            <EstimatePlayers
              players={players}
              change={(n) => {
                count(n);
                localStorage.plannedPlayers = n;
              }}
            />
            <SetupFields {...opts} config={config} change={change} />
            <div className="setup-done stack">
              <TimeEstimate
                items={opts.items}
                config={config}
                players={players}
              />
              <button disabled={!ready} onClick={() => edit(false)}>
                Ferdig
              </button>
            </div>
          </article>
        </div>
      )}
      {info && (
        <div className="overlay">
          <article className="panel stack">
            <h2>Spilleregler</h2>
            <p>
              1. Opprett et spill på TV-en. Skann QR-koden med mobilen og velg
              navn.
            </p>
            <p>
              2. Alle spiller alle rundene. De tre beste plasseringene
              sammenlagt gir 3, 2 og 1 bonuspoeng i finalen. Ved lik poengsum
              får dere samme bonus.
            </p>
            <p>
              3. Alle er med i finalen. De tre siste oppgavene gir doble poeng.
              Ved delt førsteplass blir det omspill. Hvem blir Gjengens
              Smarteste, og hvem blir Gjengens Dummeste?
            </p>
            <p>
              Spilloppsettet bestemmer hvilke oppgaver og straffer som er med.
            </p>
            <a href="/hanoi" target="_blank" rel="noopener">
              Prøv Hanois tårn ↗
            </a>
            <button onClick={() => setInfo(false)}>Skjønner!</button>
          </article>
        </div>
      )}
    </main>
  );
}
function Join({ g, act }) {
  const [avatar, set] = useState(
    avatars[Math.floor(Math.random() * avatars.length)],
  );
  const [name, n] = useState(localStorage.nickname || "");
  const [requested, r] = useState(false);
  return (
    <section className="narrow stack">
      <img className="mascot" src="/brain.svg" />
      <h2>Spill {code}</h2>
      <form
        className="panel stack"
        onSubmit={(e) => {
          e.preventDefault();
          localStorage.nickname = name;
          act("join", { name, avatar });
        }}
      >
        <input
          placeholder="Kallenavn"
          required
          value={name}
          onChange={(e) => n(e.target.value)}
          maxLength={20}
        />
        {g.phase === "lobby" && (
          <>
            <div className="avatars">
              {avatars.map((x) => (
                <button
                  type="button"
                  className={x === avatar ? "" : "plain"}
                  key={x}
                  onClick={() => set(x)}
                >
                  {x}
                </button>
              ))}
            </div>
            <button>
              Bli med <ArrowRight />
            </button>
          </>
        )}
        <button
          type="button"
          className="secondary"
          disabled={!name || requested}
          onClick={async () => {
            if (await act("request", { name })) r(true);
          }}
        >
          {requested ? "Venter på verten …" : "Byttet telefon? Be om tilgang"}
        </button>
      </form>
    </section>
  );
}
function SettingsPanel({ act, g }) {
  const [opts, set] = useState();
  const [pending, preview] = useState(null);
  const [failed, fail] = useState(false);
  useEffect(() => {
    api("options")
      .then(set)
      .catch(() => fail(true));
  }, []);
  const preset = opts?.presets.find((p) => p.id === g.setup?.id);
  const saved = preset || opts?.presets[0];
  const config = pending || saved;
  async function change(next) {
    preview(next);
    await act("setup", { config: { id: next.id } });
    preview((current) => (current === next ? null : current));
  }
  const players = g.players.length || Number(localStorage.plannedPlayers) || 6;
  useEffect(() => {
    if (saved)
      localStorage.gameSetup = JSON.stringify({
        version: opts.version,
        config: saved,
      });
  }, [opts, g.setup]);
  if (failed)
    return (
      <button onClick={() => location.reload()}>
        Last spilloppsett på nytt
      </button>
    );
  if (!config) return null;
  return (
    <div className="stack">
      <details>
        <summary>Spilloppsett · {config.name}</summary>
        <SetupFields {...opts} config={config} change={change} />
      </details>
      <TimeEstimate items={opts.items} config={config} players={players} />
      {g.players.length === 1 && (
        <small>
          Spill alene gjennom alle rundene og finalen, eller vent på flere
          spillere.
        </small>
      )}
      <button
        disabled={
          !!pending ||
          !g.players.length ||
          !estimate(opts.items, config, players)
        }
        onClick={() => act("start", { config: { id: config.id } })}
      >
        <Play /> {!g.players.length ? "Venter på en spiller" : "Start spillet"}
      </button>
    </div>
  );
}
function Roster({ g, act }) {
  return (
    <div className="stack">
      <h3>
        <Users /> Spillere · {g.players.length}/20
      </h3>
      {g.players.map((p) => (
        <div className="player" key={p.id}>
          <span>{p.avatar}</span>
          <b>
            {p.name} {p.id === g.me && "(deg)"}
          </b>
          {!p.online ? (
            <WifiOff />
          ) : g.phase === "instructions" ? (
            p.ready ? (
              "Klar"
            ) : g.tie && !g.tie.includes(p.id) ? (
              "–"
            ) : (
              "Leser"
            )
          ) : g.phase === "question" ? (
            p.answered ? (
              <Check />
            ) : (
              "…"
            )
          ) : p.score != null ? (
            p.score + " p"
          ) : null}
          {g.host && (
            <>
              <button
                className="plain"
                title="Gi vertskontroll"
                onClick={() =>
                  confirm(`Gi ${p.name} vertskontroll?`) &&
                  act("host", { id: p.id })
                }
              >
                <Settings />
              </button>
              {g.phase === "lobby" && (
                <button
                  className="plain"
                  title="Fjern"
                  onClick={() => act("remove", { id: p.id })}
                >
                  <X />
                </button>
              )}
            </>
          )}
        </div>
      ))}
      {g.requests.map((r) => (
        <div key={r.id} className="panel stack">
          {r.name} ber om tilgang
          <select
            value=""
            onChange={(e) =>
              act("approve", { request: r.id, id: e.target.value })
            }
          >
            <option disabled value="">
              Velg tilgang …
            </option>
            <option value="host">Gjør til vert</option>
            {g.players.map((p) => (
              <option key={p.id} value={p.id}>
                Erstatt mobilen til {p.name}
              </option>
            ))}
            <option value="deny">Avslå</option>
          </select>
        </div>
      ))}
    </div>
  );
}
function Tiles({ pattern = "", change, mine }) {
  const tiles = pattern.split(",").map(Number).filter(Boolean);
  return (
    <div className="tiles">
      {Array.from({ length: 16 }, (_, i) => {
        const n = i + 1,
          on = tiles.includes(n);
        const mismatch =
          mine != null && mine.split(",").map(Number).includes(n) !== on;
        return (
          <button
            key={n}
            aria-label={`Rute ${n}`}
            aria-pressed={on}
            className={mismatch ? "miss" : ""}
            disabled={!change}
            onClick={() =>
              change(
                (on ? tiles.filter((x) => x !== n) : [...tiles, n])
                  .sort((a, b) => a - b)
                  .join(","),
              )
            }
          >
            {on ? "◆" : mismatch ? "×" : ""}
          </button>
        );
      })}
    </div>
  );
}
function TaskExample({ hanoi }) {
  const [step, setStep] = useState(0);
  const patterns = ["2,7,9", "2,7,9", "", "2", "2,7", "2,7,9"];
  const steps = hanoi ? 4 : patterns.length;
  useEffect(() => {
    const timer = setInterval(() => setStep((i) => (i + 1) % steps), 1300);
    return () => clearInterval(timer);
  }, [steps]);
  return (
    <div className="stack center task-example">
      <small>Eksempel</small>
      {hanoi ? (
        <HanoiExample step={step} />
      ) : (
        <>
          <Tiles pattern={patterns[step]} />
          <b>
            {step < 2
              ? "Husk rutene"
              : step === 5
                ? "Lås mønster"
                : "Trykk på de samme rutene"}
          </b>
        </>
      )}
    </div>
  );
}
function Instructions({ g, act, online }) {
  const hanoi = g.q.type === "hanoi";
  const players = g.players.filter((p) => !g.tie || g.tie.includes(p.id));
  const me = players.find((p) => p.id === g.me);
  return (
    <>
      <h2>{hanoi ? "Hanois tårn" : "Mønster"}</h2>
      {hanoi ? (
        <p>
          Flytt hele tårnet fra A til C. Bruk B som mellomstasjon. Trykk først
          på stolpen du flytter fra, så på stolpen du flytter til. Du kan bare
          flytte den øverste skiven. Legg aldri en større skive oppå en mindre.{" "}
          <b>Den raskeste får flest poeng.</b>
        </p>
      ) : (
        <p>
          Husk hvilke {g.q.tiles} ruter som lyser på mobilen. Når mønsteret
          forsvinner, trykker du på de samme rutene i valgfri rekkefølge. Trykk
          igjen for å angre et valg. Avslutt med <b>«Lås mønster»</b>. Raskeste
          riktige løsning gir flest poeng.
        </p>
      )}
      <TaskExample hanoi={hanoi} />
      {me &&
        (me.ready ? (
          <b className="good">Du er klar! Venter på de andre …</b>
        ) : (
          <button
            disabled={!online}
            onClick={() => act("ready", { turn: g.turn })}
          >
            Jeg har forstått – jeg er klar!
          </button>
        ))}
      <small role="status">
        {players.filter((p) => p.ready).length} av {players.length} er klare
      </small>
    </>
  );
}
function Countdown({ g, offset }) {
  const [now, tick] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 50);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.ceil((g.deadline - now - offset - 500) / 1000);
  return (
    <>
      <h2>Se på mobilen!</h2>
      <h1 className="good" role="status">
        {g.paused != null ? "Pause" : seconds > 0 ? seconds : "START!"}
      </h1>
    </>
  );
}
function GridTask({ g, submit }) {
  const key = "draft:" + g.turn;
  const [draft, set] = useState(localStorage.getItem(key) || "");
  const count = draft ? draft.split(",").length : 0;
  if (!g.me)
    return (
      <>
        <img className="mascot" src="/brain.svg" />
        <h3>
          {g.phase === "preview"
            ? "Se på mobilen!"
            : "Gjenskap mønsteret på mobilen"}
        </h3>
      </>
    );
  if (g.phase === "preview")
    return (
      <>
        <b>Se nøye. Rutene forsvinner snart!</b>
        <Tiles pattern={g.q.pattern} />
      </>
    );
  return (
    <>
      <b>Trykk på de samme rutene · {count} valgt</b>
      <Tiles
        pattern={draft}
        change={(v) => {
          localStorage.setItem(key, v);
          set(v);
        }}
      />
      <button
        onClick={() => {
          submit(draft);
          localStorage.removeItem(key);
        }}
      >
        Lås mønster
      </button>
    </>
  );
}
function TaskRanking({ g }) {
  if (!g.finishes?.length) return null;
  return (
    <div className="ranking" aria-label="Resultater for oppgaven">
      {g.finishes.map((f) => {
        const p = g.players.find((x) => x.id === f.id);
        return (
          <div className={"player " + (f.id === g.me ? "good" : "")} key={f.id}>
            <strong>{f.rank}.</strong>
            <b>
              {p.avatar} {p.name}
            </b>
            <small>{(f.ms / 1000).toFixed(2).replace(".", ",")} s</small>
            <strong>+{f.points} p</strong>
          </div>
        );
      })}
    </div>
  );
}
function Answer({ g, offset, online }) {
  const [now, tick] = useState(Date.now());
  const [pending, save] = useState(() =>
    localStorage.getItem("answer:" + g.turn),
  );
  const [error, fail] = useState("");
  const q = g.q;
  const respondents = g.tie
    ? g.players.filter((p) => g.tie.includes(p.id))
    : g.players;
  const remaining = g.paused ?? Math.max(0, g.deadline - now - offset);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 100);
    return () => clearInterval(timer);
  }, []);
  const key = "answer:" + g.turn;
  useEffect(() => {
    if (g.mine != null) {
      localStorage.removeItem(key);
      return;
    }
    if (pending == null || !online || g.paused != null) return;
    let stopped = false,
      timer;
    async function retry() {
      try {
        await send("answer", { turn: g.turn, value: pending });
        localStorage.removeItem(key);
      } catch (e) {
        if (stopped) return;
        if (e.message.startsWith("Ingen bekreftelse") || !socket.connected)
          timer = setTimeout(retry, 500);
        else {
          fail(e.message);
          localStorage.removeItem(key);
          save(null);
        }
      }
    }
    retry();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [pending, online, g.paused, g.mine]);
  function submit(v) {
    localStorage.setItem(key, v);
    save(v);
    fail("");
    navigator.vibrate?.(30);
  }
  return (
    <>
      <div className="timer">
        <i
          style={{ width: Math.min(100, (remaining / g.duration) * 100) + "%" }}
        />
      </div>
      <strong>
        {g.paused != null ? "Pause" : Math.ceil(remaining / 1000) + " sek"}
      </strong>
      <Question q={q} />
      {q.type === "hanoi" && <small>Raskeste løsning gir flest poeng.</small>}
      {g.me && g.tie && !g.tie.includes(g.me) ? (
        <b>Følg omspillet på storskjermen.</b>
      ) : g.mine != null ? (
        <h3 className="good">
          <Check />{" "}
          {q.type === "hanoi"
            ? `Løst på ${g.mine.length / 2} trekk!`
            : "Svar registrert!"}
        </h3>
      ) : pending != null ? (
        <p>Sender svar …</p>
      ) : q.type === "hanoi" && remaining > 0 && g.paused == null ? (
        <Hanoi
          disks={q.disks}
          turn={g.turn}
          submit={submit}
          spectator={!g.me}
        />
      ) : q.type === "grid" && remaining > 0 && g.paused == null ? (
        <GridTask g={g} submit={submit} />
      ) : g.me && remaining > 0 && g.paused == null ? (
        <>
          {q.type === "closest" && (
            <small>Velg tallet du tror er nærmest fasiten.</small>
          )}
          <div className="choices">
            {q.options.map((x, i) => (
              <button key={x} onClick={() => submit(x)}>
                <b>{String.fromCharCode(i + 65)}</b>
                {x}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {q.type === "hanoi" && (!g.me || g.mine != null) && <TaskRanking g={g} />}
      {!g.me && q.options.length > 0 && (
        <div className="choices">
          {q.options.map((x) => (
            <div className="panel" key={x}>
              {x}
            </div>
          ))}
        </div>
      )}
      {error && <p>{error}</p>}
      <small>
        {respondents.filter((p) => p.answered).length} av {respondents.length}{" "}
        har svart
      </small>
    </>
  );
}
function Question({ q }) {
  return (
    <>
      <h2 className="question">{q.text}</h2>
      {q.image && <img className="photo" src={q.image} />}
    </>
  );
}
function Missions({ missions, act, online }) {
  const required = missions.some((m) => !m.received || m.due);
  const list = (
    <div className="stack">
      {missions.map((m) => (
        <div className="panel stack" key={m.id}>
          <b>🤫 Hemmelig oppdrag</b>
          <p>{m.text}</p>
          <small>
            {m.due
              ? "Gjennomfør oppdraget før spillet går videre."
              : m.received
                ? "Mottatt · Gjennomfør før runden er slutt."
                : "Bekreft mottak nå. Du kan gjennomføre senere i runden."}
          </small>
          <button
            disabled={!online}
            onClick={() =>
              act(m.received ? "completeMission" : "receiveMission", {
                id: m.id,
              })
            }
          >
            {m.received
              ? "Jeg har gjennomført oppdraget"
              : "Jeg har mottatt oppdraget"}
          </button>
        </div>
      ))}
    </div>
  );
  if (required) return list;
  return (
    <details>
      <summary>🤫 Mine oppdrag ({missions.length}) · Ikke fullført</summary>
      {list}
    </details>
  );
}

function FullscreenButton() {
  const root = document.documentElement;
  const webkit = document.fullscreenEnabled === undefined;
  const enabled = webkit
    ? document.webkitFullscreenEnabled
    : document.fullscreenEnabled;
  const enter = webkit ? root.webkitRequestFullscreen : root.requestFullscreen;
  const exit = webkit ? document.webkitExitFullscreen : document.exitFullscreen;
  const isActive = () =>
    !!(document.fullscreenElement || document.webkitFullscreenElement);
  const [active, setActive] = useState(isActive);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const change = webkit ? "webkitfullscreenchange" : "fullscreenchange";
    const error = webkit ? "webkitfullscreenerror" : "fullscreenerror";
    const sync = () => setActive(isActive());
    const onError = () => setBlocked(true);
    document.addEventListener(change, sync);
    document.addEventListener(error, onError);
    return () => {
      document.removeEventListener(change, sync);
      document.removeEventListener(error, onError);
    };
  }, [webkit]);
  if (!enabled || !enter || !exit || (blocked && !active)) return null;
  async function toggle() {
    try {
      if (isActive()) await exit.call(document);
      else await enter.call(root);
    } catch {
      setBlocked(true);
    }
  }
  const label = active ? "Avslutt fullskjerm" : "Vis i fullskjerm";
  return (
    <button className="plain" aria-label={label} title={label} onClick={toggle}>
      {active ? <Minimize /> : <Maximize />}
    </button>
  );
}
function Game({ g, act, offset, online }) {
  const me = g.players.find((p) => p.id === g.me);
  const [sound, mute] = useState(false);
  const audio = useRef();
  useEffect(() => {
    if (!sound) return;
    const ctx = audio.current;
    const osc = ctx.createOscillator(),
      gain = ctx.createGain();
    osc.frequency.value = g.phase === "question" ? 440 : 660;
    gain.gain.setValueAtTime(0.09, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
  }, [g.phase, g.turn, sound]);
  const lobby = g.phase === "lobby",
    done = g.phase === "done";
  const playing = g.me || g.host || route === "screen";
  return (
    <main className="wrap">
      <nav>
        <a href="/">
          <img src="/brain.svg" width="56" /> {code}
        </a>
        <div className="row">
          <button
            className="plain"
            onClick={() => {
              audio.current ??= new AudioContext();
              audio.current.resume();
              mute(!sound);
            }}
          >
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          <FullscreenButton />
        </div>
      </nav>
      {!playing ? (
        <Join g={g} act={act} />
      ) : (
        <div
          className={g.host || route === "screen" ? "stage" : "narrow stack"}
        >
          <section className="stack center">
            {lobby ? (
              g.tv || route === "screen" ? (
                <>
                  <h2>Skann for å bli med</h2>
                  <img className="qr" src={"/api/qr/" + code} />
                  <div className="pin">{code}</div>
                  <b>{location.host}</b>
                </>
              ) : (
                <>
                  <img className="mascot" src="/brain.svg" />
                  <h2>Du er med, {me?.name || "vert"}!</h2>
                  <p>Venter på spillstart …</p>
                </>
              )
            ) : (
              <>
                {[
                  "instructions",
                  "countdown",
                  "question",
                  "preview",
                  "reveal",
                ].includes(g.phase) && (
                  <div className="eyebrow">
                    {g.final ? "Finale" : `Runde ${g.round}`} ·{" "}
                    {g.tie ? "Omspill" : `Spørsmål ${g.number}`} ·{" "}
                    {g.q.category}
                    {g.double && <b className="good"> · Doble poeng!</b>}
                  </div>
                )}
                {g.tie && (
                  <b>
                    Omspill for{" "}
                    {g.players
                      .filter((p) => g.tie.includes(p.id))
                      .map((p) => p.name)
                      .join(", ")}
                  </b>
                )}
                {g.missions?.length > 0 && (
                  <Missions missions={g.missions} act={act} online={online} />
                )}
                {g.phase === "instructions" ? (
                  <Instructions key={g.turn} {...{ g, act, online }} />
                ) : g.phase === "countdown" ? (
                  <Countdown {...{ g, offset }} />
                ) : ["question", "preview"].includes(g.phase) ? (
                  <Answer key={g.turn} {...{ g, offset, online }} />
                ) : g.phase === "reveal" ? (
                  <>
                    {g.sharing && (
                      <Sharing key={g.turn} {...{ g, act, offset, online }} />
                    )}
                    {g.q.type === "grid" ? (
                      <>
                        <h2>Fasit</h2>
                        <Tiles pattern={g.q.answer} mine={g.mine} />
                        <TaskRanking g={g} />
                      </>
                    ) : (
                      <>
                        <Question q={g.q} />
                        {g.q.type === "hanoi" ? (
                          <>
                            <TaskRanking g={g} />
                            <HanoiSolution key={g.turn} q={g.q} mine={g.mine} />
                          </>
                        ) : (
                          <h2 className="good">
                            {g.q.type === "closest" && "Fasit: "}
                            {g.q.answer}
                          </h2>
                        )}
                        {g.q.explanation && <p>{g.q.explanation}</p>}
                        {g.q.source && (
                          <a
                            className="source"
                            href={g.q.source}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <BookOpen /> Kilde
                          </a>
                        )}
                      </>
                    )}
                    {me && (!g.tie || g.tie.includes(me.id)) && (
                      <h3>
                        {g.correct.includes(me.id)
                          ? g.q.type === "closest" && g.mine !== g.q.answer
                            ? `Du var nærmest med ${g.mine}!`
                            : "Riktig!"
                          : g.mine != null
                            ? "Feil svar"
                            : "Ingen svar registrert"}
                      </h3>
                    )}
                    <p>
                      {g.q.type === "closest"
                        ? `Poeng for nærmeste svar: ${
                            g.players
                              .filter(
                                (p) =>
                                  (!g.tie || g.tie.includes(p.id)) &&
                                  g.correct.includes(p.id),
                              )
                              .map((p) => p.name)
                              .join(", ") || "Ingen"
                          }`
                        : `${g.correct.length} av ${g.tie?.length ?? g.players.length} svarte riktig`}
                    </p>
                  </>
                ) : (
                  <>
                    {done && (
                      <div className="confetti" aria-hidden>
                        {Array.from({ length: 44 }, (_, i) => (
                          <i
                            key={i}
                            style={{
                              left: `${(i * 37) % 100}%`,
                              animationDelay: `${(i % 11) * 0.12}s`,
                            }}
                          />
                        ))}
                      </div>
                    )}
                    <Results key={g.turn} {...{ g, act, offset, online }} />
                  </>
                )}
                {g.prompts?.map((r, i) => (
                  <div className="panel" key={i}>
                    {r.text}
                  </div>
                ))}
              </>
            )}
          </section>
          <aside className="panel stack">
            {g.host &&
              (lobby ? (
                <SettingsPanel {...{ act, g }} />
              ) : done && !g.sharing?.deadline && !g.waiting ? (
                <button onClick={() => act("reset")}>Spill igjen</button>
              ) : (
                <>
                  {["countdown", "preview", "question"].includes(g.phase) ? (
                    <div className="row">
                      <button
                        className="secondary"
                        aria-label="Pause / fortsett"
                        onClick={() => act("pause")}
                      >
                        {g.paused != null ? <Play /> : <Pause />}
                      </button>
                      {g.phase === "question" && (
                        <button onClick={() => act("reveal")}>Vis svar</button>
                      )}
                    </div>
                  ) : g.phase === "instructions" ? (
                    <small>Nedtellingen starter når alle er klare.</small>
                  ) : ["prepare", "podium"].includes(g.phase) ? null : g.sharing
                      ?.deadline ? (
                    <button onClick={() => act("finishSharing")}>
                      Avslutt utdeling
                    </button>
                  ) : g.waiting ? (
                    <button disabled>
                      {done ? "Spill igjen" : "Fortsett"}
                    </button>
                  ) : (
                    <button onClick={() => act("next")}>
                      Fortsett <ChevronRight />
                    </button>
                  )}
                  {g.waiting && (
                    <b role="status">Venter på at alle er klare …</b>
                  )}
                  <details>
                    <summary>Vertskontroller</summary>
                    <div className="stack">
                      {g.waiting && (
                        <button
                          className="secondary"
                          onClick={() =>
                            confirm(
                              "Gå videre uten de manglende bekreftelsene?",
                            ) && act("overrideMissions")
                          }
                        >
                          Overstyr venting
                        </button>
                      )}
                      {["question", "reveal"].includes(g.phase) && (
                        <>
                          {g.canRepeat && (
                            <button onClick={() => act("repeat")}>
                              Gjenta spørsmål
                            </button>
                          )}
                          <button onClick={() => act("skipQuestion")}>
                            Bytt spørsmål
                          </button>
                        </>
                      )}
                      {!done && (
                        <button
                          onClick={() =>
                            confirm("Avslutte spillet?") && act("reset")
                          }
                        >
                          Tilbake til lobby
                        </button>
                      )}
                    </div>
                  </details>
                </>
              ))}
            {(lobby || g.host || done || route === "screen") && (
              <Roster {...{ g, act }} />
            )}
            {me && (
              <>
                <b>
                  {me.avatar} {me.name}
                  {me.score != null && ` · ${me.total} riktige · ${me.score} p`}
                </b>
              </>
            )}
            {me && !g.host && lobby && (
              <button
                className="secondary"
                onClick={() => act("request", { name: me.name })}
              >
                Be om vertskontroll
              </button>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}
function App() {
  const [session, set] = useState();
  const [g, state] = useState();
  const [online, connect] = useState(false);
  const [offset, clock] = useState(0);
  const [error, fail] = useState("");
  useEffect(() => {
    let wake;
    function sync() {
      if (!socket.connected) {
        socket.connect();
        return;
      }
      const t = Date.now();
      socket.timeout(3000).emit("clock", (e, now) => {
        if (!e) clock(now - (t + Date.now()) / 2);
      });
      if (code)
        send("watch")
          .then(({ state: s }) => {
            update(s);
            connect(true);
            fail("");
          })
          .catch((e) => {
            if (e.message.startsWith("Finner")) {
              connect(true);
              fail(e.message);
              delete localStorage.lastRoom;
            } else if (socket.connected) {
              connect(false);
              socket.disconnect().connect();
            }
          });
      else connect(true);
    }
    function update(s) {
      if (s.me || s.host) localStorage.lastRoom = location.pathname;
      state((prev) => (prev?.rev > s.rev ? prev : s));
    }
    async function resume() {
      if (document.hidden) return;
      sync();
      if (code && navigator.wakeLock)
        try {
          wake = await navigator.wakeLock.request("screen");
        } catch {}
    }
    socket
      .on("state", update)
      .on("connect", sync)
      .on("disconnect", () => connect(false));
    function initialize() {
      api("session")
        .then((s) => {
          if (s.url && s.url !== location.origin) {
            location.replace(
              s.url + location.pathname + location.search + location.hash,
            );
            return;
          }
          set(s);
          fail("");
          if (route === "admin") return;
          resume();
          document.addEventListener("visibilitychange", resume);
          window.addEventListener("online", sync);
          window.addEventListener("offline", () => {
            connect(false);
            socket.disconnect();
          });
          window.addEventListener("pageshow", sync);
          setInterval(() => {
            if (!document.hidden) sync();
          }, 15000);
        })
        .catch(() => {
          fail("Ingen forbindelse. Prøver igjen …");
          setTimeout(initialize, 2500);
        });
    }
    initialize();
  }, []);
  async function act(type, data = {}) {
    try {
      await send(type, { rev: g?.rev, ...data });
      fail("");
      return true;
    } catch (e) {
      fail(e.message);
      return false;
    }
  }
  if (session && route === "admin") return <Admin session={session} />;
  return (
    <>
      {error ? (
        <button className="toast" onClick={() => fail("")}>
          {error} ×
        </button>
      ) : (
        !online && session && <div className="toast">Kobler til …</div>
      )}
      {code ? (
        g ? (
          <Game {...{ g, act, offset, online }} />
        ) : (
          <main className="narrow center">
            <Logo />
            <a href="/">Til forsiden</a>
          </main>
        )
      ) : (
        <Home online={online} />
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(
  route === "hanoi" ? <HanoiPractice /> : <App />,
);
