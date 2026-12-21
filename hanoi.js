export const pegs = ["A", "B", "C"];
export const hanoiDefaults = {
  type: "hanoi",
  text: "Hanois tårn",
  disks: 3,
  seconds: 60,
  source: "https://en.wikipedia.org/wiki/Tower_of_Hanoi",
  options: [],
  answer: "",
};

// Each pair of letters encodes one move, e.g. AC moves the top disk from A to C.
export function replay(disks, moves) {
  if (
    !Number.isInteger(disks) ||
    disks < 2 ||
    disks > 5 ||
    typeof moves !== "string" ||
    moves.length % 2 ||
    moves.length > 4096
  )
    return null;
  const stacks = {
    A: Array.from({ length: disks }, (_, i) => disks - i),
    B: [],
    C: [],
  };
  for (let i = 0; i < moves.length; i += 2) {
    const from = stacks[moves[i]],
      to = stacks[moves[i + 1]];
    if (!from?.length || !to || from === to || from.at(-1) > to.at(-1))
      return null;
    to.push(from.pop());
  }
  return stacks;
}

export function shortest(disks, from = "A", to = "C", spare = "B") {
  if (!disks) return "";
  return (
    shortest(disks - 1, from, spare, to) +
    from +
    to +
    shortest(disks - 1, spare, to, from)
  );
}
