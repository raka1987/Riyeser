"""POS Phase 5.1 (d): stocktake per location, whole or part; what was there when counting started is remembered, so
movements during the count still count (F7: 120, counted 118, 3 sold meanwhile -> 115, difference -2); a reason for
each difference; approval by someone with Full access to Stock; approved stocktakes can't be changed. Synthetic data."""
import re
import sqlite3

import pytest

from riyeser.db import get_db
from tests.test_pos_p51_fixtures import nz, q, books_ok, sell, _locations, _transfer, _line, TODAY  # noqa: F401


def start(c, loc=None):
    page = c.get("/inventory/count" + (f"?loc={loc}" if loc else "")).get_data(as_text=True)
    return int(re.search(r'name="stocktake_id" value="(\d+)"', page).group(1)), page


def stock(s):
    return q(s, "SELECT qty_on_hand FROM items WHERE id=?", s["w"])[0][0]


def test_sales_during_the_count_still_count_and_the_reason_is_kept(nz):
    a = nz["admin"]
    sid, page = start(a)
    assert "Here when counting started" in page
    assert start(a)[0] == sid                       # opening the page again carries on with the same count
    assert sell(nz, [{"item_id": nz["w"], "qty": 3}])["ok"]
    a.post("/inventory/count", data={"stocktake_id": sid, f"count_{nz['w']}": "118", f"reason_{nz['w']}": "Damaged",
                                     "date": TODAY})
    assert stock(nz) == 115
    ln = q(nz, "SELECT expected, counted, variance, moved_since, reason FROM stocktake_lines WHERE stocktake_id=?", sid)
    assert tuple(ln[0]) == (120, 118, -2, -3, "Damaged")
    assert q(nz, "SELECT status FROM stocktakes WHERE id=?", sid)[0][0] == "approved"
    # a new count starts afresh
    assert start(a)[0] != sid
    books_ok(nz)


def test_a_whole_location_count_needs_every_item(nz):
    a = nz["admin"]
    with nz["app"].app_context():
        db = get_db()
        db.execute("INSERT INTO items (sku, name, is_inventoried, is_sold, active) VALUES ('W200','Other',1,1,1)")
        db.commit()
    sid, _ = start(a)
    a.post("/inventory/count", data={"stocktake_id": sid, "scope": "full", f"count_{nz['w']}": "120", "date": TODAY})
    assert q(nz, "SELECT status FROM stocktakes WHERE id=?", sid)[0][0] == "counting"
    a.post("/inventory/count", data={"stocktake_id": sid, "scope": "partial", f"count_{nz['w']}": "120",
                                     "date": TODAY})
    assert q(nz, "SELECT status, scope FROM stocktakes WHERE id=?", sid)[0][:] == ("approved", "partial")
    assert stock(nz) == 120


def test_someone_without_full_stock_sends_it_for_approval(nz):
    a = nz["admin"]
    from riyeser import perms
    levels = dict(perms.PRESETS["stock_staff"][1], stock=perms.EDIT)
    a.post("/users/save", data={"username": "kim", "password": "pw-synthetic1", "preset": "stock_staff",
                                "full_name": "Kim", **{f"perm_{k}": v for k, v in levels.items()}})
    kim = nz["app"].test_client()
    kim.post("/login", data={"username": "kim", "password": "pw-synthetic1"})
    sid, page = start(kim)
    assert "Send for approval" in page
    kim.post("/inventory/count", data={"stocktake_id": sid, f"count_{nz['w']}": "110", "date": TODAY})
    assert q(nz, "SELECT status FROM stocktakes WHERE id=?", sid)[0][0] == "submitted"
    assert stock(nz) == 120                                         # nothing changes until approved
    kim.post(f"/inventory/stocktakes/{sid}/approve")               # Kim can't approve her own (needs Full)
    assert q(nz, "SELECT status FROM stocktakes WHERE id=?", sid)[0][0] == "submitted"
    sell(nz, [{"item_id": nz["w"], "qty": 5}])                      # sold before it is approved
    view = a.get(f"/inventory/stocktakes/{sid}").get_data(as_text=True)
    assert "Approve and post" in view
    a.post(f"/inventory/stocktakes/{sid}/approve")
    assert stock(nz) == 105                                         # 120 -> counted 110 (-10), then 5 sold
    assert q(nz, "SELECT approved_by FROM stocktakes WHERE id=?", sid)[0][0] == 1
    books_ok(nz)


def test_an_approved_stocktake_cant_be_changed(nz):
    a = nz["admin"]
    sid, _ = start(a)
    a.post("/inventory/count", data={"stocktake_id": sid, f"count_{nz['w']}": "119", "date": TODAY})
    with nz["app"].app_context():
        db = get_db()
        for sql in ("UPDATE stocktake_lines SET counted=1 WHERE stocktake_id=?", "DELETE FROM stocktake_lines WHERE"
                    " stocktake_id=?", "UPDATE stocktakes SET status='submitted' WHERE id=?",
                    "DELETE FROM stocktakes WHERE id=?"):
            with pytest.raises(sqlite3.DatabaseError, match="can't be"):
                db.execute(sql, (sid,))
        db.rollback()
    # the same form sent again posts nothing more
    a.post("/inventory/count", data={"stocktake_id": sid, f"count_{nz['w']}": "119", "date": TODAY})
    assert stock(nz) == 119
    assert q(nz, "SELECT COUNT(*) FROM stock_movements WHERE source_type='stock_adj'")[0][0] == 1


def test_a_count_at_one_location_ignores_sales_at_another(nz):
    main, br = _locations(nz)
    a = nz["admin"]
    tid = _transfer(nz, main, br, 10)
    a.post(f"/inventory/transfers/{tid}/receive", data={f"recv_{_line(nz, tid)}": 10})
    sid, page = start(a, br)
    sell(nz, [{"item_id": nz["w"], "qty": 4}])                      # at Main (till 1)
    a.post("/inventory/count", data={"stocktake_id": sid, "loc": br, f"count_{nz['w']}": "9", "date": TODAY})
    from riyeser import locations as LOC
    with nz["app"].app_context():
        db = get_db()
        assert (LOC.qty_at(db, nz["w"], br), LOC.qty_at(db, nz["w"], main)) == (9, 106)
    books_ok(nz)
