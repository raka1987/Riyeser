"""The business's own clock (POS Phase 5.1): "today" and "now" in the time zone set under Setup > Country and tax
(company.timezone), so a sale at 11.30 pm counts on that day even when the computer's clock is set to another zone.
A file with no time zone uses this computer's clock, as before.

Date ranges are half-open: from the start of the first day up to (not including) the start of the day after the
last one, so a moment is never in two ranges and never in none.
"""
from datetime import date, datetime, timedelta


def zone(db):
    """The business's tzinfo, or None (this computer's clock)."""
    try:
        r = db.execute("SELECT timezone FROM company WHERE id=1").fetchone()
    except Exception:  # noqa: BLE001  an old file without the column
        return None
    name = (r[0] if r else None) or None
    if not name:
        return None
    from .online import _tz
    try:
        return _tz(name)
    except ValueError:
        return None


def now(db):
    """The business's local time now, as a naive datetime (the way the company file stores times)."""
    z = zone(db)
    return datetime.now(z).replace(tzinfo=None) if z else datetime.now()


def today(db):
    return now(db).date()


def today_iso(db):
    return today(db).isoformat()


def stamp(db):
    """'YYYY-MM-DD HH:MM:SS' in business time."""
    return now(db).strftime("%Y-%m-%d %H:%M:%S")


def half_open(start, end):
    """(from, before) for the days start..end (ISO dates, inclusive): compare dates or timestamps with
    `x >= from AND x < before`."""
    return start, (date.fromisoformat(end) + timedelta(days=1)).isoformat()


def restamp(db, table, row_id, col="created_at"):
    """A row just added keeps its time in business time (its column's default is this computer's clock). Nothing
    changes when no business time zone is set."""
    if row_id and zone(db) is not None:
        db.execute(f"UPDATE {table} SET {col}=? WHERE id=?", (stamp(db), row_id))
