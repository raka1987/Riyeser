"""Promotions go by the business's clock (Setup > Country and tax), like every other POS time (riyeser/biz_time.py):
a happy hour from 5 pm to 6 pm in Fiji runs from 5 pm Fiji time, even when the till PC's clock is set to another
zone (a new Windows PC is often left on its factory zone). Before 20 Dec 2026 the till and the sale used the PC's clock.
"""
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import pytest

from riyeser import biz_time, pos_promos
from riyeser.db import migrate

# Friday 27 Nov 2026, 05:30 UTC: 5:30 pm on Friday in Fiji (UTC+12), 5:30 am on the PC whose clock is on UTC
INSTANT = datetime(2026, 11, 27, 5, 30, tzinfo=timezone.utc)


class PcClock(datetime):
    """datetime with "now" fixed at INSTANT; without a zone it reads the PC's clock (UTC here)."""
    @classmethod
    def now(cls, tz=None):
        return INSTANT.astimezone(tz) if tz else INSTANT.replace(tzinfo=None)


@pytest.fixture
def db(monkeypatch):
    monkeypatch.setattr(biz_time, "datetime", PcClock)
    monkeypatch.setattr(pos_promos, "datetime", PcClock)
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    con.executescript((Path(biz_time.__file__).parent / "schema.sql").read_text(encoding="utf8"))
    con.execute("INSERT INTO company (id, name) VALUES (1, 'Suva Cafe')")
    migrate(con)
    con.execute("UPDATE company SET timezone='Pacific/Fiji' WHERE id=1")
    con.execute("INSERT INTO items (id, sku, name, category, sell_price, is_sold) VALUES (1, 'FW', 'Flat white', 'Coffee', 4.5, 1)")
    con.execute("INSERT INTO pos_promotions (name, kind, value, scope, category, time_from, time_to, active)"
                " VALUES ('Happy hour', 'fixed', 300, 'category', 'Coffee', '17:00', '18:00', 1)")
    return con


def test_the_business_clock_is_in_happy_hour_and_the_pc_clock_is_not(db):
    assert biz_time.now(db) == datetime(2026, 11, 27, 17, 30)
    assert PcClock.now() == datetime(2026, 11, 27, 5, 30)


def test_a_sale_gets_the_happy_hour_price_on_the_business_clock(db):
    lines = [dict(item_id=1, qty=2, unit_price=450, discount_pct=0)]
    used = pos_promos.apply(db, lines)
    assert [u[2] for u in used] == ["Happy hour"]
    assert lines[0]["discount_pct"] == pytest.approx(100 * (1 - 600 / 900), abs=0.01)   # 2 x $3.00, not 2 x $4.50


def test_the_till_screen_uses_the_business_clock_for_promotions():
    """pos/front.html works promotions out itself before the sale is sent: it must use the same clock."""
    html = (Path(biz_time.__file__).parent / "templates" / "pos" / "front.html").read_text(encoding="utf8")
    assert "bizNow=()=>new Date(Date.now()+BIZ_SHIFT)" in html and "biz_now" in html
    assert "new Date()" not in html                       # every promotion time: payAt, reprice, codes typed
    assert len(re.findall(r"bizNow\(\)", html)) >= 5


def test_the_minute_the_till_sends_is_checked_against_the_business_clock(db):
    pytest.importorskip("fpdf")   # riyeser.views needs it (always there in the builds and CI)
    from riyeser.views.pos import promo_time
    assert promo_time(db, "2026-11-27 17:29") == datetime(2026, 11, 27, 17, 29)   # a minute ago in Suva
    assert promo_time(db, "2026-11-27 05:29") is None                             # the PC's clock: 12 hours ago
