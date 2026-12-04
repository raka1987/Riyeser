"""POS Phase 5.1 (f): opening a 2.12.0 company file in 2.13.0. A backup is taken first, the upgrade is all or nothing,
"Main" (and "In transit") are never duplicated, 2.12.0 data keeps its meaning, and restoring the backup gives back the
2.12.0 file. tests/data/pos-2.12.0-company.sql is a dump of a file made by POS 2.12.0 (synthetic data only; see
tests/data/make_pos_212_company.py)."""
import sqlite3
from pathlib import Path

import pytest

from riyeser import create_app, db as dbmod

DUMP = Path(__file__).parent / "data" / "pos-2.12.0-company.sql"


@pytest.fixture
def old_file(tmp_path, monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    monkeypatch.setenv("RIYESER_DOCS", str(tmp_path / "docs"))
    path = tmp_path / "shop.db"
    con = sqlite3.connect(path)
    con.executescript(DUMP.read_text())
    con.close()
    return path


def rows(path, sql, *a):
    con = sqlite3.connect(path)
    try:
        return con.execute(sql, a).fetchall()
    finally:
        con.close()


def tables(path):
    return {r[0] for r in rows(path, "SELECT name FROM sqlite_master WHERE type='table'")}


def open_it(path):
    app = create_app({"TESTING": True, "DATABASE": str(path)})
    c = app.test_client()
    c.get("/login")                       # the first request upgrades the file
    return app, c


def backups_of(tmp):
    return sorted((tmp / "docs").rglob("*.db"))


def test_upgrade_takes_a_backup_first_and_keeps_the_data(old_file, tmp_path):
    before = dict(items=rows(old_file, "SELECT id, sku, qty_on_hand, block_oversell FROM items ORDER BY id"),
                  docs=rows(old_file, "SELECT id, number, total FROM documents ORDER BY id"),
                  locs=rows(old_file, "SELECT id, name, is_default FROM stock_locations ORDER BY id"),
                  transfers=rows(old_file, "SELECT id, status FROM stock_transfers ORDER BY id"))
    assert "stocktakes" not in tables(old_file)
    app, c = open_it(old_file)
    bk = backups_of(tmp_path)
    assert len(bk) == 1 and "Before 2.13.0" in str(bk[0])
    assert "stocktakes" not in tables(bk[0])                                    # the copy is the 2.12.0 file
    # upgraded
    assert {"stocktakes", "stock_overrides", "stock_transfer_events", "pos_mode_changes",
            "pos_discount_policies"} <= tables(old_file)
    assert rows(old_file, "SELECT 1 FROM data_fixes WHERE key='pos_2_13_0'") == [(1,)]
    # Main and In transit are not duplicated; the same locations as before
    assert rows(old_file, "SELECT id, name, is_default FROM stock_locations ORDER BY id") == before["locs"]
    assert rows(old_file, "SELECT COUNT(*) FROM stock_locations WHERE name='Main'") == [(1,)]
    assert rows(old_file, "SELECT COUNT(*) FROM stock_locations WHERE is_default=1") == [(1,)]
    # the data is as it was; 2.12.0 meanings carried over
    assert rows(old_file, "SELECT id, sku, qty_on_hand, block_oversell FROM items ORDER BY id") == before["items"]
    assert rows(old_file, "SELECT id, number, total FROM documents ORDER BY id") == before["docs"]
    assert rows(old_file, "SELECT pos_negative_stock FROM company") == [(None,)]   # keeps "Sell anyway?" until chosen
    assert rows(old_file, "SELECT sku, allow_negative FROM items ORDER BY id") == [("A1", None), ("B1", 0)]
    st = dict(rows(old_file, "SELECT id, status FROM stock_transfers"))
    assert [st[i] for i, s in before["transfers"]] == [{"sent": "dispatched"}.get(s, s) for _, s in before["transfers"]]
    assert rows(old_file, "SELECT COUNT(*) FROM stock_transfer_lines WHERE qty_sent IS NULL AND transfer_id IN"
                          " (SELECT id FROM stock_transfers WHERE status NOT IN ('draft','cancelled'))") == [(0,)]
    # opening it again: no second backup, nothing duplicated
    open_it(old_file)
    assert len(backups_of(tmp_path)) == 1
    assert rows(old_file, "SELECT COUNT(*) FROM stock_locations") == [(len(before["locs"]),)]
    # and the books still balance
    from tests.test_qa_apps import books_consistent
    from riyeser.db import get_db
    from datetime import date
    with app.app_context():
        assert books_consistent(get_db(), date.today().isoformat()) == []


def test_restoring_the_backup_gives_back_the_2_12_file(old_file, tmp_path):
    original = rows(old_file, "SELECT name, sql FROM sqlite_master ORDER BY name")
    open_it(old_file)
    from riyeser import backups
    backups.restore_over(backups_of(tmp_path)[0], old_file)
    assert rows(old_file, "SELECT name, sql FROM sqlite_master ORDER BY name") == original
    assert rows(old_file, "SELECT 1 FROM data_fixes WHERE key='pos_2_13_0'") == []


def test_a_failed_upgrade_leaves_the_file_exactly_as_it_was(old_file, tmp_path, monkeypatch):
    original = rows(old_file, "SELECT name, sql FROM sqlite_master ORDER BY name")
    from riyeser import transfers

    def broken(db):
        db.execute("ALTER TABLE stock_transfers ADD COLUMN half_done TEXT")
        raise RuntimeError("synthetic failure half way through the upgrade")
    monkeypatch.setattr(transfers, "ensure_schema", broken)
    app = create_app({"TESTING": True, "DATABASE": str(old_file)})
    with pytest.raises(RuntimeError):
        app.test_client().get("/login")
    assert rows(old_file, "SELECT name, sql FROM sqlite_master ORDER BY name") == original
    assert "half_done" not in {r[1] for r in rows(old_file, "PRAGMA table_info(stock_transfers)")}
    assert len([b for b in backups_of(tmp_path) if "Before 2.13.0" in str(b)]) == 1
    # fixed and opened again: it upgrades
    monkeypatch.undo()
    monkeypatch.setenv("RIYESER_DOCS", str(tmp_path / "docs"))
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    open_it(old_file)
    assert rows(old_file, "SELECT 1 FROM data_fixes WHERE key='pos_2_13_0'") == [(1,)]
    assert dbmod.UPGRADE_MARK == "pos_2_13_0"
