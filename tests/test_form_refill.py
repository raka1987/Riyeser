"""A save that fails keeps what was typed (owner, 7 Dec 2026: "when a prompt pops up with an error it deletes
everything you just typed"). The error sends them back to the page; that page now carries what they sent, once, and
riyeser/static/app.js puts it back in the form. Passwords and PINs are never kept. Synthetic data only."""
import json
import re

from tests.test_pos_p51_fixtures import nz, q  # noqa: F401


def _refill(html):
    m = re.search(r'<script type="application/json" id="form-refill">(.*?)</script>', html, re.S)
    return json.loads(m.group(1)) if m else None


def _fail_then_view(c, url, data, back=None, files=None):
    back = back or url
    r = c.post(url, data={**data, **(files or {})}, headers={"Referer": "http://localhost" + back},
               content_type="multipart/form-data" if files else None)
    assert r.status_code == 302, r.status_code
    return c.get(back).get_data(as_text=True)


def test_a_new_item_that_fails_comes_back_with_everything_typed(nz):
    a = nz["admin"]
    assert a.post("/inventory/new", data={"sku": "BER1", "name": "Taken", "active": "1"}).status_code == 302
    sent = {"sku": "BER1", "name": "Berry smoothie", "description": "Fresh berries", "category": "Drinks",
            "sell_price": "8.50", "buy_price": "3.20", "opening_qty": "12", "barcodes": "9300000000011",
            "is_sold": "1", "is_bought": "1", "active": "1", "reorder_level": "4", "reorder_up_to": "20"}
    page = _fail_then_view(a, "/inventory/new", sent)
    assert "SKU BER1 is already used by Taken." in page
    got = _refill(page)
    assert got, "the page should carry what was typed"
    for k, v in sent.items():
        assert got["fields"][k] == [v], k
    # once only: the next visit is a clean form again
    assert _refill(a.get("/inventory/new").get_data(as_text=True)) is None


def test_a_chosen_photo_asks_to_be_chosen_again(nz):
    import io
    a = nz["admin"]
    a.post("/inventory/new", data={"sku": "P1", "name": "Taken", "active": "1"})
    page = _fail_then_view(a, "/inventory/new", {"sku": "P1", "name": "Second", "active": "1"},
                           files={"photo": (io.BytesIO(b"x"), "berry.jpg")})
    got = _refill(page)
    assert got["files"] == ["photo"] and got["fields"]["name"] == ["Second"]


def test_only_the_page_it_came_from_gets_it_back(nz):
    a = nz["admin"]
    a.post("/inventory/new", data={"sku": "X1", "name": "Taken", "active": "1"})
    a.post("/inventory/new", data={"sku": "X1", "name": "Again", "active": "1"},
           headers={"Referer": "http://localhost/inventory/new"})
    assert _refill(a.get("/inventory/").get_data(as_text=True)) is None    # somewhere else: dropped
    assert _refill(a.get("/inventory/new").get_data(as_text=True)) is None  # and not kept for later


def test_users_form_keeps_typing_but_never_the_password_or_pin(nz):
    a = nz["admin"]
    sent = {"username": "admin", "full_name": "Second Admin", "email": "second@example.test", "password": "Secret-pass-123",
            "preset": "readonly", "till_pin": "4321"}
    page = _fail_then_view(a, "/users/save", sent, back="/users")
    assert "That username is taken" in page
    got = _refill(page)["fields"]
    assert got["full_name"] == ["Second Admin"] and got["email"] == ["second@example.test"] and got["preset"] == ["readonly"]
    assert "password" not in got and "till_pin" not in got
    assert "Secret-pass-123" not in page and "4321" not in page.split('id="form-refill"')[1].split("</script>")[0]


def test_customer_form_keeps_typing(nz):
    a = nz["admin"]
    sent = {"name": "", "email": "kim@example.test", "phone": "08 8123 4567", "address": "12 King William St, Adelaide"}
    page = _fail_then_view(a, "/cards/customer/new", sent)
    assert "Name is required." in page
    got = _refill(page)["fields"]
    assert got["email"] == ["kim@example.test"] and got["phone"] == ["08 8123 4567"]
    assert got["address"] == ["12 King William St, Adelaide"]


def test_adjust_stock_keeps_the_memo(nz):
    a = nz["admin"]
    a.post("/inventory/new", data={"sku": "S1", "name": "Stock one", "active": "1", "is_inventoried": "1"})
    iid = q(nz, "SELECT id FROM items WHERE sku='S1'")[0][0]
    page = _fail_then_view(a, f"/inventory/{iid}/adjust", {"date": "2026-12-07", "qty": "", "memo": "Delivery from Bunnings"},
                           back=f"/inventory/{iid}")
    assert _refill(page)["fields"]["memo"] == ["Delivery from Bunnings"]
