/*
RP Guest Ledger
Creator: 鱗の旅人
制作年 2026
Copyright © 2026 鱗の旅人
All rights reserved.
Original repository URL: 未確定
*/
/* Data validation, dates and derived values. No persistence. */
(function (root) {
  "use strict";
  const VERSION = 1;
  const JST_OFFSET = 9 * 60 * 60 * 1000;
  const collator = new Intl.Collator("ja", { numeric: true, sensitivity: "base" });
  const dateFormat = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });

  function normalize(value) {
    return String(value ?? "").trim().normalize("NFC").toLocaleLowerCase("en-US");
  }
  let fallbackSequence = 0;
  function id(existing = []) {
    const used = new Set(existing);
    for (let attempt = 0; ; attempt++) {
      let value = "";
      if (attempt < 4) {
        try {
          if (typeof globalThis.crypto?.randomUUID === "function") {
            value = globalThis.crypto.randomUUID();
          } else if (typeof globalThis.crypto?.getRandomValues === "function") {
            const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
            bytes[6] = (bytes[6] & 15) | 64;
            bytes[8] = (bytes[8] & 63) | 128;
            const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
            value = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
          }
        } catch (_) { /* identifiers can also be generated without Web Crypto */ }
      }
      if (!value) value = "local-" + Date.now().toString(36) + "-" + (++fallbackSequence).toString(36) + "-" + Math.random().toString(36).slice(2);
      if (!used.has(value)) return value;
    }
  }
  function now() {
    return new Date().toISOString();
  }
  function jstInput(value = now()) {
    return new Date(new Date(value).getTime() + JST_OFFSET).toISOString().slice(0, 16);
  }
  function fromJstInput(value) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error("来店日時を正しく入力してください。");
    const ms = Date.parse(value + ":00+09:00");
    if (!Number.isFinite(ms) || jstInput(ms) !== value) throw new Error("来店日時を正しく入力してください。");
    return new Date(ms).toISOString();
  }
  function formatDate(value) {
    return value ? dateFormat.format(new Date(value)) : "—";
  }
  function jstDay(value = now()) {
    return jstInput(value).slice(0, 10);
  }
  function jstMonth(value = now()) {
    return jstInput(value).slice(0, 7);
  }
  function daysSince(value, reference = now()) {
    if (!value) return null;
    return Math.round((Date.parse(jstDay(reference) + "T00:00:00Z") -
      Date.parse(jstDay(value) + "T00:00:00Z")) / 86400000);
  }
  function elapsedLabel(value, reference = now()) {
    const days = daysSince(value, reference);
    return days === null ? "—" : days < 0 ? "未来の記録" : days === 0 ? "本日" : `${days}日`;
  }
  function isIso(value) {
    if (typeof value !== "string") return false;
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
    if (!m || !Number.isFinite(Date.parse(value))) return false;
    const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return year >= 100 && month >= 1 && month <= 12 && day >= 1 &&
      date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day && hour < 24 && minute < 60 && second < 60;
  }
  function empty() {
    return { customers: { schemaVersion: VERSION, customers: [] }, visits: { schemaVersion: VERSION, visits: [] } };
  }
  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }
  function validate(pair) {
    assert(pair && typeof pair === "object", "台帳の形式が正しくありません。");
    const c = pair.customers, v = pair.visits;
    assert(c && v && c.schemaVersion === VERSION && v.schemaVersion === VERSION,
      "対応していない schemaVersion、または不正なファイル形式です。");
    assert(Array.isArray(c.customers) && Array.isArray(v.visits), "顧客または来店の配列がありません。");
    const customerIds = new Set(), identities = new Set(), visitIds = new Set();
    for (const row of c.customers) {
      assert(row && typeof row.customerId === "string" && row.customerId.trim() &&
        typeof row.characterName === "string" && row.characterName.trim() &&
        typeof row.world === "string" && row.world.trim() && typeof row.memo === "string" &&
        isIso(row.createdAt) && isIso(row.updatedAt), "顧客データに不正な項目があります。");
      assert(!customerIds.has(row.customerId), "顧客 ID が重複しています。");
      const identity = JSON.stringify([normalize(row.characterName), normalize(row.world)]);
      assert(!identities.has(identity), "同名・同ワールドの顧客が重複しています。");
      customerIds.add(row.customerId);
      identities.add(identity);
    }
    for (const row of v.visits) {
      assert(row && typeof row.visitId === "string" && row.visitId.trim() &&
        typeof row.customerId === "string" && customerIds.has(row.customerId) &&
        isIso(row.visitedAt) && typeof row.conversation === "string" &&
        isIso(row.createdAt) && isIso(row.updatedAt), "来店データに不正な項目、または参照先のない顧客があります。");
      assert(!visitIds.has(row.visitId), "来店 ID が重複しています。");
      visitIds.add(row.visitId);
    }
    return pair;
  }
  function duplicate(customers, name, world, exceptId = "") {
    return customers.some(c => c.customerId !== exceptId &&
      normalize(c.characterName) === normalize(name) && normalize(c.world) === normalize(world));
  }
  function newest(visits) {
    return [...visits].sort((a, b) => Date.parse(b.visitedAt) - Date.parse(a.visitedAt) ||
      Date.parse(b.createdAt) - Date.parse(a.createdAt) || collator.compare(a.visitId, b.visitId));
  }
  function stats(visits, customerId, excludeVisitId = "") {
    const history = newest(visits.filter(v => v.customerId === customerId && v.visitId !== excludeVisitId));
    return { count: history.length, first: history.at(-1) || null, last: history[0] || null, history };
  }
  function statsIndex(visits) {
    const index = new Map();
    for (const visit of newest(visits)) {
      let entry = index.get(visit.customerId);
      if (!entry) {
        entry = { count: 0, first: null, last: visit };
        index.set(visit.customerId, entry);
      }
      entry.count++;
      entry.first = visit;
    }
    return index;
  }
  function search(customers, query = "", world = "", exact = false) {
    const q = normalize(query), w = normalize(world);
    return customers.filter(c => (!w || normalize(c.world) === w) &&
      (!q || (exact ? normalize(c.characterName) === q : normalize(c.characterName).includes(q))));
  }
  function copy(value) {
    return JSON.parse(JSON.stringify(value));
  }
  root.RPModel = { VERSION, collator, normalize, id, now, jstInput, fromJstInput, formatDate,
    jstDay, jstMonth, daysSince, elapsedLabel, isIso, empty, validate, duplicate, newest, stats, statsIndex, search, copy };
})(globalThis);
