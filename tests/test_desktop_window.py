"""Riyeser POS 2.11.2, the owner's report "closing the receipt print screen closes the whole application".

The print preview covers the whole Riyeser POS window, so the owner closed it with the only X in sight: the app
window's own. That closed the program. These tests drive riyeser/desktop.py with a stand-in for pywebview that
behaves as pywebview does on Windows: the X (or Alt+F4, or destroy()) first runs the `closing` handlers (any False
keeps the window), then the window closes, and the program ends when the last window has closed.
Synthetic data only; nothing is printed."""
import os
import re
import sys
import threading
import time
import types
import webbrowser
from pathlib import Path

import pytest

from riyeser import desktop
from riyeser.db import get_db
from tests.test_pos_pins import shop  # noqa: F401  (the fixture)

ROOT = Path(__file__).resolve().parent.parent
HOME = "http://127.0.0.1:53124"


class FakeEvent:
    def __init__(self):
        self.items = []

    def __iadd__(self, f):
        self.items.append(f)
        return self

    def set(self):   # pywebview's Event.set(): True ("cancel") when any handler returned False
        return any([f() is False for f in self.items])


class FakeWindow:
    def __init__(self, wv, title, url, js_api=None, **kw):
        self.wv, self.title, self.url, self.js_api, self.kw = wv, title, url, js_api, kw
        self.events = types.SimpleNamespace(closing=FakeEvent(), closed=FakeEvent(), loaded=threading.Event(),
                                            before_show=FakeEvent())
        self.open = True
        self.loads, self.js = [], []
        self.answer = "close"      # what the page answers to evaluate_js

    def destroy(self):             # = the title bar's X / Alt+F4 (WinForms FormClosing, then FormClosed)
        if not self.open:
            return
        if self.events.closing.set():
            return
        self.open = False
        self.wv.windows.remove(self)
        self.events.closed.set()
        if not self.wv.windows:
            self.wv.running = False   # pywebview: the last window closed, webview.start() returns

    x = destroy                    # the person pressing the window's X

    def get_current_url(self):
        return self.url

    def load_url(self, url):
        self.loads.append(url)
        self.url = url

    def evaluate_js(self, js):
        self.js.append(js)
        a = self.answer
        return a() if callable(a) else a


class FakeWebview:
    def __init__(self):
        self.windows, self.settings, self.running, self.scenario = [], {}, False, None

    def create_window(self, title, url, **kw):
        w = FakeWindow(self, title, url, **kw)
        self.windows.append(w)
        return w

    def start(self, *a, **kw):
        self.running = True
        if self.scenario:
            self.scenario(self)


def now(guard):
    guard.spawn = lambda f: f()    # run what the guard would start in the background straight away
    return guard


def main_window(ask_first=False):
    wv = FakeWebview()
    w, g = desktop.open_main_window(wv, "Riyeser POS", HOME + "/pos/", HOME, ask_first=ask_first)
    wv.running = True
    return wv, w, now(g)


# ================================================================ the X while the print box is showing
def test_the_app_windows_x_during_a_print_preview_closes_the_preview_not_the_program():
    wv, w, g = main_window()
    api = w.js_api
    api.printing(True)                         # the receipt's beforeprint (inapp.js / print_page.js)
    w.x()                                      # what the owner did
    assert w.open and wv.running and wv.windows == [w]
    assert w.loads == [HOME + "/pos/"]         # the print preview is closed by showing the till again
    w.x()                                      # the X again, no print box now: the program closes
    assert not w.open and not wv.running


def test_after_printing_the_x_closes_as_usual():
    wv, w, g = main_window()
    w.js_api.printing(True)
    w.js_api.printing(False)                   # afterprint: printed, or Cancel
    w.x()
    assert not wv.running and w.loads == []


def test_alt_f4_and_destroy_go_the_same_way_as_the_x():
    wv, w, g = main_window()
    g.printing(True)
    w.destroy()
    assert w.open and wv.running


def test_a_print_notice_never_followed_by_afterprint_does_not_keep_the_program_open_for_ever():
    wv, w, g = main_window()
    t = [1000.0]
    g.clock = lambda: t[0]
    g.printing(True)
    t[0] += desktop.MainWindowGuard.PRINT_STALE + 1
    w.x()
    assert not wv.running


def test_the_preview_is_closed_with_one_of_our_own_pages_only():
    wv, w, g = main_window()
    w.url = "https://example.com/elsewhere"
    g.printing(True)
    w.x()
    assert w.loads == [HOME] and w.open


# ================================================================ Riyeser POS asks once, only with a sale / till open
def test_pos_with_a_sale_on_the_till_asks_once_and_close_closes():
    wv, w, g = main_window(ask_first=True)
    w.answer = "asked"                         # the till is showing "Close Riyeser POS? The current sale is kept."
    w.x()
    assert w.open and wv.running and w.js == [desktop.ASK_CLOSE_JS]
    w.js_api.close_app()                       # [Close]
    assert not w.open and not wv.running


def test_pos_keep_working_keeps_the_program_and_the_next_x_asks_again():
    wv, w, g = main_window(ask_first=True)
    w.answer = "asked"
    w.x()
    w.js_api.keep_working()                    # [Keep working]
    assert w.open
    w.x()
    assert w.open and len(w.js) == 2           # asked again
    w.x()                                      # the X again while it is asking: close
    assert not w.open and not wv.running


def test_pos_with_nothing_on_the_till_closes_without_a_question():
    wv, w, g = main_window(ask_first=True)
    w.answer = "close"                         # no sale, till not open (or not the till screen): no pop-up
    w.x()
    assert not wv.running


def test_pos_page_that_does_not_answer_does_not_stop_the_program_closing(monkeypatch):
    monkeypatch.setattr(desktop.MainWindowGuard, "ASK_TIMEOUT", 0.2)
    wv, w, g = main_window(ask_first=True)
    w.answer = lambda: time.sleep(2) or "asked"   # a busy page
    w.x()
    assert not wv.running


def test_the_print_box_comes_before_the_question():
    wv, w, g = main_window(ask_first=True)
    w.answer = "asked"
    g.printing(True)
    w.x()
    assert w.js == [] and w.loads == [HOME + "/pos/"] and w.open


def test_other_programs_close_without_asking():
    wv, w, g = main_window(ask_first=False)
    w.answer = "asked"
    w.x()
    assert not wv.running and w.js == []


# ================================================================ only the main window ends the program
def test_closing_another_window_with_its_x_leaves_the_main_window_open():
    wv, w, g = main_window(ask_first=True)
    other = wv.create_window("Receipt", HOME + "/pos/receipt/1")
    other.x()
    assert not other.open and w.open and wv.running and wv.windows == [w]
    assert w.js == []                          # nothing asked of the till either


def test_closing_the_main_window_closes_the_others_and_ends_the_program():
    wv, w, g = main_window()
    a, b = wv.create_window("A", HOME + "/a"), wv.create_window("B", HOME + "/b")
    w.x()
    assert not w.open and not a.open and not b.open and not wv.running


def test_the_pages_api_has_only_the_three_calls():
    api = desktop.DesktopApi(desktop.MainWindowGuard(HOME))
    assert sorted(n for n in dir(api) if not n.startswith("_")) == ["close_app", "keep_working", "printing"]


# ================================================================ the Windows print box instead of the preview
def test_webview2_is_asked_for_the_windows_print_box():
    env = {}
    assert desktop.use_system_print_dialog(env)
    args = env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"].split()
    assert "--disable-print-preview" in args
    assert "--disable-features=ElasticOverscroll" in args      # pywebview's own, kept
    desktop.use_system_print_dialog(env)
    assert env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"].split().count("--disable-print-preview") == 1
    env = {"WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": "--some-flag"}
    desktop.use_system_print_dialog(env)
    assert env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"].split() == [
        "--disable-features=ElasticOverscroll", "--some-flag", "--disable-print-preview"]
    env = {"RIYESER_PRINT_PREVIEW": "1"}
    assert not desktop.use_system_print_dialog(env) and "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS" not in env


class _Props:
    def __init__(self):
        self.AdditionalBrowserArguments = ""


class _WebView2:
    def __init__(self):
        self.CreationProperties = None
        self.started_with = None

    def EnsureCoreWebView2Async(self, _env):     # WebView2 takes its start-up arguments here, once
        self.started_with = self.CreationProperties.AdditionalBrowserArguments


class _Scheduler:
    @staticmethod
    def FromCurrentSynchronizationContext():
        return "ui-scheduler"


def _pywebview_621():
    """pywebview 6.2.1's webview.platforms.edgechromium, as far as the start of a window's WebView2 goes."""
    mod = types.SimpleNamespace(WebView2=_WebView2, TaskScheduler=_Scheduler, CoreWebView2CreationProperties=_Props)

    class EdgeChrome:
        def __init__(self, form, window, cache_dir):
            self.webview = mod.WebView2()
            props = mod.CoreWebView2CreationProperties()
            props.AdditionalBrowserArguments = "--disable-features=ElasticOverscroll"
            props.AdditionalBrowserArguments += " --allow-file-access-from-files"
            self.webview.CreationProperties = props
            self.syncContextTaskScheduler = mod.TaskScheduler.FromCurrentSynchronizationContext()
            self.webview.EnsureCoreWebView2Async(None)
    mod.EdgeChrome = EdgeChrome
    return mod


def _pywebview_newer():
    mod = types.SimpleNamespace()

    class WebView2Core:
        def _build_browser_args(self):
            return "--disable-features=ElasticOverscroll --allow-file-access-from-files"

    class WinFormsEdgeChrome(WebView2Core):
        def __init__(self, form, window, cache_dir):
            self.webview = _WebView2()
            props = _Props()
            props.AdditionalBrowserArguments = self._build_browser_args()
            self.webview.CreationProperties = props
            self.webview.EnsureCoreWebView2Async(None)
    mod.WinFormsEdgeChrome = WinFormsEdgeChrome
    return mod


@pytest.mark.parametrize("make", [_pywebview_621, _pywebview_newer])
def test_every_webview2_starts_with_the_windows_print_box(make):
    mod = make()
    assert desktop.add_print_arg_to_pywebview(mod)
    assert desktop.add_print_arg_to_pywebview(mod)       # twice: still once on the command line
    cls = getattr(mod, "WinFormsEdgeChrome", None) or mod.EdgeChrome
    for _ in range(2):                                  # the main window, then a second one
        e = cls(None, None, "cache")
        assert e.webview.started_with.split() == [
            "--disable-features=ElasticOverscroll", "--allow-file-access-from-files", "--disable-print-preview"]
    if hasattr(mod, "TaskScheduler"):                   # pywebview's own names are back as they were
        assert mod.WebView2 is _WebView2 and mod.TaskScheduler is _Scheduler
        assert e.syncContextTaskScheduler == "ui-scheduler"


def test_no_webview2_no_print_box_nothing_breaks():
    assert desktop.add_print_arg_to_pywebview(types.SimpleNamespace()) is False
    odd = types.SimpleNamespace(EdgeChrome=type("EdgeChrome", (), {}))   # a pywebview that works differently
    assert desktop.add_print_arg_to_pywebview(odd) is False
    if os.name != "nt":
        assert desktop.add_print_arg_to_pywebview() is False             # macOS, Linux


def test_the_x_during_printing_really_reloads_the_page_in_webview2():
    """pywebview 6.2.1's load_url() of the same address does nothing and leaves every later script waiting."""
    reloaded = []
    core = types.SimpleNamespace(Reload=lambda: reloaded.append(1))
    native = types.SimpleNamespace(webview=types.SimpleNamespace(CoreWebView2=core),
                                   Invoke=lambda f: f())
    fake_system = types.SimpleNamespace(Func={object: lambda fn: fn}, Type=object)
    import sys as _sys
    _sys.modules["System"] = fake_system
    try:
        w = types.SimpleNamespace(native=native, load_url=lambda u: pytest.fail("load_url used"))
        assert desktop.reload_page(w, HOME + "/pos/") == "reload" and reloaded == [1]
    finally:
        del _sys.modules["System"]
    loads = []
    plain = types.SimpleNamespace(native=None, load_url=loads.append)   # macOS, Linux
    assert desktop.reload_page(plain, HOME + "/pos/") == "load_url" and loads == [HOME + "/pos/"]


# ================================================================ the real main(), with the stand-in pywebview
@pytest.mark.parametrize("edition,asks", [("pos", True), ("plus", False)])
def test_main_opens_one_guarded_window(monkeypatch, tmp_path, edition, asks):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    monkeypatch.delenv("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", raising=False)
    monkeypatch.delenv("RIYESER_PRINT_PREVIEW", raising=False)
    import waitress
    monkeypatch.setattr(waitress, "serve", lambda *a, **kw: None)
    monkeypatch.setattr(desktop, "_wait_until_up", lambda url, timeout=30: True)
    for n in ("open", "open_new", "open_new_tab"):
        monkeypatch.setattr(webbrowser, n, getattr(webbrowser, n))   # put back after the test
    wv = FakeWebview()
    seen = {}

    def scenario(wv):
        (w,) = wv.windows
        seen["url"] = w.url
        seen["api"] = w.js_api
        w.answer = "asked"
        w.js_api.printing(True)
        w.x()                                  # the X during the print preview
        seen["after_print_x"] = w.open
        other = wv.create_window("Other", w.url)
        other.x()
        seen["after_other_x"] = w.open
        w.x()                                  # POS: asks (the page says a sale is on the till); others: close
        time.sleep(0.3)
        seen["after_x"] = w.open
        if w.open:
            w.js_api.close_app()
            time.sleep(0.3)
    wv.scenario = scenario
    monkeypatch.setitem(sys.modules, "webview", wv)
    desktop.main(["--data-dir", str(tmp_path / "data"), "--port", "53999"])
    assert seen["url"].startswith("http://127.0.0.1:53999")
    assert isinstance(seen["api"], desktop.DesktopApi)
    assert seen["after_print_x"] and seen["after_other_x"]
    assert seen["after_x"] is asks
    assert not wv.windows and not wv.running
    import os
    assert "--disable-print-preview" in os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"]


# ================================================================ no page closes the app window
def test_no_page_calls_window_close():
    """window.close() on the Riyeser POS window would close the program. The print pages' Close button is
    riyeserClose() (print_page.js), which only closes a browser tab that was opened for it."""
    bad = []
    for p in list((ROOT / "riyeser" / "templates").rglob("*.html")) + list((ROOT / "riyeser" / "static").rglob("*.js")):
        text = p.read_text("utf-8", errors="replace")
        for m in re.finditer(r"""(?:\bwindow\.|\bself\.|\btop\.|onclick=["'])close\(\)""", text):
            line = text[:m.start()].count("\n") + 1
            if p.name == "print_page.js" and "window.opener && !window.pywebview" in text.splitlines()[line - 1]:
                continue
            bad.append(f"{p.relative_to(ROOT)}:{line}")
    assert bad == []


def test_every_print_page_tells_the_app_window_and_has_a_safe_close():
    for name in ("pos/receipt.html", "pos/docket.html", "pos/shift.html", "pos/align.html",
                 "inventory/transfer_docket.html"):
        t = (ROOT / "riyeser" / "templates" / name).read_text("utf-8")
        assert "print_page.js" in t and "data-home=" in t, name
        assert 'onclick="close()"' not in t, name
    js = (ROOT / "riyeser" / "static" / "print_page.js").read_text("utf-8")
    assert "beforeprint" in js and "afterprint" in js and "closeViewer" in js
    inapp = (ROOT / "riyeser" / "static" / "inapp.js").read_text("utf-8")
    assert "beforeprint" in inapp and "askClose" in inapp
    assert "Close Riyeser POS? The current sale is kept." in inapp


def test_print_pages_render_with_their_close_button(shop):  # noqa: F811
    c = shop["admin"]
    r = c.post("/pos/sale", json={"tenders": [{"method": "cash", "tendered": 1000}], "till_id": 1,
                                  "lines": [{"item_id": shop["tea"], "qty": 1}]})
    sid = r.get_json()["sale_id"]
    page = c.get(f"/pos/receipt/{sid}").get_data(as_text=True)
    assert "riyeserClose()" in page and "print_page.js" in page and 'data-home="/pos/"' in page
    assert c.get("/static/print_page.js").status_code == 200


# ================================================================ "The current sale is kept."
def test_a_sale_kept_at_closing_is_back_on_its_till(shop):  # noqa: F811
    c = shop["admin"]
    sale = {"cart": [{"id": shop["tea"], "qty": 2, "name": "Tea"}], "orderId": None, "table": None, "cust": None,
            "otype": "retail", "codes": [], "at": int(time.time() * 1000)}
    assert c.post("/pos/kept-sale", json={"till": 1, "sale": sale}).get_json() == {"ok": True, "kept": True}
    page = c.get("/pos/").get_data(as_text=True)
    m = re.search(r"const KEPT=(\{.*?\});", page)
    assert m and '"1"' in m.group(1) and '"qty": 2' in m.group(1)
    with shop["app"].app_context():
        assert get_db().execute("SELECT kept_sale FROM pos_tills WHERE id=1").fetchone()[0] is None   # once
    assert re.search(r"const KEPT=\{\};", c.get("/pos/").get_data(as_text=True))
    # nothing on the till: nothing kept; a till that isn't there: refused
    assert c.post("/pos/kept-sale", json={"till": 1, "sale": None}).get_json()["kept"] is False
    assert c.post("/pos/kept-sale", json={"till": 999, "sale": sale}).status_code == 404
    assert c.post("/pos/kept-sale", json={"till": [1], "sale": sale}).status_code == 404


def test_the_packaged_programs_window_check_runs_and_closes_the_program(tmp_path, monkeypatch):
    """packaging/smoke_packaged.py runs this in the built program on Windows CI (a real app window)."""
    import json
    monkeypatch.setattr(desktop.os, "name", "posix")      # the WebView2 process check is Windows only
    monkeypatch.setattr(desktop.time, "sleep", lambda s: None)
    wv, w, g = main_window(ask_first=True)
    g.spawn = lambda f: threading.Thread(target=f, daemon=True).start()

    def page():
        js = w.js[-1]
        if js == "1+1":
            return 2
        if "api.printing" in js:
            w.js_api.printing(True)
            return 1
        return "close"
    w.answer = page
    wv.create_window_real = wv.create_window

    def create(title, url, **kw):          # the second window loads at once
        x = wv.create_window_real(title, url, **kw)
        x.events.loaded.set()
        return x
    wv.create_window = create
    w.events.loaded.set()
    out = tmp_path / "res.json"
    desktop.window_selftest(wv, w, g, HOME, str(out))
    for _ in range(100):
        if out.exists() and not wv.running:
            break
        threading.Event().wait(0.05)          # (time.sleep is stubbed out above)
    res = json.loads(out.read_text())
    assert res["ok"], res
    assert [s["name"] for s in res["steps"]] == [
        "main window loaded", "second window closed, main window still open",
        "the page's print notice reaches the app", "X during a print preview keeps the app open"]
    assert not wv.running                   # and the program closed itself at the end
