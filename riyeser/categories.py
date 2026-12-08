"""Product categories (the POS tabs). A product's category is still the text in items.category, as it always was;
item_categories only remembers categories made before any product is in them (owner, 7 Dec 2026: "an option to
create category in stock panel"). The list a person sees is both together. Renaming or removing one changes the
products in it, and the POS promotions aimed at it, so nothing is left pointing at an old name."""

MAX_NAME = 40
SEP = " › "   # how a sub-category is written: "Drinks › Hot drinks"

# Colours a category can have on the till: dark enough for white text, and told apart by name too (owner, 7 Dec
# 2026: "till tile order and colours"). The first ten are the till's automatic ones (views/pos.py PALETTE).
COLOURS = [("#0e7c72", "Teal"), ("#2563eb", "Blue"), ("#c2410c", "Orange"), ("#7c3aed", "Purple"),
           ("#b45309", "Amber"), ("#be185d", "Pink"), ("#15803d", "Green"), ("#0369a1", "Sky"), ("#9f1239", "Red"),
           ("#4d7c0f", "Olive"), ("#475467", "Grey"), ("#1e293b", "Slate")]


def ensure_schema(db):
    db.execute("CREATE TABLE IF NOT EXISTS item_categories (name TEXT PRIMARY KEY COLLATE NOCASE,"
               " created_at TEXT DEFAULT (datetime('now','localtime')))")
    # the till's order and colour of each tab, and its parent for a sub-category (7 Dec 2026)
    have = {r[1] for r in db.execute("PRAGMA table_info(item_categories)")}
    for col, decl in (("sort_order", "INTEGER"), ("color", "TEXT"), ("parent", "TEXT COLLATE NOCASE")):
        if col not in have:
            db.execute(f"ALTER TABLE item_categories ADD COLUMN {col} {decl}")
    # a product's place among its category's tiles on the till (NULL: A to Z by name, as before)
    if "pos_sort" not in {r[1] for r in db.execute("PRAGMA table_info(items)")}:
        db.execute("ALTER TABLE items ADD COLUMN pos_sort INTEGER")


def _clean(name):
    n = " ".join((name or "").split())
    if not n:
        raise ValueError("Type a name for the category.")
    if len(n) > MAX_NAME:
        raise ValueError(f"Keep the category name to {MAX_NAME} characters or fewer.")
    return n


def _flat(db):
    """{lower name: {name, items, sort_order, color, parent}} every category, from products and item_categories."""
    ensure_schema(db)
    out = {}
    for r in db.execute("SELECT category, COUNT(*) n FROM items WHERE COALESCE(TRIM(category),'')<>'' AND parent_id IS NULL"
                        " GROUP BY category COLLATE NOCASE"):
        out[r[0].lower()] = {"name": r[0], "items": r[1], "sort_order": None, "color": None, "parent": None}
    for r in db.execute("SELECT name, sort_order, color, parent FROM item_categories"):
        c = out.setdefault(r[0].lower(), {"name": r[0], "items": 0})
        c.update(sort_order=r[1], color=r[2], parent=r[3])
    for c in out.values():   # a parent that no longer exists, or itself: the category is top-level again
        p = (c.get("parent") or "").lower()
        if not p or p == c["name"].lower() or p not in out:
            c["parent"] = None
        else:
            c["parent"] = out[p]["name"]
    return out


def _key(c):
    return (c["sort_order"] is None, c["sort_order"] or 0, c["name"].lower())


def all_categories(db):
    """[{name, items, sort_order, color, parent, label, depth, children}] every category in the till's order: each
    top-level one, then its sub-categories under it. items: products in it (a variant counts with its product, so
    only products without a parent). Without an order set, it's A to Z, as before."""
    flat = _flat(db)
    tops = sorted((c for c in flat.values() if not c["parent"]), key=_key)
    out = []
    for t in tops:
        kids = sorted((c for c in flat.values() if c["parent"] and c["parent"].lower() == t["name"].lower()), key=_key)
        out.append(dict(t, label=t["name"], depth=0, children=[k["name"] for k in kids], shown=t["color"]))
        out += [dict(k, label=t["name"] + SEP + k["name"], depth=1, children=[], shown=k["color"] or t["color"])
                for k in kids]
    return out


def names(db):
    return [c["name"] for c in all_categories(db)]


def groups(db):
    """[(parent or None, [names])] for a grouped list: each top-level category with its sub-categories."""
    out = []
    for c in all_categories(db):
        if c["depth"] == 0:
            out.append((c["name"] if c["children"] else None, [c["name"]] + c["children"]))
    return out


def descendants(db, name):
    """The category and its sub-categories, lower-cased: a promotion on "Drinks" also covers "Hot drinks"."""
    n = (name or "").strip().lower()
    if not n:
        return set()
    return {n} | {c["name"].lower() for c in _flat(db).values() if (c["parent"] or "").lower() == n}


def parent_of(db, name):
    """A sub-category's parent category, or None."""
    c = _flat(db).get((name or "").strip().lower())
    return c["parent"] if c else None


def _row(db, name):
    """Make sure the category has its own row in item_categories (one only on products has none yet)."""
    db.execute("INSERT OR IGNORE INTO item_categories (name) VALUES (?)", (name,))


def set_order(db, ordered):
    """The till's tab order: ordered is the category names, first to last (sub-categories ordered among themselves)."""
    flat = _flat(db)
    for i, n in enumerate(ordered or []):
        c = flat.get((n or "").strip().lower())
        if c:
            _row(db, c["name"])
            db.execute("UPDATE item_categories SET sort_order=? WHERE name=?", (i + 1, c["name"]))


def move(db, name, step):
    """Move a category one place earlier (step -1) or later (+1) among the ones at its level (main categories, or
    the sub-categories of its main one). Everything at that level then has a set order."""
    cats = all_categories(db)
    c = next((x for x in cats if x["name"].lower() == (name or "").strip().lower()), None)
    if not c:
        raise ValueError("That category doesn't exist any more.")
    level = [x["name"] for x in cats if x["depth"] == c["depth"] and (x["parent"] or "") == (c["parent"] or "")]
    i = level.index(c["name"])
    j = max(0, min(len(level) - 1, i + (1 if step > 0 else -1)))
    level[i], level[j] = level[j], level[i]
    set_order(db, level)


def set_color(db, name, color):
    """A category's colour on the till: one of COLOURS, or empty for automatic."""
    c = _existing(db, name or "")
    if not c:
        raise ValueError("That category doesn't exist any more.")
    color = (color or "").strip().lower() or None
    if color and color not in {h for h, _ in COLOURS}:
        raise ValueError("Choose one of the colours on the list.")
    _row(db, c["name"])
    db.execute("UPDATE item_categories SET color=? WHERE name=?", (color, c["name"]))


def set_parent(db, name, parent):
    """Put a category under another (a sub-category), or back at the top (parent empty). One level deep."""
    flat = _flat(db)
    c = flat.get((name or "").strip().lower())
    if not c:
        raise ValueError("That category doesn't exist any more.")
    p = None
    if (parent or "").strip():
        pc = flat.get(parent.strip().lower())
        if not pc:
            raise ValueError("Choose a category to put it under.")
        if pc["name"].lower() == c["name"].lower():
            raise ValueError("A category can't go under itself.")
        if pc["parent"]:
            raise ValueError(f"{pc['name']} is itself under {pc['parent']}. Choose a main category.")
        if any((k["parent"] or "").lower() == c["name"].lower() for k in flat.values()):
            raise ValueError(f"{c['name']} has its own sub-categories, so it stays a main category.")
        p = pc["name"]
    _row(db, c["name"])
    db.execute("UPDATE item_categories SET parent=?, sort_order=NULL WHERE name=?", (p, c["name"]))
    return p


def items_in(db, name):
    """The products in a category (no variants), in their till order: [{id, name, sku, pos_sort}]."""
    ensure_schema(db)
    return [dict(r) for r in db.execute(
        "SELECT id, name, sku, pos_sort FROM items WHERE category=? COLLATE NOCASE AND parent_id IS NULL AND active=1"
        " ORDER BY pos_sort IS NULL, pos_sort, name COLLATE NOCASE", (name,))]


def set_item_order(db, name, ids):
    """The order of a category's tiles on the till: ids first to last. Only products in that category move."""
    ensure_schema(db)
    mine = {r["id"] for r in items_in(db, name)}
    for i, iid in enumerate(int(x) for x in ids or [] if str(x).strip().isdigit()):
        if iid in mine:
            db.execute("UPDATE items SET pos_sort=? WHERE id=?", (i + 1, iid))


def reset_item_order(db, name):
    """Back to A to Z by name."""
    ensure_schema(db)
    db.execute("UPDATE items SET pos_sort=NULL WHERE category=? COLLATE NOCASE", (name,))


def _existing(db, name):
    return next((c for c in all_categories(db) if c["name"].lower() == name.lower()), None)


def add(db, name):
    n = _clean(name)
    if _existing(db, n):
        raise ValueError(f"There's already a category called {n}.")
    db.execute("INSERT INTO item_categories (name) VALUES (?)", (n,))
    return n


def remember(db, name):
    """A product was saved with this category: keep it on the list (quietly, if it's already there)."""
    n = " ".join((name or "").split())
    if n:
        ensure_schema(db)
        db.execute("INSERT OR IGNORE INTO item_categories (name) VALUES (?)", (n[:MAX_NAME],))


def _promo_table(db):
    return bool(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pos_promotions'").fetchone())


def rename(db, old, new):
    old_c = _existing(db, old or "")
    if not old_c:
        raise ValueError("That category doesn't exist any more.")
    n = _clean(new)
    other = _existing(db, n)
    if other and other["name"].lower() != old_c["name"].lower():
        raise ValueError(f"There's already a category called {n}. To join them, remove {old_c['name']} and move its "
                         f"products to {n}.")
    db.execute("UPDATE items SET category=? WHERE category=? COLLATE NOCASE", (n, old_c["name"]))
    if n.lower() == old_c["name"].lower():   # only the capitals change: keep its order, colour and parent
        db.execute("UPDATE item_categories SET name=? WHERE name=?", (n, old_c["name"]))
    else:
        db.execute("DELETE FROM item_categories WHERE name=?", (old_c["name"],))
        db.execute("INSERT OR IGNORE INTO item_categories (name, sort_order, color, parent) VALUES (?,?,?,?)",
                   (n, old_c.get("sort_order"), old_c.get("color"), old_c.get("parent")))
    db.execute("INSERT OR IGNORE INTO item_categories (name) VALUES (?)", (n,))
    db.execute("UPDATE item_categories SET parent=? WHERE parent=? COLLATE NOCASE", (n, old_c["name"]))   # its subs follow
    if _promo_table(db):
        db.execute("UPDATE pos_promotions SET category=? WHERE category=? COLLATE NOCASE", (n, old_c["name"]))
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pos_promo_targets'").fetchone():
            db.execute("UPDATE pos_promo_targets SET value=? WHERE kind='category' AND value=? COLLATE NOCASE",
                       (n, old_c["name"]))
    return n


def remove(db, name, move_to=None, children_to=None):
    """Remove a category. Its products move to move_to (another category), or to no category when it's empty.
    Its sub-categories go under children_to (another main category), or become main categories themselves."""
    c = _existing(db, name or "")
    if not c:
        raise ValueError("That category doesn't exist any more.")
    if c.get("children"):
        under = None
        if (children_to or "").strip():
            t = _existing(db, children_to)
            if not t or t["depth"] or t["name"].lower() == c["name"].lower():
                raise ValueError("Choose another main category for its sub-categories, or let them become main ones.")
            under = t["name"]
        db.execute("UPDATE item_categories SET parent=?, sort_order=NULL WHERE parent=? COLLATE NOCASE", (under, c["name"]))
    target = None
    if move_to:
        t = _existing(db, move_to)
        if not t:
            raise ValueError("Choose a category to move its products to.")
        if t["name"].lower() == c["name"].lower():
            raise ValueError("Choose a different category to move its products to.")
        target = t["name"]
    if c["items"] and not target:
        raise ValueError(f"{c['name']} has {c['items']} product{'s' if c['items'] != 1 else ''}. Choose a category to "
                         f"move {'them' if c['items'] != 1 else 'it'} to first.")
    db.execute("UPDATE items SET category=? WHERE category=? COLLATE NOCASE", (target, c["name"]))
    db.execute("DELETE FROM item_categories WHERE name=?", (c["name"],))
    if _promo_table(db):
        if target:
            db.execute("UPDATE pos_promotions SET category=? WHERE category=? COLLATE NOCASE", (target, c["name"]))
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pos_promo_targets'").fetchone():
            if target:   # a promotion for it now covers where its products went
                db.execute("UPDATE pos_promo_targets SET value=? WHERE kind='category' AND value=? COLLATE NOCASE",
                           (target, c["name"]))
            else:        # it was empty: nothing to cover any more
                db.execute("DELETE FROM pos_promo_targets WHERE kind='category' AND value=? COLLATE NOCASE",
                           (c["name"],))
    return c["items"], target
