/* Book a job (riyeser/views/book_job.py): the panel that slides in from the right, over an invoice or Home.
   Any link with data-book-job opens it (its href is the full-page version, for a new tab or no script): the Jobs
   tab, + New, and Home.
   Saving sends the form once; if the time isn't free the panel stays open with everything typed, the reason, and
   some free times that day to pick from. After a save: on the Jobs tab the list reloads with it; elsewhere the
   panel closes and a note says what was booked, with View booking. */
(function () {
  "use strict";
  var drawer = null, lastFocus = null, NOTE = "riyeser.bookjob.note";

  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }

  function toast(msg, url) {
    var t = el("div", "bj-toast"); t.setAttribute("role", "status");
    var p = el("span"); p.textContent = msg; t.appendChild(p);
    if (url) { var a = el("a", "btn sm"); a.href = url; a.textContent = "View booking"; t.appendChild(a); }
    var x = el("button", "bj-toast-x"); x.type = "button"; x.setAttribute("aria-label", "Close"); x.textContent = "✕";
    x.onclick = function () { t.remove(); }; t.appendChild(x);
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add("on"); }, 10);
    setTimeout(function () { if (t.isConnected) { t.classList.remove("on"); setTimeout(function () { t.remove(); }, 300); } }, 12000);
  }

  function close() {
    if (!drawer) return;
    var form = drawer.querySelector("form");
    if (form && form.dataset.dirty === "1" && !form.dataset.saved &&
        !window.confirm("Close without saving this booking?")) return;
    drawer.classList.remove("on");
    var d = drawer; drawer = null;
    document.body.classList.remove("bj-open");
    setTimeout(function () { d.remove(); }, 250);
    if (lastFocus) try { lastFocus.focus(); } catch (e) { /* gone */ }
  }

  function open(href) {
    lastFocus = document.activeElement;
    var url = href + (href.indexOf("?") < 0 ? "?" : "&") + "panel=1";
    fetch(url, { credentials: "same-origin", headers: { "X-Requested-With": "fetch" } })
      .then(function (r) {
        if (!r.ok || (r.headers.get("content-type") || "").indexOf("text/html") < 0 || r.redirected) throw new Error("page");
        return r.text();
      })
      .then(function (html) {
        if (html.indexOf('id="bj-form"') < 0) throw new Error("page");
        drawer = el("div", "bj-drawer");
        drawer.innerHTML = '<div class="bj-shade" data-bj-close></div><aside class="bj-panel" role="dialog" aria-modal="true" aria-labelledby="bj-title"></aside>';
        drawer.querySelector(".bj-panel").innerHTML = html;
        document.body.appendChild(drawer);
        document.body.classList.add("bj-open");
        setTimeout(function () { drawer.classList.add("on"); }, 10);
        wire(drawer.querySelector("form"), true);
        var first = drawer.querySelector("#bj-customer");
        if (first && first.value) first = drawer.querySelector("#bj-date");
        if (first) first.focus();
      })
      .catch(function () { window.location.href = href; });   // no panel (no access, or offline page): the full page
  }

  function showError(form, msg, free) {
    var box = form.querySelector(".bj-err");
    box.hidden = false;
    box.querySelector(".bj-err-msg").textContent = msg;
    var fw = box.querySelector(".bj-free"), list = box.querySelector(".bj-free-list");
    list.innerHTML = "";
    if (free && free.length) {
      fw.hidden = false;
      free.forEach(function (f) {
        var b = el("button", "btn sm"); b.type = "button"; b.textContent = f.text;
        b.onclick = function () { form.querySelector("#bj-time").value = f.at; box.hidden = true; form.querySelector("[data-bj-save]").focus(); };
        list.appendChild(b);
      });
    } else fw.hidden = true;
    box.scrollIntoView({ block: "nearest" });
  }

  function wire(form, inPanel) {
    if (!form || form.dataset.wired) return;
    form.dataset.wired = "1";
    form.addEventListener("input", function () { form.dataset.dirty = "1"; });
    var svc = form.querySelector("#bj-service"), mins = form.querySelector("#bj-minutes"), cust = form.querySelector("#bj-customer");
    if (svc && mins) svc.addEventListener("change", function () {
      var m = svc.options[svc.selectedIndex] && svc.options[svc.selectedIndex].getAttribute("data-minutes");
      if (m && mins.querySelector('option[value="' + m + '"]')) mins.value = m;
      var notes = form.querySelector("#bj-notes"), n = svc.options[svc.selectedIndex].getAttribute("data-notes") || "";
      if (notes && (!notes.value.trim() || notes.dataset.auto === notes.value)) { notes.value = n; notes.dataset.auto = n; }
    });   // the job template's notes or checklist, unless something's been typed
    if (cust) cust.addEventListener("change", function () {   // the customer's sites, and their invoices and quotes
      var site = form.querySelector("#bj-site"), dl = form.querySelector("#bj-sites"),
          ref = form.querySelector("#bj-ref"), hint = form.querySelector("#bj-ref-hint");
      if (ref) { while (ref.children.length > 1) ref.removeChild(ref.lastChild); }
      if (hint) hint.hidden = !!cust.value;
      if (!cust.value) return;
      fetch(form.dataset.customer + "?customer=" + encodeURIComponent(cust.value), { credentials: "same-origin" })
        .then(function (r) { return r.json(); }).then(function (d) {
          dl.innerHTML = "";
          (d.sites || []).forEach(function (s) { var o = el("option"); o.value = s; dl.appendChild(o); });
          if (!site.dataset.typed) site.value = (d.sites || [])[0] || "";
          var groups = {};
          (d.refs || []).forEach(function (r) {
            var g = groups[r.group]; if (!g) { g = groups[r.group] = el("optgroup"); g.label = r.group; ref.appendChild(g); }
            var o = el("option"); o.value = r.id; o.textContent = r.text; g.appendChild(o);
          });
          if (hint && !(d.refs || []).length) { hint.hidden = false; hint.textContent = "No quotes for this customer. Book it with no quote and invoice it after the job."; }
        }).catch(function () { /* the site can still be typed */ });
    });
    // the technician's day: their hours, time off, and free times for this job (Setup › Team)
    var who = form.querySelector("#bj-who"), dateIn = form.querySelector("#bj-date"), box = form.querySelector("#bj-avail");
    function avail() {
      if (!who || !box) return;
      if (!who.value || who.value === "none" || who.value === "any") { box.hidden = true; return; }
      var q = "?who=" + encodeURIComponent(who.value) + "&date=" + encodeURIComponent(dateIn.value) +
              "&service=" + encodeURIComponent(svc ? svc.value : "");
      fetch(form.dataset.free + q, { credentials: "same-origin" }).then(function (r) { return r.json(); }).then(function (d) {
        if (!d.hours) { box.hidden = true; return; }
        box.innerHTML = ""; box.hidden = false;
        var h = el("p"); h.textContent = (d.name ? d.name + ": " : "") + d.hours; box.appendChild(h);
        (d.away || []).forEach(function (a) { var p = el("p", "away"); p.textContent = a.text; box.appendChild(p); });
        var line = el("div", "bj-free");
        if ((d.free || []).length) {
          var lab = el("span"); lab.textContent = "Free:"; line.appendChild(lab);
          d.free.forEach(function (f) {
            var b = el("button", "btn sm"); b.type = "button"; b.textContent = f.text;
            if (form.querySelector("#bj-time").value === f.at) b.classList.add("on");
            b.onclick = function () { form.querySelector("#bj-time").value = f.at; avail(); };
            line.appendChild(b);
          });
        } else { var n = el("span"); n.textContent = "Nothing free that day for this job."; line.appendChild(n); }
        box.appendChild(line);
      }).catch(function () { box.hidden = true; });
    }
    [who, dateIn, svc].forEach(function (x) { if (x) x.addEventListener("change", avail); });
    avail();
    var siteIn = form.querySelector("#bj-site");
    if (siteIn) siteIn.addEventListener("input", function () { siteIn.dataset.typed = "1"; });
    form.querySelectorAll("[data-bj-close]").forEach(function (b) {
      b.addEventListener("click", function () { if (inPanel) close(); else history.length > 1 ? history.back() : (location.href = "/"); });
    });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var btn = form.querySelector("[data-bj-save]");
      if (btn.disabled) return;                       // a double click sends it once
      if (!form.querySelector("#bj-customer").value) { showError(form, "Choose the customer."); return; }
      var data = {};
      new FormData(form).forEach(function (v, k) { data[k] = v; });
      btn.disabled = true; var label = btn.textContent; btn.textContent = "Saving…";
      fetch(form.action, { method: "POST", credentials: "same-origin",
                           headers: { "Content-Type": "application/json", "X-Requested-With": "fetch" },
                           body: JSON.stringify(data) })
        .then(function (r) { return r.json().catch(function () { return { error: { message: "Riyeser didn't answer as expected. Nothing was lost: try Save booking again." } }; }); })
        .then(function (d) {
          if (d && d.ok) {
            form.dataset.saved = "1";
            if (document.querySelector(".bj-table") || !inPanel) {   // on the Jobs tab: the list shows it
              try { sessionStorage.setItem(NOTE, JSON.stringify({ m: d.message, u: d.url })); } catch (e) { /* no storage */ }
              if (inPanel) location.reload(); else location.href = d.url;
            } else { close(); toast(d.message, d.url); }
            return;
          }
          btn.disabled = false; btn.textContent = label;
          var e = (d && d.error) || {};
          showError(form, e.message || "That didn't save. Check the details and try again.", d && d.free);
        })
        .catch(function () {
          btn.disabled = false; btn.textContent = label;
          showError(form, "Couldn't reach Riyeser just now. Nothing was lost: try Save booking again.");
        });
    });
  }

  document.addEventListener("click", function (ev) {
    var a = ev.target.closest && ev.target.closest("a[data-book-job]");
    if (a && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && ev.button === 0) {
      ev.preventDefault();
      var nm = a.closest("details"); if (nm) nm.removeAttribute("open");
      open(a.getAttribute("href"));
      return;
    }
    if (drawer && ev.target.matches && ev.target.matches(".bj-shade")) close();
  });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && drawer) close(); });

  document.addEventListener("DOMContentLoaded", function () {
    wire(document.querySelector(".bj-page form"), false);
    try {
      var n = JSON.parse(sessionStorage.getItem(NOTE) || "null");
      if (n) { sessionStorage.removeItem(NOTE); toast(n.m, n.u); }
    } catch (e) { /* no storage */ }
  });
})();
