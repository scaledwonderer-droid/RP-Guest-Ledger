/*
RP Guest Ledger
Creator: 鱗の旅人
制作年 2026
Copyright © 2026 鱗の旅人
All rights reserved.
Original repository URL: 未確定
*/
/* Visit entry, visit history and recent visits. */
(function (root) {
  "use strict";
  const M = root.RPModel;
  const app = () => root.RPApp;
  const ui = () => root.RPUI;
  const esc = value => ui().esc(value);
  const icon = name => ui().icon(name);
  function formPage(visitId = "", customerId = "") {
    const data = app().state.data;
    const visit = visitId ? data.visits.visits.find(v => v.visitId === visitId) : null;
    if (visitId && !visit) return `<div class="notice error">来店記録が見つかりません。</div>`;
    const chosen = visit?.customerId || customerId;
    return `${ui().heading("VISIT RECORD", visit ? "来店記録を編集" : "来店記録を追加",
      "お客さんを選び、来店日時と会話内容を記録します。",
      `<button class="button ghost" type="button" data-action="go-recent">最近の来店へ</button>`)}
      <form id="visit-form" data-form="visit" data-id="${esc(visitId)}">
        <div class="form-layout">
          <section class="panel"><div class="panel-header"><h2>記録内容</h2></div><div class="panel-body">
            <div class="field"><label for="visited-at">来店日時<span class="required">日本時間・必須</span></label>
              <input id="visited-at" name="visitedAt" type="datetime-local" required value="${M.jstInput(visit?.visitedAt || M.now())}"></div>
            <div class="field"><span class="field-label">対象のお客さん<span class="required">必須</span></span>
              <input type="hidden" name="customerId" value="${esc(chosen || "")}">
              <div id="visit-selected"></div>
              <label for="visit-customer-query">名簿を検索</label>
              <input id="visit-customer-query" type="search" placeholder="キャラクター名を入力" autocomplete="off">
              <div id="visit-picker" class="customer-picker"></div>
              <div class="button-row"><button type="button" class="button small secondary" data-action="new-customer-for-visit">${icon("plus")} 新規顧客を登録</button></div>
            </div>
            <div class="field"><label for="conversation">会話内容・来店時の出来事</label>
              <textarea id="conversation" name="conversation" rows="9" placeholder="話した内容や次回覚えておきたいことを入力">${esc(visit?.conversation || "")}</textarea></div>
            <p class="field-error form-save-error" role="alert"></p>
            <div class="button-row"><button type="submit" class="button primary">${icon("save")} 台帳に反映</button>
              <button type="button" class="button secondary" data-action="go-recent">キャンセル</button></div>
          </div></section>
          <section class="panel"><div class="panel-header"><h2>お客さんの情報</h2></div>
            <div id="visit-preview" class="panel-body"></div></section>
        </div>
      </form>`;
  }
  function renderPicker() {
    const form = document.getElementById("visit-form");
    if (!form) return;
    const data = app().state.data, id = form.elements.customerId.value;
    const chosen = data.customers.customers.find(c => c.customerId === id);
    const query = document.getElementById("visit-customer-query").value;
    const selected = document.getElementById("visit-selected");
    selected.innerHTML = chosen ? `<div class="selected-customer">
      <span>${esc(chosen.characterName)} <span class="small-text">/ ${esc(chosen.world)}</span></span>
      <button type="button" class="text-button" data-action="clear-visit-customer">解除</button></div>` : "";
    const picker = document.getElementById("visit-picker");
    const matches = M.search(data.customers.customers, query).sort((a, b) => M.collator.compare(a.characterName, b.characterName));
    picker.hidden = !!chosen && !M.normalize(query);
    if (!matches.length) picker.innerHTML = `<div class="small-text panel-body">一致するお客さんはいません。</div>`;
    else picker.innerHTML = matches.slice(0, 30).map(c => `
      <button type="button" class="picker-item ${c.customerId === id ? "chosen" : ""}" data-action="select-visit-customer" data-id="${esc(c.customerId)}">
        <span>${esc(c.characterName)}</span><small>${esc(c.world)}</small>
      </button>`).join("") + (matches.length > 30 ? `<div class="small-text panel-body">検索で絞り込んでください。</div>` : "");
    renderPreview();
  }
  function renderPreview() {
    const form = document.getElementById("visit-form");
    const el = document.getElementById("visit-preview");
    if (!form || !el) return;
    const data = app().state.data;
    const c = data.customers.customers.find(row => row.customerId === form.elements.customerId.value);
    if (!c) { el.innerHTML = `<p class="muted">お客さんを選択すると、特徴と過去の会話を表示します。</p>`; return; }
    const s = M.stats(data.visits.visits, c.customerId, form.dataset.id);
    let at = Date.now();
    try { at = Date.parse(M.fromJstInput(form.elements.visitedAt.value)); } catch (_) { /* input may be incomplete */ }
    const previous = s.history.find(v => Date.parse(v.visitedAt) <= at);
    el.innerHTML = `<h3>${esc(c.characterName)}</h3><p class="small-text">${esc(c.world)} · 来店記録 ${s.count} 回</p>
      <p class="section-title">特徴メモ</p><div class="text-block">${esc(c.memo || "記録はありません。")}</div>
      <p class="section-title section-gap">前回来店　${M.formatDate(previous?.visitedAt)}</p>
      <div class="text-block">${esc(previous?.conversation || "会話内容の記録はありません。")}</div>`;
  }
  function selectCustomer(id) {
    const form = document.getElementById("visit-form");
    if (!form) return;
    form.elements.customerId.value = id;
    document.getElementById("visit-customer-query").value = "";
    renderPicker();
    app().updateDirty(form);
  }
  async function submit(form) {
    const data = app().state.data;
    const customerId = form.elements.customerId.value;
    if (!data.customers.customers.some(c => c.customerId === customerId)) {
      ui().toast("対象のお客さんを選択してください。", true);
      document.getElementById("visit-customer-query")?.focus();
      return;
    }
    let visitedAt;
    try { visitedAt = M.fromJstInput(form.elements.visitedAt.value); }
    catch (e) { ui().toast(e.message, true); return; }
    const next = M.copy(data), id = form.dataset.id, timestamp = M.now();
    if (id) {
      const row = next.visits.visits.find(v => v.visitId === id);
      if (!row) { ui().toast("来店記録が見つかりません。", true); return; }
      if (M.jstInput(row.visitedAt) === form.elements.visitedAt.value) visitedAt = row.visitedAt;
      Object.assign(row, { customerId, visitedAt, conversation: form.elements.conversation.value, updatedAt: timestamp });
    } else {
      next.visits.visits.push({ visitId: M.id(next.visits.visits.map(v => v.visitId)), customerId, visitedAt,
        conversation: form.elements.conversation.value, createdAt: timestamp, updatedAt: timestamp });
    }
    if (!await app().commit(next, { form })) return;
    app().untrack(form);
    await app().navigate("recent", { skipGuard: true });
    ui().toast("来店記録を台帳に反映しました。JSON の書き出しを忘れずに。");
  }
  function previewText(text) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    const chars = Array.from(clean);
    return chars.length > 75 ? chars.slice(0, 75).join("") + "…" : clean || "会話内容の記録なし";
  }
  function historyHTML(history) {
    if (!history.length) return ui().empty("まだ来店履歴がありません。");
    return `<div class="history-list">${history.map(v => `
      <article class="history-entry"><div class="history-heading"><strong>${M.formatDate(v.visitedAt)}</strong>
        <div class="row-actions">
          <button type="button" class="button small ghost" data-action="edit-visit" data-id="${esc(v.visitId)}">編集</button>
          <button type="button" class="button small danger" data-action="delete-visit" data-id="${esc(v.visitId)}">削除</button>
        </div></div>
        <div class="text-block">${esc(v.conversation || "会話内容の記録なし")}</div>
      </article>`).join("")}</div>`;
  }
  function recentTable(limit = Infinity) {
    const data = app().state.data;
    const visits = M.newest(data.visits.visits).slice(0, limit);
    if (!visits.length) return ui().empty("まだ来店記録がありません。");
    const customers = new Map(data.customers.customers.map(c => [c.customerId, c]));
    return `<div class="table-wrap"><table><thead><tr><th>来店日時</th><th>お客さん</th><th>会話内容</th><th>操作</th></tr></thead><tbody>
      ${visits.map(v => {
        const c = customers.get(v.customerId);
        return `<tr><td class="nowrap">${M.formatDate(v.visitedAt)}</td>
          <td><button type="button" class="table-link" data-action="open-customer" data-id="${esc(v.customerId)}">${esc(c?.characterName || "不明")}</button>
            <div class="small-text">${esc(c?.world || "")}</div></td>
          <td><details><summary>${esc(previewText(v.conversation))}</summary>
            <div class="text-block">${esc(v.conversation || "会話内容の記録なし")}</div></details></td>
          <td><div class="row-actions">
            <button type="button" class="button small ghost" data-action="edit-visit" data-id="${esc(v.visitId)}">編集</button>
            <button type="button" class="button small danger" data-action="delete-visit" data-id="${esc(v.visitId)}">削除</button>
          </div></td></tr>`;
      }).join("")}</tbody></table></div>`;
  }
  function recentPage() {
    return `${ui().heading("RECENT VISITS", "最近の来店", "来店日時が新しい順に表示します。",
      `<button class="button primary" type="button" data-action="new-visit">${icon("plus")} 来店記録を追加</button>`)}
      <section class="panel"><div class="panel-header"><h2>来店一覧</h2>
        <span class="small-text">${app().state.data.visits.visits.length} 件</span></div>${recentTable()}</section>`;
  }
  async function remove(id) {
    const data = app().state.data;
    const v = data.visits.visits.find(row => row.visitId === id);
    if (!v) return;
    const c = data.customers.customers.find(row => row.customerId === v.customerId);
    const ok = await ui().confirm("来店記録を削除しますか",
      `${c?.characterName || ""} の ${M.formatDate(v.visitedAt)} の記録を削除します。削除前の状態を台帳のバックアップに記録します。JSON の書き出しが必要です。`, "削除する", true);
    if (!ok) return;
    const next = M.copy(data);
    next.visits.visits = next.visits.visits.filter(row => row.visitId !== id);
    if (!await app().commit(next, { reason: "before-delete" })) return;
    app().renderCurrent();
    ui().toast("来店記録を台帳から削除しました。JSON の書き出しを忘れずに。");
  }
  function bind() {
    document.addEventListener("input", e => {
      if (e.target.id === "visit-customer-query") renderPicker();
      if (e.target.id === "visited-at") renderPreview();
    });
  }
  root.RPVisits = { formPage, renderPicker, renderPreview, selectCustomer, submit, historyHTML, recentTable, recentPage, remove, bind };
})(globalThis);
