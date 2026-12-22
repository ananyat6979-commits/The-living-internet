#!/usr/bin/env bash
# Restore the published archive before a run. The publish step force-pushes the data branch, so
# "the branch does not exist" and "we could not ask" must never be confused.
set -euo pipefail

rc=0
git ls-remote --exit-code --heads origin data >/dev/null || rc=$?
case "$rc" in
  0)
    git fetch --depth=1 origin data
    mkdir -p site/public/data
    git --work-tree=site/public/data checkout FETCH_HEAD -- .
    git reset -q
    echo "restored $(find site/public/data -name '*.json' | wc -l) files"
    ;;
  2) echo "no data branch yet (first run)" ;;   # git's documented code for "no matching refs"
  *) echo "::error::could not reach the data branch (git exit $rc); stopping before anything is overwritten"; exit 1 ;;
esac
