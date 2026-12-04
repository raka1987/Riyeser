"""Product fields for administrators only (POS 2.13.0, P1; register POS-06).

What a product costs and where it comes from are the business's own figures. Only administrators see or change:
  * the cost: buying price, average cost, stock value, the unit cost of each stock movement;
  * buying: preferred supplier, the supplier's product code, the item type;
  * reordering: reorder level and "reorder up to" (the product's own and each location's);
  * the accounts it posts to (income, cost of sales, inventory) - the "accounting category".
Everyone else who can open Products (for example "Stock & products" staff) sees the name, codes, barcodes, category,
price, tax and stock, and can still add and change those. The fields are left out of the page itself (not just
hidden), and the server keeps their saved values whatever a non-administrator sends. The till's product list
never carried them (riyeser/views/pos.py _items).

items.item_type      stock / ingredient / packaging / consumable / service / other (NULL = not set)
items.supplier_code  the supplier's own code for the product (on purchase orders)
"""
from flask import g

ITEM_TYPES = {"": "Not set", "stock": "Stock for sale", "ingredient": "Ingredient (used to make things)",
              "packaging": "Packaging", "consumable": "Used in the business (not sold)", "service": "Service",
              "other": "Other"}
# the columns only an administrator may set (whatever a form sends)
ADMIN_COLUMNS = ("buy_price", "income_account_id", "expense_account_id", "asset_account_id", "reorder_level",
                 "reorder_up_to", "supplier_id", "supplier_code", "item_type")


def ensure_schema(db):
    have = {r["name"] for r in db.execute("PRAGMA table_info(items)")}
    for col in ("item_type", "supplier_code"):
        if col not in have:
            db.execute(f"ALTER TABLE items ADD COLUMN {col} TEXT")


def sees_admin_fields(user=None):
    user = user if user is not None else g.get("user")
    return bool(user) and user["role"] == "admin"
