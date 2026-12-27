"""POS > Kitchen & screens: "Log out" on a paired screen asks first, whatever the screen is called.

The screen's name is typed on the tablet when it's paired ("Sam's tablet"). It used to go inside the button's inline
script (onsubmit="return confirm('Sign Sam's tablet out? …')"): the apostrophe ended the text, the script didn't run,
and the screen was logged out without the question. The question now goes in data-confirm, which app.js asks."""
import html
import re

from riyeser.db import get_db
from tests.test_pos_complete import shop, kitchen_screen  # noqa: F401  (the fixture)


def pair(s, name):
    c = s["c"]
    c.post("/pos/kitchen", data={"what": "pair"})
    with s["app"].app_context():
        from riyeser.views.kds import settings
        code = settings(get_db())["pair_code"]
    r = s["app"].test_client().post("/kds/pair", data={"code": code, "name": name})
    assert r.status_code == 302


def logout_forms(page):
    return [f for f in re.findall(r"<form\b[^>]*>(?:(?!</form>).)*</form>", page, re.S) if 'value="revoke"' in f]


def test_log_out_asks_even_when_the_screen_name_has_an_apostrophe(shop):  # noqa: F811
    kitchen_screen(shop)
    pair(shop, "Sam's tablet")
    page = shop["c"].get("/pos/kitchen").get_data(as_text=True)
    forms = logout_forms(page)
    assert len(forms) == 1
    form = forms[0]
    assert "onsubmit" not in form       # no inline script for the name to break
    m = re.search(r'data-confirm="([^"]*)"', form)
    assert m and html.unescape(m.group(1)) == "Sign Sam's tablet out? It will need a new code."


def test_a_screen_name_cannot_add_script_to_the_page(shop):  # noqa: F811
    kitchen_screen(shop)
    pair(shop, "x')||alert(1)//")
    form = logout_forms(shop["c"].get("/pos/kitchen").get_data(as_text=True))[0]
    assert "onsubmit" not in form and "alert(1)" not in html.unescape(form.split("data-confirm=")[0])
