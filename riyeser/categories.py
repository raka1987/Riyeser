"""Product categories (the POS tabs). A product's category is still the text in items.category, as it always was;
item_categories only remembers categories made before any product is in them (owner, 7 Dec 2026: "an option to
create category in stock panel"). The list a person sees is both together. Renaming or removing one changes the
products in it, and the POS promotions aimed at it, so nothing is left pointing at an old name."""

MAX_NAME = 40


def ensure_schema(db):
    db.execute("CREATE TABLE IF NOT EXISTS item_categories (name TEXT PRIMARY KEY COLLATE NOCASE,"
               " created_at TEXT DEFAULT (datetime('now','localtime')))")


def _clean(name):
    n = " ".join((name or "").split())
    if not n:
        raise ValueError("Type a name for the category.")
    if len(n) > MAX_NAME:
        raise ValueError(f"Keep the category name to {MAX_NAME} characters or fewer.")
    return n


def all_categories(db):
    """[{name, items}] every category, from products and from item_categories, A to Z. items: products in it
    (a variant counts with its product, so only products without a parent)."""
    ensure_schema(db)
    counts = {}
    for r in db.execute("SELECT category, COUNT(*) n FROM items WHERE COALESCE(TRIM(category),'')<>'' AND parent_id IS NULL"
                        " GROUP BY category COLLATE NOCASE"):
        counts[r[0]] = r[1]
    seen = {k.lower() for k in counts}
    for (n,) in db.execute("SELECT name FROM item_categories"):
        if n.lower() not in seen:
            counts[n] = 0
            seen.add(n.lower())
    return [{"name": k, "items": counts[k]} for k in sorted(counts, key=str.lower)]


def names(db):
    return [c["name"] for c in all_categories(db)]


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
    db.execute("DELETE FROM item_categories WHERE name=?", (old_c["name"],))
    db.execute("INSERT OR IGNORE INTO item_categories (name) VALUES (?)", (n,))
    if _promo_table(db):
        db.execute("UPDATE pos_promotions SET category=? WHERE category=? COLLATE NOCASE", (n, old_c["name"]))
    return n


def remove(db, name, move_to=None):
    """Remove a category. Its products move to move_to (another category), or to no category when it's empty."""
    c = _existing(db, name or "")
    if not c:
        raise ValueError("That category doesn't exist any more.")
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
    return c["items"], target
