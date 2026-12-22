import { describe, it, expect, beforeEach, vi } from "vitest";
import { haveData, readJSON, stubBrowser, stubFetch } from "./helpers";
import { listed } from "../lib/directory";
import type { Story, Latest, World } from "../types";

const DAY = "2026-09-22", STORY = `stories/${DAY}.json`;
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";
const boot = async () => {
  vi.resetModules(); document.body.innerHTML = `<div id="app"></div>`; await import("../main");
  await vi.waitFor(() => { if (!document.querySelector("#day > *")) throw new Error("not booted"); }, { timeout: 4000 });
};
const world = () => readJSON<World>(`worlds/${readJSON<Latest>("latest.json").date}.json`);
const names = () => document.querySelectorAll<HTMLButtonElement>("#list .e");

describe.skipIf(!haveData)("the whole page, booted in jsdom on the pipeline's real output", () => {
  beforeEach(() => { location.hash = ""; stubBrowser(); });

  it("prints every listed repository as a button with its count", async () => {
    stubFetch(); await boot();
    const rows = listed(world().nodes);
    expect(rows.length).toBeGreaterThan(5);
    expect([...names()].map((b) => b.textContent)).toEqual(rows.map((n) => n.n + n.e.toLocaleString("en-US")));
  });

  it("opens an entry on click and closes it on a second click", async () => {
    stubFetch(); await boot();
    const button = names()[0]!, entry = document.getElementById("entry")!;
    expect(entry.hidden).toBe(true);
    button.click();
    expect(entry.hidden).toBe(false); expect(entry.textContent).toContain(button.dataset["name"]); expect(button.getAttribute("aria-pressed")).toBe("true");
    button.click();
    expect(entry.hidden).toBe(true); expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("looks a name up, and says so when nothing matches", async () => {
    stubFetch(); await boot();
    const search = document.querySelector<HTMLInputElement>("#q")!, wanted = names()[2]!.dataset["name"]!;
    search.value = wanted; search.dispatchEvent(new Event("input"));
    expect([...names()].filter((b) => !b.hidden).every((b) => b.dataset["name"]!.includes(wanted))).toBe(true);
    search.value = "no such name"; search.dispatchEvent(new Event("input"));
    expect(text("#list .none")).toMatch(/No listed name/);
  });

  it("steps to the previous day", async () => {
    stubFetch(); await boot();
    const days = readJSON<{ days: string[] }>("worlds/index.json").days, back = document.querySelector<HTMLButtonElement>(".step button")!;
    if (days.length < 2) { expect(back.disabled).toBe(true); return; }
    const before = readJSON<World>(`worlds/${days[days.length - 2]}.json`);
    back.click();
    await vi.waitFor(() => expect(names()).toHaveLength(listed(before.nodes).length));
  });

  it("every sentence of the story is a compiled claim", async () => {
    stubFetch(); await boot();
    const story = readJSON<Story>(STORY);
    const used = story.beats.flatMap((b) => b.claims).map((id) => story.claims.find((c) => c.id === id)!.text);
    expect([...document.querySelectorAll("#day .claim-text")].map((e) => e.textContent)).toEqual(used);
  });

  it("lists one row per raw event", async () => {
    stubFetch(); await boot();
    const { events } = readJSON<Story>(STORY).evidence;
    expect(document.querySelectorAll("#day .receipts tbody tr")).toHaveLength(events.length);
    expect(text("#day .receipts tbody td")).toBe(events[0]!.id);
  });

  it("says when the data is synthetic, and never links an invented name", async () => {
    stubFetch(); await boot();
    names()[0]!.click();
    expect(text(".synthetic")).toMatch(/SYNTHETIC DEMO DATA/);
    expect(text("#entry")).toMatch(/No link on demo data/);
    expect(document.querySelectorAll('a[href*="github.com"]')).toHaveLength(0);
  });

  it("links real repositories safely, in a new tab", async () => {
    stubFetch({ "latest.json": { ...readJSON<Latest>("latest.json"), synthetic: false } }); await boot();
    names()[0]!.click();
    for (const [selector, name] of [["#day a", readJSON<Story>(STORY).repo], ["#entry a", names()[0]!.dataset["name"]]] as const) {
      const link = document.querySelector<HTMLAnchorElement>(selector)!;
      expect(link.href).toBe(`https://github.com/${name}`); expect(link.rel).toBe("noopener noreferrer"); expect(link.target).toBe("_blank");
    }
  });

  it("a hostile repository name cannot inject markup or become a link", async () => {
    const evil = `x<img src=x onerror=alert(1)>/y`, w = world();
    stubFetch({ [STORY]: { ...readJSON<Story>(STORY), repo: evil }, [`worlds/${w.date}.json`]: { ...w, nodes: [{ ...w.nodes[0]!, n: evil, e: 50, a: 5 }] }, "latest.json": { ...readJSON<Latest>("latest.json"), synthetic: false } });
    await boot(); names()[0]!.click();
    expect(document.querySelector("img")).toBeNull();
    expect(text("#day .repo")).toBe(evil); expect(text("#entry .name")).toBe(evil);
    expect(document.querySelector("#day a, #entry a")).toBeNull();
  });

  it("a day with no story says why instead of inventing one", async () => {
    stubFetch({ "latest.json": { ...readJSON<Latest>("latest.json"), story_id: null, held_reason: "warming_up:3/14" } });
    location.hash = `#story=${DAY}`; await boot();
    expect(text("#day")).toMatch(/3 of the 14 days of record/); expect(text("#held")).toMatch(/no story/); expect(document.querySelector("#day .claims")).toBeNull();
  });

  it("a withdrawn story gives its reason, and a corrected one says so", async () => {
    stubFetch({ "latest.json": { ...readJSON<Latest>("latest.json"), story_id: null, held_reason: "withdrawn:The silence was shorter." } });
    location.hash = `#story=${DAY}`; await boot();
    expect(text("#day")).toMatch(/Withdrawn.*taken back\. The silence was shorter\./);
    stubFetch({ [STORY]: { ...readJSON<Story>(STORY), correction: "Numbers were corrected." } }); await boot();
    expect(text("#day")).toContain("Correction: Numbers were corrected.");
  });

  it("an old snapshot is labelled STALE in words", async () => {
    stubFetch({ "latest.json": { ...readJSON<Latest>("latest.json"), generated_at: "2026-01-01T00:00:00Z" } }); await boot();
    expect(text(".fresh")).toMatch(/^STALE/); expect(document.querySelector(".stale")?.getAttribute("role")).toBe("status");
  });

  it("when nothing has been published it says so", async () => {
    stubFetch({ "latest.json": null }); vi.resetModules(); document.body.innerHTML = `<div id="app"></div>`; await import("../main");
    await vi.waitFor(() => expect(text(".unavailable")).toMatch(/Nothing has been published/));
  });

  it("a missing pulse is stated and not estimated", async () => {
    stubFetch({ "pulse.json": null }); await boot();
    expect(text(".pulse")).toMatch(/could not be retrieved, and nothing here is estimated/);
  });

  it("says that no repository has been silent long enough yet", async () => {
    stubFetch({ "graveyard.json": { date: DAY, rows: [] } }); await boot();
    expect(text("#quiet")).toMatch(/after 90 days with no public activity/);
  });

  it("every link in the page's menu leads to a section, and no id is used twice", async () => {
    stubFetch(); await boot();
    const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of document.querySelectorAll<HTMLAnchorElement>("nav a")) expect(document.querySelector(a.hash)?.tagName).toBe("SECTION");
  });
});
