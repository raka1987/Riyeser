"""A test run that goes past midnight: test files' TODAY (loaded yesterday) moves on to today before each test."""
import os
import sys
import types
from datetime import date, timedelta

from tests.conftest import move_today_on


def test_a_today_from_yesterday_moves_on_and_a_chosen_date_stays(monkeypatch):
    today, yday = date.today(), date.today() - timedelta(days=1)
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "x.py")
    mods = {}
    for name, values in {"as_text": dict(TODAY=yday.isoformat(), YDAY=(yday - timedelta(days=1)).isoformat()),
                         "as_date": dict(TODAY=yday), "chosen": dict(TODAY="2026-01-15"),
                         "elsewhere": dict(TODAY=yday.isoformat())}.items():
        m = mods[name] = types.ModuleType("tests._midnight_" + name)
        m.__file__ = "/somewhere/else.py" if name == "elsewhere" else here
        m.__dict__.update(values)
        monkeypatch.setitem(sys.modules, m.__name__, m)
    move_today_on()
    assert (mods["as_text"].TODAY, mods["as_text"].YDAY) == (today.isoformat(), yday.isoformat())
    assert mods["as_date"].TODAY == today
    assert mods["chosen"].TODAY == "2026-01-15"                  # a date the test chose is left alone
    assert mods["elsewhere"].TODAY == yday.isoformat()           # only the test files are touched
