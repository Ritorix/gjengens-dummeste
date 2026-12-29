import React, { useEffect, useState } from "react";
import { api } from "./src.jsx";
import GameBuilder from "./GameBuilder.jsx";
import { catalog, estimate, isTask } from "./setup.js";
import { Hanoi } from "./Hanoi.jsx";
import { hanoiDefaults } from "./hanoi.js";
import {
  Pencil,
  Trash2,
  Copy,
  Plus,
  X,
  ArrowLeft,
  Search,
  LogOut,
} from "lucide-react";

// Plain HTTP on a LAN has getRandomValues, but not randomUUID.
function contentId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const types = {
  choice: "Flervalg / sant eller usant",
  text: "Fritekst",
  number: "Tall",
  closest: "Nærmest vinner",
  order: "Rekkefølge",
  grid: "Praktisk · tilfeldig mønster",
  hanoi: "Praktisk · Hanois tårn",
};
const events = {
  wrong: "Feil svar",
  timeout: "Tiden ute",
  all: "Alle tok feil",
  escape: "Slapp unna",
  round: "Mellom runder",
  final: "Tapte finalen",
};
const tabs = {
  questions: "Spørsmål",
  categories: "Kategorier",
  tasks: "Praktiske oppgaver",
  rules: "Straffer",
  presets: "Spilloppsett",
  history: "Historikk",
  users: "Administratorer",
};
const blank = {
  questions: {
    type: "choice",
    text: "",
    answer: "",
    source: "",
    enabled: true,
    options: ["", ""],
    pack: "Gjengens favoritter",
    category: "Allmennkunnskap",
    difficulty: "Middels",
    seconds: 0,
    shuffle: true,
  },
  rules: { name: "", event: "wrong", text: "", display: "both", enabled: true },
  presets: {
    name: "",
    stages: [[], []],
    ruleIds: [],
    seconds: 15,
    count: 5,
    final: 5,
    social: false,
    explain: true,
    random: true,
    practical: true,
  },
};
function download(data) {
  const { questions, rules, presets } = data;
  const a = document.createElement("a");
  a.download = "gjengens-dummeste.json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ questions, rules, presets }, null, 2)]),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function Login({ session }) {
  async function login(e) {
    e.preventDefault();
    try {
      await api("login", Object.fromEntries(new FormData(e.target)));
      location.reload();
    } catch (err) {
      alert(err.message);
    }
  }
  return (
    <main className="narrow center">
      <img className="mascot" src="/brain.svg" />
      <form className="panel stack" onSubmit={login}>
        <h2>Admin</h2>
        {!session.configured && (
          <p>Sett ADMIN_PASSWORD på serveren for å aktivere administrasjon.</p>
        )}
        <input name="name" placeholder="Brukernavn" required />
        <input name="password" placeholder="Passord" type="password" required />
        <button>Logg inn</button>
        <a href="/">Til forsiden</a>
      </form>
    </main>
  );
}
const unique = (list, key) => [...new Set(list.map((x) => x[key]))].sort();
function Editor({ tab, data, initial, close, save }) {
  const [x, set] = useState(initial);
  const [preview, toggle] = useState(false);
  const patch = (changes) =>
    set((x) => ({
      ...x,
      ...changes,
      ...(changes.type === "hanoi"
        ? { ...hanoiDefaults, text: x.text || hanoiDefaults.text }
        : changes.type === "grid"
          ? {
              tiles: 5,
              preview: 5,
              seconds: 15,
              source: "original:grid",
              answer: "",
            }
          : changes.type && ["grid", "hanoi"].includes(x.type)
            ? { source: "" }
            : {}),
    }));
  const input = (key, title, type = "text", extra = {}) => (
    <label>
      {title}
      <input
        type={type}
        value={x[key] ?? ""}
        onChange={(e) =>
          patch({ [key]: type === "number" ? +e.target.value : e.target.value })
        }
        {...extra}
      />
    </label>
  );
  const select = (key, title, values) => (
    <label>
      {title}
      <select
        value={x[key] || ""}
        onChange={(e) => patch({ [key]: e.target.value })}
      >
        {Object.entries(values).map(([v, n]) => (
          <option key={v} value={v}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
  const flag = (key, title) => (
    <label>
      <input
        type="checkbox"
        checked={!!x[key]}
        onChange={() => patch({ [key]: !x[key] })}
      />{" "}
      {title}
    </label>
  );
  const choice = x.type === "choice";
  async function upload(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        patch({
          image: (await api("admin/image", { image: reader.result })).path,
        });
      } catch (err) {
        alert(err.message);
      }
    };
    reader.readAsDataURL(file);
  }
  return (
    <div className="overlay">
      <form
        className="panel editor stack"
        onSubmit={(e) => {
          e.preventDefault();
          save({
            ...x,
            ...(x.type === "order" ? { answer: x.options.join(" → ") } : {}),
          });
        }}
      >
        <div className="split">
          <h2>{tabs[tab]}</h2>
          <button className="plain" type="button" onClick={close}>
            <X />
          </button>
        </div>
        {tab === "questions" ? (
          <>
            {input("text", "Spørsmål", "text", { required: true })}
            <div className="grid">
              {select("type", "Type", types)}
              {select("difficulty", "Vanskelighetsgrad", {
                Lett: "Lett",
                Middels: "Middels",
                Vanskelig: "Vanskelig",
              })}
              <div>
                {input("category", "Kategori", "text", {
                  list: "category",
                  required: true,
                })}
                <datalist id="category">
                  {unique(data.questions, "category").map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </datalist>
              </div>
            </div>
            {x.type === "hanoi" ? (
              <>
                {input("disks", "Antall skiver", "number", {
                  min: 2,
                  max: 5,
                  required: true,
                })}
                {input(
                  "rankPoints",
                  "Poeng per plassering (1., 2., 3. …)",
                  "text",
                  { placeholder: "F.eks. 10, 7, 5" },
                )}
                <small>
                  Tomt felt gir ett poeng per aktiv spiller til førsteplass.
                  Videre går poengene ned med ett per plass, til minst ett.
                  Minste antall trekk:{" "}
                  {x.disks >= 2 && x.disks <= 5 ? 2 ** x.disks - 1 : "–"}.
                </small>
              </>
            ) : x.type === "grid" ? (
              <>
                {input("tiles", "Antall tilfeldige ruter", "number", {
                  min: 1,
                  max: 15,
                })}
                {input("preview", "Sekunder til å huske mønsteret", "number", {
                  min: 2,
                  max: 15,
                })}
                <small>
                  Kilde: Det originale mønsteret fra spillserveren lagres
                  automatisk.
                </small>
              </>
            ) : choice || x.type === "order" ? (
              <>
                <b>
                  {choice ? "Marker riktig svar" : "Skriv i riktig rekkefølge"}
                </b>
                {x.options.map((o, i) => (
                  <div className="row" key={i}>
                    {choice && (
                      <input
                        type="radio"
                        name="correct"
                        checked={!!o && o === x.answer}
                        onChange={() => patch({ answer: o })}
                      />
                    )}
                    <input
                      value={o}
                      required
                      placeholder={"Svar " + (i + 1)}
                      onChange={(e) =>
                        patch({
                          options: x.options.map((s, j) =>
                            i === j ? e.target.value : s,
                          ),
                          answer:
                            o && o === x.answer ? e.target.value : x.answer,
                        })
                      }
                    />
                    <button
                      className="plain"
                      type="button"
                      onClick={() =>
                        patch({ options: x.options.filter((_, j) => i !== j) })
                      }
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
                <button
                  className="secondary"
                  type="button"
                  onClick={() => patch({ options: [...x.options, ""] })}
                >
                  Legg til svar
                </button>
              </>
            ) : (
              input(
                "answer",
                x.type === "text"
                  ? "Svar (skill varianter med ;)"
                  : "Riktig svar",
                "text",
                { required: true },
              )
            )}
            {x.type === "number" &&
              input("tolerance", "Toleranse", "number", {
                min: 0,
                step: "any",
              })}
            {x.type !== "grid" &&
              input("source", "Kilde til svaret (obligatorisk)", "url", {
                required: true,
                placeholder: "https://…",
              })}
            {input("explanation", "Forklaring")}
            {input(
              "seconds",
              ["grid", "hanoi"].includes(x.type)
                ? "Sekunder til å løse oppgaven"
                : "Sekunder (0 = standard)",
              "number",
              {
                min: ["grid", "hanoi"].includes(x.type) ? 3 : 0,
                max: 300,
              },
            )}
            {select("rule", "Straff ved feil svar", {
              "": "Standard",
              ...Object.fromEntries(
                data.rules
                  .filter((r) => r.event === "wrong")
                  .map((r) => [r.id, r.name]),
              ),
            })}
            <label>
              Bilde
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={upload}
              />
            </label>
            {x.image && (
              <button type="button" onClick={() => patch({ image: "" })}>
                Fjern bilde
              </button>
            )}
            {choice && flag("shuffle", "Tilfeldig svarrekkefølge")}
            <button
              className="secondary"
              type="button"
              onClick={() => toggle(!preview)}
            >
              Forhåndsvisning
            </button>
            {preview && (
              <article className="panel stack center">
                <h2>{x.text}</h2>
                {x.type === "hanoi" && <Hanoi key={x.disks} disks={x.disks} />}
                {x.image && <img className="photo" src={x.image} />}
                {(choice || x.type === "order") &&
                  x.options.map((o, i) => <b key={i}>{o}</b>)}
                <p className="good">{x.answer}</p>
                {x.source}
              </article>
            )}
          </>
        ) : (
          <>
            {input("name", "Navn", "text", { required: true })}
            {tab === "rules" && (
              <>
                {select("event", "Hendelse", events)}
                {input("text", "Tekst", "text", { required: true })}
                <small>
                  {"{player} · {round} · {category} · {answer} · {winner}"}
                </small>
                {input("category", "Kun kategori (valgfritt)")}
                {input("round", "Kun runde (0 = alle)", "number", { min: 0 })}
                {select("display", "Vis på", {
                  tv: "TV",
                  phone: "Mobil",
                  both: "Begge",
                })}
                <p>{x.text.replaceAll("{player}", "Emil")}</p>
              </>
            )}
          </>
        )}
        {flag("enabled", "Aktiv")}
        <button>Lagre</button>
      </form>
    </div>
  );
}
export default function Admin({ session }) {
  const [data, set] = useState();
  const [tab, t] = useState(
    tabs[location.pathname.split("/")[2]]
      ? location.pathname.split("/")[2]
      : "questions",
  );
  const [edit, e] = useState();
  const [query, q] = useState("");
  const [filter, f] = useState("");
  const [selected, mark] = useState([]);
  const [error, msg] = useState("");
  useEffect(() => {
    if (session.admin)
      api("admin/content")
        .then(set)
        .catch((err) => msg(err.message));
  }, []);
  if (!session.admin) return <Login session={session} />;
  if (!data) return <p>{error || "Laster …"}</p>;
  async function store(changes) {
    try {
      const result = await api("admin/content", {
        ...data,
        ...changes,
        users: undefined,
        history: undefined,
      });
      set({ ...data, ...result });
      e(null);
      mark([]);
      msg("Lagret");
    } catch (err) {
      alert(err.message);
    }
  }
  async function user(body) {
    try {
      set({ ...data, users: await api("admin/users", body) });
    } catch (err) {
      alert(err.message);
    }
  }
  async function restore(ev) {
    try {
      const file = ev.target.files[0];
      if (!file) return;
      const raw = await file.text();
      if (file.name.endsWith(".csv")) {
        const result = await api("admin/import", { csv: raw });
        if (
          confirm(
            `Legge til ${result.questions.length} spørsmål? ${result.skipped} duplikater hoppes over.`,
          )
        )
          store({ questions: [...data.questions, ...result.questions] });
      } else if (confirm("Erstatt alt innhold med sikkerhetskopien?")) {
        const { questions, rules, presets } = JSON.parse(raw);
        store({ questions, rules, presets });
      }
    } catch (err) {
      alert(err.message);
    } finally {
      ev.target.value = "";
    }
  }
  const key = tab === "tasks" ? "questions" : tab;
  const list = data[key] || [];
  const items = catalog(data.questions);
  const EditForm = tab === "presets" ? GameBuilder : Editor;
  function rename(name) {
    const value = prompt("Nytt kategorinavn", name)?.trim();
    if (!value || value === name) return;
    const update = (x) => (x.category === name ? { ...x, category: value } : x);
    const slot = (s) => (s === "cat:" + name ? "cat:" + value : s);
    store({
      questions: data.questions.map(update),
      rules: data.rules.map(update),
      presets: data.presets.map((p) => ({
        ...p,
        categories: p.categories?.map((c) => (c === name ? value : c)),
        roundOrder: p.roundOrder?.map(slot),
        finalOrder: p.finalOrder?.map(slot),
        stages: p.stages?.map((row) =>
          row.map((b) => ({ ...b, slot: slot(b.slot) })),
        ),
      })),
    });
  }
  const visible = list.filter(
    (x) =>
      (key !== "questions" || isTask(x) === (tab === "tasks")) &&
      (!filter || x.category === filter) &&
      [x.name, x.text, x.answer, x.category]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <main className="wrap admin">
      <nav>
        <a href="/">
          <ArrowLeft /> Forside
        </a>
        <button
          className="plain"
          onClick={async () => {
            await api("logout", {});
            location.reload();
          }}
        >
          {session.admin}
          <LogOut />
        </button>
      </nav>
      <div className="split">
        <h2>Administrasjon</h2>
        <small>{error}</small>
      </div>
      <div className="tabs">
        {Object.entries(tabs).map(([k, label]) => (
          <button
            key={k}
            className={tab === k ? "" : "secondary"}
            onClick={() => {
              t(k);
              q("");
              f("");
              msg("");
              mark([]);
              history.replaceState(null, "", "/admin/" + k);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <section className="panel stack">
        {tab === "history" ? (
          <>
            <h3>Siste spill</h3>
            {!list.length && "Ingen avsluttede spill."}
            {list.map((x) => (
              <div className="split" key={x.id}>
                <span>
                  {new Date(x.time).toLocaleDateString("nb")} · {x.players}{" "}
                  spillere
                </span>
                <b>{x.loser}</b>
              </div>
            ))}
          </>
        ) : tab === "users" ? (
          <>
            <form
              className="stack"
              onSubmit={(ev) => {
                ev.preventDefault();
                user(Object.fromEntries(new FormData(ev.target)));
                ev.target.reset();
              }}
            >
              <input name="name" placeholder="Brukernavn" required />
              <input
                name="password"
                type="password"
                placeholder="Nytt passord · minst 10 tegn"
                required
                minLength={10}
              />
              <button>Opprett / oppdater administrator</button>
            </form>
            {list.map((name) => (
              <div className="split" key={name}>
                {name}
                {session.admin !== name && (
                  <button
                    className="plain"
                    onClick={() =>
                      confirm(`Slette ${name}?`) && user({ name, remove: true })
                    }
                  >
                    <Trash2 />
                  </button>
                )}
              </div>
            ))}
          </>
        ) : tab === "categories" ? (
          <>
            <p>
              Velg en kategori for å åpne spørsmålene. Lag en ny kategori ved å
              skrive inn navnet når du oppretter et spørsmål.
            </p>
            {unique(
              data.questions.filter((x) => !isTask(x)),
              "category",
            ).map((name) => (
              <div key={name} className="player">
                <button
                  className="plain"
                  onClick={() => {
                    t("questions");
                    f(name);
                    history.replaceState(null, "", "/admin/questions");
                  }}
                >
                  {name} ·{" "}
                  {
                    data.questions.filter(
                      (x) => !isTask(x) && x.category === name,
                    ).length
                  }
                </button>
                <button
                  className="plain"
                  title="Endre kategorinavn"
                  onClick={() => rename(name)}
                >
                  <Pencil />
                </button>
              </div>
            ))}
          </>
        ) : (
          <>
            <div className="split">
              <h3>
                {tabs[tab]} · {visible.length}
              </h3>
              <button
                onClick={() =>
                  e({
                    ...blank[key],
                    id: contentId(),
                    ...(filter ? { category: filter } : {}),
                    ...(tab === "tasks"
                      ? { ...hanoiDefaults, category: "Praktisk oppgave" }
                      : {}),
                  })
                }
              >
                <Plus /> {tab === "presets" ? "Opprett spilloppsett" : "Ny"}
              </button>
            </div>
            <div className="row">
              <Search />
              <input
                placeholder="Søk …"
                value={query}
                onChange={(ev) => q(ev.target.value)}
              />
            </div>
            {tab === "questions" && (
              <>
                <select value={filter} onChange={(ev) => f(ev.target.value)}>
                  <option value="">Alle kategorier</option>
                  {unique(
                    list.filter((x) => !isTask(x)),
                    "category",
                  ).map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                <details>
                  <summary>Importer / eksporter</summary>
                  <div className="stack">
                    <a href="/api/admin/csv" download="sporsmal.csv">
                      Last ned CSV / mal
                    </a>
                    <button
                      className="secondary"
                      onClick={() => download(data)}
                    >
                      Eksporter innhold (JSON)
                    </button>
                    <label>
                      Importer CSV eller gjenopprett JSON
                      <input
                        type="file"
                        accept=".csv,.json"
                        onChange={restore}
                      />
                    </label>
                  </div>
                </details>
                {selected.length > 0 && (
                  <div className="row">
                    {[true, false].map((enabled) => (
                      <button
                        key={String(enabled)}
                        onClick={() =>
                          store({
                            questions: list.map((x) =>
                              selected.includes(x.id) ? { ...x, enabled } : x,
                            ),
                          })
                        }
                      >
                        {enabled ? "Aktiver" : "Deaktiver"} ({selected.length})
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
            {visible.map((x) => (
              <div className="item" key={x.id}>
                {tab === "questions" && (
                  <input
                    type="checkbox"
                    checked={selected.includes(x.id)}
                    onChange={(ev) =>
                      mark(
                        ev.target.checked
                          ? [...selected, x.id]
                          : selected.filter((id) => id !== x.id),
                      )
                    }
                  />
                )}
                <div>
                  <b>
                    {x.enabled === false ? "[Av] " : ""}
                    {x.name || x.text}
                  </b>
                  <small>
                    {x.category}{" "}
                    {x.answer ||
                      x.text ||
                      `${(x.stages?.length ?? 2) - 1} ${x.stages?.length > 2 ? "runder" : "runde"} + finale · ca. ${estimate(items, x, 6)?.minutes ?? "–"} min med 6 spillere`}
                  </small>
                </div>
                <button title="Rediger" className="plain" onClick={() => e(x)}>
                  <Pencil />
                </button>
                <button
                  title="Dupliser"
                  className="plain"
                  onClick={() =>
                    e({
                      ...x,
                      id: contentId(),
                      ...(tab === "presets"
                        ? { name: x.name + " (kopi)" }
                        : {}),
                    })
                  }
                >
                  <Copy />
                </button>
                <button
                  title="Slett"
                  className="plain"
                  onClick={() =>
                    confirm("Slette?") &&
                    store({ [key]: list.filter((y) => y !== x) })
                  }
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </>
        )}
      </section>
      {edit && (
        <EditForm
          tab={key}
          events={events}
          data={data}
          initial={edit}
          close={() => e(null)}
          save={(x) =>
            store({
              [key]: list.some((y) => y.id === x.id)
                ? list.map((y) => (y.id === x.id ? x : y))
                : [x, ...list],
            })
          }
        />
      )}
    </main>
  );
}
