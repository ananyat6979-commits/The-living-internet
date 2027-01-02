import "./styles.css";
import { h, $, fill } from "./lib/dom";
import { loadBundle, loadStory, loadWorld, fmt, ago, freshness, DataUnavailable } from "./lib/data";
import { Directory } from "./lib/directory";
import { recordChart, hourChart, busiestThree } from "./lib/charts";
import { dayView } from "./lib/dayview";
import { explainHeld, withdrawals } from "./lib/held";
import { calendar, clock, long, median, short, weekday } from "./lib/format";
import type { Bundle, GraveRow } from "./types";

/** The first day on which the public feed was a fraction of its earlier size. */
const FEED_CHANGE = "2026-10-07";
const RECENT_DAYS = 28;

boot().catch((e: unknown) => fail(e));

function fail(e: unknown): void {
  fill($("#app"), h("main", { class: "unavailable w" },
    h("h1", {}, "The Living Internet"),
    h("h2", {}, e instanceof DataUnavailable ? "Nothing has been published yet." : "The record did not load."),
    h("p", { class: "lead" }, "A failed update never replaces the last good one, so trying again later may work."),
    h("p", { class: "small" }, e instanceof Error ? e.message : String(e))));
}

async function boot(): Promise<void> {
  const b = await loadBundle();
  const directory = new Directory(b.world, { days: b.worldDays, synthetic: b.latest.synthetic, load: loadWorld });
  fill($("#app"),
    b.latest.synthetic ? h("p", { class: "synthetic", role: "note" }, "SYNTHETIC DEMO DATA. The pipeline made this from invented input. It is not GitHub.") : null,
    cover(b),
    h("main", {}, directory.element, record(b), hours(b), withdrawn(b), quiet(b), method(b)),
    h("footer", { class: "w" }, h("p", {}, "Counted from the hourly files of GH Archive. Private repositories never appear in them. The counts are events, such as a push or a comment, and one push can hold many commits. The feed shows what happened and gives no reason for it.")));
}

function cover(b: Bundle): HTMLElement {
  const { latest } = b, fresh = freshness(latest.generated_at);
  const links: [string, string][] = [["directory", "Directory"], ["record", "The record"], ["hours", "By the hour"], ["quiet", "Gone quiet"], ["method", "How it works"]];
  return h("header", { class: "cover w" },
    h("nav", { "aria-label": "Sections" }, links.map(([id, text]) => h("a", { href: `#${id}` }, text)), h("span", { class: "fresh" }, fresh.label)),
    h("h1", {}, "The Living ", h("br"), "Internet"),
    h("div", { class: "row" },
      h("p", { class: "date" }, `${long(latest.date)} ${latest.date.slice(0, 4)}`),
      h("div", {},
        h("p", {}, `${fmt(latest.events)} public events on GitHub, from ${fmt(latest.actors)} accounts in ${fmt(latest.repositories)} repositories. The directory below lists the busiest by name. The number is that repository’s events for the day, and heavier type means more of them.`),
        fresh.state === "stale" ? h("p", { class: "stale", role: "status" }, "No newer day has been published, so everything here is from that date.") : null)));
}

function record(b: Bundle): HTMLElement {
  const history = new Map(b.history.days.map((d) => [d.date, d])), index = new Map(b.index.stories.map((r) => [r.date, r]));
  const first = b.history.days[0]?.date ?? b.latest.date, days = calendar(first, b.latest.date), recorded = new Set(history.keys());
  const linked = /^#story=(\d{4}-\d{2}-\d{2})$/.exec(location.hash)?.[1];
  const newest = b.latest.story_id ? b.latest.date : b.index.stories.find((r) => r.id)?.date;
  let at = Math.max(0, days.indexOf(linked && days.includes(linked) ? linked : newest ?? b.latest.date)), request = 0;

  const panel = h("article", { id: "day", "aria-live": "polite" });
  const chart = recordChart(days, history, index, () => at);
  const slider = h("input", { type: "range", min: 0, max: days.length - 1, value: at, "aria-label": "Choose a day", input: () => void show(Number(slider.value), true) });
  const show = async (i: number, chosen: boolean): Promise<void> => {
    const date = days[i];
    if (!date) return;
    at = i;
    slider.value = String(i);
    slider.setAttribute("aria-valuetext", long(date));
    chart.dispatchEvent(new Event("redraw"));
    const mine = ++request, row = index.get(date), latest = date === b.latest.date;
    const story = latest ? b.story : row?.id ? await loadStory(date) : null;
    if (mine !== request) return;
    // The freshly published latest.json is the authority for the latest day; the archive index covers the others.
    const held = latest ? b.latest.held_reason : row?.held_reason ?? null;
    fill(panel, dayView({ date, row: history.get(date), story, held, listed: row !== undefined || latest, synthetic: b.latest.synthetic }));
    if (chosen) window.history.replaceState(null, "", `#story=${date}`);
  };
  chart.addEventListener("click", (e) => {
    const box = chart.getBoundingClientRect();
    void show(Math.min(days.length - 1, Math.max(0, Math.floor((e.clientX - box.left) / box.width * days.length))), true);
  });
  void show(at, false);

  const missing = days.filter((d) => !recorded.has(d)).length, { title, text } = feedSize(b);
  const held = b.latest.story_id ? null : explainHeld(b.latest.held_reason);
  return h("section", { id: "record", class: "w" },
    h("h2", {}, title),
    h("p", { class: "lead" }, text, missing ? ` ${fmt(missing)} ${missing === 1 ? "day was" : "days were"} never recorded and ${missing === 1 ? "is" : "are"} left blank.` : ""),
    h("div", { class: "days" }, chart, slider,
      h("div", { class: "key" }, h("span", {}, h("i", { class: "published" }), "story published"), h("span", {}, h("i", { class: "withdrawn" }), "story withdrawn"), h("span", {}, h("i", { class: "missing" }), "day never recorded"))),
    held ? h("p", { id: "held" }, `${long(b.latest.date)}: ${held.title.toLowerCase()}. ${held.reason}`) : null,
    panel);
}

/** The feed fell to a fraction of its size in October 2026. The heading says so only while the record still shows it. */
function feedSize(b: Bundle): { title: string; text: string } {
  const { days } = b.history, before = days.filter((d) => d.date < FEED_CHANGE).map((d) => d.events), recent = days.slice(-RECENT_DAYS).map((d) => d.events);
  const typical = fmt(Math.round(median(recent) / 1000) * 1000);
  if (before.length && days.length > before.length + RECENT_DAYS && median(recent) < median(before) / 2) {
    return { title: "The public feed shrank in October", text: `Until 6 October 2026 a typical day carried ${(median(before) / 1e6).toFixed(1)} million events. Over the last ${RECENT_DAYS} recorded days a typical day has carried ${typical}. The cause is not in the archive.` };
  }
  return { title: "Every day on record", text: `The record holds ${fmt(b.latest.ledger_days)} ${b.latest.ledger_days === 1 ? "day" : "days"}. Choose one to see its story, or why it has none.` };
}

function hours(b: Bundle): HTMLElement {
  const events = Array.from({ length: 24 }, (_, i) => b.hourly.hours.find((x) => x.h === i)?.e ?? 0);
  const from = busiestThree(events), sum = events.slice(from, from + 3).reduce((a, e) => a + e, 0), total = events.reduce((a, e) => a + e, 0);
  const p = b.pulse;
  return h("section", { id: "hours", class: "w" },
    h("h2", {}, `The busiest three hours held ${Math.round(100 * sum / Math.max(1, total))}% of ${weekday(b.hourly.date)}`),
    h("p", { class: "lead" }, `Between ${clock(from)} and ${clock(from + 3)} UTC the feed carried ${fmt(sum)} of the day’s ${fmt(total)} events. The middle hour of the day, by size, had ${fmt(median(events))}.`),
    hourChart(events, from, `Public GitHub events per hour on ${b.hourly.date}, UTC`),
    h("p", { class: "pulse" }, !p || !p.window ? "The latest hours could not be retrieved, and nothing here is estimated."
      : `Since then: ${fmt(p.window.events)} events in ${fmt(p.available_hours)} hours from ${clock(Number(p.window.from.slice(11, 13)))} UTC on ${short(p.window.from.slice(0, 10))}${p.missing.length ? `, with ${fmt(p.missing.length)} hours missing` : ""}. Checked ${ago(p.generated_at)}.`));
}

function withdrawn(b: Bundle): HTMLElement | null {
  const causes = withdrawals(b.index.stories.map((r) => r.held_reason)), published = b.index.stories.filter((r) => r.id).length;
  const count = causes.reduce((a, [, n]) => a + n, 0), max = Math.max(published, ...causes.map(([, n]) => n));
  if (!count) return null;
  const row = (text: string, n: number, kept: boolean) => {
    const bar = h("i", { class: kept ? "kept" : "" });
    bar.style.setProperty("--n", String(n / max));
    return h("div", {}, h("span", {}, text), h("span", { class: "bar" }, bar, h("b", {}, fmt(n))));
  };
  return h("section", { id: "withdrawn", class: "w" },
    h("h2", {}, `${fmt(count)} of ${fmt(count + published)} stories were withdrawn`),
    h("p", { class: "lead" }, "When a rule is corrected, every story published until then is tested again. A withdrawn day stays in the record with its reason."),
    h("div", { class: "causes" }, row("Still published", published, true), causes.map(([text, n]) => row(text, n, false))));
}

function quiet(b: Bundle): HTMLElement {
  const { rows } = b.graveyard, need = Number(b.method["graveyard_min_silent_days"] ?? 90), have = b.latest.ledger_days;
  if (!rows.length) {
    return h("section", { id: "quiet", class: "w" }, h("h2", {}, "No repository has gone quiet yet"),
      h("p", { class: "lead" }, have < need
        ? `A busy repository is listed here after ${need} days with no public activity. Silence has to be measured, and the record is ${fmt(have)} ${have === 1 ? "day" : "days"} long.`
        : `A busy repository is listed here after ${need} days with no public activity. None qualifies today.`));
  }
  const line = (r: GraveRow) => h("tr", {}, [r.repo, r.last_day, fmt(r.silent_days), `${fmt(r.peak_events)} on ${r.peak_day}`].map((t) => h("td", {}, t)));
  return h("section", { id: "quiet", class: "w" }, h("h2", {}, "Busy once, then silent"),
    h("p", { class: "lead" }, `No public activity for at least ${need} days. A repository may be finished, moved or private, and the feed does not say which.`),
    h("div", { class: "scroll", tabindex: 0 }, h("table", {}, h("thead", {}, h("tr", {}, ["Repository", "Last event", "Days silent", "Busiest day"].map((t) => h("th", { scope: "col" }, t)))), h("tbody", {}, rows.slice(0, 40).map(line)))));
}

function method(b: Bundle): HTMLElement {
  const m = b.method, st = b.status, percent = (key: string, digits: number) => (Number(m[key]) * 100).toFixed(digits);
  const list = (rows: [string, string][]) => h("dl", {}, rows.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]));
  return h("section", { id: "method", class: "w" }, h("h2", {}, "How a story is chosen"),
    h("p", { class: "lead" }, `A program picks at most one repository a day. “Usual” is its average over the last ${m["baseline_days"]} days, starting no earlier than the day we first saw it. Silent days count as zero, and days that were never recorded are left out.`),
    h("div", { class: "columns" },
      h("div", {}, h("h3", {}, "The rules"), list([
        ["Busier than usual", `At least ${m["min_fold"]} times usual and ${m["min_absolute_excess"]} events above it, and ahead of ${percent("min_percentile", 1)}% of repositories its size that day. We need ${m["min_baseline_days_observed"]} recorded days since we first saw it.`],
        ["Active again", `${m["resurrection_min_events_today"]} or more events after at least ${m["resurrection_min_silent_days"]} recorded days of silence, with ${m["resurrection_min_prior_active_days"]} active days before that.`],
        ["Copied", `${m["fork_min_forks"]} or more forks in a day, and ${m["fork_min_fold"]} times the usual number, with the same ${m["min_baseline_days_observed"]} recorded days.`],
        ["Any story", `${m["min_events_today"]} or more events from at least ${m["min_distinct_actors_today"]} accounts, and ${m["ledger_min_coverage_days"]} days of record.`],
        ["Left out", `Repositories where one account made ${percent("max_top_actor_share", 0)}% or more of the events, or where every account looks automated. This goes for the stories and for the list of repositories that went quiet. They stay in the counts.`]])),
      h("div", {}, h("h3", {}, "The last update"), list([
        ["Day", st.source_date], ["Hourly files", st.hours], ["Events", fmt(st.events)],
        ["Lines rejected", `${fmt(st.rejected_lines)}. A day above 1% is not published.`],
        ["New repositories", st.birth_signal.birth_signal_present ? "The feed reports them, so a story can say one was created." : "The feed no longer reports them, so a story says “first seen” instead of “created”."],
        ["Version", `Pipeline ${st.pipeline_version}, engine ${st.engine_version}`]]),
        h("details", {}, h("summary", {}, "Source files and fingerprints"),
          h("ul", { class: "files" }, b.provenance.files.map((f) => h("li", {}, `${b.latest.date}-${f.hour}.json.gz, ${fmt(f.bytes)} bytes, sha256 ${f.sha256.slice(0, 16)}`)))))));
}
