/*
RP Guest Ledger
Creator: 鱗の旅人
制作年 2026
Copyright © 2026 鱗の旅人
All rights reserved.
Original repository URL: 未確定
*/
/* User-selected JSON files and user-initiated downloads. Data remains in memory. */
(function (root) {
  "use strict";
  const M = root.RPModel;
  function ledger(pair) {
    M.validate(pair);
    return { schemaVersion: M.VERSION, customers: pair.customers.customers, visits: pair.visits.visits };
  }
  function envelope(pair, backups) {
    return { ...ledger(pair), backups: backups ? backups.exportItems() : [] };
  }
  function serialize(pair, backups) {
    return JSON.stringify(envelope(pair, backups), null, 2) + "\n";
  }
  function fingerprint(pair, backups) {
    return JSON.stringify(envelope(pair, backups));
  }
  function fromLedger(value) {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
      value.schemaVersion !== M.VERSION || !Array.isArray(value.customers) || !Array.isArray(value.visits)) {
      throw new Error("台帳 JSON の形式または schemaVersion が対応していません。");
    }
    return M.validate({
      customers: { schemaVersion: value.schemaVersion, customers: value.customers },
      visits: { schemaVersion: value.schemaVersion, visits: value.visits }
    });
  }
  async function readJSON(file) {
    let text;
    try {
      const bytes = await file.arrayBuffer();
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
    } catch (_) {
      throw new Error("「" + file.name + "」を UTF-8 として読み込めませんでした。");
    }
    try { return JSON.parse(text); }
    catch (_) { throw new Error("「" + file.name + "」の JSON が破損しています。"); }
  }
  async function readFiles(files, ledgerOnly = false) {
    const selected = Array.from(files || []);
    if (selected.length !== 1 && (ledgerOnly || selected.length !== 2)) {
      throw new Error(ledgerOnly ? "台帳 JSON を 1 ファイル選択してください。" :
        "ledger.json を 1 ファイル、または旧版の customers.json と visits.json を同時に選択してください。");
    }
    const values = await Promise.all(selected.map(readJSON));
    if (values.length === 1) {
      if (values[0] && Array.isArray(values[0].customers) && Array.isArray(values[0].visits)) {
        const data = fromLedger(values[0]);
        const stored = Object.prototype.hasOwnProperty.call(values[0], "backups") ? values[0].backups : [];
        return { data, backups: new Backups(stored), legacy: false, name: selected[0].name };
      }
      throw new Error(ledgerOnly ? "単一の台帳 JSON を選択してください。" :
        "単一の台帳ではありません。旧版の場合は顧客と来店の 2 ファイルを同時に選択してください。");
    }
    let customers = null, visits = null;
    for (const value of values) {
      if (!value || typeof value !== "object" || value.schemaVersion !== M.VERSION) {
        throw new Error("旧版 JSON の schemaVersion または形式が対応していません。");
      }
      const hasCustomers = Array.isArray(value.customers), hasVisits = Array.isArray(value.visits);
      if (hasCustomers === hasVisits) throw new Error("旧版の顧客・来店ファイルを 1 つずつ選択してください。");
      if (hasCustomers) {
        if (customers) throw new Error("顧客ファイルが重複しています。");
        customers = value;
      } else {
        if (visits) throw new Error("来店ファイルが重複しています。");
        visits = value;
      }
    }
    if (!customers || !visits) throw new Error("旧版の顧客・来店ファイルが両方必要です。");
    return { data: M.validate({ customers, visits }), backups: new Backups(),
      legacy: true, name: selected.map(f => f.name).join(" / ") };
  }
  function download(pair, filename, backups = null) {
    const blob = new Blob([serialize(pair, backups)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.hidden = true;
    document.body.appendChild(a);
    try { a.click(); }
    finally {
      a.remove();
      // Keep the URL alive while the browser handles the download request.
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  }
  class Backups {
    constructor(stored = []) {
      if (!Array.isArray(stored)) throw new Error("バックアップの形式が不正です。");
      const ids = new Set();
      const kinds = new Set(["daily", "manual", "before-delete", "before-restore"]);
      this.items = stored.map(item => {
        if (!item || typeof item.id !== "string" || !item.id.trim() || ids.has(item.id) ||
          !M.isIso(item.createdAt) || !kinds.has(item.kind)) {
          throw new Error("バックアップの管理情報が不正です。");
        }
        ids.add(item.id);
        return { id: item.id, createdAt: item.createdAt, kind: item.kind, data: fromLedger(item.data) };
      });
      const daily = this.items.find(item => item.kind === "daily");
      this.lastDay = daily ? M.jstDay(daily.createdAt) : "";
    }
    exportItems() {
      // Snapshot payloads contain customer and visit records only, without nested backups.
      return this.items.map(item => ({
        id: item.id, createdAt: item.createdAt, kind: item.kind, data: ledger(item.data)
      }));
    }
    merge(other) {
      const combined = this.exportItems();
      const byId = new Map(combined.map(item => [item.id, item]));
      for (const item of other.exportItems()) {
        const existing = byId.get(item.id);
        if (existing) {
          if (JSON.stringify(existing) !== JSON.stringify(item)) {
            throw new Error("同じ ID のバックアップの内容が異なるため復元を停止しました。");
          }
        } else {
          combined.push(item);
          byId.set(item.id, item);
        }
      }
      combined.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      return new Backups(combined);
    }
    capture(pair, kind) {
      M.validate(pair);
      const item = { id: M.id(this.items.map(b => b.id)), createdAt: M.now(), kind, data: M.copy(pair) };
      this.items.unshift(item);
      return item;
    }
    beforeChange(pair, reason) {
      const day = M.jstDay();
      if (this.lastDay !== day) {
        this.capture(pair, "daily");
        this.lastDay = day;
      }
      if (reason === "before-delete" || reason === "before-restore") this.capture(pair, reason);
    }
    list() { return this.items.map(({ id, createdAt, kind }) => ({ id, createdAt, kind })); }
    get(id) {
      const item = this.items.find(b => b.id === id);
      if (!item) throw new Error("バックアップが見つかりません。");
      return M.copy(item.data);
    }
  }
  function readable(error) {
    return error && typeof error.message === "string" ? error.message : "操作に失敗しました。";
  }
  function backupFilename() {
    return "ledger-backup-" + M.jstInput().replace(/[-:T]/g, "") + ".json";
  }
  root.RPStorage = { ledger, serialize, fingerprint, readFiles, download, Backups, backupFilename, readable };
})(globalThis);
