/*
RP Guest Ledger
Creator: 鱗の旅人
制作年 2026
Copyright © 2026 鱗の旅人
All rights reserved.
Original repository URL: 未確定
*/
/* Application shell and user interactions. */
(function (root) {
  "use strict";
  const M = root.RPModel, S = root.RPStorage;
  const $ = id => document.getElementById(id);
  const state = {
    view: "connect", data: null, signature: null, checkpoint: null, lastExport: null, sourceName: "", verifiedAt: null,
    backups: new S.Backups(), busy: false, customerId: "", visitId: "",
    customerQuery: "", editorContext: null
  };
  const forms = new Map();
  let toastTimer;
  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[ch]);
  }
  function icon(name) {
    return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }
  function heading(kicker, title, sub, actions = "") {
    return `<div class="page-heading"><div><div class="eyebrow">${esc(kicker)}</div>
      <h1>${esc(title)}</h1><p class="subtext">${esc(sub)}</p></div>${actions}</div>`;
  }
  function empty(message) {
    return `<div class="empty-state">${icon("list")}<p>${esc(message)}</p></div>`;
  }
  function toast(message, bad = false) {
    const el = $("toast");
    el.textContent = message;
    el.classList.toggle("error", bad);
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, bad ? 9000 : 4200);
  }
  function confirm(title, message, label = "実行する", danger = false) {
    const dialog = $("confirm-dialog");
    if (dialog.open) return Promise.resolve(false);
    $("confirm-title").textContent = title;
    $("confirm-message").textContent = message;
    $("confirm-ok").textContent = label;
    $("confirm-ok").className = "button " + (danger ? "danger" : "primary");
    return new Promise(resolve => {
      const abort = new AbortController();
      const finish = value => { abort.abort(); dialog.close(); resolve(value); };
      $("confirm-ok").addEventListener("click", () => finish(true), { signal: abort.signal });
      $("confirm-cancel").addEventListener("click", () => finish(false), { signal: abort.signal });
      dialog.addEventListener("cancel", e => { e.preventDefault(); finish(false); }, { signal: abort.signal });
      dialog.showModal();
      $("confirm-cancel").focus();
    });
  }
  function serialize(form) { return JSON.stringify([...new FormData(form).entries()]); }
  function track(form) {
    if (form) forms.set(form, serialize(form));
    refreshStatus();
  }
  function untrack(form) { forms.delete(form); refreshStatus(); }
  function isFormDirty(form) { return !!form && forms.has(form) && forms.get(form) !== serialize(form); }
  function dirty() {
    for (const form of forms.keys()) if (form.isConnected && isFormDirty(form)) return true;
    return false;
  }
  function updateDirty(form) { if (form && forms.has(form)) refreshStatus(); }
  function clearForms() { forms.clear(); }
  function openEditor(html) {
    const dialog = $("editor-dialog");
    dialog.innerHTML = html;
    dialog.showModal();
    track(dialog.querySelector("form"));
  }
  async function closeEditor(force = false) {
    const dialog = $("editor-dialog"), form = dialog.querySelector("form");
    if (!dialog.open || state.busy) return false;
    if (!force && isFormDirty(form)) {
      if (!await confirm("入力内容を破棄しますか", "保存していない入力内容は失われます。", "破棄する", true)) return false;
    }
    untrack(form);
    dialog.close();
    dialog.innerHTML = "";
    refreshStatus();
    return true;
  }
  function unsaved() {
    return !!state.data && (dirty() || state.signature !== state.checkpoint);
  }
  function refreshStatus() {
    const ready = !!state.data, dot = $("status-dot");
    const pending = unsaved();
    dot.className = "status-dot " + (ready ? pending ? "pending" : "saved" : "");
    $("save-status").textContent = ready ? pending ? "未保存" : "JSON 一致確認済み" : "台帳未作成";
    $("folder-status").textContent = !ready ? "JSON を書き出して保管します"
      : dirty() ? "入力中の内容は台帳に未反映"
      : state.lastExport && state.lastExport === state.signature && pending
        ? "書き出し要求済み・保存未確認"
        : pending ? "変更はファイルに反映されていません" : "選択したファイルと台帳が一致";
    $("verified-at").textContent = state.verifiedAt ? "前回照合　" + M.formatDate(state.verifiedAt) : "";
    $("folder-status").title = state.sourceName || "";
    $("export-ledger").disabled = !ready || state.busy;
    $("verify-ledger").disabled = !ready || !state.lastExport || state.busy;
    $("switch-ledger").disabled = state.busy;
    $("global-query").disabled = !ready || state.busy;
    document.querySelectorAll("#main-nav [data-view]").forEach(b => {
      b.disabled = !ready && b.dataset.view !== "settings";
      b.classList.toggle("active", b.dataset.view === state.view || (state.view === "detail" && b.dataset.view === "customers"));
      if (b.classList.contains("active")) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
  }
  function busy(value) {
    state.busy = value;
    document.querySelector(".app-shell").inert = value;
    $("editor-dialog").inert = value;
    refreshStatus();
  }
  async function commit(next, options = {}) {
    if (!state.data || state.busy) return false;
    const message = options.form?.querySelector(".form-save-error");
    if (message) message.textContent = "";
    try {
      M.validate(next);
      state.backups.beforeChange(state.data, options.reason);
      const signature = S.fingerprint(next, state.backups);
      state.data = next;
      state.signature = signature;
      refreshStatus();
      return true;
    } catch (e) {
      if (message) message.textContent = e.message;
      toast("台帳に反映できませんでした。 " + e.message, true);
      return false;
    }
  }
  async function mayDiscard() {
    if (!dirty()) return true;
    return await confirm("未保存の入力があります", "この画面を離れると、未保存の入力内容は失われます。", "破棄して進む", true);
  }
  async function navigate(view, options = {}) {
    if (state.busy || (!state.data && !["settings", "connect"].includes(view))) return false;
    if (!options.skipGuard && !await mayDiscard()) return false;
    clearForms();
    state.view = view;
    state.customerId = options.customerId || "";
    state.visitId = options.visitId || "";
    if (view === "customers") state.customerQuery = options.query || "";
    root.RPSearch.closeGlobal(true);
    renderCurrent();
    window.scrollTo(0, 0);
    $("view").focus({ preventScroll: true });
    return true;
  }
  function dashboard() {
    const data = state.data, visits = data.visits.visits;
    const today = M.jstDay(), month = M.jstMonth();
    const metrics = [
      ["users", "登録顧客数", data.customers.customers.length, "人"],
      ["list", "総来店回数", visits.length, "回"],
      ["calendar", "本日の来店", visits.filter(v => M.jstDay(v.visitedAt) === today).length, "回"],
      ["clock", "今月の来店", visits.filter(v => M.jstMonth(v.visitedAt) === month).length, "回"]
    ];
    return `${heading("DASHBOARD", "ダッシュボード", "お客さんの情報を確認し、来店を記録します。")}
      <div class="stats-grid">${metrics.map(([i, label, count, unit]) => `
        <div class="stat-card"><div class="stat-label">${icon(i)} ${label}</div>
          <strong class="stat-value">${count.toLocaleString("ja-JP")}<small>${unit}</small></strong></div>`).join("")}</div>
      <section class="panel"><div class="panel-header"><h2>お客さんを探す</h2></div><div class="panel-body">
        <div class="dashboard-tools">
          <div class="quick-search"><label class="sr-only" for="dashboard-query">キャラクター名を検索</label>
            <input id="dashboard-query" type="search" placeholder="キャラクター名を入力" autocomplete="off"></div>
          <button type="button" class="button secondary" data-action="new-customer">${icon("plus")} 新規顧客</button>
          <button type="button" class="button primary" data-action="new-visit">${icon("pen")} 来店記録を追加</button>
        </div><div id="dashboard-results" class="quick-results" hidden></div>
      </div></section>
      <section class="panel"><div class="panel-header"><h2>最近の来店</h2>
        <button type="button" class="button small ghost" data-action="go-recent">すべて表示 ${icon("chevron")}</button></div>
        ${root.RPVisits.recentTable(8)}</section>`;
  }
  function connectPage() {
    return `<div class="connect-wrap"><section class="connect-card">
      <svg class="connect-art" viewBox="0 0 126 106" fill="none" aria-hidden="true">
        <rect x="8" y="7" width="110" height="90" rx="17" fill="#2c2924" stroke="#584a35"/>
        <path d="M27 40a6 6 0 0 1 6-6h18l7 7h34a6 6 0 0 1 6 6v28a6 6 0 0 1-6 6H33a6 6 0 0 1-6-6V40Z" fill="#383025" stroke="currentColor" stroke-width="2"/>
        <path d="M28 49h69M43 59h32M43 66h23" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
      <div class="eyebrow connect-eyebrow">LOCAL DATA</div>
      <h1>台帳を作成・読み込む</h1><p class="subtext">空の台帳を作成するか、保存した JSON ファイルを選んでください。</p>
      <div class="button-row connect-actions">
        <button type="button" class="button primary" data-action="create-ledger">${icon("plus")} 新規台帳を作成</button>
        <button type="button" class="button secondary" data-action="open-ledger">${icon("folder")} 既存の台帳を読み込む</button>
      </div>
      <p class="inline-note">旧版は customers.json と visits.json を同時に選択して移行できます。</p>
      ${state.data ? `<button type="button" class="button ghost" data-action="return-dashboard">現在の台帳に戻る</button>` : ""}
      <div class="connect-foot">${icon("shield")} データは外部に送信しません</div>
    </section></div>`;
  }
  const backupLabels = {
    daily: "日次", manual: "手動", "before-delete": "削除前", "before-restore": "復元前"
  };
  function settingsPage() {
    return `${heading("SETTINGS", "設定・バックアップ", "JSON の書き出しとバックアップの復元を管理します。")}
      <div class="settings-stack">
      <section class="panel"><div class="panel-header"><h2>台帳ファイル</h2></div><div class="panel-body">
        <p>書き出しはブラウザにダウンロードを要求します。保存先とファイルを確認し、画面上部の「書き出しファイルを確認」で照合してください。</p>
        <button type="button" class="button secondary" data-action="show-connect">${icon("folder")} 台帳を作成・読み込む</button>
      </div></section>
      <section class="panel"><div class="panel-header"><h2>バックアップ</h2></div><div class="panel-body">
        <p>日次・削除前・復元前のバックアップは台帳に含まれます。個別の JSON としても書き出せます。</p>
        <div class="button-row">
          <button type="button" class="button primary" data-action="manual-backup" ${state.data ? "" : "disabled"}>現在の台帳をバックアップ</button>
          <button type="button" class="button secondary" data-action="restore-file" ${state.data ? "" : "disabled"}>バックアップ JSON から復元</button>
        </div>
      </div><div id="backup-list" class="panel-body"></div></section></div>`;
  }
  function loadBackups() {
    const el = $("backup-list");
    if (!el) return;
    const items = state.backups.list();
    if (!items.length) { el.innerHTML = '<p class="muted">バックアップはありません。</p>'; return; }
    el.innerHTML = `<div class="table-wrap"><table><thead><tr><th>作成日時</th><th>種類</th><th>操作</th></tr></thead><tbody>
      ${items.map(b => `<tr><td class="nowrap">${M.formatDate(b.createdAt)}</td><td>${esc(backupLabels[b.kind] || b.kind)}</td>
        <td><div class="row-actions"><button type="button" class="button small secondary" data-action="export-backup" data-id="${esc(b.id)}">JSON を書き出す</button>
        <button type="button" class="button small ghost" data-action="restore-backup" data-id="${esc(b.id)}">復元</button></div></td></tr>`).join("")}
      </tbody></table></div>`;
  }
  function renderCurrent() {
    const view = $("view");
    for (const f of forms.keys()) if (view.contains(f)) forms.delete(f);
    switch (state.view) {
      case "dashboard": view.innerHTML = dashboard(); break;
      case "customers": view.innerHTML = root.RPCustomers.listPage(state.customerQuery); root.RPCustomers.updateList(); break;
      case "detail": view.innerHTML = root.RPCustomers.detailPage(state.customerId); break;
      case "visit":
        view.innerHTML = root.RPVisits.formPage(state.visitId, state.customerId);
        if ($("visit-form")) { root.RPVisits.renderPicker(); track($("visit-form")); }
        break;
      case "recent": view.innerHTML = root.RPVisits.recentPage(); break;
      case "settings": view.innerHTML = settingsPage(); break;
      default: view.innerHTML = connectPage();
    }
    refreshStatus();
    if ($("backup-list")) loadBackups();
  }
  async function replaceLedger(data, sourceName, legacy, isNew = false, backups = new S.Backups()) {
    if (state.data) {
      const ok = await confirm("台帳を切り替えますか",
        "現在の台帳を切り替えます。未書き出しのバックアップも失われます。" + (unsaved() ? "未保存の変更は失われます。先に JSON を書き出して確認してください。" : ""),
        "切り替える", true);
      if (!ok) return;
    }
    const signature = S.fingerprint(data, backups);
    state.data = data;
    state.signature = signature;
    state.checkpoint = isNew || legacy ? null : signature;
    state.lastExport = null;
    state.sourceName = sourceName;
    state.verifiedAt = isNew || legacy ? null : M.now();
    state.backups = backups;
    state.view = "dashboard"; state.customerId = ""; state.visitId = "";
    clearForms(); root.RPSearch.closeGlobal(true); renderCurrent();
    toast(isNew ? "空の台帳を作成しました。JSON の書き出しはまだ行っていません。"
      : legacy ? "旧版の台帳を読み込みました。ledger.json を書き出してください。" : "台帳 JSON を読み込みました。");
  }
  function requireCommittedForms() {
    if (!dirty()) return true;
    toast("入力中の内容を先に台帳へ反映してください。", true);
    return false;
  }
  function exportLedger() {
    if (!state.data || state.busy || !requireCommittedForms()) return;
    try {
      const signature = state.signature;
      S.download(state.data, "ledger.json", state.backups);
      state.lastExport = signature;
      refreshStatus();
      toast("JSON の書き出しを要求しました。保存先を確認し、書き出しファイルを選び直してください。");
    } catch (e) { toast("書き出しを開始できませんでした。 " + e.message, true); }
  }
  async function readSelection(files, kind) {
    if (!files.length || state.busy) return;
    busy(true);
    try {
      const result = await S.readFiles(files, kind !== "open");
      if (kind === "open") {
        await replaceLedger(result.data, result.name, result.legacy, false, result.backups);
      } else if (kind === "verify") {
        if (!state.data || !requireCommittedForms()) return;
        const signature = S.fingerprint(result.data, result.backups);
        if (!state.lastExport || signature !== state.lastExport || signature !== state.signature) {
          throw new Error("選択した JSON は現在の台帳の書き出し内容と一致しません。最新版を書き出して確認してください。");
        }
        state.checkpoint = signature;
        state.sourceName = result.name;
        state.verifiedAt = M.now();
        toast("選択した JSON と現在の台帳が一致しました。");
      } else if (kind === "restore") {
        if (!state.data) return;
        await restoreData(result.data, result.backups);
      }
    } catch (e) {
      toast("読み込めませんでした。 " + e.message + " 現在の台帳は変更していません。", true);
    } finally { busy(false); }
  }
  async function restoreData(data, importedBackups = null) {
    const backups = importedBackups ? state.backups.merge(importedBackups) : state.backups;
    if (!await confirm("バックアップを復元しますか",
      "現在の台帳を選択したバックアップに置き換えます。現在の内容は復元前のバックアップに保全します。", "復元する", true)) return;
    backups.beforeChange(state.data, "before-restore");
    const signature = S.fingerprint(data, backups);
    state.backups = backups;
    state.data = M.copy(data);
    state.signature = signature;
    state.view = "dashboard"; state.customerId = ""; state.visitId = "";
    clearForms(); root.RPSearch.closeGlobal(true); renderCurrent();
    toast("バックアップを台帳に反映しました。必要に応じて JSON を書き出してください。");
  }
  function manualBackup() {
    if (!state.data || !requireCommittedForms()) return;
    const item = state.backups.capture(state.data, "manual");
    state.signature = S.fingerprint(state.data, state.backups);
    refreshStatus();
    renderCurrent();
    S.download(item.data, S.backupFilename());
    toast("バックアップの書き出しを要求しました。ダウンロード先を確認してください。");
  }
  const actions = {
    "create-ledger": () => replaceLedger(M.empty(), "", false, true),
    "open-ledger": () => $("ledger-file-input").click(),
    "show-connect": () => navigate("connect"),
    "return-dashboard": () => navigate("dashboard"),
    "manual-backup": () => manualBackup(),
    "restore-file": () => $("restore-file-input").click(),
    "export-backup": b => {
      S.download(state.backups.get(b.dataset.id), S.backupFilename());
      toast("バックアップの書き出しを要求しました。ダウンロード先を確認してください。");
    },
    "restore-backup": b => restoreData(state.backups.get(b.dataset.id)),
    "new-customer": () => root.RPCustomers.openEditor(),
    "edit-customer": b => root.RPCustomers.openEditor(b.dataset.id),
    "new-customer-for-visit": () => root.RPCustomers.openEditor("", true),
    "close-editor": () => closeEditor(), "delete-customer": b => root.RPCustomers.remove(b.dataset.id),
    "open-customer": b => navigate("detail", { customerId: b.dataset.id }),
    "go-customers": () => navigate("customers"), "go-recent": () => navigate("recent"),
    "new-visit": b => navigate("visit", { customerId: b.dataset.id || "" }),
    "edit-visit": b => navigate("visit", { visitId: b.dataset.id }),
    "delete-visit": b => root.RPVisits.remove(b.dataset.id),
    "select-visit-customer": b => root.RPVisits.selectCustomer(b.dataset.id),
    "clear-visit-customer": () => root.RPVisits.selectCustomer(""),
    "search-all": b => navigate("customers", { query: b.dataset.query || "" })
  };
  function run(work) {
    try { Promise.resolve(work()).catch(e => toast(S.readable(e), true)); }
    catch (e) { toast(S.readable(e), true); }
  }
  function bind() {
    root.RPSearch.bind(); root.RPCustomers.bind(); root.RPVisits.bind();
    document.addEventListener("click", e => {
      const nav = e.target.closest("button[data-view]");
      if (nav && !nav.disabled && nav.dataset.view !== state.view) {
        run(() => navigate(nav.dataset.view)); return;
      }
      const b = e.target.closest("button[data-action]");
      if (b && !b.disabled && !state.busy && actions[b.dataset.action]) run(() => actions[b.dataset.action](b));
    });
    document.addEventListener("submit", e => {
      const form = e.target.closest("form[data-form]");
      if (!form) return;
      e.preventDefault();
      if (state.busy) return;
      if (form.dataset.form === "customer") run(() => root.RPCustomers.submit(form));
      if (form.dataset.form === "visit") run(() => root.RPVisits.submit(form));
    });
    const changed = e => {
      const form = e.target.closest("form[data-form]");
      if (form) updateDirty(form);
      if (e.target.id === "customer-query") state.customerQuery = e.target.value;
    };
    document.addEventListener("input", changed); document.addEventListener("change", changed);
    $("switch-ledger").addEventListener("click", () => {
      if (state.view !== "connect") run(() => navigate("connect"));
    });
    $("export-ledger").addEventListener("click", exportLedger);
    $("verify-ledger").addEventListener("click", () => {
      if (requireCommittedForms()) $("verify-file-input").click();
    });
    for (const [id, kind] of [["ledger-file-input", "open"], ["verify-file-input", "verify"], ["restore-file-input", "restore"]]) {
      $(id).addEventListener("change", e => {
        const files = Array.from(e.target.files || []);
        e.target.value = "";
        run(() => readSelection(files, kind));
      });
    }
    $("editor-dialog").addEventListener("cancel", e => { e.preventDefault(); run(() => closeEditor()); });
    window.addEventListener("beforeunload", e => {
      if (unsaved() || state.busy) { e.preventDefault(); e.returnValue = ""; }
    });
  }
  root.RPUI = { esc, icon, heading, empty, toast, confirm, openEditor, closeEditor };
  root.RPApp = { state, navigate, renderCurrent, commit, track, untrack, updateDirty, isFormDirty };
  bind();
  renderCurrent();
})(globalThis);
