import Fastify from "fastify";
import serve from "@fastify/static";
import { Server } from "socket.io";
import { DatabaseSync } from "node:sqlite";
import {
  randomUUID,
  randomInt,
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import QRCode from "qrcode";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { seed, hanoiQuestion, upgradeChoices, maxMission } from "./seed.js";
import { catalog, schedule, stageError, isTask } from "./setup.js";
import {
  check,
  ValidationError,
  validate,
  validateSetup,
  shuffle,
  answered,
  playing,
  start,
  next,
  reveal,
  submit,
  undoReveal,
  ask,
  confirmTask,
  share,
  sharingView,
  chooseFinal,
  advanceTimedPhase,
  canRepeat,
  screenPrompts,
  confirmMission,
  personalMissions,
  waitingForMissions,
  overrideMissions,
  beginQuestion,
  hideGrid,
} from "./game.js";

const dir = resolve(process.env.DATA_DIR || "data");
mkdirSync(dir + "/images", { recursive: true });
const db = new DatabaseSync(dir + "/game.db");
db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS store(key TEXT PRIMARY KEY, value TEXT);
 CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, time INTEGER, code TEXT, loser TEXT, players INTEGER);`);
const save = (key, value) =>
  db
    .prepare("INSERT OR REPLACE INTO store VALUES (?,?)")
    .run(key, JSON.stringify(value));
const load = (key) =>
  JSON.parse(
    db.prepare("SELECT value FROM store WHERE key=?").get(key)?.value || "null",
  );
let content = load("content") || { ...seed(), version: 1 };
if (!load("migration:maxMission")) {
  const mission = maxMission();
  if (!content.rules.some((r) => r.text === mission.text)) {
    content.rules.push(mission);
    content.version++;
    save("content", content);
  }
  save("migration:maxMission", true);
}
if (!load("migration:hanoi")) {
  if (!content.questions.some((q) => q.type === "hanoi")) {
    content.questions.push(hanoiQuestion());
    content.version++;
    save("content", content);
  }
  save("migration:hanoi", true);
}
function upgradeRules(rules) {
  for (const rule of rules || []) {
    if (rule.event === "escape" && rule.name === "Frikjent")
      rule.name = "Rundevinner";
    if (
      rule.text === "{player}: Ta en liten slurk eller stå over." ||
      rule.text ===
        "{player}: Ta en slurk av valgfri drikke eller fortell en vits."
    )
      rule.text = "{player}: Ta en slurk!";
    if (rule.text === "Ingen traff! Fellesskål med valgfri drikke.")
      rule.text = "Ingen traff! Alle tar en slurk!";
  }
}
upgradeRules(content.rules);
if (content.questions.map(upgradeChoices).some(Boolean)) content.version++;
save("content", content);
let admins = load("admins") || {};
function account(name, password) {
  check(
    typeof name === "string" &&
      name !== "__proto__" &&
      /^[\w.-]{1,40}$/.test(name) &&
      typeof password === "string" &&
      password.length >= 10,
    "Bruk et kort brukernavn og minst 10 tegn i passordet.",
  );
  const salt = randomUUID();
  admins[name] = { salt, hash: scryptSync(password, salt, 64).toString("hex") };
  save("admins", admins);
}
if (!Object.keys(admins).length && process.env.ADMIN_PASSWORD)
  account(process.env.ADMIN_USERNAME || "admin", process.env.ADMIN_PASSWORD);
if (!Object.keys(admins).length)
  console.warn("Admin disabled. Set ADMIN_PASSWORD (10+ characters).");
const app = Fastify({ bodyLimit: 8 * 1024 * 1024 });
const origin = process.env.PUBLIC_URL
  ? new URL(process.env.PUBLIC_URL).origin
  : null;
const secure = origin?.startsWith("https:");
const policy = [
  "default-src 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  `connect-src 'self'${origin ? " " + origin.replace(/^http/, "ws") : ""}`,
].join("; ");
const publicError = (err) =>
  err instanceof ValidationError
    ? err.message
    : "Kunne ikke fullføre forespørselen.";
const cookie = (req, name) =>
  req.headers.cookie
    ?.split("; ")
    .find((x) => x.startsWith(name + "="))
    ?.split("=")[1];
const secret = () => randomBytes(32).toString("hex");
const hash = (s) => createHash("sha256").update(s).digest("hex");
const device = (req) => {
  const id = cookie(req, "device");
  return /^[a-f0-9]{64}$/.test(id) ? hash(id) : null;
};
const setCookie = (reply, name, value, age) =>
  reply.header(
    "Set-Cookie",
    `${name}=${value}; Path=/; HttpOnly; SameSite=${name === "admin" ? "Strict" : "Lax"}; Max-Age=${age}${secure ? "; Secure" : ""}`,
  );
const sessions = new Map(),
  attempts = new Map();
const admin = (req) => {
  const session = sessions.get(cookie(req, "admin"));
  return session?.until > Date.now() &&
    admins[session.name]?.hash === session.hash
    ? session.name
    : null;
};
const sameOrigin = (req) =>
  req.headers.origin === (origin || `http://${req.headers.host}`);
app.addHook("onRequest", async (req, reply) => {
  reply
    .header("Content-Security-Policy", policy)
    .header("Referrer-Policy", "no-referrer")
    .header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    .header("X-Content-Type-Options", "nosniff")
    .header("X-Frame-Options", "DENY");
  if (secure) reply.header("Strict-Transport-Security", "max-age=31536000");
  if (req.url.startsWith("/api/")) reply.header("Cache-Control", "no-store");
  if (req.method === "POST" && !sameOrigin(req))
    return reply.code(403).send({ error: "Sjekk PUBLIC_URL." });
  if (req.routeOptions.url?.startsWith("/api/admin/") && !admin(req))
    return reply.code(401).send({ error: "Logg inn på nytt." });
});
app.setErrorHandler((err, req, reply) =>
  reply
    .code(err.statusCode || (err instanceof ValidationError ? 400 : 500))
    .send({ error: publicError(err) }),
);
await app.register(serve, { root: resolve("dist") });
await app.register(serve, {
  root: dir + "/images",
  prefix: "/images/",
  decorateReply: false,
});
app.setNotFoundHandler((req, res) =>
  req.method === "GET" && req.headers.accept?.includes("text/html")
    ? res.sendFile("index.html")
    : res.code(404).send(),
);
app.get("/health", async () => ({ ok: true }));
app.get("/api/session", async (req, res) => {
  if (!device(req)) setCookie(res, "device", secret(), 2592000);
  return {
    admin: admin(req),
    url: origin,
    configured: !!Object.keys(admins).length,
  };
});
app.post("/api/login", { bodyLimit: 16384 }, async (req, res) => {
  const { name, password } = req.body ?? {};
  check(
    typeof name === "string" && typeof password === "string",
    "Feil brukernavn eller passord.",
  );
  const key = device(req);
  const global = (attempts.get("all") || []).filter(
    (t) => t > Date.now() - 60000,
  );
  check(global.length < 50, "Vent et minutt.");
  attempts.set("all", [...global, Date.now()]);
  const recent = (attempts.get(key) || []).filter(
    (t) => t > Date.now() - 60000,
  );
  check(key && recent.length < 6, "Vent et minutt.");
  attempts.set(key, [...recent, Date.now()]);
  const entry = Object.hasOwn(admins, name) && admins[name];
  check(
    entry &&
      timingSafeEqual(
        scryptSync(password, entry.salt, 64),
        Buffer.from(entry.hash, "hex"),
      ),
    "Feil brukernavn eller passord.",
  );
  const token = secret();
  sessions.delete(cookie(req, "admin"));
  sessions.set(token, { name, hash: entry.hash, until: Date.now() + 43200000 });
  setCookie(res, "admin", token, 43200);
  return { name };
});
app.post("/api/logout", async (req, res) => {
  sessions.delete(cookie(req, "admin"));
  setCookie(res, "admin", "", 0);
  return { ok: true };
});
app.get("/api/admin/content", async () => ({
  ...content,
  users: Object.keys(admins),
  history: db.prepare("SELECT * FROM history ORDER BY id DESC LIMIT 200").all(),
}));
app.post("/api/admin/users", async (req) => {
  const { name, password, remove } = req.body;
  check(typeof name === "string", "Ugyldig brukernavn.");
  if (remove) {
    check(name !== admin(req));
    delete admins[name];
    save("admins", admins);
  } else account(name, password);
  for (const [token, session] of sessions)
    if (session.name === name) sessions.delete(token);
  return Object.keys(admins);
});
app.post("/api/admin/content", async (req) => {
  const { questions, rules, presets, version } = req.body;
  check(
    version === content.version,
    "En annen administrator har lagret. Last siden på nytt.",
  );
  for (const list of [questions, rules, presets])
    check(
      Array.isArray(list) &&
        list.every((item) => typeof item.id === "string" && item.id) &&
        new Set(list.map((item) => item.id)).size === list.length,
    );
  questions.forEach((q) => {
    upgradeChoices(q);
    validate(q);
  });
  presets.forEach(validateSetup);
  const items = catalog(questions);
  for (const preset of presets) {
    if (!preset.stages) continue;
    const error = stageError(preset.stages, schedule(items, preset).choices);
    check(!error, `${preset.name}: ${error}`);
  }
  check(
    presets.length && presets.every((p) => p.name),
    "Behold minst ett spilloppsett.",
  );
  check(
    rules.every((r) => r.name && r.text && r.event),
    "Fyll ut navn og tekst.",
  );
  const updated = { questions, rules, presets, version: version + 1 };
  save("content", updated);
  content = updated;
  return updated;
});
app.post("/api/admin/image", async (req) => {
  check(typeof req.body?.image === "string", "Velg en bildefil.");
  const [, ext, data] =
    req.body.image.match(/^data:image\/(jpeg|png|webp);base64,([\w+/=]+)$/) ||
    [];
  check(data, "Bruk PNG, JPEG eller WebP.");
  const bytes = Buffer.from(data, "base64");
  const signature = {
    png: "89504e470d0a1a0a",
    jpeg: "ffd8ff",
    webp: "52494646",
  }[ext];
  check(
    bytes.subarray(0, signature.length / 2).toString("hex") === signature &&
      (ext !== "webp" || bytes.subarray(8, 12).toString("hex") === "57454250"),
    "Bildeinnholdet passer ikke med filtypen.",
  );
  const path = `/images/${randomUUID()}.${ext}`;
  writeFileSync(dir + path, bytes, { flag: "wx" });
  return { path };
});
const columns = [
  "text",
  "type",
  "answer",
  "source",
  "options",
  "category",
  "pack",
  "seconds",
  "preview",
  "tiles",
  "disks",
  "rankPoints",
  "explanation",
  "difficulty",
  "tolerance",
  "rule",
  "image",
  "enabled",
  "shuffle",
];
app.get("/api/admin/csv", async (req, res) =>
  res.type("text/csv").send(
    stringify(
      content.questions.map((q) => ({
        ...q,
        options: JSON.stringify(q.options),
        enabled: String(q.enabled),
        shuffle: String(q.shuffle),
      })),
      { columns, header: true, bom: true, escape_formulas: true },
    ),
  ),
);
app.post("/api/admin/import", async (req) => {
  const seen = new Set(
    content.questions.map((q) => q.text.trim().toLowerCase()),
  );
  let skipped = 0;
  const questions = parse(req.body.csv, {
    columns: true,
    bom: true,
    skip_empty_lines: true,
  })
    .map((row, i) => {
      try {
        const q = {
          ...row,
          id: randomUUID(),
          options: JSON.parse(row.options || "[]"),
          seconds: +row.seconds || 0,
          preview: +row.preview || 0,
          tolerance: +row.tolerance || 0,
          enabled: row.enabled !== "false",
          shuffle: row.shuffle !== "false",
        };
        q.tiles = +row.tiles || 0;
        q.disks = +row.disks || 0;
        upgradeChoices(q);
        validate(q);
        const key = q.text.trim().toLowerCase();
        if (seen.has(key)) {
          skipped++;
          return null;
        }
        seen.add(key);
        return q;
      } catch (e) {
        throw new ValidationError(
          `Rad ${i + 2}: ${e instanceof ValidationError ? e.message : "Ugyldig format."}`,
        );
      }
    })
    .filter(Boolean);
  return { questions, skipped };
});
app.get("/api/options", async () => ({
  version: content.version,
  presets: content.presets,
  items: catalog(content.questions),
}));
app.get("/api/qr/:code", async (req, res) => {
  check(/^\d{4}$/.test(req.params.code));
  return res
    .type("image/png")
    .send(
      await QRCode.toBuffer(
        `${origin || "http://" + req.headers.host}/join/${req.params.code}`,
        { width: 400, margin: 2 },
      ),
    );
});

const rooms = new Map();
const io = new Server(app.server, {
  allowRequest: (req, cb) =>
    cb(null, !!device(req) && (!req.headers.origin || sameOrigin(req))),
  maxHttpBufferSize: 32000,
});
const player = (g, key) => g.players.find((p) => p.key === key);
const online = (g, p) =>
  [...io.sockets.sockets.values()].some(
    (s) => s.data.code === g.code && s.data.key === p.key,
  );
const stats = (g, hidden) =>
  g.players.map((p) => ({
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    score: hidden ? undefined : p.score,
    total: hidden ? undefined : p.total,
    roundScore: g.phase === "round" ? p.score - p.beforeRound : undefined,
    bonus: g.phase === "done" ? p.bonus : undefined,
    qualifying: g.phase === "done" ? p.qualifying : undefined,
    online: online(g, p),
    answered: answered(g, p),
    ready: g.phase === "instructions" ? g.ready.includes(p.id) : undefined,
  }));
function view(g, key) {
  const me = player(g, key);
  const host = g.host === key || g.tv === key;
  const q = g.q;
  const hidden = g.final && !g.solo && g.phase !== "done";
  const choosing = g.phase === "prepare" && me?.id === g.leader;
  const show = ["reveal", "round", "done"].includes(g.phase);
  return {
    code: g.code,
    rev: g.rev,
    phase: g.phase,
    me: me?.id,
    host,
    tv: g.tv === key,
    requests: host ? g.requests.map(({ id, name }) => ({ id, name })) : [],
    players: stats(g, hidden),
    config: g.config,
    setup: g.phase === "lobby" ? g.setup : undefined,
    round: g.round,
    number: g.number,
    tie: g.tie,
    turn: g.turn,
    deadline: g.phase === "prepare" && !choosing ? undefined : g.deadline,
    paused: g.paused,
    duration: g.duration,
    final: g.final,
    loser: g.loser,
    solo: g.solo,
    winners: hidden ? undefined : g.winners,
    decision: choosing && !g.sharing ? true : undefined,
    choice:
      g.phase === "done" && g.leader
        ? { player: g.leader, chaos: !!g.chaos }
        : undefined,
    place: g.phase === "podium" ? g.place : undefined,
    podium: g.phase === "podium" ? g.podium[g.place] : undefined,
    double: g.double,
    canRepeat: q && canRepeat(g),
    waiting: host && waitingForMissions(g),
    missions: personalMissions(g, me),
    correct: show ? g.correct : [],
    finishes:
      q?.type === "hanoi" || (q?.type === "grid" && show)
        ? g.finishes
        : undefined,
    prompts:
      g.tv === key
        ? screenPrompts(g)
        : g.prompts?.filter(
            (r) => r.display !== "tv" && (!r.id || r.id === me?.id),
          ),
    sharing: sharingView(g, me),
    mine: g.answers[me?.id],
    q: q && {
      text: q.text,
      type: q.type,
      tiles: q.tiles,
      disks: q.disks,
      options: isTask(q) ? [] : q.options,
      pattern: me && g.phase === "preview" ? q.answer : null,
      image: q.image,
      category: q.category,
      answer: show ? q.answer : null,
      source: show && !isTask(q) ? q.source : null,
      explanation: show && g.config.explain ? q.explanation : null,
    },
  };
}
function broadcast(g) {
  for (const s of io.sockets.sockets.values())
    if (s.data.code === g.code) s.emit("state", view(g, s.data.key));
}
function commit(g) {
  g.rev++;
  g.updated = Date.now();
  const done = g.phase === "done" && rooms.get(g.code)?.phase !== "done";
  if (done && rooms.has(g.code) && g.drawCounts) {
    g.lastGame = { time: g.updated, ids: g.drawCounts.map(([id]) => id) };
  }
  db.exec("BEGIN");
  try {
    save("room:" + g.code, g);
    if (done && !g.solo)
      db.prepare(
        "INSERT INTO history(time,code,loser,players) VALUES(?,?,?,?)",
      ).run(Date.now(), g.code, g.loser, g.players.length);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  rooms.set(g.code, g);
  broadcast(g);
}
for (const { value } of db
  .prepare("SELECT value FROM store WHERE key LIKE 'room:%'")
  .all()) {
  const g = JSON.parse(value);
  // Existing rooms used elimination and did not track a round baseline.
  if (g.q && g.players.some((p) => p.beforeRound == null)) {
    for (const p of g.players) {
      p.beforeRound = 0;
      delete p.safe;
    }
    if (!g.final) g.tie = null;
  }
  upgradeRules(g.rules);
  g.deck?.forEach(upgradeChoices);
  // Keep the saved TV order, including in rooms with legacy per-player orders.
  delete g.optionOrders;
  if (
    ["text", "number", "order"].includes(g.q?.type) ||
    (g.q?.type === "closest" && !(g.q.options?.length >= 2))
  ) {
    const oldType = g.q.type;
    upgradeChoices(g.q);
    if (oldType === "order") {
      for (const [id, value] of Object.entries(g.answers))
        g.answers[id] = JSON.parse(value).join(" → ");
    }
    g.q.options = shuffle(g.q.options);
  }
  if (Date.now() - g.updated > 86400000) {
    db.prepare("DELETE FROM store WHERE key=?").run("room:" + g.code);
    continue;
  }
  if (
    ["countdown", "question", "preview"].includes(g.phase) &&
    g.paused == null
  )
    g.paused = Math.max(3000, g.deadline - (g.savedAt || g.updated));
  commit({ ...g, savedAt: null });
}
function roomSetup(input) {
  const preset = content.presets.find((x) => x.id === input?.id);
  check(preset, "Oppdater siden og velg spilloppsett på nytt.");
  return preset;
}
function action(s, a) {
  const receivedAt = Date.now();
  const key = s.data.key;
  if (a.type === "create") {
    check(rooms.size < 500, "For mange aktive rom.");
    let code;
    do {
      code = String(randomInt(1000, 10000));
    } while (rooms.has(code));
    const g = {
      code,
      rev: 0,
      tv: key,
      host: key,
      players: [],
      requests: [],
      answers: {},
      phase: "lobby",
      setup: a.config ? roomSetup(a.config) : content.presets[0],
    };
    commit(g);
    return { code };
  }
  const current = rooms.get(a.code);
  check(current, "Finner ikke spillet.");
  if (a.type === "watch") {
    if (s.data.code !== a.code) {
      const old = rooms.get(s.data.code);
      s.data.code = a.code;
      if (old) broadcast(old);
      if (player(current, key)) broadcast(current);
    }
    return { state: view(current, key) };
  }
  check(a.code === s.data.code);
  const g = structuredClone(current);
  const p = player(g, key);
  const host = g.host === key || g.tv === key;
  if (a.type === "join") {
    if (p) return {};
    check(
      g.phase === "lobby" && g.players.length < 20,
      "Spillet er fullt eller i gang.",
    );
    const name = a.name.trim().slice(0, 20);
    check(
      name &&
        !g.players.some((x) => x.name.toLowerCase() === name.toLowerCase()),
      "Velg et annet navn.",
    );
    check(typeof a.avatar === "string");
    g.players.push({
      key,
      id: randomUUID(),
      name,
      avatar: a.avatar.slice(0, 6),
    });
  } else if (a.type === "request") {
    check(g.requests.length < 25 && (p || typeof a.name === "string"));
    g.requests = g.requests.filter((x) => x.key !== key);
    g.requests.push({
      id: randomUUID(),
      key,
      name: (p?.name || a.name).slice(0, 20),
    });
  } else if (["receiveMission", "completeMission"].includes(a.type)) {
    check(p);
    confirmMission(g, p, a.id, a.type);
  } else if (a.type === "chooseFinal") {
    check(p);
    chooseFinal(g, p, a.turn, a.choice, receivedAt);
  } else if (a.type === "share") {
    check(p);
    share(g, p, a.turn, a.recipients, receivedAt);
  } else if (a.type === "ready") {
    check(p);
    confirmTask(g, p, a.turn);
  } else if (a.type === "answer") {
    check(p);
    if (a.turn === g.turn && answered(g, p)) return { answer: g.answers[p.id] };
    submit(g, p, a.turn, a.value, receivedAt);
    if (playing(g).every((x) => answered(g, x))) reveal(g, (x) => online(g, x));
  } else {
    check(host, "Bare verten kan gjøre dette.");
    // Joining players also increment rev. Choosing a preset only needs its ID.
    check(
      a.type === "setup" || a.rev === g.rev,
      "Spillet er oppdatert. Prøv igjen.",
    );
    const target = g.players.find((x) => x.id === a.id);
    switch (a.type) {
      case "approve": {
        const request = g.requests.find((x) => x.id === a.request);
        check(request);
        if (a.id === "host") g.host = request.key;
        else if (a.id !== "deny") {
          check(target && !player(g, request.key));
          if (target.key === g.host) g.host = request.key;
          target.key = request.key;
        }
        g.requests = g.requests.filter((x) => x !== request);
        break;
      }
      case "host":
        check(target);
        g.host = target.key;
        break;
      case "remove":
        check(target && g.phase === "lobby");
        g.players = g.players.filter((x) => x !== target);
        if (g.host === target.key) g.host = g.tv;
        break;
      case "setup":
      case "start": {
        check(g.phase === "lobby");
        g.setup = roomSetup(a.config ?? g.setup);
        if (a.type === "start") {
          // Only share completed games within this TV's retained rooms.
          for (const room of rooms.values()) {
            if (
              room.tv === g.tv &&
              room.lastGame?.time > (g.lastGame?.time ?? 0)
            )
              g.lastGame = room.lastGame;
          }
          start(g, content, g.setup);
        }
        break;
      }
      case "pause":
        check(["countdown", "question", "preview"].includes(g.phase));
        if (g.paused == null) g.paused = Math.max(0, g.deadline - Date.now());
        else {
          g.deadline = Date.now() + g.paused;
          g.paused = null;
        }
        break;
      case "reveal":
        check(g.phase === "question");
        reveal(g, (x) => online(g, x));
        break;
      case "finishSharing":
        check(
          ["reveal", "round", "done"].includes(g.phase) && g.sharing?.deadline,
        );
        g.sharing.deadline = null;
        break;
      case "next":
        check(!g.sharing?.deadline, "Avslutt utdelingen først.");
        next(g);
        break;
      case "overrideMissions":
        overrideMissions(g);
        break;
      case "skipQuestion":
      case "repeat": {
        check(["question", "reveal"].includes(g.phase));
        if (g.phase === "reveal") undoReveal(g);
        if (a.type === "skipQuestion") g.number--;
        ask(g, a.type === "repeat", a.type === "skipQuestion");
        break;
      }
      case "reset":
        if (g.phase === "done")
          check(!waitingForMissions(g), "Venter på at alle er klare.");
        return commit({
          setup: g.setup,
          lastGame: g.lastGame,
          code: g.code,
          rev: g.rev,
          host: g.host,
          tv: g.tv,
          phase: "lobby",
          requests: [],
          answers: {},
          players: g.players.map(({ id, name, key, avatar }) => ({
            id,
            name,
            key,
            avatar,
          })),
        });
      default:
        check(false);
    }
  }
  commit(g);
  return {};
}
io.on("connection", (s) => {
  s.data.key = device(s.request);
  s.on("clock", (cb) => {
    if (typeof cb === "function") cb(Date.now());
  });
  s.on("action", (a, cb) => {
    if (typeof cb !== "function") return;
    try {
      cb(action(s, a) || {});
    } catch (e) {
      cb({ error: publicError(e) });
    }
  });
  s.on("disconnect", () => {
    const room = rooms.get(s.data.code);
    if (!room) return;
    const p = player(room, s.data.key);
    if (
      p &&
      ["countdown", "question", "preview"].includes(room.phase) &&
      !online(room, p) &&
      !room.absent.includes(p.id)
    )
      room.absent.push(p.id);
    broadcast(room);
  });
});
setInterval(() => {
  for (const room of rooms.values()) {
    if (
      ["prepare", "podium"].includes(room.phase) &&
      room.deadline <= Date.now()
    ) {
      const g = structuredClone(room);
      advanceTimedPhase(g);
      commit(g);
      continue;
    }
    if (room.sharing?.deadline && room.sharing.deadline <= Date.now()) {
      const g = structuredClone(room);
      g.sharing.deadline = null;
      commit(g);
      continue;
    }
    if (
      ["countdown", "question", "preview"].includes(room.phase) &&
      room.paused == null &&
      room.deadline <= Date.now()
    ) {
      const g = structuredClone(room);
      if (g.phase === "countdown") beginQuestion(g);
      else if (g.phase === "preview") hideGrid(g);
      else reveal(g, (p) => online(g, p));
      commit(g);
    }
  }
}, 150);
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of sessions) if (v.until < now) sessions.delete(k);
  for (const [k, v] of attempts) if (v.at(-1) < now - 60000) attempts.delete(k);
  for (const g of rooms.values())
    if (
      now - g.updated > 86400000 &&
      !io.sockets.adapter.rooms.has(g.code) &&
      ![...io.sockets.sockets.values()].some((s) => s.data.code === g.code)
    ) {
      rooms.delete(g.code);
      db.prepare("DELETE FROM store WHERE key=?").run("room:" + g.code);
    }
}, 60000);
for (const event of ["SIGINT", "SIGTERM"])
  process.on(event, () => {
    for (const g of rooms.values())
      save("room:" + g.code, { ...g, savedAt: Date.now() });
    db.close();
    process.exit();
  });
console.log(
  await app.listen({ port: Number(process.env.PORT || 3000), host: "0.0.0.0" }),
);
