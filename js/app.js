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
    view: "connect", store: null, connection: null, data: null, savedAt: null,
    busy: false, picking: false, failed: false, failedForm: null, customerId: "", visitId: "",
    connectNotice: "",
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
    if (state.failedForm === form) { state.failed = false; state.failedForm = null; }
    dialog.close();
    dialog.innerHTML = "";
    refreshStatus();
    return true;
  }
  function capabilityIssue() {
    if (root.location?.protocol === "file:" || !root.isSecureContext) {
      return { code: "context", message: "GitHub Pages の HTTPS ページを直接開いてください。PC 上の index.html を直接開いた場合はフォルダを操作できません。" };
    }
    if (typeof root.showDirectoryPicker !== "function") {
      return { code: "picker", message: "このブラウザではフォルダへの直接アクセスが有効になっていません。" };
    }
    if (typeof root.navigator?.locks?.request !== "function") {
      return { code: "locks", message: "このブラウザでは保存時の排他制御を利用できません。" };
    }
    if (!root.crypto?.subtle || typeof root.crypto.randomUUID !== "function") {
      return { code: "crypto", message: "この環境ではデータの検証と ID の生成に必要な機能を利用できません。" };
    }
    return null;
  }
  function supported() { return capabilityIssue() === null; }
  function refreshStatus() {
    const ready = !!state.data, dot = $("status-dot");
    let kind = "idle", label = "フォルダ未接続";
    if (state.busy) { kind = "saving"; label = "処理中"; }
    else if (state.failed) { kind = "failed"; label = "保存失敗"; }
    else if (ready && dirty()) { kind = "pending"; label = "未保存"; }
    else if (ready) { kind = "saved"; label = "保存済み"; }
    else if (state.store) { kind = "pending"; label = "要確認"; }
    dot.className = "status-dot " + kind;
    $("save-status").textContent = label;
    $("folder-status").textContent = state.store ? "フォルダ　" + state.store.dir.name : "データフォルダを選択してください";
    $("saved-at").textContent = state.savedAt ? "最終保存　" + M.formatDate(state.savedAt) : "";
    $("retry-save").hidden = !(state.failed && state.failedForm?.isConnected && !state.busy);
    $("global-query").disabled = !ready || state.busy;
    $("switch-folder").disabled = !supported() || state.busy;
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
    if (!state.data || !state.store || state.busy) return false;
    state.failed = false; state.failedForm = null;
    const message = options.form?.querySelector(".form-save-error");
    if (message) message.textContent = "";
    busy(true);
    try {
      await state.store.commit(next, { reason: options.reason });
      state.data = next;
      state.savedAt = M.now();
      return true;
    } catch (e) {
      state.failed = true;
      state.failedForm = options.form || null;
      const text = "保存できませんでした。 " + S.readable(e);
      if (message) message.textContent = text;
      toast(text, true);
      return false;
    } finally { busy(false); }
  }
  async function mayDiscard() {
    if (!dirty()) return true;
    return await confirm("未保存の入力があります", "この画面を離れると、未保存の入力内容は失われます。", "破棄して進む", true);
  }
  async function navigate(view, options = {}) {
    if (state.busy || (!state.data && !["settings", "connect"].includes(view))) return false;
    if (!options.skipGuard && !await mayDiscard()) return false;
    clearForms();
    state.failed = false; state.failedForm = null;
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
  function connectArt() {
    return `<svg class="connect-art" viewBox="0 0 126 106" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <rect x="8" y="7" width="110" height="90" rx="17" fill="#2c2924" stroke="#584a35"/>
      <path d="M27 40a6 6 0 0 1 6-6h18l7 7h34a6 6 0 0 1 6 6v28a6 6 0 0 1-6 6H33a6 6 0 0 1-6-6V40Z" fill="#383025" stroke="currentColor" stroke-width="2"/>
      <path d="M28 49h69M43 59h32M43 66h23" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <path d="M84 22v8m-4-4h8M38 21v6m-3-3h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
    </svg>`;
  }
  function connectPage() {
    const c = state.connection, issue = capabilityIssue();
    const notice = state.connectNotice || (!state.data && c?.message) ||
      (!state.data && c?.kind === "new" ? "選択したフォルダに既存の台帳はありません。新しい台帳を作る場合は「新規台帳を作成」を選んでください。" : "");
    const recovery = !!state.store && !state.data && ["missing", "invalid", "journal"].includes(c?.kind);
    return `<div class="connect-wrap"><section class="connect-card">
      ${connectArt()}<div class="eyebrow connect-eyebrow">LOCAL DATA</div>
      <h1>台帳を作成・開く</h1><p class="subtext">新しい台帳を空のフォルダに作成するか、既存の台帳フォルダを開いてください。</p>
      ${state.data ? `<p class="subtext">現在の台帳　${esc(state.store.dir.name)}</p>` : ""}
      ${notice ? `<div class="notice" role="status">${esc(notice)}</div>` : ""}
      ${issue ? `<div class="notice error" role="alert">${esc(issue.message)}
        ${issue.code === "picker" ? `<p>Brave では File System Access API が無効の場合があります。必要に応じて <code>brave://flags/#file-system-access-api</code> を開き、File System Access API の設定を確認してください。Enabled に変更した場合は Brave を再起動します。フラグの変更はブラウザ全体の安全性やプライバシーに影響する可能性があります。利用できない場合は Edge をお試しください。</p>` : ""}</div>` : ""}
      <div class="button-row connect-actions">
        <button type="button" class="button primary" data-action="create-ledger" ${issue ? "disabled" : ""}>${icon("plus")} 新規台帳を作成</button>
        <button type="button" class="button secondary" data-action="open-ledger" ${issue ? "disabled" : ""}>${icon("folder")} 既存の台帳を開く</button>
        ${recovery && c?.kind === "journal" ? `<button type="button" class="button ghost" data-action="recover-transaction">更新前の状態に復旧</button>` : ""}
      </div>
      <div class="connect-foot">${icon("shield")} データは選択したフォルダ内に保存されます</div>
    </section></div>
    ${recovery ? `<section class="panel recovery-backups"><div class="panel-header"><h2>バックアップから復元</h2></div>
      <div id="backup-list" class="panel-body"><span class="muted">確認中…</span></div></section>` : ""}`;
  }
  const backupLabels = {
    daily: "日次", manual: "手動", "before-delete": "削除前", "before-restore": "復元前",
    transaction: "更新前", recovery: "復旧時の保全"
  };
  function settingsPage() {
    if (!state.store) return `${heading("SETTINGS", "設定・バックアップ", "保存先とバックアップを管理します。")}
      <section class="panel"><div class="panel-body"><p>データフォルダを開くとバックアップを管理できます。</p>
        <button type="button" class="button primary" data-action="show-connect">${icon("folder")} 台帳を作成・開く</button>
      </div></section>`;
    return `${heading("SETTINGS", "設定・バックアップ", "保存先とバックアップを管理します。")}
      <div class="settings-stack">
      <section class="panel"><div class="panel-header"><h2>データフォルダ</h2></div><div class="panel-body">
        <p><strong>${esc(state.store.dir.name)}</strong></p>
        <div class="button-row"><button type="button" class="button secondary" data-action="show-connect">${icon("folder")} 台帳を作成・開く</button>
          <button type="button" class="button ghost" data-action="reload-folder">JSON を読み直す</button>
          ${!state.data ? `<button type="button" class="button ghost" data-action="show-connect">復旧画面へ</button>` : ""}</div>
      </div></section>
      <section class="panel"><div class="panel-header"><div><h2>バックアップ</h2>
        <p class="small-text">更新前の日次バックアップと、削除・復元前のバックアップを保存します。</p></div>
        <button type="button" class="button primary" data-action="manual-backup" ${state.data ? "" : "disabled"}>${icon("save")} 今すぐバックアップ</button></div>
        <div id="backup-list" class="panel-body"><span class="muted">確認中…</span></div></section>
      <section class="panel"><div class="panel-header"><h2>別の PC への移行</h2></div><div class="panel-body">
        <p>アプリを閉じてから、データフォルダ全体を USB メモリなどにコピーしてください。移行先で同じ Web アプリを開き、コピーしたフォルダを選択します。</p>
      </div></section></div>`;
  }
  async function loadBackups() {
    const el = $("backup-list"), store = state.store;
    if (!el || !store) return;
    try {
      const list = await store.listBackups();
      if (!el.isConnected || store !== state.store) return;
      if (!list.items.length) el.innerHTML = `<p class="muted">利用できるバックアップはありません。</p>`;
      else el.innerHTML = `<div class="table-wrap"><table><thead><tr><th>作成日時</th><th>種類</th><th>状態</th><th>操作</th></tr></thead><tbody>
        ${list.items.map(b => `<tr><td class="nowrap">${M.formatDate(b.createdAt)}</td>
          <td>${esc(backupLabels[b.kind] || b.kind)}</td><td>${b.restorable ? "復元可能" : "保全用"}</td>
          <td>${b.restorable ? `<button type="button" class="button small secondary" data-action="restore-backup" data-id="${esc(b.name)}">復元</button>` : "—"}</td>
        </tr>`).join("")}</tbody></table></div>`;
      if (list.invalid) el.innerHTML += `<div class="notice">未完了または検証できないバックアップが ${list.invalid} 件あります。復元候補には表示していません。</div>`;
    } catch (e) {
      if (el.isConnected) el.innerHTML = `<div class="notice error">${esc(S.readable(e))}</div>`;
    }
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
    if ($("backup-list")) void loadBackups();
  }
  async function applyInspection(store, result) {
    state.store = store; state.connection = result;
    state.connectNotice = "";
    state.data = result.kind === "ready" ? result.data : null;
    state.savedAt = null;
    if (state.data) {
      try { state.savedAt = await store.lastModified(); } catch (_) { /* metadata unavailable */ }
    }
    state.view = state.data ? "dashboard" : "connect";
    state.failed = false; state.failedForm = null;
    state.customerId = ""; state.visitId = "";
    clearForms(); root.RPSearch.closeGlobal(true); renderCurrent();
  }
  async function chooseFolder(intent) {
    if (state.busy || state.picking || !supported()) return;
    // Preserve the click's user activation when there is no unsaved input.
    if (dirty() && !await mayDiscard()) return;
    state.picking = true;
    let processing = false;
    try {
      const dir = await root.showDirectoryPicker({ mode: "readwrite" });
      processing = true;
      busy(true);
      const store = new S.LedgerStore(dir);
      let result = await store.inspect();
      if (intent === "create") {
        if (result.kind !== "new") {
          state.connectNotice = result.kind === "ready"
            ? "このフォルダには既存の台帳があります。新規作成は行いません。"
            : result.message || "このフォルダには台帳があります。新規作成は行いません。";
          renderCurrent();
          return;
        }
        if (!await confirm("新規台帳を作成しますか",
          "「" + dir.name + "」に customers.json と visits.json を作成します。", "作成する")) return;
        try {
          await store.initialize();
          result = await store.inspect();
          if (result.kind !== "ready") throw new Error("作成後の台帳を確認できませんでした。");
        } catch (e) {
          try { await applyInspection(store, await store.inspect()); } catch (_) { /* retain current state */ }
          state.connectNotice = "新規作成を完了できませんでした。 " + S.readable(e);
          renderCurrent();
          return;
        }
      }
      await applyInspection(store, result);
      if (result.kind === "ready") toast(intent === "create" ? "新規台帳を作成しました。" : "データフォルダを開きました。");
    } catch (e) {
      state.connectNotice = e.name === "AbortError" ? "フォルダの選択をキャンセルしました。"
        : "フォルダを開けませんでした。 " + S.readable(e);
      if (state.view === "connect") renderCurrent();
    } finally {
      state.picking = false;
      if (processing) busy(false);
    }
  }
  async function reloadFolder() {
    if (!state.store || !await mayDiscard()) return;
    busy(true);
    try { await applyInspection(state.store, await state.store.inspect()); toast("フォルダを読み直しました。"); }
    catch (e) { toast("読み直せませんでした。 " + S.readable(e), true); }
    finally { busy(false); }
  }
  async function manualBackup() {
    if (!state.store || !state.data) return;
    busy(true);
    try {
      await state.store.manualBackup();
      state.failed = false; state.failedForm = null;
      toast("バックアップを作成しました。");
    } catch (e) { state.failed = true; toast("バックアップに失敗しました。 " + S.readable(e), true); }
    finally { busy(false); void loadBackups(); }
  }
  async function restoreBackup(name) {
    if (!state.store) return;
    if (!await confirm("バックアップを復元しますか", "現在の JSON と復旧情報をバックアップしてから、選択した顧客・来店データに置き換えます。", "復元する", true)) return;
    busy(true);
    try { await applyInspection(state.store, await state.store.restoreBackup(name)); toast("バックアップを復元しました。"); }
    catch (e) { state.failed = true; toast("復元できませんでした。 " + S.readable(e), true); }
    finally { busy(false); }
  }
  async function recoverTransaction() {
    if (!state.store) return;
    if (!await confirm("更新前の状態に復旧しますか", "現在のファイルを保全してから、未完了の更新前のバックアップに戻します。外部変更が検出された場合は停止します。", "復旧する", true)) return;
    busy(true);
    try { await applyInspection(state.store, await state.store.recoverTransaction()); toast("更新前の状態に復旧しました。"); }
    catch (e) { state.failed = true; toast("復旧できませんでした。 " + S.readable(e), true); }
    finally { busy(false); }
  }
  const actions = {
    "create-ledger": () => chooseFolder("create"), "open-ledger": () => chooseFolder("open"),
    "reload-folder": () => reloadFolder(),
    "show-connect": () => navigate("connect"),
    "manual-backup": () => manualBackup(),
    "restore-backup": b => restoreBackup(b.dataset.id), "recover-transaction": () => recoverTransaction(),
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
    $("switch-folder").addEventListener("click", () => {
      if (state.view !== "connect") run(() => navigate("connect"));
    });
    $("retry-save").addEventListener("click", () => {
      if (state.failedForm?.isConnected) state.failedForm.requestSubmit();
    });
    $("editor-dialog").addEventListener("cancel", e => { e.preventDefault(); run(() => closeEditor()); });
    window.addEventListener("beforeunload", e => {
      if (dirty() || state.busy) { e.preventDefault(); e.returnValue = ""; }
    });
  }
  root.RPUI = { esc, icon, heading, empty, toast, confirm, openEditor, closeEditor };
  root.RPApp = { state, navigate, renderCurrent, commit, track, untrack, updateDirty, isFormDirty };
  bind();
  renderCurrent();
})(globalThis);
