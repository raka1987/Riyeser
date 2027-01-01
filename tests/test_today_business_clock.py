"""The Today screen (the POS back office's home) counts today's sales on the business's own date.

A till sale is dated in the business's time zone (Setup > Country and tax, riyeser/biz_time.py). The Today screen
took "today" from this computer's clock, so when the two dates differ (a PC left on another zone's time, or UTC)
"Today's sales" said $0.00 and "0 sales today" just after a sale."""
import time
from datetime import datetime, timezone

from riyeser.db import get_db
from tests.test_pos_app import make, sell


def _other_day_zone():
    """A time zone whose date is not the PC's (UTC) date right now."""
    return "Pacific/Kiritimati" if datetime.now(timezone.utc).hour >= 10 else "Pacific/Pago_Pago"


def test_today_counts_sales_on_the_business_date(tmp_path, monkeypatch):
    monkeypatch.setenv("TZ", "UTC")
    time.tzset()
    try:
        app, c, item = make(tmp_path, monkeypatch, "pos")
        with app.app_context():
            db = get_db()
            db.execute("UPDATE company SET timezone=?", (_other_day_zone(),))
            db.commit()
        assert sell(c, item).status_code == 200
        with app.app_context():
            from riyeser.biz_time import today_iso
            db = get_db()
            assert db.execute("SELECT date FROM documents WHERE side='sale'").fetchone()[0] == today_iso(db)
            assert today_iso(db) != datetime.now(timezone.utc).date().isoformat()
        page = c.get("/today").get_data(as_text=True)
        assert "1 sale today" in page
        assert "$4.40" in page   # the $4.00 coffee with GST
    finally:
        monkeypatch.undo()
        time.tzset()
