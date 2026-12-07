"""POS Phase 5.1 (c): stock transfers. Draft -> (Approved) -> Dispatched -> Part received / Received -> Reconciled ->
Closed; stock in transit; partial receipts add up; short items stay in transit; extra needs an approved adjustment;
pressing twice (or two people at once) moves stock once; every step in the history; the docket still prints.
Owner's decision (4 Dec 2026): administrators only, as a permission that can be given later. Synthetic data only."""
from riyeser.db import get_db
from riyeser import transfers as TR
from tests.test_pos_p51_fixtures import nz, q, books_ok, _locations, _levels, _line  # noqa: F401
from tests.test_pos_p51_discounts import staff


def new(s, src, dst, qty, c=None, then="draft", token=None):
    data = {"from_id": src, "to_id": dst, "line_item": s["w"], "line_qty": qty, "then": then}
    if token:
        data["_once"] = token
    r = (c or s["admin"]).post("/inventory/transfers/new", data=data)
    return r, q(s, "SELECT MAX(id) FROM stock_transfers")[0][0]


def status(s, tid):
    return q(s, "SELECT status FROM stock_transfers WHERE id=?", tid)[0][0]


def test_f6_40_sent_38_received_2_stay_in_transit_then_reconciled_and_closed(nz):
    main, br = _locations(nz)
    a = nz["admin"]
    _, tid = new(nz, main, br, 40)
    assert status(nz, tid) == "draft" and _levels(nz, main, br)["transit"] == 0
    a.post(f"/inventory/transfers/{tid}/send", data={"_once": "d1"})
    assert status(nz, tid) == "dispatched"
    assert _levels(nz, main, br) == dict(source=80, transit=40, dest=0, total=120)
    ln = _line(nz, tid)
    a.post(f"/inventory/transfers/{tid}/receive", data={f"recv_{ln}": 30, "_once": "r1"})
    a.post(f"/inventory/transfers/{tid}/receive", data={f"recv_{ln}": 8, "_once": "r2"})   # receipts add up
    assert status(nz, tid) == "partial"
    assert _levels(nz, main, br) == dict(source=80, transit=2, dest=38, total=120)
    assert q(nz, "SELECT qty_sent, qty_received FROM stock_transfer_lines WHERE id=?", ln)[0][:] == (40, 38)
    # can't close with 2 still in transit; reconcile first
    a.post(f"/inventory/transfers/{tid}/close", data={"_once": "c0"})
    assert status(nz, tid) == "partial"
    a.post(f"/inventory/transfers/{tid}/reconcile", data={f"act_{ln}": "write_off", "_once": "x0"})   # no reason
    assert status(nz, tid) == "partial"
    a.post(f"/inventory/transfers/{tid}/reconcile", data={f"act_{ln}": "write_off", f"why_{ln}": "Missing",
                                                         "_once": "x1"})
    assert status(nz, tid) == "reconciled"
    assert _levels(nz, main, br) == dict(source=80, transit=0, dest=38, total=118)
    a.post(f"/inventory/transfers/{tid}/close", data={"_once": "c1"})
    assert status(nz, tid) == "closed"
    hist = [r[0] for r in q(nz, "SELECT action FROM stock_transfer_events WHERE transfer_id=? ORDER BY id", tid)]
    assert hist == ["created", "dispatched", "received", "received", "reconciled", "closed"]
    page = a.get(f"/inventory/transfers/{tid}").get_data(as_text=True)
    assert "Closed" in page and "Missing" in page
    docket = a.get(f"/inventory/transfers/{tid}/docket").get_data(as_text=True)
    assert "Stock transfer" in docket and "Sent" in docket
    books_ok(nz)


def test_dispatch_less_than_asked_damaged_and_extra(nz):
    main, br = _locations(nz)
    a = nz["admin"]
    _, tid = new(nz, main, br, 10)
    ln = _line(nz, tid)
    a.post(f"/inventory/transfers/{tid}/send", data={f"sent_{ln}": 8})
    assert _levels(nz, main, br) == dict(source=112, transit=8, dest=0, total=120)
    # damaged needs a reason
    a.post(f"/inventory/transfers/{tid}/receive", data={f"recv_{ln}": 6, f"dmg_{ln}": 2})
    assert status(nz, tid) == "dispatched"
    a.post(f"/inventory/transfers/{tid}/receive", data={f"recv_{ln}": 6, f"dmg_{ln}": 2, f"extra_{ln}": 1,
                                                       f"reason_{ln}": "Damaged in transit"})
    assert status(nz, tid) == "partial"            # the 2 damaged are still in transit
    assert _levels(nz, main, br) == dict(source=112, transit=2, dest=6, total=120)   # the extra one isn't in stock yet
    # reconcile: damaged sent back, the extra one added by an approved adjustment
    a.post(f"/inventory/transfers/{tid}/reconcile", data={f"act_{ln}": "return", f"excess_{ln}": "accept"})
    assert status(nz, tid) == "reconciled"
    assert _levels(nz, main, br) == dict(source=114, transit=0, dest=7, total=121)
    assert q(nz, "SELECT COUNT(*) FROM stock_movements WHERE source_type='stock_adj'")[0][0] == 1
    books_ok(nz)


def test_pressing_twice_or_two_people_at_once_moves_stock_once(nz):
    main, br = _locations(nz)
    a = nz["admin"]
    _, tid = new(nz, main, br, 40)
    a.post(f"/inventory/transfers/{tid}/send", data={"_once": "same"})
    a.post(f"/inventory/transfers/{tid}/send", data={"_once": "same"})      # the same form again
    a.post(f"/inventory/transfers/{tid}/send", data={"_once": "other"})     # someone else, a moment later
    assert _levels(nz, main, br) == dict(source=80, transit=40, dest=0, total=120)
    ln = _line(nz, tid)
    for tok in ("r", "r", "r2"):
        a.post(f"/inventory/transfers/{tid}/receive", data={f"recv_{ln}": 40, "_once": tok})
    assert _levels(nz, main, br) == dict(source=80, transit=0, dest=40, total=120)
    assert q(nz, "SELECT COUNT(*) FROM stock_movements WHERE source_type='transfer_in'")[0][0] == 1
    # the same token straight to the step (not through the form) is refused too
    with nz["app"].app_context():
        db = get_db()
        user = db.execute("SELECT * FROM users WHERE username='admin'").fetchone()
        _, t2 = new(nz, main, br, 1)
        TR.dispatch(db, t2, user, token="tok-x")
        db.commit()
        try:
            TR.approve(db, t2, user, token="tok-x")
            raise AssertionError("should be refused")
        except TR.PostingError:
            db.rollback()
    assert status(nz, t2) == "dispatched"


def test_approval_step_when_switched_on(nz):
    main, br = _locations(nz)
    a = nz["admin"]
    a.post("/inventory/transfers", data={"transfer_approval": "1"})
    _, tid = new(nz, main, br, 5, then="send")
    assert status(nz, tid) == "draft"                                   # it needs approving first
    a.post(f"/inventory/transfers/{tid}/send")
    assert status(nz, tid) == "draft" and _levels(nz, main, br)["transit"] == 0
    a.post(f"/inventory/transfers/{tid}/approve")
    assert status(nz, tid) == "approved"
    a.post(f"/inventory/transfers/{tid}/send")
    assert status(nz, tid) == "dispatched"
    # a dispatched transfer can't be cancelled (reconcile it instead); a draft can
    a.post(f"/inventory/transfers/{tid}/cancel")
    assert status(nz, tid) == "dispatched"
    _, t2 = new(nz, main, br, 1)
    a.post(f"/inventory/transfers/{t2}/cancel")
    assert status(nz, t2) == "cancelled"


def test_administrators_only_unless_given(nz):
    main, br = _locations(nz)
    mgr, mid = staff(nz, "mia", "manager")
    stock, _ = staff(nz, "stu", "stock_staff")
    for c in (mgr, stock):
        r, tid = new(nz, main, br, 5, c=c, then="send")
        assert tid is None                                                  # refused by the server
        assert c.get("/inventory/transfers").status_code == 200            # they can look
    _, tid = new(nz, main, br, 5)
    for path in ("send", "approve", "cancel"):
        mgr.post(f"/inventory/transfers/{tid}/{path}")
    assert status(nz, tid) == "draft" and _levels(nz, main, br)["transit"] == 0
    # an administrator gives Mia "Add & edit" on the Users screen: she can make, send and receive, not reconcile
    from riyeser import perms
    levels = dict(perms.PRESETS["manager"][1], transfers=perms.EDIT)
    nz["admin"].post("/users/save", data={"id": mid, "full_name": "Mia", "role": "accountant", "active": "1",
                                          **{f"perm_{k}": v for k, v in levels.items()}})
    mgr.post(f"/inventory/transfers/{tid}/send")
    assert status(nz, tid) == "dispatched"
    ln = _line(nz, tid)
    mgr.post(f"/inventory/transfers/{tid}/receive", data={f"recv_{ln}": 4})
    mgr.post(f"/inventory/transfers/{tid}/reconcile", data={f"act_{ln}": "return"})
    assert status(nz, tid) == "partial"                                 # reconciling needs Full


def test_a_2_12_sent_transfer_becomes_dispatched(nz):
    main, br = _locations(nz)
    _, tid = new(nz, main, br, 3, then="send")
    with nz["app"].app_context():
        db = get_db()
        db.execute("UPDATE stock_transfers SET status='sent' WHERE id=?", (tid,))
        db.execute("UPDATE stock_transfer_lines SET qty_sent=NULL WHERE transfer_id=?", (tid,))
        TR.ensure_schema(db)
        db.commit()
    assert status(nz, tid) == "dispatched"
    assert q(nz, "SELECT qty_sent FROM stock_transfer_lines WHERE transfer_id=?", tid)[0][0] == 3
