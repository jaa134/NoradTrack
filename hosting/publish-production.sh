#!/usr/bin/env bash
# Publish the checked site with the latest validated orbit data.
set -euo pipefail

release="$PWD/.output/public"
source_commit=$(git rev-parse HEAD)
if [[ $source_commit != "${GITHUB_SHA:?Missing source commit}" ]]; then
  echo "::error::The checkout differs from the tested commit." >&2
  exit 1
fi
node hosting/verify-release.mjs "$release"

work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

# An absent branch is expected once. A failed lookup must stop the release.
existing=$(git ls-remote origin refs/heads/production)
previous=""
if [[ -n $existing ]]; then
  git fetch --no-tags --depth=1 origin refs/heads/production
  previous=$(git rev-parse FETCH_HEAD)
  if git cat-file -e "$previous:package.json" 2>/dev/null; then
    echo "::error::The production branch contains source code. Review it before publishing." >&2
    exit 1
  fi
  # Hostinger replaces the whole directory. Its cron job can have newer data
  # than both the last Git release and the fixed snapshot used by Playwright.
  if [[ -n ${LIVE_CATALOG_URL:-} ]]; then
    git show "$previous:data/active.csv" > "$work/previous.csv"
    if ! curl --fail --silent --show-error --compressed --max-time 25 --retry 1 \
      --header 'Cache-Control: no-cache' --output "$work/live.csv" "$LIVE_CATALOG_URL"; then
      echo "::warning::Live catalog unavailable. Checking the previous release instead."
      rm -f "$work/live.csv"
    fi
    php hosting/prepare-catalog.php "$release/data/active.csv" "$work/previous.csv" "$work/live.csv"
  fi
fi

# An empty index keeps source files out and drops obsolete generated assets.
git_dir=$(git rev-parse --absolute-git-dir)
tree=$(
  export GIT_INDEX_FILE="$work/index" GIT_DIR="$git_dir" GIT_WORK_TREE="$release"
  cd "$release"
  git read-tree --empty
  git -c core.autocrlf=false add --force --all -- .
  git write-tree
)

latest=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
if [[ $source_commit != "$latest" ]]; then
  echo "::error::A newer commit is on main. Publish its verified build instead." >&2
  exit 1
fi
if [[ -n $previous && $(git rev-parse "$previous^{tree}") == "$tree" ]]; then
  echo "The verified site is already on production."
  exit 0
fi

# A root commit bootstraps production. Subsequent releases are fast-forwards.
args=("$tree")
if [[ -n $previous ]]; then args+=(-p "$previous"); fi
commit=$(git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
  commit-tree "${args[@]}" -m "Publish NoradTrack ${source_commit:0:7}" -m "Source: $source_commit")
git push origin "$commit:refs/heads/production"
echo "Published $commit to production."
if [[ -z $previous ]]; then
  echo "Connect Hostinger to the new production branch. Live verification starts on the next publish."
  if [[ -n ${GITHUB_OUTPUT:-} ]]; then echo "first_release=true" >> "$GITHUB_OUTPUT"; fi
  if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then
    echo 'The first release is ready. [Connect Hostinger to production](https://github.com/jaa134/NoradTrack/blob/main/hosting/README.md). Live verification starts on the next publish.' >> "$GITHUB_STEP_SUMMARY"
  fi
fi
