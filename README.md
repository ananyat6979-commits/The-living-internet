# The Living Internet

A daily record of public activity on GitHub, set like a telephone directory. A scheduled pipeline processes GH Archive data. The site lists the busiest repositories by name, in type that gets heavier with activity, and publishes at most one story a day about a repository that went quiet, came back, surged or was copied many times. Each counted sentence in a story opens to show how it was counted.

## Start here

| If you want to… | Open |
| --- | --- |
| See it running | [The live site](https://ananyat6979-commits.github.io/The-living-internet/) |
| Explore the site on your machine | [Local demo setup](#quick-start-windows-powershell-vs-code) |
| Inspect what a real day produces | [Published data](https://github.com/ananyat6979-commits/The-living-internet/tree/data) · [The first run that went public](https://github.com/ananyat6979-commits/The-living-internet/actions/runs/51177339577) |
| Trace a story from public events through to the interface | [Architecture](docs/architecture.md) · [Pipeline](pipeline) · [Frontend](site) |

## What is real, and what is not (read this first)

| | Status |
|---|---|
| Pipeline logic (ledger, detectors, claims, publish, pulse, store) | 56 Python tests, run on every pull request and before every update, on synthetic archive files and recorded input shapes. |
| Front-end (directory, record, day, hours, withdrawn stories, method) | 27 tests in jsdom. About 10 KB of gzipped JavaScript and two self-hosted fonts of 40 KB each. |
| Workflow | [Runs on GitHub](https://github.com/ananyat6979-commits/The-living-internet/actions/workflows/update-and-deploy.yml) by schedule, usually two to four times a day, and publishes the site. Live since 22 December 2026. |
| Real GH Archive data | The site and the [`data` branch](https://github.com/ananyat6979-commits/The-living-internet/tree/data) hold only real data, recorded since 24 September 2026. Daily stories require a complete, valid day. |
| Visual design in a real browser | Checked in Chromium at 390, 768 and 1440 pixels wide, in light and dark, with the published data of 21 December 2026. Not checked in Safari or Firefox. |
| Demo data | Produced by the real pipeline from invented input, and stamped `synthetic: true`. The UI shows a banner; CI refuses to deploy it. |

## Quick start (Windows PowerShell, VS Code)

Open the repository root, which contains `setup.ps1`, `site` and `pipeline`. Run the following in PowerShell.

```powershell
.\setup.ps1
.\.venv\Scripts\Activate.ps1
npm run dev
```

Open http://localhost:5173. `setup.ps1` picks the newest Python from 3.10 to 3.13 that you have installed, creates `.venv`, installs into it (never into your global Python), runs `npm ci` inside `site\`, and makes SYNTHETIC demo data.

Manual equivalent (use a version you actually have; `py --list` shows them):

```powershell
py -3.13 -m venv .venv ; .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
npm run setup                    # = npm --prefix site ci   (there is no package.json to install at the repo root itself)
npm run demo                     # SYNTHETIC data into site\public\data
npm run dev
python -m pytest -q              # pipeline tests
npm test                         # site tests (regenerate their own demo data; needs the venv active)
```

Troubleshooting:

- **`.\setup.ps1 is not recognized`**: you are in the wrong folder or have an old copy. `dir` should list `setup.ps1`.
- **`No suitable Python runtime found` for `py -3.12`**: you do not have 3.12. Use `setup.ps1`, or a version from `py --list`.
- **`Cannot find type definition file for 'node'`**: `npm ci` was never run inside `site\`. Run `npm run setup`, then in VS Code run *TypeScript: Restart TS Server*.
- **`ModuleNotFoundError: duckdb`** during `npm run demo` or `npm test`: activate the venv in that terminal first.

## Trying it on REAL GitHub data (do these in order)

The live site already runs on real data. On your own machine, start small. All commands run in the repo root with the venv active.

**1. One hourly file, about a minute. Writes nothing to the site.**

```powershell
python -m pipeline.check
```

It downloads one hour from two days ago, then prints what it sees: file size, parse accounting, event types (flagging any we don't know), whether repository-creation events still exist, bot-like share, the busiest repositories, and how concentrated they are by owner. It saves `work\check-<date>-12.json`. If anything looks wrong, that file is what I need. The size it prints tells you roughly what a full day costs (about 24 times that).

**2. One full real day.**

```powershell
python -m pipeline.run --date 2026-09-22      # use a date at least 2 days ago
```

This REPLACES the demo data in `site\public\data` with real data (`synthetic: false`) and builds your local ledger in `state\`. With one day of record the site will say "Still learning what normal looks like". That is correct, not a bug. Restore the demo any time with `npm run demo`.

**3. Enough history for stories to begin (14 days minimum).**

```powershell
python -m pipeline.run --backfill 13          # yesterday plus 13 earlier days; days already in state\ are skipped
```

Each day is 24 downloads, so this takes a while. A day with a missing hour is held and reported, never half-published. Re-run the same command to retry.

Your local ledger (`state\`) is not shared with GitHub Actions. For the live site, let the workflow do its own backfill (`backfill_days = 30`) rather than uploading yours.

## Running your own copy (free)

1. Push to a **public** GitHub repo (Actions and Pages are free for public repos).
2. **Settings → Pages → Source: GitHub Actions.**
3. **Actions → update-and-deploy → Run workflow**, with `backfill_days = 30`. This seeds the ledger so stories can begin. Until the ledger holds `ledger_min_coverage_days` (14) days the site says *"Still learning what normal looks like"* instead of guessing. The first backfill downloads 30 days × 24 hourly files and may take hours; the job allows ~5.5.
4. From then on it runs itself: the daily story at 05:17 UTC (retrying at later slots if an hour was missing) and a pulse roughly every 6 hours.

Dependabot proposes updates to the workflow's actions and the site's packages.

## How it stays honest

- **One immutable chain:** GH Archive file → SHA-256 → DuckDB → ledger → detector → **claim** → story → browser. The UI cannot invent a fact. It has no hard-coded metrics, and `Math.random` is never used for anything semantic.
- **Claims:** every sentence is a typed claim (`observed`, `derived`, `interpretation`, `unknown`) with evidence attached. The compiler *rejects* wording the stream cannot support: "commits", "merged", "decided", "abandoned", "collaborated", place names, "midnight". These are tested.
- **Receipts:** each story ships real GitHub event ids with the archive file and hash each lives in, so a sceptic can `zcat | grep` them. Account names are not published.
- **Fail closed:** a day publishes only if all 24 hourly files are present, gzip-valid and >99% parseable. Otherwise the previous state stays live and says so. Failed updates never replace good ones.
- **Silence is measured:** the ledger keeps every repo-day, so "N observed-silent days" is a query. Days before our record began, and days missing from it, are *unknown*, never zero; the baseline and the silence count use observed days only. A baseline starts on the day a repository was first seen, and it needs 14 recorded days before anything is called unusual.
- **A changed feed is not a story:** all 24 files can arrive while the archive itself carries far fewer events. If the day's total is outside 0.5 to 2 times the recorded median, no story is chosen and the page says why.
- **Automation is not a human moment:** repos dominated by one account, or where every name looks like a bot, are recorded but never chosen as the day's story, and never listed among the repositories that went quiet.
- **Old stories follow new rules:** when a rule or a wording changes, `ENGINE_VERSION` is raised and the next run checks every published story again (`pipeline.correct_archive`). A story that no longer passes is withdrawn with its reason. A day that was recorded late is taken into account at that moment, not before.
- **No fake liveness:** the pulse reports missing hours as `partial`; if there is nothing, it says `unavailable`. GH Archive lags by hours, and the UI says "a few hours ago".

## What "automatic" means

The live site updates on its own. The workflow asks for four runs a day, at 05:17, 11:47, 17:47 and 23:47 UTC. Every run adds the newest complete day, retries days that are still missing and refreshes the pulse. GitHub treats these times as a request: in the four weeks to 22 December 2026 it started 75 of about 110 runs, often several hours late. It also switches schedules off in a public repository after 60 days without activity.

Running `pipeline.run` on your own machine is always manual: it processes the days you ask for and stops. `python -m pipeline.check` uses the day before yesterday unless you pass `--date`, and prints the date it used.

## Known limits (deliberate honesty)

- **GitHub trimmed public event payloads on 2025-10-07** (commit summaries, PR merge details). The pipeline counts *events*, not commits. Whether repository-creation events are still emitted is **measured every day** (`status.json → birth_signal`); if absent, stories say "first seen in our record", not "created".
- **The record starts the day the pipeline first ran.** There is no 2011 here. The list of repositories that went quiet needs 90 days of silence, so it opens about three months in. The directory keeps 14 days. Depth grows daily, which is the point.
- **Storage:** the ledger averaged 3.4 MB a day over its first 84 recorded days, about 1.2 GB a year. It lives in a GitHub Release (durable) plus Actions cache (fast).
- **Actions cache** is evictable; on a miss the runner re-pulls the ledger from the Release. Push failure is fatal by design.
- **Statistics:** the percentile is the share of *other* repositories in the same activity band *that day* with fewer events, and it needs at least 20 of them; this searches hundreds of thousands of candidates, so "unusual" is an editorial threshold, not a p-value. The page lists the thresholds.
- **Not built:** per-actor trajectories ("Show me someone"), topic classification, and a real-browser visual regression suite. I removed rather than faked them; a re-identification risk in trajectories needs a privacy design first.
- **Newcomers:** names that advertise cracks, cheats or money bots are never featured. That is a short word list, so it catches the obvious ones only.
- **Accessibility:** every name in the directory is a real button and the page can be searched as text; native `<details>`, a slider for the days, focus rings, `prefers-reduced-motion`, text labels on every state. Not audited with a screen reader.

## Layout

```
pipeline/   source.py ingest.py ledger.py detect.py claims.py stories.py
            world.py publish.py pulse.py store.py run.py demo.py synth.py
tests/      offline pipeline tests
site/       Vite + strict TypeScript, no runtime dependencies, ~10 KB JS
  src/lib/  directory.ts (the names) charts.ts dayview.ts held.ts format.ts data.ts dom.ts
.github/    update-and-deploy.yml  dependabot.yml
```

Data is the evidence. The story is what the visitor discovers.

## License

Code: Apache-2.0, see [LICENSE](LICENSE). Event data comes from [GH Archive](https://www.gharchive.org/) and stays under its own terms.
