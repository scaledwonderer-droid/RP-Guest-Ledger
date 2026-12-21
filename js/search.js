/*
RP Guest Ledger
Creator: 鱗の旅人
制作年 2026
Copyright © 2026 鱗の旅人
All rights reserved.
Original repository URL: 未確定
*/
/* Search uses the same normalization as duplicate detection. */
(function (root) {
  "use strict";
  const M = root.RPModel;
  let selected = -1;
  function quickHTML(query, action = "open-customer") {
    const U = root.RPUI;
    const data = root.RPApp.state.data;
    if (!data || !M.normalize(query)) return "";
    const matches = M.search(data.customers.customers, query)
      .sort((a, b) => M.collator.compare(a.characterName, b.characterName));
    if (!matches.length) return `<div class="empty-state">一致するお客さんはいません。</div>`;
    return matches.slice(0, 20).map(c => `
      <button type="button" class="search-result" data-action="${action}" data-id="${U.esc(c.customerId)}">
        <span>${U.esc(c.characterName)}</span><small>${U.esc(c.world)}</small>
      </button>`).join("") + (matches.length > 20 ? `
      <button type="button" class="search-result" data-action="search-all" data-query="${U.esc(query)}">名簿で全 ${matches.length} 件を表示</button>` : "");
  }
  function updateGlobal() {
    const input = document.getElementById("global-query");
    const box = document.getElementById("global-results");
    selected = -1;
    box.innerHTML = quickHTML(input.value);
    box.hidden = !box.innerHTML;
    input.setAttribute("aria-expanded", String(!box.hidden));
  }
  function closeGlobal(clear = false) {
    const input = document.getElementById("global-query");
    const box = document.getElementById("global-results");
    box.hidden = true;
    input.setAttribute("aria-expanded", "false");
    if (clear) { input.value = ""; box.innerHTML = ""; }
    selected = -1;
  }
  function bind() {
    const input = document.getElementById("global-query");
    const box = document.getElementById("global-results");
    input.addEventListener("input", updateGlobal);
    input.addEventListener("focus", updateGlobal);
    input.addEventListener("keydown", e => {
      if (e.key === "Escape") { closeGlobal(); return; }
      const buttons = [...box.querySelectorAll("button")];
      if (box.hidden || !buttons.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        selected = (selected + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
        buttons.forEach((b, i) => b.classList.toggle("selected", i === selected));
        buttons[selected].scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") {
        e.preventDefault();
        buttons[selected < 0 ? 0 : selected].click();
      }
    });
    document.addEventListener("pointerdown", e => {
      if (!e.target.closest("#global-search")) closeGlobal();
    });
    document.addEventListener("focusin", e => {
      if (!e.target.closest("#global-search")) closeGlobal();
    });
    document.addEventListener("input", e => {
      if (e.target.id !== "dashboard-query") return;
      const results = document.getElementById("dashboard-results");
      if (!results) return;
      results.innerHTML = quickHTML(e.target.value);
      results.hidden = !results.innerHTML;
    });
    document.addEventListener("keydown", e => {
      if (e.target.id === "dashboard-query" && e.key === "Enter") {
        e.preventDefault();
        document.querySelector("#dashboard-results button")?.click();
      }
      if (e.target.id === "dashboard-query" && e.key === "Escape") {
        const results = document.getElementById("dashboard-results");
        if (results) results.hidden = true;
      }
    });
  }
  root.RPSearch = { quickHTML, closeGlobal, bind };
})(globalThis);
