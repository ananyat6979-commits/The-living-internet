import { s } from "./dom";
import { fmt } from "./data";
import { clock, dayMonth, monthName } from "./format";
import type { DayRow, SeriesPt, StoryIndexRow } from "../types";

const RECORD = { height: 250, top: 22, base: 196, marks: 206, mark: 10 };
const SPARK = { height: 150, top: 20, base: 124 };
const HOURS = { height: 260, top: 30, base: 226 };

/** A chart redraws at its own width, so bars and type keep their proportions on every screen. */
export function chart(height: number, label: string, draw: (svg: SVGSVGElement, width: number) => void): SVGSVGElement {
  const svg = s("svg", { height, role: "img", "aria-label": label });
  const redraw = () => { const width = svg.clientWidth; if (width) { svg.replaceChildren(); draw(svg, width); } };
  svg.addEventListener("redraw", redraw);
  new ResizeObserver(redraw).observe(svg);
  return svg;
}

export function recordChart(days: string[], history: Map<string, DayRow>, index: Map<string, StoryIndexRow>, selected: () => number): SVGSVGElement {
  const max = Math.max(1, ...[...history.values()].map((d) => d.events));
  const unit = 10 ** Math.floor(Math.log10(max)), y = (v: number) => RECORD.base - (RECORD.base - RECORD.top) * v / max;
  return chart(RECORD.height, `Public GitHub events per day, ${days.length} days`, (svg, width) => {
    const step = width / days.length, bar = Math.max(1.5, step - Math.min(3, step * 0.25)), size = Math.min(bar, RECORD.mark);
    const lines = Array.from({ length: Math.floor(max / unit) }, (_, i) => (i + 1) * unit);
    for (const v of lines) svg.append(s("line", { x1: 0, x2: width, y1: y(v), y2: y(v), class: "grid" }));
    days.forEach((day, i) => {
      const x = i * step, row = history.get(day), story = index.get(day);
      if (i === selected()) svg.append(s("rect", { x: x - 1, y: RECORD.top, width: bar + 2, height: 204, class: "selected" }));
      if (row) svg.append(s("rect", { x, y: y(row.events), width: bar, height: RECORD.base - y(row.events), class: "bar" }));
      else svg.append(s("line", { x1: x + bar / 2, x2: x + bar / 2, y1: RECORD.base, y2: RECORD.base - 44, class: "missing" }));
      const mark = story?.id ? "bar" : story?.held_reason?.startsWith("withdrawn") ? "withdrawn" : null;
      if (mark) svg.append(s("rect", { x: x + (bar - size) / 2, y: RECORD.marks, width: size, height: RECORD.mark, class: mark }));
      if (day.endsWith("-01")) svg.append(s("text", { x, y: 244 }, monthName(day)));
    });
    for (const v of lines) svg.append(s("text", { x: width - 3 * step, y: y(v) - 5, "text-anchor": "end" }, v >= 1e6 ? `${v / 1e6} million` : fmt(v)));
  });
}

/** One repository's days. A day we never recorded is a dotted line, never a zero. */
export function seriesChart(series: SeriesPt[], label: string): SVGSVGElement {
  const start = series.findIndex((p) => p.e !== null), points = series.slice(Math.max(0, start));
  const max = Math.max(1, ...points.map((p) => p.e ?? 0)), peak = points.findIndex((p) => p.e === max);
  return chart(SPARK.height, label, (svg, width) => {
    const step = width / points.length;
    points.forEach((p, i) => {
      const x = i * step;
      if (p.e === null) svg.append(s("line", { x1: x + step / 2, x2: x + step / 2, y1: SPARK.base, y2: 100, class: "missing" }));
      else if (p.e > 0) {
        const height = Math.max(1.5, (SPARK.base - SPARK.top) * p.e / max);
        svg.append(s("rect", { x, y: SPARK.base - height, width: Math.max(1.5, step * 0.78), height, class: i === points.length - 1 ? "today" : "bar", "data-e": p.e }));
      }
    });
    svg.append(s("line", { x1: 0, x2: width, y1: SPARK.base + 0.5, y2: SPARK.base + 0.5, class: "axis" }));
    const top = points[peak], first = points[0], last = points[points.length - 1], right = peak * step > width / 2;
    if (top) svg.append(s("text", { x: right ? Math.min(width, (peak + 1) * step) : peak * step, y: 12, "text-anchor": right ? "end" : "start" }, `${fmt(max)} on ${dayMonth(top.d)}`));
    if (first) svg.append(s("text", { x: 0, y: 144 }, dayMonth(first.d)));
    if (last && last !== first) svg.append(s("text", { x: width, y: 144, "text-anchor": "end" }, dayMonth(last.d)));
  });
}

export function hourChart(events: number[], from: number, label: string): SVGSVGElement {
  const max = Math.max(1, ...events), peak = events.indexOf(max);
  return chart(HOURS.height, label, (svg, width) => {
    const step = width / events.length;
    events.forEach((e, i) => {
      const height = (HOURS.base - HOURS.top) * e / max;
      svg.append(s("rect", { x: i * step, y: HOURS.base - height, width: step - Math.min(4, step * 0.2), height, class: i >= from && i < from + 3 ? "today" : "bar" }));
      if (i % 6 === 0) svg.append(s("text", { x: i * step, y: 250 }, clock(i)));
    });
    const right = peak > events.length / 2;
    svg.append(s("text", { x: right ? (peak + 1) * step : peak * step, y: 18, "text-anchor": right ? "end" : "start", class: "strong" }, `${fmt(max)} at ${clock(peak)}`));
  });
}

/** Where the busiest three hours in a row begin. */
export function busiestThree(events: number[]): number {
  let best = 0;
  const sum = (i: number) => (events[i] ?? 0) + (events[i + 1] ?? 0) + (events[i + 2] ?? 0);
  for (let i = 1; i <= events.length - 3; i++) if (sum(i) > sum(best)) best = i;
  return best;
}

