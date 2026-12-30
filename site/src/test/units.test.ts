import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { safeRepoUrl, freshness } from "../lib/data";
import { h } from "../lib/dom";
import { LURE, listed, loudness } from "../lib/directory";
import { busiestThree } from "../lib/charts";
import { calendar, median } from "../lib/format";
import { explainHeld, withdrawals } from "../lib/held";
import type { WorldNode } from "../types";

const repo = (n: string, e: number, a: number): WorldNode => ({ id: 1, n, x: 0, y: 0, e, a, f: 0, p: 0, r: 0 });

describe("which names the directory prints", () => {
  it("leaves out one or two accounts, one event per account, and names that advertise cracks", () => {
    const names = listed([repo("b/ok", 20, 5), repo("solo/x", 90, 1), repo("spam/x", 43, 43), repo("me/kms-auto", 30, 9), repo("A/ok", 12, 3)]).map((n) => n.n);
    expect(names).toEqual(["A/ok", "b/ok"]);
  });
  it("uses exactly the pipeline's list of refused names", () => {
    const python = /lure_name_pattern: str = r"(.*)"/.exec(readFileSync("../pipeline/config.py", "utf8"))?.[1];
    expect(LURE.source).toBe(python);
  });
  it("loudness runs from 0 to 1 and copes with a day on which every count is equal", () => {
    expect(loudness(10, 10, 1000)).toBe(0); expect(loudness(1000, 10, 1000)).toBe(1); expect(loudness(100, 10, 1000)).toBeCloseTo(0.5); expect(loudness(7, 7, 7)).toBe(0);
  });
});

describe("the record", () => {
  it("lists missing days instead of closing the gap", () => expect(calendar("2026-10-30", "2026-11-02")).toEqual(["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]));
  it("takes the middle value", () => expect(median([9, 1, 5])).toBe(5));
  it("finds the busiest three hours, also at the end of the day", () => { expect(busiestThree([1, 1, 9, 9, 9, 1])).toBe(2); expect(busiestThree([1, 1, 1, 5, 6])).toBe(2); });
  it("explains every reason a day has no story", () => {
    expect(explainHeld("warming_up:3/14").reason).toContain("3 of the 14 days");
    expect(explainHeld("volume_break:0.06").reason).toContain("6%");
    expect(explainHeld("withdrawn:The silence was shorter.")).toEqual({ title: "Withdrawn", reason: "A story was published for this day and later taken back. The silence was shorter." });
    expect(explainHeld(null).title).toBe("No story");
  });
  it("counts every withdrawn story, also one with a reason it does not know", () => {
    expect(withdrawals(["withdrawn:The feed carried 0.1 times", "withdrawn:The feed carried 2 times", "withdrawn:Something new", "warming_up:1/14", null]))
      .toEqual([["The whole feed was far off its usual size", 2], ["Another reason", 1]]);
    expect(withdrawals(["withdrawn:We had seen the repository for only 8 recorded days, too few to know what is usual for it.",
      "withdrawn:A day that we recorded later shows that the repository had appeared before."]).map(([cause]) => cause)).not.toContain("Another reason");
  });
});

describe("safety", () => {
  it("h() never interprets data as HTML", () => {
    const evil = `<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>`;
    const el = h("p", {}, evil);
    expect(el.querySelector("img,script")).toBeNull();
    expect(el.textContent).toBe(evil);
  });
  it("only real GitHub owner/repo names become links", () => {
    expect(safeRepoUrl("acme/rocket")).toBe("https://github.com/acme/rocket");
    for (const bad of ["javascript:alert(1)", "a/b/c", "../x", "a b/c", "x/<y>", "https://evil.com/a", ""]) expect(safeRepoUrl(bad)).toBeNull();
  });
  it("staleness is stated in words", () => {
    expect(freshness("2026-09-23T05:00:00Z", Date.parse("2026-09-23T09:00:00Z")).state).toBe("current");
    const s = freshness("2026-09-20T05:00:00Z", Date.parse("2026-09-23T09:00:00Z"));
    expect(s.state).toBe("stale"); expect(s.label).toMatch(/^STALE/);
  });
});
