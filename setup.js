// Shared by the browser and the server. No answers are needed to plan a game.
export const isTask = (q) => q.type === "hanoi" || q.type === "grid";
export const roundCount = (config) => (config.stages?.length ?? 2) - 1;
export const selected = (ids, id) => !ids?.length || ids.includes(id);
export const taskName = (q) =>
  q.type === "grid"
    ? `Mønster · ${q.tiles} ruter`
    : `Hanois tårn · ${q.disks} skiver`;

export function catalog(questions) {
  return questions
    .filter((q) => q.enabled)
    .map(({ id, category, pack, type, seconds, preview, disks, tiles }) => ({
      id,
      category,
      pack,
      type,
      seconds,
      preview,
      disks,
      tiles,
    }));
}

export function schedule(items, config) {
  const pool = config.stages
    ? items
    : items.filter((q) => selected(config.packs, q.pack));
  const quiz = pool.filter(
    (q) =>
      !isTask(q) && (config.stages || selected(config.categories, q.category)),
  );
  const tasks = pool.filter(
    (q) =>
      isTask(q) &&
      (config.stages || (config.practical && selected(config.taskIds, q.id))),
  );
  const choices = new Map();
  if (quiz.length)
    choices.set("quiz", { name: "Valgfri kategori", items: quiz });
  for (const category of new Set(quiz.map((q) => q.category))) {
    choices.set("cat:" + category, {
      name: category,
      items: quiz.filter((q) => q.category === category),
    });
  }
  if (tasks.length)
    choices.set("task", { name: "Valgfri praktisk oppgave", items: tasks });
  for (const task of tasks)
    choices.set("id:" + task.id, { name: taskName(task), items: [task] });
  if (config.stages)
    for (const q of quiz)
      choices.set("q:" + q.id, {
        name: q.text || "Valgt spørsmål",
        items: [q],
      });
  function slots(count, custom) {
    return Array.from({ length: Math.min(count, 20) }, (_, i) => {
      if (choices.has(custom?.[i])) return custom[i];
      return tasks.length && (!quiz.length || i === count - 1)
        ? "task"
        : "quiz";
    });
  }
  return {
    pool,
    quiz,
    tasks,
    choices,
    round: slots(config.count, config.roundOrder),
    final: slots(config.final, config.finalOrder),
  };
}

export function questionUsage(config, choices) {
  const usage = new Map();
  function add(slot, count) {
    const choice = choices.get(slot);
    if (!choice) return;
    if (!usage.has(slot))
      usage.set(slot, {
        name: choice.name,
        available: choice.items.length,
        count: 0,
      });
    usage.get(slot).count += count;
  }
  let total = 0;
  for (const block of config.stages.flat()) {
    if (block.slot === "task" || block.slot.startsWith("id:")) continue;
    total += block.count;
    if (block.slot.startsWith("cat:")) add(block.slot, block.count);
    if (block.slot.startsWith("q:")) {
      const q = choices.get(block.slot)?.items[0];
      if (q) add("cat:" + q.category, block.count);
      add(block.slot, block.count);
    }
  }
  add("quiz", total);
  return usage;
}

export function stageError(stages, choices) {
  if (!Array.isArray(stages) || stages.length < 2 || stages.length > 19)
    return "Velg 1–18 runder og en finale.";
  for (const [i, blocks] of stages.entries()) {
    const label = i === stages.length - 1 ? "Finalen" : `Runde ${i + 1}`;
    if (!Array.isArray(blocks) || !blocks.length)
      return `${label} mangler innhold.`;
    let total = 0;
    for (const b of blocks) {
      if (typeof b?.slot !== "string" || (choices && !choices.has(b.slot)))
        return `${label} inneholder en oppgave eller kategori som mangler eller er deaktivert.`;
      if (!Number.isInteger(b.count) || b.count < 1 || (total += b.count) > 20)
        return `${label} må ha 1–20 oppgaver.`;
      if (b.random !== undefined && typeof b.random !== "boolean")
        return "Ugyldig valg for tilfeldig trekking.";
      if (
        b.seconds != null &&
        (!Number.isInteger(b.seconds) || b.seconds < 3 || b.seconds > 300)
      )
        return "Velg 3–300 sekunder per oppgave.";
    }
  }
}

export function estimate(items, config, players) {
  const plan = schedule(items, config);
  if (!plan.choices.size) return null;
  const seconds = (slot, override) => {
    const list = plan.choices.get(slot).items;
    const mean =
      list.reduce(
        (sum, q) =>
          sum +
          (override ?? (q.seconds || config.seconds)) +
          (q.type === "grid" ? q.preview : 0),
        0,
      ) / list.length;
    return mean + 15; // reading the answer, challenges and host controls
  };
  const duration = (slots) =>
    slots.reduce((total, s) => total + seconds(s), 20);
  const rounds = roundCount(config);
  const breaks = players > 1 ? 15 * rounds + 40 : 0;
  if (config.stages) {
    if (stageError(config.stages, plan.choices)) return null;
    let sum = breaks;
    for (const stage of config.stages) {
      sum += 20;
      for (const block of stage) {
        sum += block.count * seconds(block.slot, block.seconds);
      }
    }
    return { rounds, minutes: Math.ceil(sum / 60) };
  }
  return {
    rounds,
    minutes: Math.ceil(
      (breaks + duration(plan.round) + duration(plan.final)) / 60,
    ),
  };
}
