#!/usr/bin/env bash
set -euo pipefail

script="$(git rev-parse --show-toplevel)/scripts/docker-version.sh"
repo=$(mktemp -d)
trap 'rm -rf "$repo"' EXIT
cd "$repo"
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.name "Version test"
git config user.email "test@example.invalid"
git config commit.gpgsign false

echo v1.0.0 > VERSION
git add VERSION
git commit -qm baseline
test "$(bash "$script" main)" = v1.0.0
git checkout -qb dev
git commit -qm first --allow-empty
git commit -qm second --allow-empty
test "$(bash "$script" dev)" = "dev-$(git rev-parse --short=12 HEAD)"
git checkout -q main
git merge --no-ff -qm release dev
test "$(bash "$script" pr 14)" = v1.0.1-pr.14
test "$(bash "$script" main)" = v1.0.1
git commit -qm patch --allow-empty
test "$(bash "$script" main)" = v1.0.2
echo v1.1.0 > VERSION
git commit -qam minor
test "$(bash "$script" main)" = v1.1.0
git commit -qm patch --allow-empty
test "$(bash "$script" main)" = v1.1.1
echo v1.0.0 > VERSION
git commit -qam downgrade
if bash "$script" main 2>/dev/null; then
  echo "Expected a downgrade to fail" >&2
  exit 1
fi
