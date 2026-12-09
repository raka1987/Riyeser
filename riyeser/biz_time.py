"""The business's own clock (POS Phase 5.1): "today" and "now" in the time zone set under Setup > Country and tax
(company.timezone), so a sale at 11.30 pm counts on that day even when the computer's clock is set to another zone.
A file with no time zone uses this computer's clock, as before.

Date ranges are half-open: from the start of the first day up to (not including) the start of the day after the
last one, so a moment is never in two ranges and never in none.
"""
from datetime import date, datetime, timedelta, timezone


def zone(db):
    """The business's tzinfo, or None (this computer's clock)."""
    try:
        r = db.execute("SELECT timezone FROM company WHERE id=1").fetchone()
    except Exception:  # noqa: BLE001  an old file without the column
        return None
    name = (r[0] if r else None) or None
    if not name:
        return None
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


# ---------------------------------------------------------------- time zones by name
# Country (company.json, from the Riyeser account) -> the time zone a new business most likely works in.
COUNTRY_TZ = {"fj": "Pacific/Fiji", "fiji": "Pacific/Fiji", "au": "Australia/Sydney", "australia": "Australia/Sydney",
              "nz": "Pacific/Auckland", "new zealand": "Pacific/Auckland", "ws": "Pacific/Apia", "samoa": "Pacific/Apia",
              "to": "Pacific/Tongatapu", "tonga": "Pacific/Tongatapu", "vu": "Pacific/Efate", "vanuatu": "Pacific/Efate",
              "pg": "Pacific/Port_Moresby", "papua new guinea": "Pacific/Port_Moresby", "sb": "Pacific/Guadalcanal",
              "solomon islands": "Pacific/Guadalcanal", "gb": "Europe/London", "uk": "Europe/London",
              "united kingdom": "Europe/London", "us": "America/New_York", "united states": "America/New_York"}


def default_timezone(db=None):
    if db is not None:   # the time zone chosen under Country and tax settings comes first
        try:
            r = db.execute("SELECT timezone FROM company WHERE id=1").fetchone()
            if r and r["timezone"] and tz_ok(r["timezone"]):
                return r["timezone"]
        except Exception:
            pass
    from . import company_profile
    try:
        c = (company_profile.read().get("country") or "").strip().lower()
    except Exception:
        c = ""
    tz = COUNTRY_TZ.get(c, "UTC")
    return tz if tz_ok(tz) else "UTC"


def tz_ok(name):
    try:
        _tz(name)
        return True
    except Exception:
        return False


# Standard-time offsets (minutes) for the time zones on the settings list. Only used when this PC has no time-zone
# database: Windows has none of its own, and Python's zoneinfo then needs the tzdata package (now bundled in the
# builds). Daylight saving isn't followed in this fallback.
FIXED_OFFSETS = {"Pacific/Fiji": 720, "Pacific/Auckland": 720, "Australia/Sydney": 600, "Australia/Melbourne": 600,
                 "Australia/Brisbane": 600, "Australia/Adelaide": 570, "Australia/Darwin": 570, "Australia/Perth": 480,
                 "Australia/Hobart": 600, "Pacific/Apia": 780, "Pacific/Tongatapu": 780, "Pacific/Efate": 660,
                 "Pacific/Port_Moresby": 600, "Pacific/Guadalcanal": 660, "Pacific/Noumea": 660, "Pacific/Tarawa": 720,
                 "Pacific/Honolulu": -600, "Asia/Singapore": 480, "Asia/Kolkata": 330, "Europe/London": 0,
                 "America/New_York": -300, "America/Los_Angeles": -480}
_TZ_CACHE = {}


def _tz(name):
    if not name or name.upper() == "UTC":
        return timezone.utc
    if name in _TZ_CACHE:
        return _TZ_CACHE[name]
    try:
        from zoneinfo import ZoneInfo
        z = ZoneInfo(name)
    except Exception:
        if name not in FIXED_OFFSETS:
            raise ValueError(f"This PC doesn't know the time zone {name}.")
        import logging
        logging.getLogger("riyeser").warning("No time-zone data on this PC for %s: using standard time.", name)
        z = timezone(timedelta(minutes=FIXED_OFFSETS[name]), name)
    _TZ_CACHE[name] = z
    return z


def tz_fallback(name):
    """True when this PC has no time-zone data for name and standard time is used instead (no daylight saving)."""
    z = _tz(name) if tz_ok(name) else None
    return z is not None and z is not timezone.utc and not hasattr(z, "key")
