"""API webhooks (.github/workflows/api-webhooks.yml) failed every run from 27 Nov 2026 with no message at all: when
the Supabase CLI couldn't read the service role key, `set -euo pipefail` stopped the script on that line, its error
went to /dev/null, and the explanation two lines further down never ran. These run the step's own script with a
pretend `supabase` and `curl` so the job always says why it stopped."""
import os
import stat
import subprocess
from pathlib import Path

import yaml

WORKFLOW = Path(__file__).resolve().parent.parent / ".github" / "workflows" / "api-webhooks.yml"


def _script():
    steps = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))["jobs"]["dispatch"]["steps"]
    return next(s["run"] for s in steps if s.get("name") == "Send what's due")


def _tool(folder, name, body):
    p = folder / name
    p.write_text("#!/bin/bash\n" + body + "\n", encoding="utf-8")
    p.chmod(p.stat().st_mode | stat.S_IEXEC)


def _run(tmp_path, supabase, curl_code="200"):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    _tool(bin_dir, "supabase", supabase)
    # writes the body to the -o file and prints the status code, like curl -s -o FILE -w '%{http_code}'
    _tool(bin_dir, "curl", 'while [ $# -gt 0 ]; do [ "$1" = -o ] && out=$2; shift; done\n'
                           'echo \'{"sent":1,"failed":0,"sweep":{}}\' > "$out"; printf ' + curl_code)
    env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "RUNNER_TEMP": str(tmp_path),
           "API_CRON_SECRET": "", "SUPABASE_ACCESS_TOKEN": "pretend", "PROJECT_REF": "abc"}
    return subprocess.run(["bash", "-e", "-c", _script()], env=env, capture_output=True, text=True, timeout=60)


def test_cli_failure_is_explained(tmp_path):
    r = _run(tmp_path, 'echo "Unauthorized: invalid access token" >&2; exit 1')
    assert r.returncode != 0
    assert "Couldn't read the service role key" in r.stdout
    assert "Unauthorized: invalid access token" in r.stdout


def test_answer_without_the_key_is_explained(tmp_path):
    r = _run(tmp_path, 'echo \'{"message":"something new"}\'')
    assert r.returncode != 0
    assert "Couldn't read the service role key" in r.stdout
    assert "something new" not in r.stdout  # the CLI's answer is never printed: it can hold keys


def test_key_read_sends_whats_due(tmp_path):
    r = _run(tmp_path, 'echo \'[{"name":"anon","api_key":"a"},{"name":"service_role","api_key":"s3cret"}]\'')
    assert r.returncode == 0, r.stdout + r.stderr
    assert '"sent":1' in r.stdout
    assert "s3cret" not in r.stdout.replace("::add-mask::s3cret", "")


def test_function_not_deployed_still_stops_without_failing(tmp_path):
    r = _run(tmp_path, 'echo \'[{"name":"service_role","api_key":"s"}]\'', curl_code="404")
    assert r.returncode == 0
    assert "isn't deployed yet" in r.stdout
