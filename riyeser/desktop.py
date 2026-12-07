"""Riyeser Accounting / Riyeser POS desktop app.

Runs the accounting server privately on this computer and shows it in its
own application window (via pywebview).  If no window toolkit is available
it falls back to opening the default web browser.
"""
import argparse
import os
import socket
import sys
import threading
import time
import urllib.request
import webbrowser


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _wait_until_up(url, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        try:
            urllib.request.urlopen(url + "/login", timeout=1)
            return True
        except Exception:
            time.sleep(0.2)
    return False


def is_internal(url, base):
    """Is this address one of this program's own pages (the private server on this PC)?"""
    from urllib.parse import urlsplit
    try:
        u, b = urlsplit(str(url)), urlsplit(base)
    except ValueError:
        return False
    return u.scheme in ("http", "https") and (u.hostname or "").lower() in ("127.0.0.1", "localhost", "::1") \
        and (u.port or 80) == (b.port or 80)


def keep_own_pages_in_app(base, show=None):
    """The app window hands any link that opens a new window to the computer's web browser (through Python's
    webbrowser module). The browser isn't signed in, so one of Riyeser's own pages opened there shows the sign-in
    page (a receipt did, in POS 2.11.0). From here on the browser is only ever given other websites: one of our own
    pages is shown in the app window instead (show(url)), whatever asked for it. Returns the browser's real opener
    (for the no-window fallback, where the browser IS the app)."""
    real = webbrowser.open

    def guarded_open(url, new=0, autoraise=True):
        if is_internal(url, base):
            if show:
                try:
                    show(str(url))
                except Exception:
                    pass
            return True
        return real(url, new, autoraise)
    webbrowser.open = guarded_open
    webbrowser.open_new = lambda url: guarded_open(url, 1)
    webbrowser.open_new_tab = lambda url: guarded_open(url, 2)
    return real


# ---------------------------------------------------------------- the app window's X (POS 2.11.2)
# The owner's report (POS 2.11.1): "closing the receipt print screen closes the whole application". Printing a receipt
# shows Chromium's print preview (Printer / Copies / Layout ... Print, Cancel) over the WHOLE app window. It looks like a
# screen of its own, so the owner closed it with the only X in sight: the title bar's X of the Riyeser POS window
# itself. That closed the one and only app window, webview.start() returned and the program ended.
# From 2.11.2:
#   * the print box is the Windows one (a small window of its own, with its own Cancel and X), not the full-window
#     preview (use_system_print_dialog, add_print_arg_to_pywebview);
#   * if a print preview is showing all the same, the app window's X (or Alt+F4) closes the preview, not the program;
#   * Riyeser POS asks once before closing while a sale is on the till or the till is open (and keeps the sale);
#   * only the main window ends the program: any other window closing just closes (and the main window closing
#     closes the others).

PRINT_PREVIEW_ARG = "--disable-print-preview"   # Chromium (WebView2): window.print() shows the Windows print box
_PYWEBVIEW_ARGS = "--disable-features=ElasticOverscroll"   # what pywebview itself passes to WebView2


def use_system_print_dialog(env=None):
    """Whether WebView2 should show the Windows print box instead of its full-window print preview (on unless
    RIYESER_PRINT_PREVIEW=1). It is a WebView2 start-up argument, which pywebview offers no option for: see
    add_print_arg_to_pywebview. The environment variable is also set, for any WebView2 started some other way
    (WebView2 ignores it when the program passes arguments of its own, as pywebview does)."""
    env = os.environ if env is None else env
    if env.get("RIYESER_PRINT_PREVIEW") == "1":
        return False
    have = env.get("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "")
    if PRINT_PREVIEW_ARG in have.split():
        return True
    parts = [a for a in (have or _PYWEBVIEW_ARGS).split() if a]
    if _PYWEBVIEW_ARGS not in parts:
        parts.insert(0, _PYWEBVIEW_ARGS)
    env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = " ".join(parts + [PRINT_PREVIEW_ARG])
    return True


def _with_print_arg(args):
    args = str(args or "")
    return args if PRINT_PREVIEW_ARG in args.split() else (args + " " + PRINT_PREVIEW_ARG).strip()


def add_print_arg_to_pywebview(chromium=None):
    """Put the Windows print box on every WebView2 pywebview starts (WinForms backend). pywebview makes each window's
    WebView2 and starts it (EnsureCoreWebView2Async) in the same constructor, before any window event, so the
    argument has to go in there:
      * newer pywebview builds the arguments in one method (_build_browser_args): add ours to what it returns;
      * pywebview 6.2.x writes them inline: while the constructor runs, note the WebView2 it makes and add ours just
        before it starts (the constructor's last step before starting is TaskScheduler.FromCurrentSynchronizationContext).
    `chromium` is pywebview's webview.platforms.edgechromium (for the tests); by default it is the one pywebview's
    WinForms backend uses. Returns what it did (also in PRINT_ARG_LOG), or False when there is nothing to do it to
    (macOS, Linux, WebView2 missing)."""
    if chromium is None:
        if os.name != "nt":
            return False
        try:
            from webview.platforms import winforms   # what pywebview's own start imports on Windows
            chromium = getattr(winforms, "Chromium", None)
        except Exception as e:
            PRINT_ARG_LOG.append(f"no WinForms backend: {type(e).__name__}: {e}")
            return False
    cls = getattr(chromium, "WinFormsEdgeChrome", None) or getattr(chromium, "EdgeChrome", None)
    if cls is None:
        PRINT_ARG_LOG.append("no WebView2 in pywebview")
        return False
    if getattr(cls, "_riyeser_print_arg", None):
        return cls._riyeser_print_arg
    if callable(getattr(cls, "_build_browser_args", None)):
        built = cls._build_browser_args

        def _build_browser_args(self, *a, **kw):
            return _with_print_arg(built(self, *a, **kw))
        cls._build_browser_args = _build_browser_args
        how = "browser args"
    elif hasattr(chromium, "WebView2") and hasattr(chromium, "TaskScheduler"):
        init = cls.__init__

        def __init__(self, *a, **kw):
            real_wv, real_ts, made = chromium.WebView2, chromium.TaskScheduler, []

            def make_webview2(*x, **y):
                w = real_wv(*x, **y)
                made.append(w)
                return w

            class Scheduler:
                def __getattr__(self, name):
                    return getattr(real_ts, name)

                @staticmethod
                def FromCurrentSynchronizationContext():
                    for w in made:   # the WebView2 is made and set up, not started yet
                        try:
                            props = w.CreationProperties
                            props.AdditionalBrowserArguments = _with_print_arg(props.AdditionalBrowserArguments)
                            PRINT_ARG_LOG.append(str(props.AdditionalBrowserArguments))
                        except Exception as e:
                            PRINT_ARG_LOG.append(f"{type(e).__name__}: {e}")
                    return real_ts.FromCurrentSynchronizationContext()

            chromium.WebView2, chromium.TaskScheduler = make_webview2, Scheduler()
            try:
                init(self, *a, **kw)
            finally:
                chromium.WebView2, chromium.TaskScheduler = real_wv, real_ts
        cls.__init__ = __init__
        how = "constructor"
    else:
        PRINT_ARG_LOG.append("pywebview works differently: the print preview stays")
        return False
    cls._riyeser_print_arg = how
    PRINT_ARG_LOG.append("hooked: " + how)
    return how


PRINT_ARG_LOG = []   # what add_print_arg_to_pywebview did (the window check reports it)


def fit_size(width, height, screen_w, screen_h, min_size=None, margin=0.94):
    """The window size that fits the usable screen (in the same units pywebview takes: Windows' scaled pixels),
    never bigger than asked for, and the smallest size no bigger than the screen."""
    w = max(1, min(int(width), int(screen_w * margin)))
    h = max(1, min(int(height), int(screen_h * margin)))
    if min_size:
        min_size = (min(int(min_size[0]), w), min(int(min_size[1]), h))
    return w, h, min_size


def screen_work_area():
    """The usable screen (above the taskbar) of the main display, in the scaled pixels pywebview sizes windows in,
    or None when it can't be read (not Windows)."""
    if os.name != "nt":
        return None
    try:
        import ctypes
        from ctypes import wintypes
        user32 = ctypes.windll.user32
        # read it in real pixels whatever this program's DPI setting is, then divide by Windows' scale (125%, 150%...)
        old = None
        try:
            user32.SetThreadDpiAwarenessContext.restype = ctypes.c_void_p
            user32.SetThreadDpiAwarenessContext.argtypes = [ctypes.c_void_p]
            old = user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))   # per-monitor aware v2
        except Exception:
            pass
        rect = wintypes.RECT()
        ok = user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(rect), 0)   # SPI_GETWORKAREA
        if old:
            user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(old))
        if not ok:
            return None
        scale = 1.0
        try:
            scale = (ctypes.windll.shcore.GetScaleFactorForDevice(0) or 100) / 100.0
        except Exception:
            pass
        if not old:   # couldn't switch to real pixels: Windows already gave scaled ones
            scale = 1.0
        return (rect.right - rect.left) / scale, (rect.bottom - rect.top) / scale
    except Exception:
        return None


def new_window(webview_mod, title, url, print_box=True, **kw):
    """Every window this program opens. The Windows print box is set for all of them at once
    (add_print_arg_to_pywebview); print_box is kept for the callers.

    Windows open centred and fully on screen: on a laptop, or with display scaling at 125% or 150%, the usable
    screen is often smaller than the 1360 x 860 asked for, and Windows then put the window top-left with the
    bottom cut off. The size is shrunk to fit; with no x and y, pywebview centres it on the screen."""
    if "width" in kw and "height" in kw and kw.get("x") is None and kw.get("y") is None:
        area = screen_work_area()
        if area:
            kw["width"], kw["height"], ms = fit_size(kw["width"], kw["height"], area[0], area[1], kw.get("min_size"))
            if ms:
                kw["min_size"] = ms
    return webview_mod.create_window(title, url, **kw)


def reload_page(window, fallback_url):
    """Show the window's page again: a real reload. pywebview's load_url() of the address already showing does nothing
    in pywebview 6.2.x (WebView2 skips an unchanged Source) yet marks the page not loaded, so every later script waits
    for a load that never comes. WinForms + WebView2: CoreWebView2.Reload() on the window's own thread; anything
    else: load_url()."""
    native = getattr(window, "native", None)
    wv = getattr(native, "webview", None)
    if wv is not None and hasattr(native, "Invoke"):
        done = []

        def go():   # WebView2 only answers on the window's own thread
            core = wv.CoreWebView2
            if core is not None:
                core.Reload()
                done.append(True)
        try:
            from System import Func, Type   # pythonnet, as pywebview's WinForms backend uses
            native.Invoke(Func[Type](go))
        except Exception:
            pass
        if done:
            return "reload"
    window.load_url(fallback_url)
    return "load_url"


# the till page answers: 'asked' when it is showing "Close Riyeser POS?", anything else means close now
ASK_CLOSE_JS = "(window.RiyeserInApp && RiyeserInApp.askClose) ? RiyeserInApp.askClose() : 'close'"


class MainWindowGuard:
    """What the main window's X / Alt+F4 does. on_closing() is pywebview's `closing` event: False keeps the window.

    * a print preview is showing (the page said so, through DesktopApi.printing): close the preview, keep the app;
    * ask_first (Riyeser POS): the page decides whether to ask "Close Riyeser POS?" (a sale on the till or the till
      open), and calls close_app() / keep_working() from its buttons. A second X while it is asking closes;
    * otherwise the window closes and the program ends."""
    PRINT_STALE = 600     # seconds: a print preview the page never said was over doesn't block closing for ever
    ASK_TIMEOUT = 3       # seconds: a page that doesn't answer doesn't stop the program closing

    def __init__(self, home, ask_first=False, clock=time.monotonic, spawn=None):
        self.window = None
        self.print_box = False   # the Windows print box (open_main_window)
        self.home = home
        self.ask_first = ask_first
        self.clock = clock
        self.spawn = spawn or (lambda f: threading.Thread(target=f, daemon=True).start())
        self._printing_since = None
        self._asking = False
        self.quitting = False

    # the page tells us about printing (beforeprint / afterprint)
    def printing(self, on):
        self._printing_since = self.clock() if on else None

    def print_open(self):
        return self._printing_since is not None and self.clock() - self._printing_since < self.PRINT_STALE

    def on_closing(self):
        if self.quitting or self.window is None:
            return True
        if self.print_open():
            self._printing_since = None
            self.spawn(self.dismiss_print)
            return False
        if self.ask_first and not self._asking:
            self.spawn(self.ask)
            return False
        return True

    def dismiss_print(self):
        """Close the print preview by showing the page again (the till keeps its sale through a reload)."""
        try:
            url = self.window.get_current_url() or ""
        except Exception:
            url = ""
        if not is_internal(url, self.home):
            url = self.home
        try:
            reload_page(self.window, url)
        except Exception:
            pass

    def ask(self):
        box = {}
        t = threading.Thread(target=lambda: box.setdefault("a", self.window.evaluate_js(ASK_CLOSE_JS)), daemon=True)
        t.start()
        t.join(self.ASK_TIMEOUT)
        if box.get("a") == "asked":
            self._asking = True
        else:
            self.quit()

    def keep_working(self):
        self._asking = False

    def quit(self):
        self.quitting = True
        try:
            self.window.destroy()
        except Exception:
            pass


class DesktopApi:
    """window.pywebview.api for the pages (inapp.js): only these three calls."""
    def __init__(self, guard):
        self._guard = guard

    def printing(self, on=True):
        self._guard.printing(bool(on))
        return True

    def close_app(self):
        self._guard.spawn(self._guard.quit)
        return True

    def keep_working(self):
        self._guard.keep_working()
        return True


def close_others(webview_mod, main):
    """The main window has closed: close every other window too, so the program ends (pywebview ends it when the
    last window closes). A window that isn't the main one closing does nothing more than close."""
    for w in list(getattr(webview_mod, "windows", []) or []):
        if w is not main:
            try:
                w.destroy()
            except Exception:
                pass


def open_main_window(webview_mod, title, url, home, ask_first=False, print_box=True):
    """The one main window, with its guard (X / Alt+F4) and the pages' api. Returns (window, guard)."""
    guard = MainWindowGuard(home, ask_first=ask_first)
    window = new_window(webview_mod, title, url, print_box, width=1360, height=860, min_size=(1000, 650),
                        js_api=DesktopApi(guard))
    guard.print_box = print_box
    guard.window = window
    window.events.closing += guard.on_closing
    window.events.closed += lambda: close_others(webview_mod, window)
    return window, guard


def press_x(window):
    """The window's title-bar X, as Windows sends it (WM_CLOSE), for the window check. pywebview's destroy() isn't
    quite the same: when the close is cancelled it still releases the wait for a script's answer, so the next
    evaluate_js() would come back without one."""
    if os.name == "nt":
        try:
            import ctypes
            hwnd = int(window.native.Handle.ToInt64())
            if ctypes.windll.user32.PostMessageW(hwnd, 0x0010, 0, 0):   # WM_CLOSE
                return
        except Exception:
            pass
    window.destroy()


def window_selftest(webview_mod, window, guard, home, out):
    """The packaged program's window check (packaging/smoke_packaged.py --window-check, Windows CI): a second window
    opened and closed leaves the main window working; the main window's X during a print preview only closes the
    preview; the page's print calls reach the guard. Writes the results to `out` (JSON) as it goes, pywebview's log
    next to it, and closes the program."""
    import json
    import logging
    try:
        h = logging.FileHandler(out + ".log", encoding="utf-8")
        h.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
        lg = logging.getLogger("pywebview")
        lg.addHandler(h)
        lg.setLevel(logging.DEBUG)
    except OSError:
        pass
    res = {"ok": False, "steps": [], "done": False}

    def save():
        try:
            res["print_args"] = list(PRINT_ARG_LOG)
            with open(out, "w", encoding="utf-8") as f:
                json.dump(res, f, indent=1)
        except OSError:
            pass

    def step(name, ok, **kw):
        res["steps"].append(dict(name=name, ok=bool(ok), **kw))
        save()
        return ok

    def js(script, timeout=10):   # evaluate_js, but never waiting for ever
        box = {}
        t = threading.Thread(target=lambda: box.setdefault("v", window.evaluate_js(script)), daemon=True)
        t.start()
        t.join(timeout)
        return box.get("v")

    def alive():   # the window is there and its page answers (it may be loading again: give it 15 s)
        for _ in range(5):
            if window not in webview_mod.windows:
                return False
            try:
                if js("1+1", 3) == 2:
                    return True
            except Exception:
                pass
            time.sleep(1)
        return False

    def run():
        try:
            step("main window loaded", window.events.loaded.wait(60) and alive())
            sec = new_window(webview_mod, "Second window", home + "/login", getattr(guard, "print_box", True),
                             width=500, height=400)
            loaded = sec.events.loaded.wait(60)
            sec.destroy()
            time.sleep(2)
            step("second window closed, main window still open", alive(), second_loaded=bool(loaded),
                 windows=len(webview_mod.windows))
            for _ in range(10):    # the page's api is there once pywebview has set it up
                try:
                    js("window.pywebview && window.pywebview.api && window.pywebview.api.printing"
                       " ? (window.pywebview.api.printing(true), 1) : 0", 3)
                except Exception:
                    pass
                time.sleep(0.5)
                if guard.print_open():
                    break
            step("the page's print notice reaches the app", guard.print_open())
            press_x(window)           # the X while "printing": closes the preview only
            time.sleep(4)
            still = window in webview_mod.windows
            step("X during a print preview keeps the app open", still and alive() and not guard.print_open(),
                 window_open=still, preview_dismissed=not guard.print_open())
            if os.name == "nt":
                import subprocess
                cmd = subprocess.run(["powershell", "-NoProfile", "-Command",
                                      "Get-CimInstance Win32_Process | Where-Object Name -eq 'msedgewebview2.exe'"
                                      " | ForEach-Object CommandLine"], capture_output=True, text=True,
                                     timeout=60).stdout or ""
                lines = [ln for ln in cmd.splitlines() if ln.strip()]
                browser = [ln for ln in lines if "--type=" not in ln]
                step("WebView2 started with the Windows print box (" + PRINT_PREVIEW_ARG + ")",
                     PRINT_PREVIEW_ARG in cmd, info_only=not guard.print_box, processes=len(lines),
                     browser_cmdline=(browser[0] if browser else (lines[0] if lines else ""))[:600])
            res["ok"] = all(s["ok"] for s in res["steps"] if not s.get("info_only"))
        except Exception as e:
            step("error", False, error=f"{type(e).__name__}: {e}")
        finally:
            res["done"] = True
            save()
            guard.quit()
    threading.Thread(target=run, daemon=True).start()


# Screens Riyeser Central can open the app on (quick access): --page=pos opens the Shop counter.
START_PAGES = {"pos": "/pos/", "invoice": "/sale/new", "estimate": "/estimate/new"}


def start_path(page):
    """The address to open for --page (anything unknown opens the usual home screen)."""
    return START_PAGES.get((page or "").strip().lower(), "")


def first_path(page, handoff_token=""):
    """Where the window opens: signed in from Riyeser Central when it handed this person over (riyeser/handoff.py),
    then the --page screen; else the --page screen (or home) as always."""
    to = start_path(page)
    if not handoff_token:
        return to
    from urllib.parse import urlencode
    return "/account/handoff?" + urlencode({"t": handoff_token, **({"next": to} if to else {})})


def main(argv=None):
    from .db import EDITIONS, POS_APP, INVOICES_APP, BOOKINGS_APP, ESTIMATE_APP
    from .edition import app_edition, is_pos_app, is_invoices_app, is_bookings_app, is_estimate_app
    ed = app_edition()
    app_name = (POS_APP["app"] if is_pos_app() else INVOICES_APP["app"] if is_invoices_app()
                else BOOKINGS_APP["app"] if is_bookings_app()
                else ESTIMATE_APP["app"] if is_estimate_app()
                else EDITIONS[ed]["app"] if ed else "Riyeser Accounting")
    # Riyeser POS opens on its home screen, which is the till for cashiers and the back office for the owner and
    # managers (riyeser/__init__.py _pos_home). Riyeser Central's quick access can still open the till: --page=pos.
    p = argparse.ArgumentParser(prog=app_name)
    p.add_argument("--data-dir", help="folder for the company file (default ~/.riyeser)")
    p.add_argument("--port", type=int, default=0)
    p.add_argument("--no-window", action="store_true", help="run the server only (for testing)")
    p.add_argument("--page", help="open on this screen: pos (Shop counter) or invoice (New invoice)")
    p.add_argument("--window-selftest", help=argparse.SUPPRESS)   # packaging/smoke_packaged.py --window-check
    p.add_argument("command", nargs="?", help="init / serve / backup - same as the riyeser command")
    args, rest = p.parse_known_args(argv)
    # Riyeser Central's one-time sign-in for this person (riyeser/handoff.py): out of the environment before anything starts
    from .handoff import take_token
    handoff_token = take_token()
    if args.command:  # the desktop build doubles as the full riyeser command
        from .cli import main as cli_main
        return cli_main(([] if not args.data_dir else ["--data-dir", args.data_dir]) + [args.command] + rest)

    from .cli import data_dir, _configure
    # the free trial's registry copy (HKCU\Software\Riyeser\Trial, riyeser/trial_guard.py): Windows only, the app itself
    from .trial_guard import use_windows_defaults
    use_windows_defaults()
    ns = argparse.Namespace(data_dir=args.data_dir, db=None)
    _configure(ns)
    from . import create_app
    app = create_app({"LOCAL_RESET": True})
    # Each Riyeser program keeps its own sign-in: its own cookie name and (below) its own window storage, so a sign-in
    # in one program is never taken as a sign-in in another on 127.0.0.1 ("Remember me on this PC", owner 4 Dec 2026).
    try:
        from .edition import app_product
        prog = app_product() or "accounting"
    except Exception:  # noqa: BLE001
        prog = "accounting"
    app.config["SESSION_COOKIE_NAME"] = f"riyeser_{prog}"
    window_store = os.path.join(os.path.dirname(os.path.abspath(app.config["DATABASE"])), "window", prog)

    port = args.port or _free_port()
    url = f"http://127.0.0.1:{port}"
    from waitress import serve
    t = threading.Thread(target=serve, args=(app,), kwargs=dict(host="127.0.0.1", port=port, threads=8,
                                                                _quiet=True), daemon=True)
    t.start()
    if not _wait_until_up(url):
        print(f"{app_name} failed to start.", file=sys.stderr)
        sys.exit(1)
    try:  # Riyeser Central finds this program's local online-connections API here (riyeser/views/online.py)
        import atexit
        from .views.online import write_local_api, remove_local_api
        write_local_api(app, port, app_name)
        atexit.register(remove_local_api, app)
    except OSError:
        pass
    try:  # multi-shop: sends this shop file's sales to Riyeser online in the background (nothing for other files)
        from .shop_sync import start as _shop_sync
        _shop_sync(app)
    except Exception:  # noqa: BLE001  never stop the program starting
        pass
    if is_pos_app():  # kitchen screens on the local network, when that was turned on (POS > Kitchen)
        from .views.kds import autostart
        autostart(app)
    print(f"{app_name} running at {url}  (company file: {app.config['DATABASE']}"
          f"{', demo mode' if app.config.get('DEMO_MODE') else ''})", flush=True)

    open_browser = webbrowser.open
    if args.no_window:
        try:
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            return
    try:
        import webview
        try:
            webview.settings["ALLOW_DOWNLOADS"] = True  # PDFs, CSV exports
        except Exception:
            pass
        box = use_system_print_dialog()
        if box:
            add_print_arg_to_pywebview()
        window, guard = open_main_window(webview, app_name, url + first_path(args.page, handoff_token), url, ask_first=is_pos_app(),
                                         print_box=box)
        if args.window_selftest:
            window_selftest(webview, window, guard, url, args.window_selftest)

        def show_in_app(link):
            # not on the window's own thread (it is busy handing us the link): the in-app viewer, else the page itself
            import json
            js = ("(function(u){if(window.RiyeserInApp){RiyeserInApp.view(u);}else{location.href=u;}})(%s)"
                  % json.dumps(link))
            threading.Thread(target=lambda: window.evaluate_js(js), daemon=True).start()
        open_browser = keep_own_pages_in_app(url, show_in_app)
        import inspect
        kw = {}
        try:   # keep "Remember me on this PC" between runs, in this program's own folder (pywebview 4+)
            if {"private_mode", "storage_path"} <= set(inspect.signature(webview.start).parameters):
                os.makedirs(window_store, exist_ok=True)
                kw = {"private_mode": False, "storage_path": window_store}
        except (OSError, TypeError, ValueError):
            kw = {}
        webview.start(**kw)
    except Exception as e:  # no GUI toolkit - use the browser instead
        print(f"(No app window available: {e}; opening your browser instead. Close this window to quit.)")
        open_browser(url + start_path(args.page))
        try:
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
