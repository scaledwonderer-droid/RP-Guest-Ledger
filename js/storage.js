/*
RP Guest Ledger
Creator: 鱗の旅人
制作年 2026
Copyright © 2026 鱗の旅人
All rights reserved.
Original repository URL: 未確定
*/
/* Local directory access. Customer data never leaves the selected directory. */
(function (root) {
  "use strict";
  const M = root.RPModel;
  const FILES = ["customers", "visits"];
  const JOURNAL = ".rp-guest-ledger-transaction.json";
  const LOCK = "rp-guest-ledger-v1-write";
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const backupPattern = /^\d{8}T\d{9}Z-[a-f0-9-]{36}$/;

  class LedgerError extends Error {
    constructor(code, message, cause) {
      super(message, cause ? { cause } : undefined);
      this.name = "LedgerError";
      this.code = code;
    }
  }
  function error(code, message, cause) { return new LedgerError(code, message, cause); }
  function encode(value) { return encoder.encode(JSON.stringify(value, null, 2) + "\n"); }
  function parse(bytes) {
    if (bytes === null) throw error("MISSING", "JSON ファイルが見つかりません。");
    try { return JSON.parse(decoder.decode(bytes).replace(/^\uFEFF/, "")); }
    catch (e) { throw error("INVALID", "JSON が破損しているか、UTF-8 形式ではありません。", e); }
  }
  async function hash(bytes) {
    if (bytes === null) return null;
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  }
  function same(a, b) { return FILES.every(k => a[k] === b[k]); }
  function hashShape(value) {
    return value && FILES.every(k => value[k] === null || (typeof value[k] === "string" && /^[a-f0-9]{64}$/.test(value[k])));
  }
  async function optionalFile(dir, name) {
    try {
      const handle = await dir.getFileHandle(name);
      return new Uint8Array(await (await handle.getFile()).arrayBuffer());
    } catch (e) {
      if (e.name === "NotFoundError") return null;
      throw e;
    }
  }
  async function optionalDirectory(dir, name) {
    try { return await dir.getDirectoryHandle(name); }
    catch (e) { if (e.name === "NotFoundError") return null; throw e; }
  }
  async function directoryIsEmpty(dir) {
    for await (const _ of dir.entries()) return false;
    return true;
  }
  async function snapshot(dir) {
    const bytes = {}, hashes = {};
    for (const k of FILES) {
      bytes[k] = await optionalFile(dir, k + ".json");
      hashes[k] = await hash(bytes[k]);
    }
    return { bytes, hashes };
  }
  function decodePair(snap) {
    return M.validate({ customers: parse(snap.bytes.customers), visits: parse(snap.bytes.visits) });
  }
  async function encodedSnapshot(pair) {
    M.validate(pair);
    const bytes = {}, hashes = {};
    for (const k of FILES) { bytes[k] = encode(pair[k]); hashes[k] = await hash(bytes[k]); }
    return { bytes, hashes };
  }
  async function writeExpected(dir, name, bytes, expectedHash, allowCreate = false) {
    const current = await optionalFile(dir, name);
    if (await hash(current) !== expectedHash) throw error("CONFLICT", `${name} が別の場所で変更されています。`);
    if (bytes === null) {
      if (current !== null) await dir.removeEntry(name);
    } else {
      if (current === null && !allowCreate) throw error("MISSING", `${name} が見つかりません。`);
      const handle = await dir.getFileHandle(name, { create: current === null && allowCreate });
      if (current === null && (await handle.getFile()).size !== 0) {
        throw error("CONFLICT", `${name} がすでに存在します。`);
      }
      const stream = await handle.createWritable({ keepExistingData: false, mode: "exclusive" });
      try { await stream.write(bytes); await stream.close(); }
      catch (e) { try { await stream.abort(); } catch (_) { /* already closed */ } throw e; }
    }
    if (await hash(await optionalFile(dir, name)) !== await hash(bytes)) {
      throw error("VERIFY", `${name} の書き込みを確認できませんでした。`);
    }
  }
  async function putNew(dir, name, bytes) {
    await writeExpected(dir, name, bytes, null, true);
  }
  function backupName() {
    const stamp = new Date().toISOString().replace(/[-:.]/g, "");
    return stamp + "-" + crypto.randomUUID();
  }
  function assertBackupName(name) {
    if (typeof name !== "string" || !backupPattern.test(name)) throw error("BACKUP", "バックアップ名が不正です。");
  }
  function readable(e) {
    if (e instanceof LedgerError) return e.message;
    if (e && ["NotAllowedError", "PermissionDeniedError"].includes(e.name)) return "フォルダへのアクセス権限がありません。権限を確認して再接続してください。";
    if (e && e.name === "SecurityError") return "ブラウザがフォルダへのアクセスを拒否しました。HTTPS の公開ページを直接開き、許可設定を確認してください。";
    if (e && e.name === "NotFoundError") return "フォルダまたはファイルが見つかりません。";
    if (e && e.name === "QuotaExceededError") return "空き容量が不足しています。";
    if (e && e.name === "NoModificationAllowedError") return "ファイルが使用中です。ほかの編集画面を閉じてください。";
    return e && e.message ? e.message : "操作に失敗しました。";
  }

  class LedgerStore {
    constructor(dir) {
      this.dir = dir;
      this.baseline = null;
      this.journalHash = null;
      this.active = false;
      this.dailyStamp = "";
      this.blocked = false;
    }
    async locked(work) {
      if (this.active) throw error("BUSY", "別の保存処理を実行中です。");
      if (!navigator.locks) throw error("UNSUPPORTED", "このブラウザでは安全な排他制御を使用できません。");
      this.active = true;
      try {
        return await navigator.locks.request(LOCK, { mode: "exclusive", ifAvailable: true }, async lock => {
          if (!lock) throw error("BUSY", "別タブが保存中です。完了後に再試行してください。");
          return await work();
        });
      } finally { this.active = false; }
    }
    async inspect() {
      const snap = await snapshot(this.dir);
      const journal = await optionalFile(this.dir, JOURNAL);
      this.baseline = snap;
      this.journalHash = await hash(journal);
      this.dailyStamp = "";
      this.blocked = false;
      if (journal !== null) return { kind: "journal", message: "完了していない保存処理があります。復旧内容を確認してください。" };
      if (FILES.every(k => snap.bytes[k] === null)) {
        if (await directoryIsEmpty(this.dir)) return { kind: "new" };
        return { kind: "missing", message: "このフォルダに台帳の JSON がありません。フォルダが空ではないため、新規作成は行いません。" };
      }
      if (FILES.some(k => snap.bytes[k] === null)) {
        const missing = FILES.filter(k => snap.bytes[k] === null).map(k => k + ".json").join("、");
        return { kind: "missing", message: missing + " がありません。既存データを保護するため自動作成は行いません。" };
      }
      try { return { kind: "ready", data: decodePair(snap) }; }
      catch (e) { return { kind: "invalid", message: "台帳の JSON が破損しているか、データ形式が一致しません。 " + readable(e) }; }
    }
    async lastModified() {
      let latest = 0;
      for (const k of FILES) {
        try {
          const handle = await this.dir.getFileHandle(k + ".json");
          latest = Math.max(latest, (await handle.getFile()).lastModified || 0);
        } catch (e) { if (e.name !== "NotFoundError") throw e; }
      }
      return latest ? new Date(latest).toISOString() : null;
    }
    async assertUnchanged(allowJournal = false) {
      if (!this.baseline) throw error("NOT_CONNECTED", "データフォルダを開いてください。");
      const current = await snapshot(this.dir);
      const j = await optionalFile(this.dir, JOURNAL);
      if (!same(current.hashes, this.baseline.hashes) || await hash(j) !== this.journalHash) {
        throw error("CONFLICT", "データが別タブまたは外部で変更されています。入力内容を控えてから、フォルダを開き直してください。");
      }
      if (!allowJournal && j !== null) throw error("RECOVERY", "未完了の保存処理を先に復旧してください。");
      return { snap: current, journal: j };
    }
    async initialize() {
      return await this.locked(async () => {
        const { snap } = await this.assertUnchanged();
        if (FILES.some(k => snap.bytes[k] !== null)) throw error("CONFLICT", "既存の JSON があるため作成できません。");
        if (!await directoryIsEmpty(this.dir)) throw error("NOT_EMPTY", "新規作成には空のフォルダを選択してください。");
        const target = await encodedSnapshot(M.empty());
        try {
          for (const k of FILES) await putNew(this.dir, k + ".json", target.bytes[k]);
        } catch (e) {
          throw error("INIT", "初期作成を完了できませんでした。一部のファイルが残る場合があります。フォルダを確認してください。 " + readable(e), e);
        }
        this.baseline = await snapshot(this.dir);
        if (!same(this.baseline.hashes, target.hashes)) throw error("CONFLICT", "初期作成後にファイルが変更されました。");
        return decodePair(this.baseline);
      });
    }
    async makeBackup(snap, kind, journal = null) {
      const base = await this.dir.getDirectoryHandle("backup", { create: true });
      let name;
      for (let i = 0; i < 5; i++) {
        name = backupName();
        if (!await optionalDirectory(base, name)) break;
        name = null;
      }
      if (!name) throw error("BACKUP", "重複しないバックアップ名を作成できません。");
      const dir = await base.getDirectoryHandle(name, { create: true });
      for (const k of FILES) if (snap.bytes[k] !== null) await putNew(dir, k + ".json", snap.bytes[k]);
      if (journal !== null) await putNew(dir, "transaction.json", journal);
      const manifest = { formatVersion: 1, createdAt: M.now(), kind, hashes: snap.hashes, journalHash: await hash(journal) };
      // The manifest is written last. Incomplete directories are never offered for restoration.
      await putNew(dir, "manifest.json", encode(manifest));
      await this.readBackup(name);
      return name;
    }
    async readBackup(name) {
      assertBackupName(name);
      const base = await optionalDirectory(this.dir, "backup");
      const dir = base && await optionalDirectory(base, name);
      if (!dir) throw error("BACKUP", "バックアップが見つかりません。");
      const manifest = parse(await optionalFile(dir, "manifest.json"));
      if (!manifest || manifest.formatVersion !== 1 || !M.isIso(manifest.createdAt) ||
        typeof manifest.kind !== "string" || !hashShape(manifest.hashes) ||
        !(manifest.journalHash === null || (typeof manifest.journalHash === "string" && /^[a-f0-9]{64}$/.test(manifest.journalHash)))) {
        throw error("BACKUP", "バックアップの管理情報が不正です。");
      }
      const snap = await snapshot(dir);
      const journal = await optionalFile(dir, "transaction.json");
      if (!same(snap.hashes, manifest.hashes) || await hash(journal) !== manifest.journalHash) {
        throw error("BACKUP", "バックアップの検証に失敗しました。");
      }
      let restorable = false;
      try { decodePair(snap); restorable = manifest.kind !== "recovery"; } catch (_) { /* forensic snapshot */ }
      return { name, manifest, snap, journal, restorable };
    }
    async listBackups() {
      const base = await optionalDirectory(this.dir, "backup");
      if (!base) return { items: [], invalid: 0 };
      const items = [];
      let invalid = 0;
      for await (const [name, entry] of base.entries()) {
        if (entry.kind !== "directory" || !backupPattern.test(name)) continue;
        try {
          const b = await this.readBackup(name);
          items.push({ name, ...b.manifest, restorable: b.restorable });
        } catch (_) { invalid++; }
      }
      items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      return { items, invalid };
    }
    async dailyBackup(snap) {
      const day = M.jstDay();
      if (this.dailyStamp === day) return;
      const base = await optionalDirectory(this.dir, "backup");
      let found = false;
      if (base) for await (const [name, entry] of base.entries()) {
        if (entry.kind !== "directory" || !backupPattern.test(name)) continue;
        try {
          const dir = await base.getDirectoryHandle(name);
          const manifest = parse(await optionalFile(dir, "manifest.json"));
          if (manifest.kind !== "daily" || !M.isIso(manifest.createdAt) || M.jstDay(manifest.createdAt) !== day) continue;
          if ((await this.readBackup(name)).restorable) { found = true; break; }
        } catch (_) { /* incomplete backups cannot satisfy the daily backup requirement */ }
      }
      if (!found) await this.makeBackup(snap, "daily");
      this.dailyStamp = day;
    }
    async manualBackup() {
      return await this.locked(async () => {
        const { snap, journal } = await this.assertUnchanged(true);
        return await this.makeBackup(snap, journal === null ? "manual" : "recovery", journal);
      });
    }
    async applySnapshot(target, current, allowCreate = false) {
      for (const k of FILES) {
        if (target.hashes[k] !== current.hashes[k]) {
          await writeExpected(this.dir, k + ".json", target.bytes[k], current.hashes[k], allowCreate);
        }
      }
      const actual = await snapshot(this.dir);
      if (!same(actual.hashes, target.hashes)) throw error("CONFLICT", "保存中にファイルが変更されました。");
      return actual;
    }
    async rollbackJournal() {
      const journalBytes = await optionalFile(this.dir, JOURNAL);
      const journal = parse(journalBytes);
      if (!journal || journal.formatVersion !== 1 || !hashShape(journal.before) ||
        !hashShape(journal.after) || !M.isIso(journal.createdAt)) {
        throw error("RECOVERY", "復旧情報が不正です。検証済みバックアップから復元してください。");
      }
      assertBackupName(journal.backupName);
      const backup = await this.readBackup(journal.backupName);
      if (!same(backup.snap.hashes, journal.before)) throw error("RECOVERY", "復旧用バックアップが一致しません。");
      const current = await snapshot(this.dir);
      if (!FILES.every(k => current.hashes[k] === journal.before[k] || current.hashes[k] === journal.after[k])) {
        throw error("CONFLICT", "復旧中のファイルに外部変更があります。自動復旧を停止しました。");
      }
      await this.makeBackup(current, "recovery", journalBytes);
      await this.applySnapshot(backup.snap, current, true);
      await writeExpected(this.dir, JOURNAL, null, await hash(journalBytes));
      this.baseline = await snapshot(this.dir);
      this.journalHash = null;
      this.blocked = false;
    }
    async replacePair(target, current, journalBytes, backupNameValue) {
      const record = { formatVersion: 1, createdAt: M.now(), backupName: backupNameValue,
        before: current.hashes, after: target.hashes };
      const recordBytes = encode(record);
      await writeExpected(this.dir, JOURNAL, recordBytes, await hash(journalBytes), true);
      try {
        const result = await this.applySnapshot(target, current, true);
        await writeExpected(this.dir, JOURNAL, null, await hash(recordBytes));
        this.baseline = result;
        this.journalHash = null;
      } catch (e) {
        try {
          const onDisk = await optionalFile(this.dir, JOURNAL);
          if (await hash(onDisk) !== await hash(recordBytes)) throw error("RECOVERY", "復旧情報が変更されています。");
          await this.rollbackJournal();
        } catch (rollbackError) {
          this.blocked = true;
          throw error("RECOVERY", "保存を完了できず、自動復旧もできませんでした。フォルダを開き直して復旧してください。 " + readable(rollbackError), e);
        }
        throw error("ROLLED_BACK", "保存に失敗したため、更新前の状態に戻しました。 " + readable(e), e);
      }
    }
    async commit(pair, options = {}) {
      const target = await encodedSnapshot(pair);
      return await this.locked(async () => {
        if (this.blocked) throw error("RECOVERY", "復旧が必要です。フォルダを開き直してください。");
        const { snap } = await this.assertUnchanged();
        const oldPair = decodePair(snap);
        const changed = FILES.filter(k => JSON.stringify(oldPair[k]) !== JSON.stringify(pair[k]));
        if (!changed.length) return;
        // Keep the original bytes for unchanged files.
        for (const k of FILES) if (!changed.includes(k)) {
          target.bytes[k] = snap.bytes[k]; target.hashes[k] = snap.hashes[k];
        }
        await this.dailyBackup(snap);
        let backup;
        if (options.reason || changed.length === 2) {
          backup = await this.makeBackup(snap, options.reason || "transaction");
        }
        await this.assertUnchanged();
        if (changed.length === 2) {
          await this.replacePair(target, snap, null, backup);
        } else {
          const k = changed[0];
          await writeExpected(this.dir, k + ".json", target.bytes[k], snap.hashes[k]);
          const actual = await snapshot(this.dir);
          if (!same(actual.hashes, target.hashes)) {
            this.blocked = true;
            throw error("CONFLICT", "保存中に別のファイルが変更されました。フォルダを開き直してください。");
          }
          this.baseline = actual;
        }
      });
    }
    async recoverTransaction() {
      return await this.locked(async () => {
        await this.assertUnchanged(true);
        await this.rollbackJournal();
        return await this.inspect();
      });
    }
    async restoreBackup(name) {
      return await this.locked(async () => {
        const { snap, journal } = await this.assertUnchanged(true);
        const backup = await this.readBackup(name);
        if (!backup.restorable) throw error("BACKUP", "このバックアップは復元できません。");
        if (journal === null && FILES.every(k => snap.bytes[k] !== null)) {
          let valid = false;
          try { decodePair(snap); valid = true; } catch (_) { /* preserve damaged bytes below */ }
          if (valid) await this.dailyBackup(snap);
        }
        const before = await this.makeBackup(snap, "before-restore", journal);
        await this.assertUnchanged(true);
        await this.replacePair(backup.snap, snap, journal, before);
        return await this.inspect();
      });
    }
  }
  root.RPStorage = { LedgerStore, LedgerError, readable, encode, parse, hash, JOURNAL };
})(globalThis);
