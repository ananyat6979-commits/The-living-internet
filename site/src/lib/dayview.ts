import { h, type Child } from "./dom";
import { fmt, safeRepoUrl } from "./data";
import { seriesChart } from "./charts";
import { repoLink } from "./directory";
import { explainHeld } from "./held";
import { long } from "./format";
import type { Claim, DayRow, Story } from "../types";

const TAG: Record<Claim["cls"], string> = { observed: "Counted", derived: "Worked out", interpretation: "Our reading", unknown: "Not known" };
const KIND: Record<Story["archetype"], string> = {
  growth: "Far busier than usual", newcomer: "First seen this day", fork: "Copied many times in one day", resurrection: "Active again after a long silence",
};

export interface Day {
  date: string;
  row: DayRow | undefined;
  story: Story | null;
  held: string | null;
  listed: boolean;       // the archive has an entry for this day
  synthetic: boolean;
}

/** Everything known about one day: its story with the claims behind it, or the reason there is none. */
export function dayView(day: Day): Child[] {
  const total = day.row ? h("p", { class: "small total" }, `The whole feed that day: ${fmt(day.row.events)} events in ${fmt(day.row.repos)} repositories.`) : null;
  const { story } = day;
  if (story) return [h("div", {}, h("p", {}, long(day.date)), ...storyHead(story, day)), h("div", {}, claims(story), receipts(story), total)];
  if (!day.row && !day.listed) return [h("div", {}, h("p", {}, long(day.date)), h("h3", {}, "No record")), h("div", {}, h("p", {}, "This day was never counted, so nothing is known about it."))];
  const { title, reason } = explainHeld(day.held);
  return [h("div", {}, h("p", {}, long(day.date)), h("h3", {}, title)), h("div", {}, h("p", { class: "lead" }, reason), total)];
}

function storyHead(story: Story, day: Day): Child[] {
  const url = day.synthetic ? null : safeRepoUrl(story.repo);
  return [
    h("h3", { class: "repo" }, story.repo),
    h("p", { class: "lead" }, KIND[story.archetype]),
    seriesChart(story.series, `Events per day for ${story.repo}`),
    story.correction ? h("p", { class: "small" }, `Correction: ${story.correction}`) : null,
    url ? h("p", {}, repoLink(url)) : null,
  ];
}

function claims(story: Story): HTMLElement {
  const byId = new Map(story.claims.map((c) => [c.id, c]));
  const used = story.beats.flatMap((b) => b.claims).map((id) => byId.get(id)).filter((c): c is Claim => c !== undefined);
  return h("dl", { class: "claims" }, used.flatMap((c) => [
    h("dt", {}, TAG[c.cls]),
    h("dd", {}, h("p", { class: "claim-text" }, c.text), basis(c)),
  ]));
}

function basis(claim: Claim): HTMLElement | null {
  const filter = claim.evidence["filter"];
  if (claim.cls !== "observed" && claim.cls !== "derived") return null;
  return h("details", {}, h("summary", {}, "How it was counted"),
    h("p", { class: "small" }, `${String(claim.metric).replace(/_/g, " ")}: ${String(claim.value)}${claim.unit ? ` ${claim.unit}` : ""}${typeof filter === "string" ? `. Rule: ${filter}` : ""}.`));
}

function receipts(story: Story): HTMLElement {
  const { evidence } = story, first = evidence.events[0];
  return h("details", { class: "receipts" }, h("summary", {}, `Raw event numbers, ${fmt(evidence.shown)} of ${fmt(evidence.total)}`),
    h("p", { class: "small" }, "These are GitHub's own event numbers. Account names are left out."),
    h("div", { class: "scroll", tabindex: 0 }, h("table", {},
      h("thead", {}, h("tr", {}, ["Event", "Time (UTC)", "Type", "File"].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", {}, evidence.events.map((e) => h("tr", {},
        [e.id, e.t.slice(11, 19), e.type.replace(/Event$/, "") + (e.action ? `, ${e.action}` : ""), e.file].map((t) => h("td", {}, t))))))),
    first ? [h("p", { class: "small" }, "To check one, download its hourly file and search for the number."),
      h("pre", { tabindex: 0 }, `curl -sL https://data.gharchive.org/${first.file} -o hour.json.gz\n${first.sha256 ? `sha256sum hour.json.gz   # expect ${first.sha256}\n` : ""}zcat hour.json.gz | grep '"id":"${first.id}"'`)] : null,
    h("p", { class: "small" }, `Story fingerprint ${story.provenance_sha}, made from the source files and the pipeline version.`));
}
