#!/usr/bin/env bash
# Drop old versions of the robot data (site/data, state) from git history so the repo stops growing.
# Code history is kept; only the current data snapshot stays. Luca approved this on 2026-12-06.
# Run from a fresh full clone of main, with push rights, while no data run is in progress:
#   bash docs/trim_history.sh            (dry run: shows sizes)
#   bash docs/trim_history.sh --push     (rewrites history and force-pushes main)
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
git fetch -q origin main && git checkout -q main && git reset -q --hard origin/main
echo "before: $(git count-objects -vH | grep size-pack)"
before=$(git rev-parse HEAD); tree=$(git rev-parse "HEAD^{tree}")
snap=$(mktemp -d); cp -r site/data "$snap/data"; cp -r state "$snap/state"
pip install -q git-filter-repo >/dev/null 2>&1 || python3 -m pip install -q --user git-filter-repo
url=$(git remote get-url origin)
python3 -m git_filter_repo --path site/data --path state --invert-paths --force --quiet
git remote add origin "$url" 2>/dev/null || git remote set-url origin "$url"
rm -rf site/data state; cp -r "$snap/data" site/data; cp -r "$snap/state" state
git add site/data state
git -c user.name=black-terminal-bot -c user.email=actions@users.noreply.github.com commit -q -m "data: snapshot after history trim (old data versions dropped)"
[ "$(git rev-parse "HEAD^{tree}")" = "$tree" ] || { echo "ERROR: files differ from before the trim"; exit 1; }
git reflog expire --expire=now --all && git gc -q --prune=now
echo "after:  $(git count-objects -vH | grep size-pack)"
if [ "${1:-}" = "--push" ]; then
  git fetch -q origin main
  [ "$(git rev-parse origin/main)" = "$before" ] || { echo "main moved during the trim; run again"; exit 1; }
  git push --force-with-lease=main:"$before" origin main
  echo "pushed"
fi
