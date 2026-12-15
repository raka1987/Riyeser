"""Promotions as a CSV file (owner, 8 Dec 2026: "download and upload a CSV file so they can do bulk entry, it saves
time"). Export writes every promotion; import adds or changes many at once. Each row goes through the same checks as
the Promotions screen (views/pos_promotions.clean), and nothing is saved unless every row is right.

Columns (headings in any order, any capitals):
  ID            empty for a new promotion; a promotion's number to change it (or a Name that's already here)
  Name          prints on the receipt
  Kind          percent, amount or fixed (also "Percentage off", "Amount off", "Fixed price")
  Value         10 for 10% off; 2.50 for $2.50 off (or a fixed price of $2.50, tax included);
                for Buy/Get: the % off the ones they get (100 or "free" = free)
  Applies to    Everything, or a list like Category:Coffee|Item:FW-REG (an item by its SKU or name)
  Buy at least  "when they buy at least N": N (2 or more)
  Buy, Get      "buy N, get M": N and M
  Most per sale optional limit (sets for Buy/Get, items for Buy at least)
  Starts, Ends  dates (2026-12-24 or 24/12/2026)
  Days          Mon,Tue... or Mon-Fri (empty: every day)
  From, Until   times, 15:00
  Code          optional promo code the cashier types
  Active        yes or no (empty: yes)
"""
import csv
import io
import re
from datetime import date

from werkzeug.datastructures import MultiDict

from . import pos_promos as PR

COLUMNS = ["ID", "Name", "Kind", "Value", "Applies to", "Buy at least", "Buy", "Get", "Most per sale", "Starts", "Ends",
           "Days", "From", "Until", "Code", "Active"]
ALIASES = {"id": "ID", "name": "Name", "kind": "Kind", "type": "Kind", "value": "Value", "amount": "Value",
           "appliesto": "Applies to", "for": "Applies to", "targets": "Applies to", "buyatleast": "Buy at least",
           "minimum": "Buy at least", "buy": "Buy", "get": "Get", "mostpersale": "Most per sale", "limit": "Most per sale",
           "starts": "Starts", "start": "Starts", "startdate": "Starts", "ends": "Ends", "end": "Ends", "enddate": "Ends",
           "days": "Days", "from": "From", "timefrom": "From", "until": "Until", "to": "Until", "timeto": "Until",
           "code": "Code", "promocode": "Code", "active": "Active"}
KIND_WORDS = {"percent": "percent", "percentage": "percent", "percentageoff": "percent", "%": "percent",
              "amount": "amount", "amountoff": "amount", "fixed": "fixed", "fixedprice": "fixed", "price": "fixed"}
DAYS = [d.lower() for d in PR.DAY_NAMES]
MAX_ROWS = 2000


def _k(s):
    return re.sub(r"[^a-z%]", "", (s or "").lower())


def export_csv(db):
    rows = db.execute("SELECT * FROM pos_promotions ORDER BY id").fetchall()
    tg = PR.targets_of(db, [r["id"] for r in rows])
    items = {r["id"]: (r["sku"] or r["name"]) for r in db.execute("SELECT id, sku, name FROM items")}
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\r\n")
    w.writerow(COLUMNS)
    for r in rows:
        j = PR.as_json(r, tg.get(r["id"]))
        mode = j["qty_mode"]
        v = r["value"] or 0
        value = f"{v:g}" if r["kind"] == "percent" else f"{v / 100:.2f}"
        applies = "Everything" if r["scope"] == "sale" else "|".join(
            f"Category:{t['v']}" if t["k"] == "category" else f"Item:{items.get(t['v'], t['v'])}" for t in j["targets"])
        d = j["days"]
        w.writerow([r["id"], r["name"], r["kind"], value, applies, j["qty_min"] or "" if mode == "all" else "",
                    j["qty_buy"] or "" if mode == "next" else "", j["qty_get"] or "" if mode == "next" else "",
                    j["max_uses"] or "", r["start_date"] or "", r["end_date"] or "",
                    ",".join(PR.DAY_NAMES[x] for x in d) if d and len(d) < 7 else "", r["time_from"] or "",
                    r["time_to"] or "", r["code"] or "", "yes" if r["active"] else "no"])
    return "﻿" + out.getvalue()


def _date(v, what):
    v = (v or "").strip()
    if not v:
        return ""
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", v)
    if m:   # Australian order: day/month/year
        try:
            return date(int(m[3]), int(m[2]), int(m[1])).isoformat()
        except ValueError:
            raise ValueError(f"{what} {v} isn't a date.")
    return v


def _time(v):
    v = (v or "").strip()
    m = re.fullmatch(r"(\d{1,2})[:.](\d{2})", v)
    return f"{int(m[1]):02d}:{m[2]}" if m else v


def _days(v):
    v = (v or "").strip().lower()
    if not v or v in ("every day", "everyday", "all", "daily"):
        return []
    out = set()
    for part in re.split(r"[,;/ ]+", v):
        if not part:
            continue
        if "-" in part:
            a, _, b = part.partition("-")
            if a[:3] not in DAYS or b[:3] not in DAYS:
                raise ValueError(f"Days: {part} isn't a range like Mon-Fri.")
            i, j = DAYS.index(a[:3]), DAYS.index(b[:3])
            out.update(range(i, j + 1) if i <= j else list(range(i, 7)) + list(range(0, j + 1)))
        elif part[:3] in DAYS:
            out.add(DAYS.index(part[:3]))
        else:
            raise ValueError(f"Days: {part} isn't a day. Write Mon, Tue, … or Mon-Fri.")
    return sorted(out)


def read(text):
    """[(row number, {column: value})] from the CSV text. Raises ValueError for a file that can't be read."""
    text = (text or "").lstrip("﻿")
    if not text.strip():
        raise ValueError("The file is empty.")
    try:
        dialect = csv.Sniffer().sniff(text[:4000], delimiters=",;\t")
        dialect.doublequote = True   # "" in quotes is one " (a 1/2" bolt); the sniffer misses it
    except csv.Error:
        dialect = csv.excel
    rows = list(csv.reader(io.StringIO(text), dialect))
    if not rows:
        raise ValueError("The file is empty.")
    head = [ALIASES.get(_k(h)) for h in rows[0]]
    if "Name" not in head:
        raise ValueError("The first row must be the headings, with at least a Name column. Download the template to "
                         "see them.")
    out = []
    for n, r in enumerate(rows[1:], start=2):
        if not any((c or "").strip() for c in r):
            continue
        out.append((n, {h: (r[i].strip() if i < len(r) else "") for i, h in enumerate(head) if h}))
    if len(out) > MAX_ROWS:
        raise ValueError(f"Up to {MAX_ROWS} promotions at a time.")
    return out


def to_form(row, pid=None):
    """A CSV row as the Promotions screen's form, for views/pos_promotions.clean."""
    f = MultiDict()
    f["name"] = row.get("Name", "")
    kind = KIND_WORDS.get(_k(row.get("Kind")), "") if row.get("Kind") else "percent"
    if row.get("Kind") and not kind:
        raise ValueError(f"Kind: {row.get('Kind')} isn't percent, amount or fixed.")
    f["kind"] = kind
    value = row.get("Value", "").replace("$", "").strip()
    buy, get, least = row.get("Buy", ""), row.get("Get", ""), row.get("Buy at least", "")
    if buy or get:
        f["qty_mode"], f["qty_buy"], f["qty_get"] = "next", buy, get
        if not value or value.lower() == "free" or value.replace("%", "") in ("100", "100.0"):
            f["get_off"] = "free"
        else:
            f["get_off"], f["get_pct"] = "pct", value.replace("%", "")
    elif least:
        f["qty_mode"], f["qty_min"], f["value"] = "all", least, value
    else:
        f["qty_mode"], f["value"] = "", value
    f["max_uses"] = row.get("Most per sale", "")
    applies = row.get("Applies to", "").strip()
    if not applies or applies.lower() in ("everything", "whole sale", "the whole sale", "all", "sale"):
        f["scope"] = "sale"
    else:
        f["scope"] = "list"
        for t in re.split(r"[|;\n]+", applies):
            if t.strip():
                f.add("target", t.strip())
    f["start_date"], f["end_date"] = _date(row.get("Starts"), "Starts:"), _date(row.get("Ends"), "Ends:")
    for d in _days(row.get("Days")):
        f.add("days", str(d))
    f["time_from"], f["time_to"] = _time(row.get("From")), _time(row.get("Until"))
    f["code"] = row.get("Code", "")
    if pid:
        f["id"] = str(pid)
    return f


def _active(v):
    v = (v or "").strip().lower()
    if v in ("", "yes", "y", "1", "true", "on", "active"):
        return 1
    if v in ("no", "n", "0", "false", "off", "inactive"):
        return 0
    raise ValueError(f"Active: {v} isn't yes or no.")


def plan(db, text, clean):
    """Check every row. Returns (plan, problems): plan [(row number, 'new'|'update', id or None, cleaned, active)],
    problems {row number: message}. clean: views/pos_promotions.clean."""
    from .ledger import PostingError
    rows = read(text)
    existing = {r["name"].lower(): r["id"] for r in db.execute("SELECT id, name FROM pos_promotions")}
    ids = {r["id"] for r in db.execute("SELECT id FROM pos_promotions")}
    out, problems, names, codes = [], {}, {}, {}
    for n, row in rows:
        try:
            pid = None
            if row.get("ID"):
                if not row["ID"].isdigit() or int(row["ID"]) not in ids:
                    raise ValueError(f"There's no promotion number {row['ID']} here (leave ID empty for a new one).")
                pid = int(row["ID"])
            elif row.get("Name", "").strip().lower() in existing:
                pid = existing[row["Name"].strip().lower()]
            p = clean(db, to_form(row, pid))
            active = _active(row.get("Active"))
            key = p["name"].lower()
            if key in names:
                raise ValueError(f"The name {p['name']} is also on row {names[key]}.")
            names[key] = n
            if p["code"]:
                if p["code"] in codes:
                    raise ValueError(f"The code {p['code']} is also on row {codes[p['code']]}.")
                codes[p["code"]] = n
            out.append((n, "update" if pid else "new", pid, p, active))
        except (ValueError, PostingError) as e:
            problems[n] = str(e)
    if not rows:
        problems[0] = "There are no promotions in the file, only headings."
    return out, problems
