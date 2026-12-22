"""The publish step force-pushes, so the restore step must stop unless it is sure what the branch holds."""
import os, subprocess
from pathlib import Path
import pytest

SCRIPT = Path(__file__).resolve().parents[1] / ".github" / "scripts" / "restore-data.sh"


@pytest.mark.parametrize(("git_exit", "expected", "said"), [(2, 0, "first run"), (128, 1, "could not reach"), (1, 1, "could not reach")])
def test_only_a_confirmed_missing_branch_counts_as_a_first_run(tmp_path, git_exit, expected, said):
    fake = tmp_path / "git"
    fake.write_text(f"#!/bin/sh\nexit {git_exit}\n"); fake.chmod(0o755)
    r = subprocess.run(["bash", str(SCRIPT)], cwd=tmp_path, capture_output=True, text=True,
                       env={**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}"})
    assert r.returncode == expected and said in r.stdout
    assert not (tmp_path / "site").exists()
