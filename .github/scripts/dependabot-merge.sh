#!/usr/bin/env bash
# Merges a Dependabot pull request once CI passed on it, unless it updates a major version
# (OPS-16): minor and patch updates arrive grouped (.github/dependabot.yml) and CI tests
# them end to end; a major waits for a review.
#
# Run by dependabot-merge.yml on CI's completion (`workflow_run`, since a workflow that
# Dependabot triggers gets a read-only token). Nothing of the pull request runs: only its
# metadata is read, and trusted only when GitHub vouches for it. The pull request must be
# open, opened by Dependabot from a branch of this repository into main, at the commit CI
# tested; that commit must be Dependabot's and signed (GitHub verified), and its message
# list the updates (Dependabot's `updated-dependencies` block), none of them major.
#
# A merge made with the workflow's token triggers no other workflow: an update of the site's
# packages dispatches *Deploy site*, which a push of web/ would have run.
#
# Usage: dependabot-merge.sh, with GH_TOKEN (contents and pull-requests: write, actions: write),
# GITHUB_REPOSITORY and HEAD_SHA (the commit CI passed on).
set -euo pipefail

BOT="dependabot[bot]"
repo=$GITHUB_REPOSITORY
sha=$HEAD_SHA

skip() {
  echo "::notice title=Not merged::$1"
  exit 0
}

# The open pull request of that commit: number, author, head repository, base, head commit, branch.
pull=$(gh api "repos/$repo/commits/$sha/pulls" \
  --jq '[.[] | select(.state == "open")][0] // empty | "\(.number) \(.user.login) \(.head.repo.full_name) \(.base.ref) \(.head.sha) \(.head.ref)"')
[ -n "$pull" ] || skip "no open pull request at $sha"
read -r number author head_repo base head_sha branch <<<"$pull"
[ "$author" = "$BOT" ] || skip "#$number was opened by $author, not Dependabot"
[ "$head_repo" = "$repo" ] || skip "#$number comes from $head_repo"
[ "$base" = main ] || skip "#$number goes into $base, not main"
[ "$head_sha" = "$sha" ] || skip "#$number moved on to $head_sha since CI passed on $sha"

commit=$(gh api "repos/$repo/commits/$sha" --jq '"\(.author.login // "") \(.commit.verification.verified)"')
[ "$commit" = "$BOT true" ] || skip "$sha is not a commit Dependabot signed ($commit)"

types=$(gh api "repos/$repo/commits/$sha" --jq .commit.message |
  sed -n 's/^ *update-type: *version-update:semver-\([a-z]*\) *$/\1/p' | sort -u | paste -sd, -)
[ -n "$types" ] || skip "#$number lists no update types"
for type in ${types//,/ }; do
  case $type in
    minor | patch) ;;
    major) skip "#$number updates a major version: review it" ;;
    *) skip "#$number has an unknown update type ($type)" ;;
  esac
done

# --match-head-commit: GitHub refuses if the branch moved since, so only what CI tested merges.
# --delete-branch: the repository keeps merged branches, four of them by 2026-12-19; with
# --repo, gh deletes GitHub's only, the checkout holding none.
gh pr merge "$number" --repo "$repo" --squash --match-head-commit "$sha" --delete-branch
echo "::notice title=Merged::#$number ($types updates) merged after CI passed"
case $branch in
  dependabot/npm_and_yarn/*) gh workflow run deploy.yml --repo "$repo" --ref main ;;
esac
