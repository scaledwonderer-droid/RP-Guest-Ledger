/*
RP Guest Ledger
Creator: 鱗の旅人
制作年 2026
Copyright © 2026 鱗の旅人
All rights reserved.
Original repository URL: 未確定
*/
/* Customer list, detail and editor. */
(function (root) {
  "use strict";
  const M = root.RPModel;
  const app = () => root.RPApp;
  const ui = () => root.RPUI;
  const icon = name => ui().icon(name);
  const esc = value => ui().esc(value);
  function listPage(initial = "") {
    const worlds = [...new Set(app().state.data.customers.customers.map(c => c.world))]
      .sort(M.collator.compare);
    return `${ui().heading("GUEST DIRECTORY", "お客さん名簿", "お客さんの特徴と来店状況を確認できます。",
      `<button class="button primary" type="button" data-action="new-customer">${icon("plus")} 新規顧客</button>`)}
      <section class="panel">
        <div class="filter-bar">
          <div class="field"><label for="customer-query">キャラクター名</label><input id="customer-query" type="search" value="${esc(initial)}" placeholder="名前を入力" autocomplete="off"></div>
          <div class="field"><label for="customer-world">所属ワールド</label><select id="customer-world"><option value="">すべて</option>
            ${worlds.map(w => `<option value="${esc(w)}">${esc(w)}</option>`).join("")}</select></div>
          <div class="field"><label for="customer-match">一致方法</label><select id="customer-match"><option value="partial">部分一致</option><option value="exact">完全一致</option></select></div>
          <div class="field"><label for="customer-sort">並べ替え</label><select id="customer-sort">
            <option value="name">名前順</option><option value="last">最終来店が新しい順</option><option value="count">来店回数が多い順</option>
          </select></div>
        </div>
        <div id="customer-list-results"></div>
      </section>`;
  }
  function listResults() {
    const data = app().state.data;
    const query = document.getElementById("customer-query")?.value || "";
    const world = document.getElementById("customer-world")?.value || "";
    const exact = document.getElementById("customer-match")?.value === "exact";
    const sort = document.getElementById("customer-sort")?.value || "name";
    const index = M.statsIndex(data.visits.visits);
    const rows = M.search(data.customers.customers, query, world, exact).map(c => ({
      c, s: index.get(c.customerId) || { count: 0, last: null }
    }));
    rows.sort((a, b) => {
      if (sort === "last") {
        if (!!a.s.last !== !!b.s.last) return a.s.last ? -1 : 1;
        const delta = a.s.last ? Date.parse(b.s.last.visitedAt) - Date.parse(a.s.last.visitedAt) : 0;
        if (delta !== 0) return delta;
      }
      if (sort === "count" && a.s.count !== b.s.count) return b.s.count - a.s.count;
      return M.collator.compare(a.c.characterName, b.c.characterName) || M.collator.compare(a.c.world, b.c.world);
    });
    if (!rows.length) return ui().empty(query || world ? "条件に一致するお客さんはいません。" : "まだお客さんが登録されていません。");
    return `<div class="table-wrap"><table><thead><tr><th>キャラクター名</th><th>ワールド</th><th>特徴メモ</th><th>来店回数</th><th>最終来店</th><th>操作</th></tr></thead>
      <tbody>${rows.map(({c, s}) => `<tr>
        <td><button type="button" class="table-link" data-action="open-customer" data-id="${esc(c.customerId)}">${esc(c.characterName)}</button></td>
        <td class="nowrap">${esc(c.world)}</td><td class="cell-preview" title="${esc(c.memo)}">${esc(c.memo.replace(/\s+/g, " ") || "—")}</td>
        <td>${s.count} 回</td><td class="nowrap">${M.formatDate(s.last?.visitedAt)}</td>
        <td><div class="row-actions">
          <button class="button small ghost" type="button" data-action="edit-customer" data-id="${esc(c.customerId)}">編集</button>
          <button class="button small danger" type="button" data-action="delete-customer" data-id="${esc(c.customerId)}">削除</button>
        </div></td></tr>`).join("")}</tbody></table></div>
      <div class="panel-body small-text">${rows.length} 件</div>`;
  }
  function updateList() {
    const el = document.getElementById("customer-list-results");
    if (el && app().state.data) el.innerHTML = listResults();
  }
  function detailPage(id) {
    const data = app().state.data;
    const c = data.customers.customers.find(row => row.customerId === id);
    if (!c) return `<div class="notice error">顧客が見つかりません。</div>`;
    const s = M.stats(data.visits.visits, id);
    return `${ui().heading("GUEST PROFILE", c.characterName, `所属ワールド　${c.world}`, `
      <div class="button-row">
        <button type="button" class="button ghost" data-action="go-customers">名簿へ</button>
        <button type="button" class="button secondary" data-action="edit-customer" data-id="${esc(id)}">${icon("pen")} 編集</button>
        <button type="button" class="button primary" data-action="new-visit" data-id="${esc(id)}">${icon("plus")} 来店記録を追加</button>
      </div>`)}
      <div class="detail-grid">
        <section class="panel"><div class="panel-header"><h2>特徴メモ</h2></div>
          <div class="panel-body"><div class="text-block">${esc(c.memo || "記録はありません。")}</div></div></section>
        <section class="panel"><div class="panel-header"><h2>来店情報</h2></div><div class="panel-body">
          <dl class="detail-list"><dt>総来店回数</dt><dd>${s.count} 回</dd>
          <dt>初回来店</dt><dd>${M.formatDate(s.first?.visitedAt)}</dd>
          <dt>最終来店</dt><dd>${M.formatDate(s.last?.visitedAt)}</dd>
          <dt>経過日数</dt><dd>${M.elapsedLabel(s.last?.visitedAt)}</dd></dl>
        </div></section>
      </div>
      <section class="panel"><div class="panel-header"><h2>前回の会話内容</h2>
        <span class="small-text">${M.formatDate(s.last?.visitedAt)}</span></div>
        <div class="panel-body"><div class="text-block">${esc(s.last?.conversation || "会話内容の記録はありません。")}</div></div></section>
      <section class="panel"><div class="panel-header"><h2>全来店履歴</h2><span class="small-text">${s.count} 件</span></div>
        ${root.RPVisits.historyHTML(s.history)}</section>`;
  }
  function openEditor(id = "", selectForVisit = false) {
    const data = app().state.data;
    if (!data) return;
    const c = id ? data.customers.customers.find(row => row.customerId === id) : null;
    if (id && !c) { ui().toast("顧客が見つかりません。", true); return; }
    app().state.editorContext = { selectForVisit };
    ui().openEditor(`<div class="dialog-body">
      <div class="dialog-header"><h2 id="editor-title">${c ? "顧客情報を編集" : "新規顧客登録"}</h2>
        <button type="button" class="icon-button" data-action="close-editor" aria-label="閉じる">${icon("close")}</button></div>
      <form data-form="customer" data-id="${esc(id)}">
        <div class="field"><label for="edit-name">キャラクター名<span class="required">必須</span></label>
          <input id="edit-name" name="characterName" required autocomplete="off" value="${esc(c?.characterName || "")}"></div>
        <div class="field"><label for="edit-world">所属ワールド<span class="required">必須</span></label>
          <input id="edit-world" name="world" required autocomplete="off" value="${esc(c?.world || "")}"></div>
        <p id="duplicate-warning" class="field-error" role="alert"></p>
        <div class="field"><label for="edit-memo">特徴メモ</label>
          <textarea id="edit-memo" name="memo" rows="6" placeholder="外見、服装、趣味、好みなど">${esc(c?.memo || "")}</textarea></div>
        <p class="field-error form-save-error" role="alert"></p>
        <div class="dialog-actions"><button type="button" class="button secondary" data-action="close-editor">キャンセル</button>
          <button type="submit" class="button primary">${icon("save")} 台帳に反映</button></div>
      </form></div>`);
    document.getElementById("edit-name")?.focus();
  }
  function duplicateWarning(form) {
    const name = form.elements.characterName.value.trim();
    const world = form.elements.world.value.trim();
    const dup = !!(name && world && M.duplicate(app().state.data.customers.customers, name, world, form.dataset.id));
    const warning = form.querySelector("#duplicate-warning");
    if (warning) warning.textContent = dup ? "同じ名前・ワールドの顧客が登録されています。" : "";
    return dup;
  }
  async function submit(form) {
    const name = form.elements.characterName.value.trim();
    const world = form.elements.world.value.trim();
    if (!name || !world || duplicateWarning(form)) {
      ui().toast("名前とワールドを確認してください。", true); return;
    }
    const next = M.copy(app().state.data), id = form.dataset.id;
    const timestamp = M.now();
    let savedId = id;
    if (id) {
      const row = next.customers.customers.find(c => c.customerId === id);
      if (!row) { ui().toast("顧客が見つかりません。", true); return; }
      Object.assign(row, { characterName: name, world, memo: form.elements.memo.value, updatedAt: timestamp });
    } else {
      savedId = M.id(next.customers.customers.map(c => c.customerId));
      next.customers.customers.push({ customerId: savedId, characterName: name, world,
        memo: form.elements.memo.value, createdAt: timestamp, updatedAt: timestamp });
    }
    const selectForVisit = app().state.editorContext?.selectForVisit;
    if (!await app().commit(next, { form })) return;
    await ui().closeEditor(true);
    if (selectForVisit && document.getElementById("visit-form")) {
      root.RPVisits.selectCustomer(savedId);
    } else {
      app().renderCurrent();
    }
    ui().toast("顧客情報を台帳に反映しました。JSON の書き出しを忘れずに。");
  }
  async function remove(id) {
    const data = app().state.data, c = data.customers.customers.find(row => row.customerId === id);
    if (!c) return;
    const count = M.stats(data.visits.visits, id).count;
    const ok = await ui().confirm("顧客を削除しますか",
      `${c.characterName}（${c.world}）を削除します。関連する来店履歴 ${count} 件も削除されます。削除前の状態を台帳のバックアップに記録します。JSON の書き出しが必要です。`, "削除する", true);
    if (!ok) return;
    const next = M.copy(data);
    next.customers.customers = next.customers.customers.filter(row => row.customerId !== id);
    next.visits.visits = next.visits.visits.filter(row => row.customerId !== id);
    if (!await app().commit(next, { reason: "before-delete" })) return;
    if (app().state.view === "detail") await app().navigate("customers");
    else app().renderCurrent();
    ui().toast("顧客情報を台帳から削除しました。JSON の書き出しを忘れずに。");
  }
  function bind() {
    document.addEventListener("input", e => {
      if (e.target.id === "customer-query") updateList();
      if (e.target.closest('form[data-form="customer"]') && ["edit-name", "edit-world"].includes(e.target.id)) {
        duplicateWarning(e.target.closest("form"));
      }
    });
    document.addEventListener("change", e => {
      if (["customer-world", "customer-match", "customer-sort"].includes(e.target.id)) updateList();
    });
  }
  root.RPCustomers = { listPage, updateList, detailPage, openEditor, submit, remove, bind };
})(globalThis);
