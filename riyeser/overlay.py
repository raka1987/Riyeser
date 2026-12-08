"""Back-office dialogs (POS back office, 8 Dec 2026): View, Edit, Adjust, Receive and the like open over the list.

A list links with data-dialog. app.js opens the page in a frame inside a <dialog>, adding ?dialog=1, and base.html then
draws the page without the sidebar and the top bar. Forms in the frame send dialog=1 too. When such a form is posted
and the page answers with a redirect (saved), we answer instead with a short page that tells the list to close the
dialog and reload: the list shows the result and the flash message. Nothing here changes what a page does or who may
use it; without JavaScript the same links simply open the full page.
"""
from flask import request

DONE_PAGE = ("<!doctype html><meta charset='utf-8'><title>Saved</title>"
             "<script>try{parent.postMessage({riyeserDialog:'done'},location.origin)}catch(e){}"
             "if(parent===window)location.href={next};</script>")


def in_dialog():
    return bool(request.values.get("dialog"))


def init_app(app):
    @app.after_request
    def _close_dialog_after_save(resp):
        if (request.method == "POST" and request.form.get("dialog") and resp.status_code in (301, 302, 303)
                and resp.location):
            import json
            from urllib.parse import parse_qs, urlsplit
            from flask import redirect, session
            u = urlsplit(resp.location)
            if parse_qs(u.query).get("dialog"):
                return resp            # back to a page in the dialog (a save that failed comes back to its form)
            if any(c == "error" for c, _ in session.get("_flashes", [])):
                ref = urlsplit(request.referrer or "")
                if parse_qs(ref.query).get("dialog") and ref.path:
                    return redirect(ref.path + "?" + ref.query)   # show the error in the dialog, over the list
            nxt = (u.path or "/") + ("?" + u.query if u.query else "")
            out = app.response_class(DONE_PAGE.replace("{next}", json.dumps(nxt).replace("<", "\\u003c")),
                                     mimetype="text/html")
            for k, v in resp.headers.items():   # keep cookies (the session carries the flash message)
                if k.lower() == "set-cookie":
                    out.headers.add(k, v)
            return out
        return resp

    app.jinja_env.globals["in_dialog"] = in_dialog
