"""Sales at a glance: the charts at the top of the Today screen, so whoever sends the invoices can see how sales are
going without opening a report. Sales over a period (with the period before it to compare), money received, what
customers owe split by how late it is, quotes waiting, and the best customers.

Everything here is read-only and works offline: the charts are plain SVG made on the server (no chart library,
no internet). Sales are invoices less credit notes (credit notes are stored as negative amounts), tax included,
the same as the "Today's sales" card."""
from datetime import date, timedelta

RANGES = {"7d": "Last 7 days", "30d": "Last 30 days", "12m": "Last 12 months"}
DEFAULT_RANGE = "30d"

# What customers owe, by how late it is. Current is the brand colour; overdue gets darker the later it is.
BUCKETS = (("current", "Not yet due", None, "var(--brand)"),
           ("d30", "1–30 days overdue", (1, 30), "#ee9a80"),
           ("d60", "31–60 days overdue", (31, 60), "#cf4a33"),
           ("d60p", "Over 60 days overdue", (61, None), "#8a1c12"))

_SALES_WHERE = "side='sale' AND status IN ('open','paid') AND kind IN ('invoice','credit')"


def _month_start(d, back=0):
    y, m = d.year, d.month - back
    while m <= 0:
        m += 12
        y -= 1
    return date(y, m, 1)


def periods(rng, today):
    """[(label, tip, start, end)] oldest first, and the start and end of the period before (to compare)."""
    if rng == "12m":
        out = []
        for back in range(11, -1, -1):
            s = _month_start(today, back)
            e = _month_start(today, back - 1) - timedelta(days=1) if back else today
            out.append((f"{s:%b}", f"{s:%B %Y}", s, e))
        first = out[0][2]
        prev = (_month_start(first, 12), first - timedelta(days=1))
        return out, prev
    n = 7 if rng == "7d" else 30
    days = [today - timedelta(days=i) for i in range(n - 1, -1, -1)]
    out = [(f"{d:%a}" if n == 7 else f"{d.day} {d:%b}", f"{d:%A} {d.day} {d:%B}", d, d) for d in days]
    prev = (days[0] - timedelta(days=n), days[0] - timedelta(days=1))
    return out, prev


def _sales(db, start, end):
    return db.execute(f"SELECT COALESCE(SUM(total),0) s, COUNT(CASE WHEN kind='invoice' THEN 1 END) n FROM documents"
                      f" WHERE {_SALES_WHERE} AND date BETWEEN ? AND ?", (start, end)).fetchone()


def _money_in(db, start, end):
    return db.execute("SELECT COALESCE(SUM(amount),0) s, COUNT(*) n FROM payments WHERE direction='in' AND voided=0"
                      " AND date BETWEEN ? AND ?", (start, end)).fetchone()


def nice_max(v):
    """A round number at or above v for the top of the chart (1, 2, 2.5 or 5 times a power of ten)."""
    if v <= 0:
        return 100_00
    p = 1
    while p * 10 <= v:
        p *= 10
    for m in (1, 2, 2.5, 5, 10):
        if m * p >= v:
            return int(m * p)
    return 10 * p


def bar_chart(points, money, w=640, h=200):
    """Bars for [(label, tip, cents)] as SVG pieces: {bars, ticks, labels, w, h}. Each bar carries its own tooltip."""
    left, right, top, bottom = 64, 8, 10, 26
    pw, ph = w - left - right, h - top - bottom
    top_v = nice_max(max([c for _, _, c in points] + [0]))
    n = max(len(points), 1)
    slot = pw / n
    bw = max(min(slot - 2, 28), 2)   # thin bars with at least a 2px gap
    every = 1 if n <= 12 else 5      # 30 days: label every 5th day
    bars, labels = [], []
    for i, (lab, tip, c) in enumerate(points):
        x = left + i * slot + (slot - bw) / 2
        bh = 0 if c <= 0 else max(ph * c / top_v, 2)
        y = top + ph - bh
        r = min(4, bw / 2, bh)
        if bh:   # rounded at the data end, square on the baseline
            d = (f"M{x:.1f},{top + ph:.1f}V{y + r:.1f}Q{x:.1f},{y:.1f} {x + r:.1f},{y:.1f}H{x + bw - r:.1f}"
                 f"Q{x + bw:.1f},{y:.1f} {x + bw:.1f},{y + r:.1f}V{top + ph:.1f}Z")
        else:
            d = ""
        bars.append(dict(d=d, hx=left + i * slot, hw=slot, tip=f"{tip}: {money(c)}", last=i == n - 1))
        if i % every == 0 or i == n - 1 and n <= 12:
            labels.append(dict(x=left + i * slot + slot / 2, text=lab))
    ticks = [dict(y=top + ph - ph * f, text=money(int(top_v * f))) for f in (0, 0.5, 1)]
    return dict(bars=bars, ticks=ticks, labels=labels, w=w, h=h, left=left, right=w - right, base=top + ph)


def glance(db, today, rng, money):
    """Everything the Sales at a glance panel shows."""
    if rng not in RANGES:
        rng = DEFAULT_RANGE
    d = date.fromisoformat(today) if isinstance(today, str) else today
    pts, (ps, pe) = periods(rng, d)
    series = []
    for lab, tip, s, e in pts:
        series.append((lab, tip, _sales(db, s.isoformat(), e.isoformat())["s"]))
    start, end = pts[0][2].isoformat(), d.isoformat()
    now = _sales(db, start, end)
    before = _sales(db, ps.isoformat(), pe.isoformat())
    change = None
    if before["s"] > 0:
        change = round((now["s"] - before["s"]) * 100 / before["s"])
    got = _money_in(db, start, end)

    owed = {k: dict(key=k, label=lab, colour=col, s=0, n=0) for k, lab, _, col in BUCKETS}
    for r in db.execute("SELECT total-amount_paid bal, due_date FROM documents WHERE side='sale' AND status='open'"
                        " AND kind='invoice'"):
        late = (d - date.fromisoformat(r["due_date"][:10])).days if r["due_date"] else 0
        key = "current"
        for k, _, span, _ in BUCKETS:
            if span and late >= span[0] and (span[1] is None or late <= span[1]):
                key = k
        owed[key]["s"] += r["bal"]
        owed[key]["n"] += 1
    owed = list(owed.values())
    owed_total = sum(b["s"] for b in owed)
    x = 0
    for b in owed:   # one bar split into its parts, as percentages of the width
        b["pct"] = (b["s"] * 100 / owed_total) if owed_total > 0 else 0
        b["x"] = x
        x += b["pct"]

    quotes = db.execute(
        "SELECT COUNT(*) n, COALESCE(SUM(total),0) s,"
        " COUNT(CASE WHEN valid_until IS NOT NULL AND valid_until < ? THEN 1 END) expired"
        " FROM documents WHERE side='sale' AND status='quote' AND quote_status IS NULL AND converted_to IS NULL",
        (today,)).fetchone()
    won = db.execute(
        "SELECT COUNT(*) n, COALESCE(SUM(total),0) s FROM documents WHERE side='sale' AND"
        " (quote_status='accepted' OR (status='quote' AND converted_to IS NOT NULL))"
        " AND COALESCE(quote_status_at, date) BETWEEN ? AND ?", (start, end + " 23:59:59")).fetchone()
    top = db.execute(
        f"SELECT c.id, c.name, SUM(d.total) s, COUNT(*) n FROM documents d JOIN contacts c ON c.id=d.contact_id"
        f" WHERE d.{_SALES_WHERE.replace(' AND ', ' AND d.')} AND d.date BETWEEN ? AND ?"
        f" GROUP BY c.id HAVING SUM(d.total) > 0 ORDER BY s DESC LIMIT 5", (start, end)).fetchall()
    top_max = max([t["s"] for t in top] + [1])
    return dict(range=rng, ranges=RANGES, label=RANGES[rng], start=start, end=end,
                chart=bar_chart(series, money), series=series,
                total=now["s"], invoices=now["n"], before=before["s"], change=change,
                money_in=got["s"], payments=got["n"],
                owed=owed, owed_total=owed_total, overdue=sum(b["s"] for b in owed if b["key"] != "current"),
                quotes=quotes, won=won,
                top=[dict(id=t["id"], name=t["name"], s=t["s"], n=t["n"], pct=t["s"] * 100 / top_max) for t in top])
