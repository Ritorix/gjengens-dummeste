#!/usr/bin/env bash
set -euo pipefail

# Always evaluate a committed tree. For a PR, HEAD is GitHub's test merge
# and its first parent is the target branch, just like a regular merge.
channel=${1:?Expected main, dev or pr}
if [[ $channel == dev ]]; then
  echo "dev-$(git rev-parse --short=12 HEAD)"
  exit 0
fi

if [[ $(git rev-parse --is-shallow-repository) == true ]]; then
  echo "Full Git history is required for release numbering." >&2
  exit 1
fi

base=$(git show HEAD:VERSION)
if [[ ! $base =~ ^v1\.(0|[1-9][0-9]{0,5})\.0$ ]]; then
  echo "VERSION must be a v1 minor baseline, for example v1.1.0." >&2
  exit 1
fi
minor=${BASH_REMATCH[1]}
baseline=$(git log -1 --first-parent --format=%H -- VERSION)
if previous=$(git show "$baseline^1:VERSION" 2>/dev/null); then
  if [[ ! $previous =~ ^v1\.([0-9]+)\.0$ ]] || (( minor <= BASH_REMATCH[1] )); then
    echo "A new VERSION must increase the minor number." >&2
    exit 1
  fi
fi
patch=$(git rev-list --first-parent --count "$baseline..HEAD")
version="v1.$minor.$patch"

case "$channel" in
  main) echo "$version" ;;
  pr)
    [[ ${2:-} =~ ^[1-9][0-9]*$ ]] || { echo "Missing PR number" >&2; exit 1; }
    echo "$version-pr.$2"
    ;;
  *) echo "Unknown channel: $channel" >&2; exit 1 ;;
esac
