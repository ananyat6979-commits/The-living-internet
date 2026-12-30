import json

from conftest import TARGET, backfill, fake_source
from pipeline import correct_archive, ingest, ledger, run

DAY = TARGET.isoformat()


def _published(env):
    backfill(env)
    run.process_day(DAY, fake_source(env, DAY), out=env["out"])
    con = ingest.connect()
    ledger.attach(con)
    return con


def _read(env, name):
    return json.loads((env["out"] / name).read_text(encoding="utf-8"))


def _entry(env):
    return next(e for e in _read(env, "stories/index.json")["stories"] if e["date"] == DAY)


def test_a_story_that_meets_the_rules_is_left_alone(env):
    con = _published(env)
    before = _read(env, f"stories/{DAY}.json")
    assert [r["outcome"] for r in correct_archive.correct(con, env["out"], write=True)] == ["unchanged"]
    assert _read(env, f"stories/{DAY}.json") == before


def test_a_story_with_wrong_numbers_is_rewritten_with_a_note(env):
    con = _published(env)
    path = env["out"] / f"stories/{DAY}.json"
    before = json.loads(path.read_text(encoding="utf-8"))
    path.write_text(json.dumps({**before, "claims": [{**c, "text": "Wrong."} for c in before["claims"]]}), encoding="utf-8")
    assert [r["outcome"] for r in correct_archive.correct(con, env["out"], write=True)] == ["corrected"]
    after = _read(env, f"stories/{DAY}.json")
    assert after.pop("correction") and after == before and _entry(env)["id"] == before["id"]


def test_days_we_never_recorded_are_unknown_on_the_chart_not_zero(env):
    con = _published(env)
    path = env["out"] / f"stories/{DAY}.json"
    before = json.loads(path.read_text(encoding="utf-8"))
    zeroed = [{**p, "e": p["e"] or 0} for p in before["series"]]
    assert zeroed != before["series"]
    path.write_text(json.dumps({**before, "series": zeroed}), encoding="utf-8")
    assert [r["outcome"] for r in correct_archive.correct(con, env["out"], write=True)] == ["corrected"]
    after = _read(env, f"stories/{DAY}.json")
    assert after.pop("correction") == correct_archive.CHART_NOTE and after == before
    assert [r["outcome"] for r in correct_archive.correct(con, env["out"], write=True)] == ["unchanged"]


def test_a_story_that_fails_the_rules_is_withdrawn_with_its_reason(env):
    con = _published(env)
    path = env["out"] / f"stories/{DAY}.json"
    story = {**json.loads(path.read_text(encoding="utf-8")), "archetype": "growth", "repo_id": 11}      # steady/lib never spiked
    path.write_text(json.dumps(story), encoding="utf-8")

    report = correct_archive.correct(con, env["out"], write=False)
    assert report[0]["outcome"] == "withdrawn" and path.exists() and _entry(env)["id"]

    correct_archive.correct(con, env["out"], write=True)
    entry, latest = _entry(env), _read(env, "latest.json")
    assert not path.exists() and entry["id"] is None and entry["held_reason"].startswith("withdrawn:The repository did not stand out")
    assert latest["story_id"] is None and latest["held_reason"] == entry["held_reason"]


def test_a_first_seen_story_is_withdrawn_when_a_later_day_shows_it_earlier(env):
    con = _published(env)
    path = env["out"] / f"stories/{DAY}.json"
    path.write_text(json.dumps({**json.loads(path.read_text(encoding="utf-8")), "archetype": "newcomer", "repo_id": 11}), encoding="utf-8")
    assert correct_archive.correct(con, env["out"], write=False)[0]["reason"].endswith("had appeared before.")


def test_days_recorded_later_are_added_to_the_chart_and_the_note_says_so(env):
    con = _published(env)
    path = env["out"] / f"stories/{DAY}.json"
    before = json.loads(path.read_text(encoding="utf-8"))
    path.write_text(json.dumps({**before, "series": [{**p, "e": None} if p["d"] == "2026-09-01" else p for p in before["series"]]}), encoding="utf-8")
    correct_archive.correct(con, env["out"], write=True)
    after = _read(env, f"stories/{DAY}.json")
    assert after.pop("correction") == correct_archive.FILLED_NOTE and after == before


def test_the_archive_is_checked_once_after_the_rules_change(env):
    assert not correct_archive.rules_changed(env["out"])                    # nothing published yet
    con = _published(env)
    assert not correct_archive.rules_changed(env["out"])
    status, quiet = env["out"] / "status.json", env["out"] / "graveyard.json"
    good = _read(env, "graveyard.json")
    status.write_text(json.dumps({**_read(env, "status.json"), "engine_version": "0.9.0"}), encoding="utf-8")
    quiet.write_text(json.dumps({"date": DAY, "rows": []}), encoding="utf-8")
    assert correct_archive.rules_changed(env["out"])
    correct_archive.correct(con, env["out"], write=True)
    assert not correct_archive.rules_changed(env["out"]) and _read(env, "graveyard.json") == good and good["rows"]
