"""Print-to-PDF check (Windows CI, POS 2.11.3): does a receipt printed the way Riyeser POS prints it, through the
Windows print box to "Microsoft Print to PDF", come out as a whole PDF?

The owner's report (POS 2.11.2): finish a sale, print the receipt, choose Microsoft Print to PDF, save; Riyeser PDF
then says "This file looks damaged or incomplete".

Run once per way of printing (each in its own process: pywebview starts once per program):
    python packaging/print_pdf_check.py --variant frame --out out\\frame.pdf
Variants:
    frame       the receipt in a 1-pixel hidden frame that prints itself on load (exactly what Riyeser POS does)
    frame_big   the same frame, full size and visible
    top         the receipt page itself printing (no frame)
    frame_nopage  the hidden frame, without the receipt's @page rule
The Windows print box is answered by pressing its Print button; the PDF printer's port is the --out file (set up by
the workflow), so no "Save Print Output As" box should appear (if it does, it is answered too).
Writes <out>.json with what happened."""
import argparse
import ctypes
import http.server
import json
import os
import socketserver
import sys
import threading
import time
from ctypes import wintypes

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

RECEIPT_CSS = """body{font:13px/1.4 "Courier New",monospace;margin:0;background:#fff;color:#000}
.r{width:72mm;max-width:100%;margin:0 auto;padding:10px 4px 10px;overflow-wrap:anywhere}
@media print{.r{margin:0 0 0 0mm;padding-left:0;padding-right:0}}
h1{font-size:16px;text-align:center;margin:0}.c{text-align:center}hr{border:0;border-top:1px dashed #000;margin:8px 0}
table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}td.n{text-align:right;white-space:nowrap}
.t td{font-weight:bold;font-size:15px}"""
PAGE_RULE = "@media print{.np{display:none}@page{size:80mm auto;margin:0}}"


def receipt_html(page_rule=True, autoprint=True):
    rows = "".join(f"<tr><td>Demo item {i} x1</td><td class=n>$ {i}.50</td></tr>" for i in range(1, 9))
    onload = ' onload="setTimeout(()=>window.print(),300)"' if autoprint else ""
    return (f"<!doctype html><html><head><meta charset=utf-8><title>Receipt S-0001</title><style>{RECEIPT_CSS}"
            f"{PAGE_RULE if page_rule else ''}</style></head><body{onload}><div class=r><h1>Demo Cafe</h1>"
            f"<div class=c>1 Demo Street, Suva<br>Tax invoice S-0001</div><hr><table>{rows}</table><hr>"
            f"<table class=t><tr><td>Total</td><td class=n>$ 44.00</td></tr></table><hr>"
            f"<div class=c>Thank you</div></div></body></html>")


def till_html(frame_style):
    return ("<!doctype html><html><head><meta charset=utf-8><title>Till</title></head><body><h1>Till</h1><script>"
            "window.printReceipt=function(){const f=document.createElement('iframe');f.title='Printing';"
            f"f.style.cssText='{frame_style}';f.src='/receipt.html';document.body.appendChild(f);return 1;}};"
            "</script></body></html>")


HIDDEN = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none"
BIG = "width:400px;height:600px;border:1px solid #ccc"

# ---------------------------------------------------------------- answering the Windows boxes (Win32)
user32 = ctypes.windll.user32 if os.name == "nt" else None
BM_CLICK, WM_SETTEXT = 0x00F5, 0x000C


def _text(h):
    n = user32.GetWindowTextLengthW(h)
    b = ctypes.create_unicode_buffer(n + 1)
    user32.GetWindowTextW(h, b, n + 1)
    return b.value


def _class(h):
    b = ctypes.create_unicode_buffer(256)
    user32.GetClassNameW(h, b, 256)
    return b.value


def _windows(parent=None):
    out = []
    proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)(lambda h, _: out.append(h) or True)
    if parent is None:
        user32.EnumWindows(proc, 0)
    else:
        user32.EnumChildWindows(parent, proc, 0)
    return out


def dialogs():
    return [(h, _text(h)) for h in _windows() if user32.IsWindowVisible(h) and _class(h) == "#32770"]


def press(dlg, names):
    for c in _windows(dlg):
        if _class(c) == "Button" and _text(c).replace("&", "").strip().lower() in names:
            user32.SendMessageW(c, BM_CLICK, 0, 0)
            return _text(c)
    return None


def answer_boxes(out_path, log, stop):
    """Press Print in the Windows print box; fill in and Save any "Save Print Output As" box."""
    done = set()
    while not stop.is_set():
        for h, title in dialogs():
            if h in done:
                continue
            if title.lower().startswith("print"):
                kids = [(_class(c), _text(c)) for c in _windows(h)]
                log.append({"box": title, "controls": [k for k in kids if k[1]][:40]})
                time.sleep(1.0)
                log.append({"pressed": press(h, {"print", "ok"})})
                done.add(h)
            elif "save" in title.lower():
                for c in _windows(h):
                    if _class(c) == "Edit":
                        user32.SendMessageW(c, WM_SETTEXT, 0, ctypes.c_wchar_p(out_path))
                        break
                time.sleep(0.5)
                log.append({"box": title, "pressed": press(h, {"save"})})
                done.add(h)
        time.sleep(0.3)


# ---------------------------------------------------------------- the check
def check_pdf(path):
    r = {"exists": os.path.exists(path)}
    if not r["exists"]:
        return r
    data = open(path, "rb").read()
    r.update(size=len(data), header=data[:8].decode("latin-1"), ends_with_eof=b"%%EOF" in data[-1024:])
    try:
        import pypdf
        rd = pypdf.PdfReader(path, strict=True)
        r.update(pages=len(rd.pages), text=(rd.pages[0].extract_text() or "")[:200])
    except Exception as e:
        r["pypdf_error"] = f"{type(e).__name__}: {e}"
    return r


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--variant", default="frame")
    ap.add_argument("--out", required=True)
    ap.add_argument("--no-print-box", action="store_true", help="leave WebView2's own print preview on")
    a = ap.parse_args()
    out = os.path.abspath(a.out)
    root = os.path.join(os.path.dirname(out), "site-" + a.variant)
    os.makedirs(root, exist_ok=True)
    page_rule = a.variant != "frame_nopage"
    open(os.path.join(root, "receipt.html"), "w").write(receipt_html(page_rule, autoprint=True))
    open(os.path.join(root, "till.html"), "w").write(till_html(BIG if a.variant == "frame_big" else HIDDEN))

    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *x, **y):
            super().__init__(*x, directory=root, **y)

        def log_message(self, *x):
            pass
    srv = socketserver.TCPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"

    import logging
    import webview
    from riyeser import desktop
    logging.getLogger("pywebview").setLevel(logging.DEBUG)
    res = {"variant": a.variant, "log": []}
    if not a.no_print_box:
        res["hook"] = desktop.add_print_arg_to_pywebview()
    res["print_args"] = desktop.PRINT_ARG_LOG
    start = base + ("/receipt.html" if a.variant == "top" else "/till.html")
    w = webview.create_window("Riyeser POS print check", start, width=900, height=700)
    stop = threading.Event()

    def run():
        try:
            w.events.loaded.wait(60)
            time.sleep(2)
            threading.Thread(target=answer_boxes, args=(out, res["log"], stop), daemon=True).start()
            if a.variant != "top":
                w.evaluate_js("setTimeout(()=>window.printReceipt(),10),1")
            t0 = time.time()
            last = -1
            while time.time() - t0 < 90:     # the file, finished (the same size for 3 s)
                if os.path.exists(out):
                    s = os.path.getsize(out)
                    if s == last and s > 0:
                        break
                    last = s
                time.sleep(3)
            res["seconds"] = round(time.time() - t0, 1)
            res["boxes_still_open"] = [t for _, t in dialogs()]
            res["pdf"] = check_pdf(out)
        except Exception as e:
            res["error"] = f"{type(e).__name__}: {e}"
        finally:
            stop.set()
            with open(out + ".json", "w") as f:
                json.dump(res, f, indent=1, default=str)
            w.destroy()
    threading.Thread(target=run, daemon=True).start()
    webview.start()
    print(json.dumps(res, indent=1, default=str))


if __name__ == "__main__":
    main()
