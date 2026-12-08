// Riyeser Accounting - line item tables, live totals, row links.
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const num = v => { const n = parseFloat(String(v || "").replace(/[,$]/g, "")); return isNaN(n) ? 0 : n; };
  const money = n => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // sidebar sections: remember which are open; close the top-bar menus on an outside click
  try {
    const saved = JSON.parse(localStorage.getItem("riyeser.nav") || "{}");
    $$(".nav-sec").forEach(d => {
      if (!d.hasAttribute("data-active") && saved[d.dataset.sec] !== undefined) d.open = saved[d.dataset.sec];
      d.addEventListener("toggle", () => { saved[d.dataset.sec] = d.open; try { localStorage.setItem("riyeser.nav", JSON.stringify(saved)); } catch (e) {} });
    });
  } catch (e) {}
  document.addEventListener("click", e => { $$(".top details[open]").forEach(d => { if (!d.contains(e.target)) d.open = false; }); });

  // clickable rows
  document.addEventListener("click", e => {
    const tr = e.target.closest("tr[data-href]");
    if (tr && !e.target.closest("a,button,input,select,form")) location.href = tr.dataset.href;
  });

  // Each form on the page gets a one-off token: if it is sent twice (a double click on Save, a refresh), the server
  // saves it once (riyeser/views/__init__.py, once()).
  const token = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);
  $$("form").forEach(f => {
    if ((f.getAttribute("method") || "").toLowerCase() !== "post" || f.querySelector("input[name=_once]")) return;
    const i = document.createElement("input");
    i.type = "hidden"; i.name = "_once"; i.value = token();
    f.appendChild(i);
  });

  // A save that failed comes back to its page with what was typed (views/__init__.py keep_form): put it back in the
  // form it came from. Owner, 7 Dec 2026: "when a prompt pops up with an error it deletes everything you just typed".
  (() => {
    const el = $("#form-refill"); if (!el) return;
    let d; try { d = JSON.parse(el.textContent); } catch (e) { return; }
    const F = d.fields || {}, files = d.files || [];
    const posts = $$("form").filter(f => (f.getAttribute("method") || "").toLowerCase() === "post");
    // every hidden field a form sends was sent too, with the same value (so Save Roslyn doesn't refill Save Test)
    const sameIds = f => !$$("input[type=hidden][name]:not([disabled])", f).some(h => !/password|secret|token|csrf|^_once$|(^|_)pin($|_)/i.test(h.name)
      && !(h.name in F && F[h.name].includes(h.value)));
    const pick = list => { let b = null, top = 0;   // ...and it has the most of the fields
      list.forEach(f => { const s = Object.keys(F).filter(n => f.elements[n]).length + files.filter(n => f.elements[n]).length;
        if (s > top) { top = s; b = f; } }); return b; };
    const best = pick(posts.filter(sameIds)) || (posts.length === 1 ? pick(posts) : null);
    if (!best) return;
    const seen = {};
    Array.from(best.elements).forEach(x => {
      const n = x.name;
      if (!n || n === "_once" || ["password", "submit", "button", "reset"].includes(x.type)) return;
      if (x.type === "file") {
        if (files.includes(n)) {
          const p = document.createElement("div"); p.className = "muted small";
          p.textContent = "Choose the " + (/logo/i.test(n) ? "logo" : /photo|image|picture/i.test(n) ? "photo" : "file") + " again: a file can't be kept after an error.";
          x.insertAdjacentElement("afterend", p);
        }
        return;
      }
      const v = F[n];
      if (x.type === "checkbox" || x.type === "radio") x.checked = !!v && v.includes(x.value || "on");
      else if (v === undefined) return;
      else if (x.tagName === "SELECT" && x.multiple) Array.from(x.options).forEach(o => { o.selected = v.includes(o.value); });
      else {
        const i = seen[n] = (seen[n] === undefined ? 0 : seen[n] + 1);   // the same name more than once: in order
        if (i >= v.length) return;
        if (x.tagName === "SELECT" && v[i] && !Array.from(x.options).some(o => o.value === v[i])) x.add(new Option(v[i], v[i]));
        x.value = v[i];
      }
      if (!/submit/.test(x.getAttribute("onchange") || "")) {   // let the page's own helpers catch up, never auto-send
        x.dispatchEvent(new Event("input", { bubbles: true })); x.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
  })();

  // confirm buttons
  document.addEventListener("submit", e => {
    const msg = e.target.dataset.confirm;
    if (msg && !confirm(msg)) e.preventDefault();
  });

  // Generic add-row for any table.lines with a <template>
  $$("[data-add-row]").forEach(btn => btn.addEventListener("click", () => {
    const tbl = $(btn.dataset.addRow);
    const tpl = $("template", tbl.parentElement);
    tbl.tBodies[0].appendChild(tpl.content.cloneNode(true));
    recalc();
  }));
  document.addEventListener("click", e => {
    if (e.target.matches(".del-row")) {
      const tb = e.target.closest("tbody");
      if (tb.rows.length > 1) e.target.closest("tr").remove(); else $$("input", e.target.closest("tr")).forEach(i => i.value = "");
      recalc();
    }
  });

  // ---- Sales / purchase document form
  const docForm = $("#doc-form");
  const ITEMS = window.RIYESER_ITEMS || {}, CONTACTS = window.RIYESER_CONTACTS || {}, TAX = window.RIYESER_TAX || {};

  function recalc() {
    if (docForm) {
      const incl = $("#tax_inclusive", docForm).checked;
      let sub = 0, tax = 0;
      $$("#lines tbody tr", docForm).forEach(tr => {
        const q = num($("[name=line_qty]", tr).value), p = num($("[name=line_price]", tr).value);
        const d = num($("[name=line_discount]", tr).value);
        const rate = TAX[$("[name=line_tax]", tr).value] || 0;
        let gross = Math.round(q * p * (1 - d / 100) * 100) / 100, t, net;
        if (incl) { t = Math.round(gross * rate / (100 + rate) * 100) / 100; net = gross - t; }
        else { net = gross; t = Math.round(gross * rate) / 100; }
        sub += net; tax += t;
        $(".line-total", tr).textContent = money(incl ? gross : net);
      });
      const fr = $("#freight", docForm);   // freight at the foot: taxed like a line, on its own tax code
      if (fr) {
        const gross = num(fr.value), rate = TAX[($("#freight_tax", docForm) || {}).value] || 0;
        const t = incl ? Math.round(gross * rate / (100 + rate) * 100) / 100 : Math.round(gross * rate) / 100;
        sub += incl ? gross - t : gross; tax += t;
      }
      $("#t-sub").textContent = money(sub); $("#t-tax").textContent = money(tax); $("#t-total").textContent = money(sub + tax);
    }
    const jf = $("#journal-form");
    if (jf) {
      let dr = 0, cr = 0;
      $$("[name=line_debit]", jf).forEach(i => dr += num(i.value));
      $$("[name=line_credit]", jf).forEach(i => cr += num(i.value));
      $("#j-dr").textContent = money(dr); $("#j-cr").textContent = money(cr);
      const diff = Math.round((dr - cr) * 100) / 100;
      $("#j-diff").textContent = diff ? "Out of balance " + money(diff) : "Balanced";
      $("#j-diff").className = diff ? "neg" : "badge paid";
    }
    const mf = $("#money-form");
    if (mf) {
      let t = 0; $$("[name=line_amount]", mf).forEach(i => t += num(i.value));
      $("#m-total").textContent = money(t);
    }
    const pf = $("#pay-form");
    if (pf) {
      let t = 0; $$("input[name^=alloc_]", pf).forEach(i => t += num(i.value));
      $("#p-total").textContent = money(t);
    }
  }
  window.riyeserRecalc = recalc;
  document.addEventListener("input", recalc);
  document.addEventListener("change", e => {
    if (e.target.name === "line_item") {
      const it = ITEMS[e.target.value], tr = e.target.closest("tr");
      if (it) {
        $("[name=line_description]", tr).value = it.name;
        $("[name=line_price]", tr).value = it.price.toFixed(2);
        if (it.account) $("[name=line_account]", tr).value = it.account;
        if (it.tax) $("[name=line_tax]", tr).value = it.tax;
        if (!$("[name=line_qty]", tr).value) $("[name=line_qty]", tr).value = 1;
      }
    }
    if (e.target.name === "line_account" && e.target.closest("#money-form, #journal-form, #lines")) {
      const opt = e.target.selectedOptions[0], tr = e.target.closest("tr"), tax = $("[name=line_tax]", tr);
      if (opt && opt.dataset.tax && tax && !tax.dataset.touched) tax.value = opt.dataset.tax;
    }
    if (e.target.name === "line_tax") e.target.dataset.touched = 1;
    if (e.target.id === "contact_id" && docForm) {
      const c = CONTACTS[e.target.value];
      if (c) {
        const dt = $("#date").value;
        if (dt) { const d = new Date(dt); d.setDate(d.getDate() + (c.terms || 0)); $("#due_date").value = d.toISOString().slice(0, 10); }
        $$("#lines tbody tr", docForm).forEach(tr => {
          const a = $("[name=line_account]", tr);
          if (c.account && !$("[name=line_item]", tr).value && !a.dataset.touched) a.value = c.account;
        });
      }
    }
    recalc();
  });
  document.addEventListener("DOMContentLoaded", recalc);
  recalc();

  // Payments: "pay in full" helper
  document.addEventListener("click", e => {
    if (e.target.matches("[data-fill]")) {
      const inp = document.getElementById(e.target.dataset.fill);
      inp.value = e.target.dataset.amount; recalc();
    }
  });
})();

// Table boxes keep each row on one line: when a cell's text is cut short with "…", its tooltip shows all of it.
(function () {
  function fit() {   // cap long text columns only when the table doesn't fit its box
    document.querySelectorAll(".tbl").forEach(function (box) {
      box.classList.remove("fit"); box.style.removeProperty("--cell-max");
      if (box.scrollWidth <= box.clientWidth + 1) return;
      box.classList.add("fit");
      // the widest cap that still fits (so short tables don't cut text they have room for)
      var lo = 120, hi = 600;
      if (box.scrollWidth > box.clientWidth + 1) { box.style.removeProperty("--cell-max"); return; }   // can't fit: CSS default
      while (hi - lo > 8) {
        var mid = (lo + hi) >> 1;
        box.style.setProperty("--cell-max", mid + "px");
        if (box.scrollWidth > box.clientWidth + 1) hi = mid; else lo = mid;
      }
      box.style.setProperty("--cell-max", lo + "px");
    });
  }
  function titles() {
    document.querySelectorAll(".tbl td, .td-list .main b, .td-list .main span").forEach(function (el) {
      if (el.dataset.autoTitle === undefined && el.hasAttribute("title")) return;   // the page's own tooltip
      var cut = el.scrollWidth > el.clientWidth + 1;
      if (!cut) el.querySelectorAll(":scope > div, :scope > small").forEach(function (c) { if (c.scrollWidth > c.clientWidth + 1) cut = true; });
      if (cut) { el.title = el.innerText.replace(/\s+/g, " ").trim(); el.dataset.autoTitle = ""; }
      else if (el.dataset.autoTitle !== undefined) { el.removeAttribute("title"); delete el.dataset.autoTitle; }
    });
  }
  var t;
  fit();
  window.addEventListener("load", function () { fit(); titles(); });
  window.addEventListener("resize", function () { clearTimeout(t); t = setTimeout(function () { fit(); titles(); }, 150); });
})();

// Back-office dialogs (riyeser/overlay.py, 8 Dec 2026): a link with data-dialog opens its page over the list.
(function () {
  const inFrame = document.body.classList.contains("dlg") && window.parent !== window;
  if (inFrame) {
    // forms say they came from a dialog; links that leave the dialog open in the main window
    document.querySelectorAll("form").forEach(f => {
      if (f.querySelector("input[name=dialog]")) return;
      const i = document.createElement("input"); i.type = "hidden"; i.name = "dialog"; i.value = "1"; f.appendChild(i);
    });
    document.addEventListener("click", e => {
      const a = e.target.closest("a[href]");
      if (!a || a.target || a.hasAttribute("data-dialog-stay") || a.getAttribute("href").startsWith("#")) return;
      if (a.hasAttribute("data-dialog-close")) { e.preventDefault(); parent.postMessage({ riyeserDialog: "close" }, location.origin); return; }
      a.target = "_top";
    });
    const size = () => parent.postMessage({ riyeserDialog: "size", h: document.documentElement.scrollHeight }, location.origin);
    window.addEventListener("load", size);
    try { new ResizeObserver(size).observe(document.body); } catch (e) {}
    return;
  }
  let box = null;
  const close = () => { if (box) { box.close(); box.remove(); box = null; } };
  function open(url, narrow) {
    close();
    const u = new URL(url, location.href); u.searchParams.set("dialog", "1");
    box = document.createElement("dialog");
    box.className = "ovl" + (narrow ? " narrow" : "");
    box.innerHTML = '<button type="button" class="ovl-x" aria-label="Close">×</button><iframe title="Details"></iframe>';
    box.querySelector("iframe").src = u.pathname + u.search;
    box.querySelector(".ovl-x").addEventListener("click", close);
    box.addEventListener("cancel", e => { e.preventDefault(); close(); });
    box.addEventListener("click", e => { if (e.target === box) close(); });
    document.body.appendChild(box);
    box.showModal();
  }
  window.addEventListener("message", e => {
    if (e.origin !== location.origin || !e.data || !box) return;
    const m = e.data.riyeserDialog;
    if (m === "done") { close(); location.reload(); }
    else if (m === "close") close();
    else if (m === "size") box.querySelector("iframe").style.height = Math.min(e.data.h + 4, innerHeight * 0.9) + "px";
  });
  document.addEventListener("click", e => {
    const a = e.target.closest("a[data-dialog]");
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); e.stopPropagation();
    open(a.getAttribute("href"), a.dataset.dialog === "narrow");
  }, true);
})();
