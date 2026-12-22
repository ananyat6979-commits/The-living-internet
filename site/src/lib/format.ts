const DAY = 864e5;

export const long = (day: string): string => format(day, { weekday: "long", day: "numeric", month: "long" });
export const short = (day: string): string => format(day, { weekday: "short", day: "numeric", month: "short" });
export const dayMonth = (day: string): string => format(day, { day: "numeric", month: "short" });
export const monthName = (day: string): string => format(day, { month: "long" });
export const weekday = (day: string): string => format(day, { weekday: "long" });
export const clock = (hour: number): string => `${String(hour % 24).padStart(2, "0")}:00`;
export const plural = (n: number, word: string): string => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** Days in the data are UTC calendar days, so they are never shifted into the reader's time zone. */
function format(day: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
}

/** Every calendar day from the first to the last, including days with no record. */
export function calendar(first: string, last: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(first); t <= Date.parse(last); t += DAY) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

export function median(values: number[]): number {
  return [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
}
