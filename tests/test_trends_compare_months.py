"""POS Sales trends report (back office → Reports → Trends): dates that are whole calendar months are compared with
as many whole months just before, so each month lines up with a month. Before, they were set against the same
number of days, so "Last quarter" (1 Jul – 30 Sep, 92 days) was set against 31 Mar – 30 Jun and, by month, July
was compared with one day of March. Synthetic sales: $100 on every day."""
from datetime import date, timedelta

from riyeser import biz_time
from riyeser.views import pos_more_reports as M


def _every_day(db, start, end, scope=None):
    a, b = date.fromisoformat(start), date.fromisoformat(end)
    days = [(a + timedelta(days=i)).isoformat() for i in range((b - a).days + 1)]
    return dict(by_day=[dict(date=d, net=10000, count=1) for d in days],
                totals=dict(net=10000 * len(days), count=len(days)))


def _trends(monkeypatch, start, end, by):
    monkeypatch.setattr(M, "figures", _every_day)
    monkeypatch.setattr(biz_time, "today_iso", lambda db: "2026-12-26")
    return M.trends_data(None, start, end, by)


def test_last_quarter_by_month_is_set_against_the_three_months_before(monkeypatch):
    t = _trends(monkeypatch, "2026-07-01", "2026-09-30", "month")
    assert [p["prev_long"] for p in t["points"]] == ["April 2026", "May 2026", "June 2026"]
    assert [p["prev"] for p in t["points"]] == [30 * 10000, 31 * 10000, 30 * 10000]
    assert t["prev_total"] == 91 * 10000 and t["prev_words"] == "1 Apr to 30 Jun 2026"


def test_a_month_is_set_against_the_whole_month_before(monkeypatch):
    t = _trends(monkeypatch, "2026-03-01", "2026-03-31", "month")
    assert [(p["prev_long"], p["prev"]) for p in t["points"]] == [("February 2026", 28 * 10000)]
    t = _trends(monkeypatch, "2026-03-01", "2026-03-31", "day")
    assert t["points"][0]["prev_long"] == "Sun 1 Feb 2026" and t["points"][27]["prev_long"] == "Sat 28 Feb 2026"
    assert t["points"][28]["prev"] == 0 and t["prev_words"] == "1 Feb to 28 Feb 2026"
    t = _trends(monkeypatch, "2026-01-01", "2026-03-31", "month")          # over the new year
    assert t["prev_words"] == "1 Oct to 31 Dec 2025"


def test_other_dates_are_still_set_against_the_same_number_of_days(monkeypatch):
    t = _trends(monkeypatch, "2026-12-10", "2026-12-16", "day")
    assert t["prev_words"] == "3 Dec to 9 Dec 2026" and t["prev_total"] == 7 * 10000
