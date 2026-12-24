"""POS back office, Sales report: a quarter or a year of whole months is compared with the same number of months just
before it (24 Dec 2026). It was compared with one month only, labelled "vs last month", so Last quarter showed
sales up about 200%."""
from riyeser.views import pos_sales_report as SR


def test_one_month_still_against_last_month():
    assert SR.compare_range("2026-12-01", "2026-12-31", "2026-12-31") == ("2026-11-01", "2026-11-30", "last month")
    assert SR.compare_range("2026-03-01", "2026-03-31", "2026-03-31") == ("2026-02-01", "2026-02-28", "last month")
    assert SR.compare_range("2026-02-01", "2026-02-28", "2026-03-05") == ("2026-01-01", "2026-01-31", "last month")
    assert SR.compare_range("2026-12-01", "2026-12-31", "2026-12-08") == ("2026-11-01", "2026-11-08", "last month")


def test_a_quarter_against_the_quarter_before():
    assert SR.compare_range("2026-10-01", "2026-12-31", "2026-12-31") == ("2026-07-01", "2026-09-30", "last quarter")
    assert SR.compare_range("2026-01-01", "2026-03-31", "2026-03-31") == ("2025-10-01", "2025-12-31", "last quarter")
    # this quarter so far: day for day against the quarter before
    assert SR.compare_range("2026-10-01", "2026-12-31", "2026-10-10") == ("2026-07-01", "2026-07-10", "last quarter")


def test_a_year_and_other_whole_months():
    assert SR.compare_range("2025-07-01", "2026-06-30", "2026-06-30") == ("2024-07-01", "2025-06-30", "last year")
    assert SR.compare_range("2026-11-01", "2026-12-31", "2026-12-31") == ("2026-09-01", "2026-10-31",
                                                                          "the 2 months before")
