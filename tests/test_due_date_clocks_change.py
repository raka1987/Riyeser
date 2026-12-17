"""Choosing a customer on a new invoice fills in the due date: the invoice's date plus the customer's terms
(plusDays in riyeser/static/app.js). Where the clocks go forward in between, it used to be a day early."""
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

APP_JS = (Path(__file__).resolve().parents[1] / "riyeser/static/app.js").read_text(encoding="utf-8")
CASES = [["2026-09-20", 30, "2026-10-20"],   # clocks go forward: New Zealand 27 Sep, Australia 4 Oct 2026
         ["2026-03-15", 30, "2026-04-14"],   # UK 29 Mar (and Australia's go back, 5 Apr)
         ["2026-03-01", 30, "2026-03-31"],   # US 8 Mar
         ["2026-10-20", 30, "2026-11-19"],   # UK and US go back
         ["2026-12-17", 30, "2027-01-16"], ["2028-02-15", 14, "2028-02-29"], ["2026-09-20", 0, "2026-09-20"]]


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
@pytest.mark.parametrize("tz", ["Australia/Adelaide", "Pacific/Auckland", "Europe/London", "America/New_York",
                                "Pacific/Fiji", "UTC"])
def test_due_date_is_the_terms_after_the_invoice_date(tz):
    js = re.search(r"const plusDays = .*;", APP_JS).group(0)
    out = subprocess.run(["node", "-e", f"{js}console.log(JSON.stringify({json.dumps(CASES)}.map(c => plusDays(c[0], c[1]))))"],
                         capture_output=True, text=True, check=True, env=dict(os.environ, TZ=tz)).stdout
    assert json.loads(out) == [c[2] for c in CASES]


def test_the_form_uses_it():
    assert '$("#due_date").value = plusDays(dt, c.terms || 0)' in APP_JS
