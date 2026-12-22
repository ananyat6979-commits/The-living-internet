"""Check every published story against the current rules, and correct the archive.

    python -m pipeline.correct_archive --archive DIR             # report only
    python -m pipeline.correct_archive --archive DIR --write     # change the files in DIR

A story whose repository still passes its detector keeps its place, and its claims are written again
from the ledger. One that no longer passes is withdrawn: the day stays in the index with the reason.
No replacement is chosen, because the receipts of another story would need that day's raw files.
Every changed entry carries a visible correction note."""
from __future__ import annotations
import argparse, json
from pathlib import Path

import duckdb

from . import detect, ledger, publish, run, stories

DETECTORS = {"resurrection": detect.resurrection, "growth": detect.growth, "fork": detect.fork_burst, "newcomer": detect.newcomers}
REASONS = {
    "resurrection": "The silence counted days we never recorded. On recorded days alone it was shorter than our rule asks for.",
    "growth": "The repository did not stand out from others of its size by as much as our rule asks for.",
    "fork": "The number of forks did not meet our rule.",
    "newcomer": "The name of the repository matches a pattern that we no longer feature.",
}
WORDING_NOTE = "Numbers and wording on this page were corrected after publication."
CHART_NOTE = "The chart on this page showed zero for days we never recorded. They are now marked as unknown."


def recheck(con, day: str, story: dict) -> tuple[dict | None, str | None]:
    """(the corrected story, None) or (None, why it is withdrawn)."""
    volume = detect.volume_check(con, day)
    if not volume["comparable"]:
        return None, f"The feed carried {volume['ratio']:.2f} times its usual number of events that day, so loud and quiet repositories cannot be compared."
    kind = story["archetype"]
    row = next((r for r in DETECTORS[kind](con, day) if r["repo_id"] == story["repo_id"]), None)
    if row is None:
        return None, REASONS[kind]
    automated, why = stories.automation_shaped(row)
    if automated:
        return None, f"The activity looks automated: {why}."
    build = getattr(stories, f"build_{kind}")
    health = [detect.birth_signal_health(con, day)["birth_signal_present"]] if kind == "newcomer" else []
    claims, beats = build(row, day, *health)
    fresh = {"claims": [c.to_dict() for c in claims], "beats": beats, "series": run.repo_series(con, story["repo_id"], day)}
    if all(story[k] == v for k, v in fresh.items()):
        return story, None
    reworded = any(story[k] != fresh[k] for k in ("claims", "beats"))
    corrected = {**story, **fresh, "correction": WORDING_NOTE if reworded else story.get("correction", CHART_NOTE)}
    publish.validate_story(corrected)
    return corrected, None


def correct(con, archive: Path, write: bool) -> list[dict]:
    index_path = archive / "stories" / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8"))
    recorded = {str(d) for (d,) in con.execute("SELECT DISTINCT day FROM ledger").fetchall()}
    report = []
    for entry in index["stories"]:
        if entry["id"] is None:
            continue
        day, path = entry["date"], archive / "stories" / f"{entry['date']}.json"
        if day not in recorded:
            raise SystemExit(f"{day}: the ledger has no such day, so its story cannot be checked")
        story = json.loads(path.read_text(encoding="utf-8"))
        fixed, reason = recheck(con, day, story)
        outcome = "withdrawn" if fixed is None else "unchanged" if fixed is story else "corrected"
        report.append({"date": day, "archetype": story["archetype"], "repo": story["repo"], "outcome": outcome, "reason": reason})
        if fixed is None:
            entry.update(id=None, archetype="none", repo="", title="Story withdrawn", held_reason=f"withdrawn:{reason}")
        if not write or fixed is story:
            continue
        if fixed is None:
            path.unlink()
        else:
            publish._dump(path, fixed)
    if write:
        publish._dump(index_path, index)
        latest_path = archive / "latest.json"
        latest = json.loads(latest_path.read_text(encoding="utf-8"))
        newest = next((e for e in index["stories"] if e["date"] == latest["date"]), None)
        if newest and newest["id"] != latest["story_id"]:
            latest.update(story_id=newest["id"], held_reason=newest["held_reason"])
            publish._dump(latest_path, latest)
        publish._dump(archive / "history.json", {"days": run._history(con, latest["date"])})
    return report


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--archive", type=Path, required=True)
    ap.add_argument("--write", action="store_true")
    a = ap.parse_args(argv)
    con = duckdb.connect()
    ledger.attach(con)
    for line in correct(con, a.archive, a.write):
        print(json.dumps(line))


if __name__ == "__main__":
    main()
