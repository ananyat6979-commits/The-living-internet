import { h, fill } from "./dom";
import { fmt, safeRepoUrl } from "./data";
import { plural, short } from "./format";
import type { World, WorldNode } from "../types";

/** The same names the pipeline refuses to feature (lure_name_pattern in pipeline/config.py). A test keeps the two equal. */
export const LURE = /activat(or|ion)|massgrave|kms[-_]?(auto|pico)|crack(ed)?([-_.]|$)|key[-_]?gen|serial[-_]?key|cheat|aimbot|wallhack|spoofer|executor|(trading|sniper|arbitrage|mev)[-_]?bot|fl[-_]studio|windows[-_]animated|free[-_]download/i;
const MIN_ACCOUNTS = 3;
const LOUDEST_ON_PHONE = 120;

/** Names that can be printed: several accounts, at least one of them active more than once, and not an advertisement. */
export function listed(nodes: WorldNode[]): WorldNode[] {
  return nodes.filter((n) => n.a >= MIN_ACCOUNTS && n.e > n.a && !LURE.test(n.n))
    .sort((a, b) => (a.n.toLowerCase() < b.n.toLowerCase() ? -1 : 1));
}

/** 0 for the quietest name on the page, 1 for the loudest, on a log scale. */
export function loudness(events: number, min: number, max: number): number {
  return max > min ? Math.log(events / min) / Math.log(max / min) : 0;
}

export interface DirectoryOptions {
  days: string[];
  synthetic: boolean;
  load: (day: string) => Promise<World | null>;
}

export class Directory {
  readonly element: HTMLElement;
  private index: number;
  private world: World;
  private weights = new Map<string, [string, string]>();
  private selected: string | null = null;
  private expanded = false;
  private request = 0;
  private list = h("div", { id: "list" });
  private entry = h("div", { id: "entry", class: "w", "aria-live": "polite", hidden: true });
  private note = h("p", { class: "small" });
  private current = h("output", { "aria-live": "polite" });
  private more = h("button", { type: "button", id: "more", click: () => { this.expanded = true; this.filter(); } });
  private search = h("input", { id: "q", type: "search", autocomplete: "off", input: () => this.filter() });
  private previous = h("button", { type: "button", "aria-label": "Previous day", click: () => this.step(-1) }, "←");
  private next = h("button", { type: "button", "aria-label": "Next day", click: () => this.step(1) }, "→");

  constructor(world: World, private options: DirectoryOptions) {
    this.world = world;
    this.index = Math.max(0, options.days.indexOf(world.date));
    this.element = h("section", { id: "directory", "aria-label": "Directory of repositories" },
      h("div", { class: "w" },
        h("div", { class: "tools" },
          h("label", {}, "Look up a name", this.search), this.note,
          h("div", { class: "step" }, this.previous, this.current, this.next)),
        this.list, this.more),
      this.entry);
    this.draw();
  }

  private async step(by: number): Promise<void> {
    const target = this.index + by, day = this.options.days[target];
    if (!day) return;
    const request = ++this.request, world = await this.options.load(day);
    if (request !== this.request) return;
    if (!world) { this.note.textContent = `The list for ${short(day)} did not load.`; return; }
    this.index = target;
    this.world = world;
    this.draw();
  }

  /** Names that stay on the page start from their previous weight, so a change of day is visible as a change of type. */
  private draw(): void {
    const rows = listed(this.world.nodes), events = rows.map((n) => n.e);
    const min = Math.min(...events), max = Math.max(...events);
    const cut = [...events].sort((a, b) => b - a)[LOUDEST_ON_PHONE - 1] ?? 0;
    const weights = new Map<string, [string, string]>(), moving: [HTMLElement, [string, string]][] = [];
    const out: HTMLElement[] = [];
    let letter = "", heading: HTMLElement | null = null;
    for (const n of rows) {
      const first = /^[0-9]/.test(n.n) ? "0-9" : n.n.charAt(0).toUpperCase();
      if (first !== letter) { letter = first; heading = h("h3", { class: "quiet" }, first); out.push(heading); }
      const k = loudness(n.e, min, max), weight: [string, string] = [String(Math.round(330 + k * 620)), `${(15 + k * 9).toFixed(1)}px`];
      const slash = n.n.indexOf("/") + 1;
      const row = h("button", { type: "button", class: n.e < cut ? "e quiet" : "e", "data-name": n.n, "aria-pressed": "false", click: () => this.open(n) },
        h("b", {}, n.n.slice(0, slash), h("wbr"), n.n.slice(slash)), h("i"), h("span", {}, fmt(n.e)));
      if (n.e >= cut) heading?.classList.remove("quiet");
      const before = this.weights.get(n.n);
      setWeight(row, before ?? weight);
      if (before) moving.push([row, weight]);
      weights.set(n.n, weight);
      out.push(row);
    }
    this.weights = weights;
    fill(this.list, out);
    void this.list.offsetHeight;
    for (const [row, weight] of moving) setWeight(row, weight);
    this.current.textContent = short(this.world.date);
    this.previous.disabled = this.index <= 0;
    this.next.disabled = this.index >= this.options.days.length - 1;
    this.note.textContent = `${fmt(rows.length)} of the ${fmt(this.world.nodes.length)} busiest repositories. The rest are left out because one or two accounts made every event, or every event came from a different account, or the name advertises cracked software.`;
    this.more.textContent = `Show all ${fmt(rows.length)} names`;
    this.open(null);
    this.filter();
  }

  private filter(): void {
    const query = this.search.value.trim().toLowerCase();
    let found = 0;
    this.list.querySelector(".none")?.remove();
    this.element.classList.toggle("all", this.expanded || query !== "");
    for (const el of this.list.querySelectorAll<HTMLElement>("h3, .e")) {
      const name = el.dataset["name"], show = name === undefined ? !query : name.toLowerCase().includes(query);
      el.hidden = !show;
      if (show && name !== undefined) found++;
    }
    if (!found) this.list.append(h("p", { class: "none" }, "No listed name contains that."));
  }

  private open(n: WorldNode | null): void {
    this.selected = n && n.n !== this.selected ? n.n : null;
    for (const el of this.list.querySelectorAll<HTMLElement>(".e")) el.setAttribute("aria-pressed", String(el.dataset["name"] === this.selected));
    this.entry.hidden = this.selected === null;
    if (!n || this.selected === null) return;
    const kinds = ([[n.p, "pull request event"], [n.f, "fork"], [n.r, "release"]] as const).filter(([count]) => count > 0).map(([count, word]) => plural(count, word));
    const url = this.options.synthetic ? null : safeRepoUrl(n.n);
    fill(this.entry,
      h("p", { class: "name" }, n.n),
      h("p", {}, `${plural(n.e, "event")} from ${plural(n.a, "account")} on ${short(this.world.date)}${kinds.length ? `, including ${kinds.join(", ")}` : ""}.`),
      url ? repoLink(url) : h("p", {}, this.options.synthetic ? "No link on demo data, because the names are invented." : ""));
  }
}

function setWeight(el: HTMLElement, [weight, size]: [string, string]): void {
  el.style.setProperty("--w", weight);
  el.style.setProperty("--s", size);
}

export function repoLink(url: string): HTMLAnchorElement {
  return h("a", { href: url, rel: "noopener noreferrer", target: "_blank" }, "Open on GitHub");
}
