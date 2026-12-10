"""Multi-shop, step 0: the background sync agent. Sends this shop file's outbox (riyeser/multishop.py) to Riyeser
online when there is internet, and keeps it when there isn't.

Every round (every 15 s while there is something to send, every 60 s otherwise):
  1. nothing to do for a file that isn't joined to a shop, or when sending is paused;
  2. up to 200 unsent events, oldest first, go to sync_push (Riyeser online's one door for PCs: it checks the PC's own
     token, that the PC is still joined to that shop, and that each event is for that shop);
  3. the server answers, per event id: new, already had (a second copy, counted once), or refused with the reason.
     New and already had are both "Riyeser online has it" (acked_at). A refused event is kept, marked with the reason,
     and shown on the Multi-shop page and in the Control centre's Sync page; it is never dropped;
  4. the shop's settings come back with the answer (name, day end, time zone): the Control centre is where they are set;
  5. no internet (or Riyeser online not answering): the events stay, the till shows "Offline · N sales waiting to
     send", and the next try waits longer: 30 s, doubling, up to 15 min. Any answer resets it.
Never a pop-up: everything it has to say is the till's small chip and this file's Multi-shop page.

The transport is separate (HttpTransport talks to Riyeser online's REST API; tests use a pretend one), so the agent
itself is plain and testable: Agent(path, transport).step() does one round.
"""
import json
import threading
import time
import urllib.error
import urllib.request

from . import multishop as M

BATCH = 200
FAST, IDLE = 15, 60               # seconds between rounds: something to send / nothing to send
BACKOFF_START, BACKOFF_MAX = 30, 15 * 60


class Offline(Exception):
    """No internet, or Riyeser online didn't answer: try again later, nothing is wrong with the events."""


class Refused(Exception):
    """Riyeser online answered "no" to the whole batch (this PC was removed from its shop, a bad token...)."""


class HttpTransport:
    """POST /rest/v1/rpc/sync_push with the PC's own token. Signed-out (the publishable key): a till usually has no
    Riyeser account signed in, so the PC's token is what proves it is that PC at that shop."""

    def __init__(self, url, key, timeout=20, opener=None):
        self.url = url.rstrip("/")
        self.key = key
        self.timeout = timeout
        self.opener = opener or urllib.request.urlopen

    def push(self, token, events):
        return self._rpc("sync_push", {"token": token, "events": events})

    def pull(self, token):
        """The changes an owner or admin made online for this PC's shop (stock and products, 11 Dec 2026)."""
        return self._rpc("sync_pull", {"token": token})

    def ack(self, token, results):
        return self._rpc("sync_pull_ack", {"token": token, "results": results})

    def staff(self, token, staff):
        """This shop's till staff for the Control centre (never a PIN or password; owner, 11 Dec 2026)."""
        return self._rpc("sync_staff", {"token": token, "staff": staff})

    def _rpc(self, fn, args):
        body = json.dumps(args).encode("utf-8")
        req = urllib.request.Request(f"{self.url}/rest/v1/rpc/{fn}", data=body, method="POST", headers={
            "apikey": self.key, "Authorization": f"Bearer {self.key}", "Content-Type": "application/json"})
        try:
            with self.opener(req, timeout=self.timeout) as r:
                return json.loads(r.read().decode("utf-8") or "{}")
        except urllib.error.HTTPError as e:
            try:
                msg = json.loads(e.read().decode("utf-8") or "{}").get("message") or ""
            except Exception:  # noqa: BLE001
                msg = ""
            if e.code >= 500 or e.code in (404, 408, 429):   # not there yet / busy: like no internet, try later
                raise Offline(msg or f"Riyeser online answered {e.code}")
            raise Refused(msg or f"Riyeser online refused it ({e.code})")
        except (urllib.error.URLError, OSError, TimeoutError) as e:
            raise Offline(str(getattr(e, "reason", e)))


def default_transport(db):
    from .password_reset import online
    c = online()   # built in (tests may point it elsewhere; never the packaged program)
    return HttpTransport(M.state_get(db, "server_url") or c["url"], c["key"])


def status(db, now=None):
    """What the till's chip and the Multi-shop page say. state: off | paused | up_to_date | sending | offline | problem."""
    s = M.site(db)
    total, sales = M.waiting(db)
    refused = db.execute("SELECT COUNT(*) FROM sync_outbox WHERE refused IS NOT NULL AND acked_at IS NULL").fetchone()[0] \
        if s else 0
    get = lambda k, d=None: M.state_get(db, k, d)  # noqa: E731
    if not s:
        return dict(on=False, state="off", text="", waiting=total, sales_waiting=sales, refused=0)
    state = get("state") or "sending"
    if get("paused") == "1":
        state = "paused"
    elif state == "up_to_date" and total:
        state = "sending"
    n = f"{sales} {'sale' if sales == 1 else 'sales'}"
    text = {"paused": f"Sending paused · {n} waiting" if sales else "Sending paused",
            "offline": f"Offline · {n} waiting to send" if sales else "Offline · nothing waiting",
            "problem": f"Not sending · {n} waiting" if sales else "Not sending",
            "sending": f"Sending · {n} waiting" if sales else "Sending",
            "up_to_date": "Up to date"}.get(state, "Up to date")
    return dict(on=True, state=state, text=text, waiting=total, sales_waiting=sales, refused=refused,
                last_ok=get("last_ok_at"), last_try=get("last_try_at"), next_try=get("next_at"),
                failures=int(get("failures") or 0), problem=get("last_error") or "",
                shop=s["name"], code=s["code"], day_end=s["day_end"], timezone=s["timezone"],
                joined_how=get("joined_how") or "here", joined_at=s["joined_at"])


class Agent:
    def __init__(self, path, transport=None, clock=time.time, connect=None, applier=None):
        self.path = path
        self.applier = applier          # does the changes made online (shop_changes.apply_all, in the program)
        self.transport = transport
        self.clock = clock
        self.connect = connect
        self.lock = threading.Lock()
        self.wake = threading.Event()

    def _db(self):
        if self.connect:
            return self.connect(self.path)
        import os
        import sqlite3
        from pathlib import Path
        if not os.path.isfile(self.path):   # no company file yet: never make an empty one (the program sets it up)
            return None
        db = sqlite3.connect(Path(self.path).resolve().as_uri() + "?mode=rw", uri=True, timeout=30)
        db.row_factory = sqlite3.Row
        return db

    def step(self):
        """One round. Returns the number of seconds until the next one."""
        with self.lock:
            db = self._db()
            if db is None:
                return IDLE
            try:
                return self._step(db)
            finally:
                db.close()

    def _stamp(self):
        return time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(self.clock()))

    def _step(self, db):
        urgent = self.wake.is_set()
        self.wake.clear()
        if not M.site(db) or M.state_get(db, "paused") == "1":
            return IDLE
        token = M.state_get(db, "device_token")
        if not token:
            self._set(db, state="problem", last_error="This PC has no sync token. Join it to its shop again in the "
                                                     "Control centre (Shops → Shops & PCs).")
            return IDLE
        nxt = M.state_get(db, "next_at")
        if nxt and float(nxt) > self.clock() and not urgent:
            return max(1, float(nxt) - self.clock())
        self._pull(db, token)
        rows = M.unsent(db, BATCH)
        if not rows:
            self._set(db, state="up_to_date", failures=0, next_at=None, last_error=None)
            return IDLE
        events = [dict(event_id=r[1], seq=r[0], kind=r[2], site_id=r[3], occurred_at=r[4], business_date=r[5],
                       payload=json.loads(r[6]), payload_hash=r[7]) for r in rows]
        transport = self.transport or default_transport(db)
        db.execute("UPDATE sync_outbox SET tries=tries+1, sent_at=? WHERE event_id IN (%s)" % ",".join("?" * len(rows)),
                   [self._stamp()] + [r[1] for r in rows])
        db.commit()
        try:
            ans = transport.push(token, events) or {}
        except Offline as e:
            f = int(M.state_get(db, "failures") or 0) + 1
            wait = min(BACKOFF_START * 2 ** (f - 1), BACKOFF_MAX)
            self._set(db, state="offline", failures=f, next_at=self.clock() + wait, last_error=str(e)[:300],
                      last_try_at=self._stamp())
            return wait
        except Refused as e:
            f = int(M.state_get(db, "failures") or 0) + 1
            wait = min(BACKOFF_START * 2 ** (f - 1), BACKOFF_MAX)
            self._set(db, state="problem", failures=f, next_at=self.clock() + wait, last_error=str(e)[:300],
                      last_try_at=self._stamp())
            return wait
        got = set(map(str, (ans.get("acked") or []) + (ans.get("duplicate") or [])))
        now = self._stamp()
        for r in rows:
            if r[1] in got:
                db.execute("UPDATE sync_outbox SET acked_at=? WHERE event_id=? AND acked_at IS NULL", (now, r[1]))
        for x in ans.get("refused") or []:
            if isinstance(x, dict) and x.get("event_id"):
                db.execute("UPDATE sync_outbox SET refused=? WHERE event_id=? AND acked_at IS NULL",
                           (str(x.get("why") or "Refused")[:300], str(x["event_id"])))
        M.apply_site(db, ans.get("site") if isinstance(ans.get("site"), dict) else None)
        more = len(M.unsent(db, 1)) > 0
        self._set(db, state="sending" if more else "up_to_date", failures=0, next_at=None, last_error=None,
                  last_ok_at=now, last_try_at=now)
        return 1 if more else FAST

    def _pull(self, db, token):
        """Stock and products from online (owner, 11 Dec 2026): collect this shop's changes, do them (the program's
        applier), and say how each went, with any earlier answer that didn't get through. No internet: next round."""
        transport = self.transport or default_transport(db)
        from . import shop_changes as SC
        try:
            self._staff(db, token, transport, SC)
        except (Offline, Refused):
            pass
        if self.applier is None or not hasattr(transport, "pull"):
            return
        try:
            got = transport.pull(token) or {}
            changes = [c for c in (got.get("changes") or []) if isinstance(c, dict) and c.get("id") is not None]
            done = self.applier(changes) if changes else []
            send = {r["id"]: r for r in SC.unanswered(db)}
            send.update({r["id"]: r for r in done})
            if send:
                transport.ack(token, list(send.values()))
                SC.answered(db, list(send))
                db.commit()
            if done:
                self._staff(db, token, transport, SC)   # a staff change made online shows straight away
        except (Offline, Refused):
            pass   # the push below says how the connection is

    def _staff(self, db, token, transport, SC):
        """The till staff list goes online when it changed, and at least every hour."""
        import hashlib
        if not hasattr(transport, "staff"):
            return
        staff = SC.staff_list(db)
        h = hashlib.sha256(json.dumps(staff, sort_keys=True).encode()).hexdigest()
        at = float(M.state_get(db, "staff_at") or 0)
        if h == M.state_get(db, "staff_hash") and self.clock() - at < 3600:
            return
        transport.staff(token, staff)
        self._set(db, staff_hash=h, staff_at=self.clock())

    def _set(self, db, **kv):
        for k, v in kv.items():
            M.state_put(db, k, v)
        db.commit()

    def send_now(self):
        """"Send now" on the Multi-shop page: the next round goes straight away, whatever the back-off said."""
        self.wake.set()

    def run(self, stop):
        while not stop.is_set():
            try:
                wait = self.step()
            except Exception:  # noqa: BLE001  never let the agent die: try again in a minute
                wait = IDLE
            self.wake.wait(timeout=wait)


_AGENTS = {}


def start(app):
    """The desktop app starts one agent for its company file (a daemon thread; it does nothing for a file that isn't
    joined to a shop)."""
    path = app.config.get("DATABASE")
    if not path or path in _AGENTS or app.config.get("TESTING") or app.config.get("DEMO_MODE"):
        return None
    stop = threading.Event()
    agent = Agent(path, applier=applier_for(app))
    threading.Thread(target=agent.run, args=(stop,), daemon=True, name="shop-sync").start()
    _AGENTS[path] = (agent, stop)
    return agent


def applier_for(app):
    """Changes made online are done inside the program (its company file, its books), one round at a time."""
    def run(changes):
        from . import shop_changes as SC
        from .db import get_db
        with app.app_context():
            return SC.apply_all(get_db(), changes)
    return run


def agent_for(app):
    a = _AGENTS.get(app.config.get("DATABASE"))
    return a[0] if a else None
