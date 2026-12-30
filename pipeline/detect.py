"""Candidate generation. Pure SQL over the ledger; returns plain dict rows.

Every detector answers ONE question and returns the *measurements*, not prose.
Prose is produced later by the claim compiler, and only from these measurements.

Key correctness properties
--------------------------
* Silence is real: the baseline is computed over every calendar day in the window with
  missing repo-days counted as 0 (not skipped).
* A repo's baseline starts on the day we first saw it. The days before that are not silence: the
  repo may not have existed. It needs enough recorded days since then before we judge it.
* Percentile is computed against the OTHER repos of comparable scale that day (same log10 event band),
  not against all repos, and a repo below METHOD.min_percentile is never a growth story. "Unusual for a repo like this", not "bigger than a tiny repo".
"""
from __future__ import annotations
import duckdb
from .config import METHOD as M


def cov_expr(day: str) -> str:
    """Number of distinct ledger days actually observed inside the baseline window.
    A baseline mean never divides by a fixed window length: days we never observed are
    unknown, not zero. (Days we observed with no rows for a repo ARE zero, from the day we first saw it.)"""
    return (f"(SELECT count(DISTINCT day) FROM ledger WHERE day < CAST('{day}' AS DATE) "
            f"AND day >= CAST('{day}' AS DATE) - {M.baseline_days})")


def _observed_days_cte() -> str:
    """Observed ledger days, numbered in order. The difference between two numbers counts observed days
    only, so a day we never recorded is unknown and never adds to a silence."""
    return "observed AS (SELECT day, row_number() OVER (ORDER BY day) AS n FROM (SELECT DISTINCT day FROM ledger))"


def baseline_divisor(con, day: str) -> int:
    return int(con.execute(f"SELECT {cov_expr(day)}").fetchone()[0])


def _base_cte(day: str) -> str:
    """window stats per repo over the baseline window BEFORE `day`, silence counted as zero."""
    return f"""
    WITH today AS (
        SELECT * FROM ledger WHERE day = CAST('{day}' AS DATE)
    ),
    win AS (
        SELECT repo_id,
               sum(events)                                  AS win_events,
               count(*)                                     AS active_days,
               max(events)                                  AS peak_events,
               max(day)                                     AS last_active_day
        FROM ledger
        WHERE day <  CAST('{day}' AS DATE)
          AND day >= CAST('{day}' AS DATE) - {M.baseline_days}
        GROUP BY repo_id
    ),
    {_observed_days_cte()},
    first_seen AS (
        SELECT repo_id, min(day) AS first_day FROM ledger
        WHERE day <= CAST('{day}' AS DATE) AND repo_id IN (SELECT repo_id FROM today) GROUP BY repo_id
    ),
    span AS (   -- recorded days before `day`, inside the window and not earlier than the repo's first day
        SELECT f.repo_id, least({cov_expr(day)}, now.n - was.n) AS days,
               now.n - was.n < {cov_expr(day)}                  AS starts_at_first_seen
        FROM first_seen f JOIN observed was ON was.day = f.first_day
        JOIN observed now ON now.day = CAST('{day}' AS DATE)
    )
    """


def recorded_days_since_first_seen(con, repo_id: int, day: str) -> int:
    return int(con.execute(
        "SELECT count(DISTINCT day) FROM ledger WHERE day < CAST(? AS DATE) AND day >= (SELECT min(day) FROM ledger WHERE repo_id = ?)",
        [day, repo_id]).fetchone()[0])


def growth(con, day: str) -> list[dict]:
    """Repo is far above its own 28-day norm (silent days = 0), and above its size-peers."""
    q = _base_cte(day) + f"""
    , scored AS (
        SELECT t.repo_id, t.repo_name, t.events, t.actors, t.human_like_actors, t.top_actor_share,
               t.pushes, t.pull_requests, t.issues, t.comments, t.forks, t.stars, t.releases,
               COALESCE(w.win_events, 0) * 1.0 / greatest(p.days, 1)   AS baseline_mean,
               p.days                                                  AS baseline_days_used,
               p.starts_at_first_seen,
               COALESCE(w.active_days, 0)                                AS active_days,
               floor(log10(greatest(t.events,1)))                        AS band
        FROM today t JOIN span p USING (repo_id) LEFT JOIN win w USING (repo_id)
        WHERE t.events >= {M.min_events_today} AND t.actors >= {M.min_distinct_actors_today}
          AND {cov_expr(day)} >= {M.min_baseline_days_observed}
    ), ranked AS (
        SELECT *, count(*) OVER (PARTITION BY band) - 1               AS peer_n,
               rank() OVER (PARTITION BY band ORDER BY events) - 1    AS peers_below
        FROM scored
    )
    SELECT s.*,
           s.events / greatest(s.baseline_mean, 0.5)                    AS fold,
           s.events - s.baseline_mean                                   AS excess,
           s.peers_below * 1.0 / s.peer_n                               AS peer_percentile
    FROM ranked s
    WHERE s.active_days >= 3
      AND s.baseline_days_used >= {M.min_baseline_days_observed}
      AND s.peer_n >= {M.min_peers}
      AND s.peers_below >= {M.min_percentile} * s.peer_n
      AND s.events / greatest(s.baseline_mean, 0.5) >= {M.min_fold}
      AND s.events - s.baseline_mean >= {M.min_absolute_excess}
    ORDER BY excess DESC, s.repo_id LIMIT 60
    """
    return _rows(con, q)


def resurrection(con, day: str) -> list[dict]:
    """Active in the past, observed-silent for a long gap, active again today."""
    q = f"""
    WITH today AS (SELECT * FROM ledger WHERE day = CAST('{day}' AS DATE)),
    hist AS (
        SELECT repo_id,
               max(day) FILTER (WHERE day < CAST('{day}' AS DATE))              AS last_prior_day,
               count(*) FILTER (WHERE day < CAST('{day}' AS DATE))              AS prior_active_days,
               max(events) FILTER (WHERE day < CAST('{day}' AS DATE))           AS prior_peak,
               sum(events) FILTER (WHERE day < CAST('{day}' AS DATE))           AS prior_events,
               min(day)                                                         AS first_seen_day
        FROM ledger GROUP BY repo_id
    ),
    {_observed_days_cte()}
    SELECT t.repo_id, t.repo_name, t.events, t.actors, t.human_like_actors, t.top_actor_share,
           t.pushes, t.pull_requests, t.issues, t.comments, t.forks, t.stars, t.releases,
           h.last_prior_day, h.prior_active_days, h.prior_peak, h.prior_events, h.first_seen_day,
           now.n - was.n - 1 AS silent_days,
           date_diff('day', was.day, now.day) - (now.n - was.n) AS unobserved_days
    FROM today t JOIN hist h USING (repo_id)
    JOIN observed was ON was.day = h.last_prior_day
    JOIN observed now ON now.day = t.day
    WHERE now.n - was.n - 1 >= {M.resurrection_min_silent_days}
      AND h.prior_active_days >= {M.resurrection_min_prior_active_days}
      AND t.events >= {M.resurrection_min_events_today}
    ORDER BY silent_days DESC, t.events DESC, t.repo_id LIMIT 40
    """
    return _rows(con, q)


def graveyard(con, day: str) -> list[dict]:
    """Once meaningfully active, now observed-silent for a long time. (Shown in the Graveyard, never the daily story.)
    The list follows the stories: no repo where one account made most of the events, none without an account that
    looks human, and no name we do not feature. `top_actor_share` adds up each day's busiest account."""
    q = f"""
    WITH hist AS (
        SELECT repo_id, arg_max(repo_name, day) FILTER (WHERE repo_name IS NOT NULL) AS repo_name,   -- latest known name
               max(day) AS last_day, min(day) AS first_day,
               count(*) AS active_days, max(events) AS peak_events, sum(events) AS total_events,
               arg_max(day, events * 1000000 - CAST(epoch(day) / 86400 AS BIGINT)) AS peak_day,   -- ties: EARLIEST day, never arbitrary
               max(actors) AS peak_actors, max(human_like_actors) AS human_like_actors,
               sum(top_actor_share * events) / sum(events) AS top_actor_share
        FROM ledger WHERE day <= CAST('{day}' AS DATE) GROUP BY repo_id
    ),
    {_observed_days_cte()}
    SELECT hist.*, now.n - was.n AS silent_days
    FROM hist
    JOIN observed was ON was.day = hist.last_day
    CROSS JOIN (SELECT max(n) AS n FROM observed WHERE day <= CAST('{day}' AS DATE)) now
    WHERE peak_events >= {M.graveyard_min_peak_events}
      AND now.n - was.n >= {M.graveyard_min_silent_days}
      AND active_days >= 5
      AND top_actor_share < {M.max_top_actor_share} AND human_like_actors > 0
      AND NOT regexp_matches(repo_name, '{M.lure_name_pattern}', 'i')
    ORDER BY total_events DESC, repo_id LIMIT 40
    """
    return _rows(con, q)


def fork_burst(con, day: str) -> list[dict]:
    q = _base_cte(day) + f"""
    , base AS (
        SELECT l.repo_id, sum(l.forks) * 1.0 / any_value(p.days) AS fork_mean
        FROM ledger l JOIN span p USING (repo_id)
        WHERE l.day < CAST('{day}' AS DATE) AND l.day >= CAST('{day}' AS DATE) - {M.baseline_days}
        GROUP BY l.repo_id
    )
    SELECT t.repo_id, t.repo_name, t.events, t.actors, t.forks, t.top_actor_share, t.human_like_actors,
           COALESCE(b.fork_mean, 0) AS fork_mean,
           t.forks / greatest(COALESCE(b.fork_mean, 0), 0.5) AS fold
    FROM today t JOIN span p USING (repo_id) LEFT JOIN base b USING (repo_id)
    WHERE p.days >= {M.min_baseline_days_observed}
      AND t.forks >= {M.fork_min_forks}
      AND t.forks / greatest(COALESCE(b.fork_mean, 0), 0.5) >= {M.fork_min_fold}
    ORDER BY t.forks DESC, t.repo_id LIMIT 30
    """
    return _rows(con, q)


def newcomers(con, day: str) -> list[dict]:
    """Repos whose FIRST-ever ledger appearance is today AND show real activity.

    We deliberately do NOT call these "births" unless the repo-creation event is
    actually present (repo_creates>0). See `birth_signal_health` for why."""
    q = f"""
    WITH first_seen AS (SELECT repo_id, min(day) AS first_day FROM ledger GROUP BY repo_id)
    SELECT t.repo_id, t.repo_name, t.events, t.actors, t.human_like_actors, t.top_actor_share,
           t.pushes, t.pull_requests, t.issues, t.comments, t.forks, t.stars, t.repo_creates,
           (SELECT count(DISTINCT day) FROM ledger) AS ledger_days
    FROM ledger t JOIN first_seen f USING (repo_id)
    WHERE t.day = CAST('{day}' AS DATE) AND f.first_day = t.day
      AND t.events >= {M.min_events_today} AND t.actors >= {M.min_distinct_actors_today}
      AND NOT regexp_matches(t.repo_name, '{M.lure_name_pattern}', 'i')
    ORDER BY t.events DESC, t.repo_id LIMIT 40
    """
    return _rows(con, q)


def birth_signal_health(con, day: str) -> dict:
    """MEASURE whether repository-creation events are present in the data.

    A third-party source claims GitHub stopped emitting them after 2025-10-07; GitHub's own
    changelog does not say so. Rather than assume either, we measure it every day and the
    story engine adapts. This number is published in status.json."""
    r = con.execute(f"SELECT coalesce(sum(repo_creates),0), coalesce(sum(branch_creates),0), count(*) FROM ledger WHERE day = CAST('{day}' AS DATE)").fetchone()
    return {"repo_create_events": int(r[0]), "branch_create_events": int(r[1]), "repos_active": int(r[2]),
            "birth_signal_present": bool(r[0] > 0)}


def volume_check(con, day: str) -> dict:
    """Compare the day's total with the median recorded day. All 24 files can be present while GH Archive
    itself carries far fewer events; repositories then look silent or loud only because the feed changed."""
    events, median = con.execute(f"""
        WITH totals AS (SELECT day, sum(events) AS n FROM ledger
                        WHERE day <= CAST('{day}' AS DATE) AND day >= CAST('{day}' AS DATE) - {M.baseline_days} GROUP BY day)
        SELECT max(n) FILTER (WHERE day = CAST('{day}' AS DATE)), median(n) FILTER (WHERE day < CAST('{day}' AS DATE)) FROM totals
    """).fetchone()
    ratio = round(float(events) / float(median), 4) if events and median else None
    return {"events": int(events or 0), "median_events": int(median) if median else None, "ratio": ratio,
            "comparable": ratio is None or M.min_volume_ratio <= ratio <= M.max_volume_ratio}


def _rows(con, q):
    cur = con.execute(q)
    cols = [d[0] for d in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]
