// Riyeser Accounting - line item tables, live totals, row links.
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const num = v => { const n = parseFloat(String(v || "").replace(/[,$]/g, "")); return isNaN(n) ? 0 : n; };
  // Money the way the server works it out (riyeser/db.py round_cents and to_cents: decimal, half away from zero), so
  // the totals on screen are the totals saved and printed (handoff P0-01: 1.25 × 1.02 showed 1.27, saved 1.28)
  const rc = x => {   // Python's round_cents(x): Decimal(str(x)) rounded half up
    let s = String(x); if (/e/i.test(s)) return Math.round(x);
    const neg = s[0] === "-"; if (neg) s = s.slice(1);
    const [i, f = ""] = s.split("."); let n = parseInt(i || "0", 10); if (f && f[0] >= "5") n += 1;
    return neg ? -n : n;
  };
  const toCents = v => {   // Python's to_cents('1,234.56')
    let s = String(v == null ? "" : v).replace(/[,$\s]/g, ""); if (!s || isNaN(+s)) return 0;
    if (/e/i.test(s)) return rc(+s * 100);
    const neg = s[0] === "-"; if (neg || s[0] === "+") s = s.slice(1);
    const [i, f0 = ""] = s.split("."), f = f0 + "000"; let n = parseInt((i || "0") + f.slice(0, 2), 10);
    if (f[2] >= "5") n += 1;
    return neg ? -n : n;
  };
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
    // rows added in the browser (invoice lines…) aren't on the page that comes back: make as many rows as were sent,
    // in order, before putting the values back (handoff P0-02: a 6-line invoice came back with 3 rows)
    $$("[data-add-row]", best).forEach(btn => {
      const tbl = $(btn.dataset.addRow), tpl = tbl && $("template", tbl.parentElement), body = tbl && tbl.tBodies[0];
      if (!tpl || !body) return;
      const names = Array.from(tpl.content.querySelectorAll("[name]")).map(x => x.name);
      const want = Math.max(1, ...names.map(n => (F[n] || []).length));
      if (!names.some(n => F[n])) return;
      while (body.rows.length < want) body.appendChild(tpl.content.cloneNode(true));
      while (body.rows.length > want) body.rows[body.rows.length - 1].remove();
    });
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
      let sub = 0, tax = 0;   // in cents, line by line as riyeser/ledger.py calc_line does
      const line = (q, pc, d, rate) => {
        const gross = rc(q * pc * (1 - d / 100));
        if (!rate) return [gross, 0];
        if (incl) { const t = rc(gross * rate / (100 + rate)); return [gross - t, t]; }
        return [gross, rc(gross * rate / 100)];
      };
      $$("#lines tbody tr", docForm).forEach(tr => {
        const q = num($("[name=line_qty]", tr).value), pc = toCents($("[name=line_price]", tr).value);
        const d = num($("[name=line_discount]", tr).value);
        const [net, t] = line(q, pc, d, TAX[$("[name=line_tax]", tr).value] || 0);
        sub += net; tax += t;
        $(".line-total", tr).textContent = money((incl ? net + t : net) / 100);
      });
      const fr = $("#freight", docForm);   // freight at the foot: a line of 1, on its own tax code
      if (fr && toCents(fr.value)) {
        const [net, t] = line(1, toCents(fr.value), 0, TAX[($("#freight_tax", docForm) || {}).value] || 0);
        sub += net; tax += t;
      }
      $("#t-sub").textContent = money(sub / 100); $("#t-tax").textContent = money(tax / 100); $("#t-total").textContent = money((sub + tax) / 100);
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

  // Items on a line: type part of the name, the code or a barcode (or scan it) and pick from the list, instead of
  // scrolling a list of codes (owner, 8 Dec 2026). The list (select[name=line_item]) stays, hidden, and is what's sent.
  const itemLabel = id => { const it = ITEMS[id]; return it ? (it.sku && it.sku !== it.name ? it.sku + " · " + it.name : it.name) : ""; };
  function itemList() {
    let dl = $("#items-dl");
    if (!dl) { dl = document.createElement("datalist"); dl.id = "items-dl"; document.body.appendChild(dl); }
    dl.innerHTML = "";
    Object.keys(ITEMS).forEach(id => { const o = document.createElement("option"); o.value = itemLabel(id);
      if (ITEMS[id].codes) o.label = ITEMS[id].codes; dl.appendChild(o); });
  }
  function findItem(text) {
    const t = String(text || "").trim().toLowerCase(); if (!t) return "";
    const ids = Object.keys(ITEMS);
    let id = ids.find(i => itemLabel(i).toLowerCase() === t)
      || ids.find(i => (ITEMS[i].sku || "").toLowerCase() === t)
      || ids.find(i => (ITEMS[i].codes || "").split(",").some(c => c.trim().toLowerCase() === t));
    if (!id) { const hits = ids.filter(i => (itemLabel(i) + " " + (ITEMS[i].codes || "")).toLowerCase().includes(t));
      if (hits.length === 1) id = hits[0]; }
    return id || null;
  }
  function pickers(root) {
    $$("select[name=line_item]", root || document).forEach(sel => {
      if (sel.dataset.picker) return; sel.dataset.picker = 1;
      const box = document.createElement("input");
      box.type = "search"; box.className = "item-pick"; box.setAttribute("list", "items-dl");
      box.placeholder = "Type a name, code or barcode"; box.autocomplete = "off";
      box.setAttribute("aria-label", sel.getAttribute("aria-label") || "Item");
      box.value = itemLabel(sel.value);
      sel.hidden = true; sel.insertAdjacentElement("afterend", box);
      const choose = () => {
        const id = findItem(box.value);
        if (id === "") { if (sel.value) { sel.value = ""; } box.classList.remove("nomatch"); return; }
        if (id === null) { box.classList.add("nomatch"); box.title = "No product matches. Pick one from the list, or leave it blank for a line without a product."; return; }
        box.classList.remove("nomatch"); box.title = "";
        if (sel.value !== String(id)) {
          if (!Array.from(sel.options).some(o => o.value === String(id))) sel.add(new Option(itemLabel(id), String(id)));
          sel.value = String(id); sel.dispatchEvent(new Event("change", { bubbles: true }));
        }
        box.value = itemLabel(id);
      };
      box.addEventListener("change", choose);
      box.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); choose();
        const tr = box.closest("tr"), q = tr && $("[name=line_qty]", tr); if (q) q.focus(); } });
      sel.addEventListener("change", () => { box.value = itemLabel(sel.value); });
    });
  }
  if ($("select[name=line_item]")) {
    itemList(); pickers();
    const lines = $("#lines");
    if (lines && window.MutationObserver) new MutationObserver(() => pickers(lines)).observe(lines, { childList: true, subtree: true });
    window.riyeserItemsChanged = () => { itemList(); };
  }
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
