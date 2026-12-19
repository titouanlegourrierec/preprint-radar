"""Dependabot's pull requests merge once CI passed, but for a major version (OPS-16)."""

import os
import shutil
import subprocess
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[2]
SCRIPT = ROOT / ".github" / "scripts" / "dependabot-merge.sh"
WORKFLOW = ROOT / ".github" / "workflows" / "dependabot-merge.yml"
BASH = shutil.which("bash")
pytestmark = pytest.mark.skipif(BASH is None, reason="needs bash")

REPO = "owner/preprint-radar"
SHA = "0123abc"
BRANCH = "dependabot/npm_and_yarn/web/web-9ae52306d6"

# Stands in for the GitHub CLI: answers the script's three questions from the environment
# and records the commands that act (a merge, a dispatch), one per line.
FAKE_GH = """#!/bin/sh
case "$*" in
  *"/pulls --jq"*) printf '%s\\n' "$FAKE_PULL" ;;
  *"--jq .commit.message"*) cat "$FAKE_MESSAGE" ;;
  *"/commits/"*) printf '%s\\n' "$FAKE_COMMIT" ;;
  *) printf '%s\\n' "$*" >> "$FAKE_ACTED"; exit "${FAKE_MERGE_STATUS:-0}" ;;
esac
"""

UPDATES = """build(deps): Bump the web group in /web with 2 updates

Updates `preact` from 11.2.0 to 11.3.0

---
updated-dependencies:
- dependency-name: preact
  dependency-version: 11.3.0
  dependency-type: direct:production
  update-type: version-update:semver-minor
  dependency-group: web
- dependency-name: vite
  dependency-version: 8.4.1
  dependency-type: direct:development
  update-type: version-update:semver-patch
  dependency-group: web
...
"""


@dataclass(frozen=True)
class Outcome:
    returncode: int
    log: str
    acted: list[str]


@pytest.fixture
def merge(tmp_path: Path) -> Callable[..., Outcome]:
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    (bin_dir / "gh").write_text(FAKE_GH, encoding="utf-8")
    (bin_dir / "gh").chmod(0o755)
    message = tmp_path / "message"
    acted = tmp_path / "acted"

    def run(
        *,
        pull: str = f"32 dependabot[bot] {REPO} main {SHA} {BRANCH}",
        commit: str = "dependabot[bot] true",
        text: str = UPDATES,
        merge_status: int = 0,
    ) -> Outcome:
        assert BASH is not None
        message.write_text(text, encoding="utf-8")
        env = {
            **os.environ,
            "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
            "GITHUB_REPOSITORY": REPO,
            "HEAD_SHA": SHA,
            "FAKE_PULL": pull,
            "FAKE_COMMIT": commit,
            "FAKE_MESSAGE": str(message),
            "FAKE_ACTED": str(acted),
            "FAKE_MERGE_STATUS": str(merge_status),
        }
        # A fixed script, no arguments.
        result = subprocess.run([BASH, str(SCRIPT)], env=env, capture_output=True, text=True, check=False)  # noqa: S603
        lines = acted.read_text(encoding="utf-8").splitlines() if acted.exists() else []
        return Outcome(result.returncode, result.stdout + result.stderr, lines)

    return run


def test_minor_and_patch_updates_merge_and_the_site_deploys(merge: Callable[..., Outcome]) -> None:
    outcome = merge()

    assert outcome.returncode == 0
    assert outcome.acted == [
        f"pr merge 32 --repo {REPO} --squash --match-head-commit {SHA} --delete-branch",
        f"workflow run deploy.yml --repo {REPO} --ref main",
    ]
    assert "::notice title=Merged::#32 (minor,patch updates) merged after CI passed" in outcome.log


def test_other_ecosystems_merge_without_a_deploy(merge: Callable[..., Outcome]) -> None:
    outcome = merge(pull=f"31 dependabot[bot] {REPO} main {SHA} dependabot/uv/python-413cffd294")

    assert outcome.acted == [f"pr merge 31 --repo {REPO} --squash --match-head-commit {SHA} --delete-branch"]


@pytest.mark.parametrize(
    ("options", "reason"),
    [
        ({"pull": ""}, f"no open pull request at {SHA}"),
        ({"pull": f"7 someone {REPO} main {SHA} {BRANCH}"}, "#7 was opened by someone, not Dependabot"),
        (
            {"pull": f"7 dependabot[bot] fork/preprint-radar main {SHA} {BRANCH}"},
            "#7 comes from fork/preprint-radar",
        ),
        ({"pull": f"7 dependabot[bot] {REPO} data {SHA} {BRANCH}"}, "#7 goes into data, not main"),
        (
            {"pull": f"7 dependabot[bot] {REPO} main 9999fff {BRANCH}"},
            f"#7 moved on to 9999fff since CI passed on {SHA}",
        ),
        (
            {"commit": "dependabot[bot] false"},
            f"{SHA} is not a commit Dependabot signed (dependabot[bot] false)",
        ),
        ({"commit": "someone true"}, f"{SHA} is not a commit Dependabot signed (someone true)"),
        ({"text": "build(deps): Bump something\n"}, "#32 lists no update types"),
        (
            {"text": UPDATES.replace("semver-patch", "semver-major")},
            "#32 updates a major version: review it",
        ),
        (
            {"text": UPDATES.replace("version-update:semver-patch", "version-update:semver-premajor")},
            "#32 has an unknown update type (premajor)",
        ),
    ],
    ids=[
        "no pull request",
        "a person's",
        "a fork's",
        "not into main",
        "moved on",
        "unsigned",
        "not Dependabot's",
        "no types",
        "major",
        "unknown type",
    ],
)
def test_anything_else_is_left_for_a_review(
    merge: Callable[..., Outcome], options: dict[str, str], reason: str
) -> None:
    outcome = merge(**options)

    assert outcome.returncode == 0
    assert outcome.acted == []
    assert f"::notice title=Not merged::{reason}" in outcome.log


def test_a_refused_merge_fails_the_run(merge: Callable[..., Outcome]) -> None:
    # A conflict, or the branch moved: the run is red, the pull request waits.
    outcome = merge(merge_status=1)

    assert outcome.returncode == 1
    assert outcome.acted == [f"pr merge 32 --repo {REPO} --squash --match-head-commit {SHA} --delete-branch"]
    assert "::notice title=Merged::" not in outcome.log


def test_the_workflow_runs_after_ci_from_main_without_the_pull_requests_code() -> None:
    text = WORKFLOW.read_text(encoding="utf-8")

    assert "workflow_run:\n" in text.replace(" # zizmor: ignore[dangerous-triggers]", "")
    assert "workflows: [CI]" in text
    assert "github.event.workflow_run.conclusion == 'success'" in text
    assert "permissions: {}" in text
    # Only the scripts of main, and no credentials kept.
    assert "sparse-checkout: .github/scripts" in text
    assert "persist-credentials: false" in text
    assert "ref:" not in text
