"""The audit log in Riyeser POS's back office (owner, 9 Dec 2026): sign-ins (and failed ones), sales, voids, refunds,
approvals, stock adjustments and stocktakes, user and role changes and settings changes. Who, what, what it was about,
from which computer and device, when. Filters by person, kind of action and dates; CSV. Nothing here can be changed:
the table refuses changes (riyeser/admin_safety.py)."""
import csv
import io

from flask import Response, render_template

from ..db import get_db
from .. import admin_safety as A
from .pos import bp

BASE = ("SELECT a.id, a.at, a.action, a.details, a.entity_type, a.entity_id, a.ip, a.device,"
        " COALESCE(u.full_name, u.username, 'system') who, COALESCE(u.username, 'system') username"
        " FROM audit_log a LEFT JOIN users u ON u.id=a.user_id")


def _spec(per_page=100):
    from ..listing import ListSpec, Col, Choice
    db = get_db()
    users = [r[0] for r in db.execute(f"SELECT DISTINCT username FROM ({BASE}) ORDER BY username COLLATE NOCASE")]
    groups = [(g_, g_) for g_ in A.GROUPS]

    def in_group(value, _today):
        acts = A.GROUPS.get(value)
        if not acts:
            return "", []
        return f" AND action IN ({','.join('?' * len(acts))})", list(acts)

    return ListSpec("pos:audit", [
        Col("at", "When", "date", sql="at"), Col("who", "Who"), Col("action", "Action"), Col("details", "Details"),
        Col("ip", "Computer")],
        sort="at", dir="desc", date_col="at", search=("details", "action", "who", "ip"), search_hint="Words in the details",
        noun="actions", per_page=per_page, cap=50000,
        choices=[Choice("user", "Who", [(u, u) for u in users], col="username"),
                 Choice("kind", "Action", groups, where=in_group)])


def local_at(db, at):
    """An audit time (stored in UTC) in the business's time (Setup → Country and tax), else this computer's."""
    from datetime import datetime, timezone
    from ..biz_time import zone
    try:
        t = datetime.strptime(str(at)[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
    except ValueError:
        return at
    z = zone(db)
    return (t.astimezone(z) if z else t.astimezone()).strftime("%Y-%m-%d %H:%M:%S")


@bp.route("/audit")
def audit():
    from ..listing import from_request
    db = get_db()
    lst = from_request(_spec())
    rows = [dict(r, local=local_at(db, r["at"])) for r in lst.fetch(db, BASE)]
    return render_template("pos/audit.html", rows=rows, lst=lst, label=A.label, device_name=A.device_name)


@bp.route("/audit.csv")
def audit_csv():
    from ..listing import from_request
    lst = from_request(_spec(per_page=None), remember=False)
    db = get_db()
    rows = lst.fetch(db, BASE)
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["When", "Who", "User name", "Action", "Action code", "About", "Details", "Computer", "Device"])
    for r in rows:
        about = f"{r['entity_type']} {r['entity_id']}" if r["entity_type"] else ""
        w.writerow([local_at(db, r["at"]), r["who"], r["username"], A.label(r["action"]), r["action"], about,
                    _safe(r["details"]), r["ip"] or "", r["device"] or ""])
    return Response("﻿" + out.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": "attachment; filename=audit-log.csv"})


def _safe(v):
    """A cell Excel won't run as a formula."""
    s = "" if v is None else str(v)
    return "'" + s if s[:1] in ("=", "+", "-", "@") else s
