"""Every test starts outside demo mode, whatever demo.json this computer has, and with its own empty
Riyeser folders, so no test reads or writes this computer's licence, company profile or licence markers."""
import os
import sys
from datetime import date, timedelta

import pytest


@pytest.fixture(autouse=True)
def _no_demo_mode(tmp_path, monkeypatch):
    monkeypatch.setenv("RIYESER_DEMO_FILE", str(tmp_path / "no-demo.json"))


@pytest.fixture(autouse=True)
def _own_riyeser_folders(tmp_path, monkeypatch):
    monkeypatch.setenv("APPDATA", str(tmp_path / "_appdata"))
    monkeypatch.setenv("RIYESER_HOME", str(tmp_path / "_riyeser_home"))


def move_today_on():
    """Test files keep TODAY (and YDAY) from when they were loaded. A run that goes past midnight then checks the
    books as at yesterday while the program dates everything today (Build desktop app, 11 Dec 2026: 59 failures).
    A TODAY that is yesterday moves on to today, and YDAY with it; any other date is left as the test set it."""
    today, here = date.today(), os.path.dirname(os.path.abspath(__file__))
    yday = today - timedelta(days=1)
    for mod in list(sys.modules.values()):
        t = getattr(mod, "TODAY", None)
        if not (getattr(mod, "__file__", None) or "").startswith(here) or t not in (yday, yday.isoformat()):
            continue
        mod.TODAY = today if isinstance(t, date) else today.isoformat()
        if isinstance(getattr(mod, "YDAY", None), str):
            mod.YDAY = yday.isoformat()


@pytest.fixture(autouse=True)
def _today_after_midnight():
    move_today_on()
