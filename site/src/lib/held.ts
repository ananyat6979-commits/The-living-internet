export interface Held { title: string; reason: string; }

/** Why a day has no story, in words. The codes come from the pipeline (held_reason). */
export function explainHeld(code: string | null): Held {
  if (code?.startsWith("warming_up")) {
    const [have, need] = (code.split(":")[1] ?? "").split("/");
    return { title: "No story", reason: `This was one of the first days: ${have} of the ${need} days of record needed before anything can be called unusual.` };
  }
  if (code?.startsWith("volume_break")) {
    return { title: "No story", reason: `The public feed carried ${Math.round(Number(code.split(":")[1]) * 100)}% of its usual number of events, so loud and quiet repositories could not be compared.` };
  }
  if (code?.startsWith("withdrawn")) return { title: "Withdrawn", reason: `A story was published for this day and later taken back. ${code.slice("withdrawn:".length)}` };
  return { title: "No story", reason: "Nothing was both unusual enough and clearly the work of people." };
}

const CAUSES: [string, RegExp][] = [
  ["The whole feed was far off its usual size", /feed carried/],
  ["It did not stand out enough from its own past or from repositories its size", /stand out/],
  ["It had appeared before the day we called its first", /appeared before/],
  ["It was too new for us to know what is usual for it", /too few to know/],
  ["The silence included days that were never recorded", /silence counted/],
  ["The name advertises something the site will not feature", /name of the repository/],
];

/** Withdrawn stories by cause. Every one is counted: a reason written later falls under "Another reason". */
export function withdrawals(reasons: (string | null)[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const reason of reasons) {
    if (!reason?.startsWith("withdrawn")) continue;
    const cause = CAUSES.find(([, pattern]) => pattern.test(reason))?.[0] ?? "Another reason";
    counts.set(cause, (counts.get(cause) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}
