/* ============================================================================
 * Energy GYM PWA - Core Engine (core.js)
 * Architecture: StorageAdapter -> IndexedDBStorageAdapter
 *               CloudSyncProvider -> DriveSyncAdapter
 *               SyncEngine, CryptoService (Web Crypto PBKDF2 + Salt),
 *               RBACService (enforced inside core mutations),
 *               Analytics & Profitability, Exporters (JSON, CSV UTF-8 BOM, Query/Qwery)
 * ============================================================================ */
(function (global) {
  "use strict";

  const SCHEMA_VERSION = "2.1.0";
  const DB_NAME = "energy_gym_pwa_db";
  const DB_VERSION = 3;

  const STORES = [
    "meta",
    "settings",
    "users",
    "roles",
    "branches",
    "shifts",
    "systems",
    "players",
    "attendance",
    "payments",
    "inventory",
    "sales",
    "stocktakes",
    "expenses",
    "auditLogs",
    "syncConflicts",
    "posTransactions"
  ];

  const PERMISSIONS = [
    { key: "manage_gym_settings", label: "تعديل اسم الجيم والإعدادات" },
    { key: "manage_branches", label: "إدارة الفروع والشيفتات" },
    { key: "manage_systems", label: "إدارة أنظمة الجيم والاشتراكات" },
    { key: "manage_users", label: "إدارة المستخدمين والصلاحيات" },
    { key: "manage_players", label: "إضافة وتعديل اللاعبين" },
    { key: "record_attendance", label: "تسجيل حضور الحصص" },
    { key: "record_payments", label: "تحصيل المدفوعات والأقساط" },
    { key: "manage_inventory", label: "إضافة وتعديل وحذف أصناف المخزون" },
    { key: "perform_stocktake", label: "إجراء الجرد اليومي" },
    { key: "edit_stocktake", label: "تعديل نتائج الجرد" },
    { key: "use_cashier", label: "استخدام صفحة الكاشير (اليومية)" },
    { key: "sell_products", label: "بيع المنتجات والمكملات" },
    { key: "manage_expenses", label: "إدارة المصروفات" },
    { key: "view_reports", label: "عرض التقارير وهامش الربح" },
    { key: "export_data", label: "تصدير البيانات و Excel" },
    { key: "manage_sync", label: "المزامنة السحابية والاستيراد" },
    { key: "delete_records", label: "حذف السجلات" }
  ];

  const EXPENSE_CATEGORIES = [
    "رواتب",
    "إيجارات",
    "مشتريات",
    "كهرباء",
    "إنترنت",
    "مياه",
    "نظافة",
    "صيانة",
    "تسويق",
    "أخرى"
  ];

  const INVENTORY_CATEGORIES = [
    "مكملات",
    "فيتامينات",
    "مشروبات",
    "عسل",
    "سناكس",
    "أنظمة غذائية"
  ];

  const SUBSCRIPTION_TYPES = [
    { key: "monthly", label: "شهري", days: 30, defaultSessions: 24 },
    { key: "quarterly", label: "ربع سنوي", days: 90, defaultSessions: 72 },
    { key: "semiannual", label: "نصف سنوي", days: 180, defaultSessions: 144 },
    { key: "annual", label: "سنوي", days: 365, defaultSessions: 288 },
    { key: "session", label: "نظام الحصة", days: 1, defaultSessions: 1 },
    { key: "custom", label: "برنامج مخصص", days: 45, defaultSessions: 20 }
  ];

  const DAYS_OF_WEEK = [
    { key: "sat", label: "السبت" },
    { key: "sun", label: "الأحد" },
    { key: "mon", label: "الإثنين" },
    { key: "tue", label: "الثلاثاء" },
    { key: "wed", label: "الأربعاء" },
    { key: "thu", label: "الخميس" },
    { key: "fri", label: "الجمعة" }
  ];

  const QUERY_FIELD_MAPPING = {
    schema: "energy-gym-query-v1",
    schemaVersion: SCHEMA_VERSION,
    description: "خريطة حقول متوافقة مع Query / Qwery لربط قاعدة بيانات عملاء Energy GYM لاحقاً مع Google Drive أو أي مصدر خارجي.",
    entity: "customers",
    driveFolderDefault: "/EnergyGYM_Sync/Customers/",
    fields: [
      { source: "id", target: "customer_id", type: "string", required: true },
      { source: "fullName", target: "full_name", type: "string", required: true },
      { source: "phone", target: "phone_number", type: "string", required: true },
      { source: "gender", target: "gender", type: "enum(male|female)", required: false },
      { source: "branchId", target: "branch_id", type: "string", required: true },
      { source: "branchName", target: "branch_name", type: "string", required: false },
      { source: "systemId", target: "system_id", type: "string", required: true },
      { source: "systemName", target: "system_name", type: "string", required: false },
      { source: "subscriptionType", target: "plan_type", type: "string", required: true },
      { source: "startDate", target: "start_date", type: "date(YYYY-MM-DD)", required: true },
      { source: "endDate", target: "end_date", type: "date(YYYY-MM-DD)", required: true },
      { source: "sessionsTotal", target: "sessions_total", type: "number", required: true },
      { source: "sessionsRemaining", target: "sessions_remaining", type: "number", required: true },
      { source: "totalFee", target: "total_fee", type: "number", required: true },
      { source: "paidAmount", target: "paid_amount", type: "number", required: true },
      { source: "deferredAmount", target: "due_amount", type: "number", required: true },
      { source: "status", target: "membership_status", type: "enum(active|expired|frozen)", required: true },
      { source: "syncStatus", target: "sync_status", type: "enum(pending|synced|conflict)", required: true },
      { source: "updatedAt", target: "updated_at", type: "datetime(ISO-8601)", required: true }
    ]
  };

  function nowISO() {
    return new Date().toISOString();
  }

  function todayStr() {
    const d = new Date();
    const tzOff = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - tzOff).toISOString().slice(0, 10);
  }

  function daysOffsetStr(offsetDays) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const tzOff = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - tzOff).toISOString().slice(0, 10);
  }

  function uid(prefix) {
    const rand = Math.random().toString(36).slice(2, 8);
    return `${prefix}_${Date.now().toString(36)}_${rand}`;
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function toHex(buffer) {
    const bytes = new Uint8Array(buffer);
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
      out += bytes[i].toString(16).padStart(2, "0");
    }
    return out;
  }

  function fromHex(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return bytes;
  }

  /* --------------------------------------------------------------------------
   * 1. CryptoService (Web Crypto API: PBKDF2 + Salt)
   * -------------------------------------------------------------------------- */
  const CryptoService = {
    async hashPassword(password, saltHex = null) {
      if (!password) throw new Error("كلمة المرور مطلوبة");
      const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
      if (global.crypto && global.crypto.subtle) {
        const enc = new TextEncoder();
        const keyMaterial = await crypto.subtle.importKey(
          "raw",
          enc.encode(password),
          { name: "PBKDF2" },
          false,
          ["deriveBits"]
        );
        const derived = await crypto.subtle.deriveBits(
          {
            name: "PBKDF2",
            salt,
            iterations: 100000,
            hash: "SHA-256"
          },
          keyMaterial,
          256
        );
        return {
          salt: toHex(salt),
          hash: toHex(derived),
          algo: "PBKDF2-SHA256-100000"
        };
      }
      throw new Error("Web Crypto API غير مدعوم في هذا المتصفح");
    },

    async verifyPassword(password, saltHex, expectedHash) {
      const result = await this.hashPassword(password, saltHex);
      return result.hash === expectedHash;
    }
  };

  /* --------------------------------------------------------------------------
   * 2. StorageAdapter (Abstract) & IndexedDBStorageAdapter
   * -------------------------------------------------------------------------- */
  class StorageAdapter {
    async open() { throw new Error("Not implemented"); }
    async getAll(_store) { throw new Error("Not implemented"); }
    async getById(_store, _id) { throw new Error("Not implemented"); }
    async put(_store, _record) { throw new Error("Not implemented"); }
    async delete(_store, _id) { throw new Error("Not implemented"); }
    async clearStore(_store) { throw new Error("Not implemented"); }
    async bulkPut(_store, _records) { throw new Error("Not implemented"); }
  }

  class IndexedDBStorageAdapter extends StorageAdapter {
    constructor(dbName = DB_NAME, version = DB_VERSION) {
      super();
      this.dbName = dbName;
      this.version = version;
      this.db = null;
    }

    open() {
      if (this.db) return Promise.resolve(this.db);
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(this.dbName, this.version);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          STORES.forEach((storeName) => {
            if (!db.objectStoreNames.contains(storeName)) {
              db.createObjectStore(storeName, { keyPath: "id" });
            }
          });
        };
        req.onsuccess = (e) => {
          this.db = e.target.result;
          resolve(this.db);
        };
        req.onerror = () => reject(req.error || new Error("تعذر فتح قاعدة البيانات IndexedDB"));
      });
    }

    _tx(storeName, mode = "readonly") {
      const tx = this.db.transaction(storeName, mode);
      return tx.objectStore(storeName);
    }

    async getAll(storeName) {
      await this.open();
      return new Promise((resolve, reject) => {
        const req = this._tx(storeName, "readonly").getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    }

    async getById(storeName, id) {
      await this.open();
      return new Promise((resolve, reject) => {
        const req = this._tx(storeName, "readonly").get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    }

    async put(storeName, record) {
      await this.open();
      return new Promise((resolve, reject) => {
        const req = this._tx(storeName, "readwrite").put(record);
        req.onsuccess = () => resolve(record);
        req.onerror = () => reject(req.error);
      });
    }

    async bulkPut(storeName, records) {
      await this.open();
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(storeName, "readwrite");
        const store = tx.objectStore(storeName);
        records.forEach((r) => store.put(r));
        tx.oncomplete = () => resolve(records.length);
        tx.onerror = () => reject(tx.error);
      });
    }

    async delete(storeName, id) {
      await this.open();
      return new Promise((resolve, reject) => {
        const req = this._tx(storeName, "readwrite").delete(id);
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });
    }

    async clearStore(storeName) {
      await this.open();
      return new Promise((resolve, reject) => {
        const req = this._tx(storeName, "readwrite").clear();
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });
    }
  }

  /* --------------------------------------------------------------------------
   * 3. CloudSyncProvider & DriveSyncAdapter (Future Google Drive / Cloud Hook)
   * -------------------------------------------------------------------------- */
  class CloudSyncProvider {
    async connect(_config) { throw new Error("Not implemented"); }
    async pushSnapshot(_snapshot) { throw new Error("Not implemented"); }
    async pullSnapshot(_sinceISO) { throw new Error("Not implemented"); }
    async pushAccounts(_accountsBundle) { throw new Error("Not implemented"); }
    getStatus() { throw new Error("Not implemented"); }
  }

  class DriveSyncAdapter extends CloudSyncProvider {
    constructor(config = {}) {
      super();
      this.config = {
        enabled: false,
        providerName: "Google Drive",
        managerAccountEmail: "",
        folderPath: "/EnergyGYM_Sync/",
        endpointUrl: "",
        lastSyncAt: null,
        ...config
      };
    }

    updateConfig(next) {
      this.config = { ...this.config, ...next };
      return this.config;
    }

    getStatus() {
      return {
        provider: this.config.providerName,
        connected: Boolean(this.config.enabled && this.config.endpointUrl),
        managerAccountEmail: this.config.managerAccountEmail || "غير مربوط بعد",
        folderPath: this.config.folderPath,
        endpointUrl: this.config.endpointUrl,
        lastSyncAt: this.config.lastSyncAt,
        mode: this.config.enabled && this.config.endpointUrl ? "cloud-endpoint" : "offline-first"
      };
    }

    async connect(config) {
      this.updateConfig(config);
      if (!this.config.endpointUrl) {
        return {
          ok: false,
          mode: "offline-first",
          message: "التطبيق يعمل محلياً بالكامل حالياً. أضف رابط Cloud / Google Apps Script Endpoint لتفعيل المزامنة السحابية التلقائية."
        };
      }
      return { ok: true, mode: "cloud-endpoint", message: "تم حفظ إعدادات الربط السحابي بنجاح." };
    }

    async pushSnapshot(snapshot) {
      if (!this.config.enabled || !this.config.endpointUrl) {
        return {
          ok: false,
          queued: true,
          message: "لا يوجد رابط مزامنة سحابية مفعل — السجلات محفوظة بحالة pending محلياً."
        };
      }
      const res = await fetch(this.config.endpointUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "push_snapshot",
          managerAccountEmail: this.config.managerAccountEmail,
          folderPath: this.config.folderPath,
          payload: snapshot
        })
      });
      if (!res.ok) throw new Error(`فشل رفع البيانات للسحابة (${res.status})`);
      const data = await res.json();
      this.config.lastSyncAt = nowISO();
      return { ok: true, data, lastSyncAt: this.config.lastSyncAt };
    }

    async pushAccounts(accountsBundle) {
      if (!this.config.enabled || !this.config.endpointUrl) {
        return {
          ok: false,
          queued: true,
          message: "حسابات الموظفين محفوظة محلياً بحالة pending وجاهزة للمزامنة فور ربط Cloud Endpoint أو التصدير اليدوي."
        };
      }
      const res = await fetch(this.config.endpointUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync_accounts",
          managerAccountEmail: this.config.managerAccountEmail,
          folderPath: `${this.config.folderPath}Accounts/`,
          payload: accountsBundle
        })
      });
      if (!res.ok) throw new Error(`فشل مزامنة الحسابات (${res.status})`);
      return { ok: true, data: await res.json() };
    }

    async pullSnapshot(sinceISO = null) {
      if (!this.config.enabled || !this.config.endpointUrl) {
        return { ok: false, offline: true, payload: null };
      }
      const url = new URL(this.config.endpointUrl);
      url.searchParams.set("action", "pull_snapshot");
      if (sinceISO) url.searchParams.set("since", sinceISO);
      const res = await fetch(url.toString());
      if (!res.ok) throw new Error(`فشل جلب التحديثات من السحابة (${res.status})`);
      return { ok: true, payload: await res.json() };
    }
  }

  /* --------------------------------------------------------------------------
   * 4. CSV / Download Helpers (Excel Arabic UTF-8 BOM)
   * -------------------------------------------------------------------------- */
  function csvCell(val) {
    if (val === null || val === undefined) return "";
    const str = String(val).replace(/"/g, '""');
    if (/[",\n\r]/.test(str)) return `"${str}"`;
    return str;
  }

  function buildCSV(headers, rows) {
    const BOM = "\uFEFF";
    const lines = [headers.map(csvCell).join(",")];
    rows.forEach((row) => {
      lines.push(row.map(csvCell).join(","));
    });
    return BOM + lines.join("\r\n");
  }

  /* --------------------------------------------------------------------------
   * 5. Main EnergyGymCore Engine
   * -------------------------------------------------------------------------- */
  class EnergyGymCoreEngine {
    constructor(storageAdapter, cloudProvider) {
      this.storage = storageAdapter;
      this.cloud = cloudProvider;
      this.currentUser = null;
      this.initialized = false;
      this._cache = {};
    }

    async init() {
      await this.storage.open();
      await this._loadAllIntoCache();
      if (!this._cache.meta || !this._cache.meta.find((m) => m.id === "app_meta")) {
        await this._seedInitialData();
        await this._loadAllIntoCache();
      }
      // Auto-migrate existing roles to include use_cashier if upgrading from v2.0.0
      for (const roleId of ["branch_manager", "shift_supervisor", "reception"]) {
        const r = (this._cache.roles || []).find((x) => x.id === roleId);
        if (r && Array.isArray(r.permissions) && !r.permissions.includes("use_cashier")) {
          r.permissions.push("use_cashier");
          await this._put("roles", { ...r, updatedAt: nowISO(), syncStatus: "pending" });
        }
      }
      const syncSetting = this.getSetting("sync_config");
      if (syncSetting && syncSetting.value) {
        this.cloud.updateConfig(syncSetting.value);
      }
      this.initialized = true;
      return this;
    }

    async _loadAllIntoCache() {
      for (const store of STORES) {
        this._cache[store] = await this.storage.getAll(store);
      }
    }

    async _put(store, record) {
      const enriched = {
        ...record,
        updatedAt: record.updatedAt || nowISO(),
        syncStatus: record.syncStatus || "pending"
      };
      await this.storage.put(store, enriched);
      const arr = this._cache[store] || [];
      const idx = arr.findIndex((x) => x.id === enriched.id);
      if (idx >= 0) arr[idx] = enriched;
      else arr.push(enriched);
      this._cache[store] = arr;
      return enriched;
    }

    async _delete(store, id) {
      await this.storage.delete(store, id);
      this._cache[store] = (this._cache[store] || []).filter((x) => x.id !== id);
    }

    getSetting(key) {
      return (this._cache.settings || []).find((s) => s.id === key) || null;
    }

    getGymName() {
      const s = this.getSetting("gym_profile");
      return (s && s.value && s.value.name) || "Energy GYM";
    }

    /* ---------------- Seed Data ---------------- */
    async _seedInitialData() {
      const now = nowISO();
      const today = todayStr();

      await this.storage.put("meta", {
        id: "app_meta",
        schemaVersion: SCHEMA_VERSION,
        createdAt: now,
        updatedAt: now,
        syncStatus: "synced"
      });

      await this.storage.put("settings", {
        id: "gym_profile",
        value: {
          name: "Energy GYM",
          currency: "ج.م",
          defaultPasswordWarning: true
        },
        updatedAt: now,
        syncStatus: "pending"
      });

      await this.storage.put("settings", {
        id: "sync_config",
        value: {
          enabled: false,
          providerName: "Google Drive",
          managerAccountEmail: "",
          folderPath: "/EnergyGYM_Sync/",
          endpointUrl: "",
          lastSyncAt: null
        },
        updatedAt: now,
        syncStatus: "synced"
      });

      // Roles
      const roles = [
        {
          id: "super_admin",
          name: "المدير العام (Super Admin)",
          isSystem: true,
          permissions: PERMISSIONS.map((p) => p.key)
        },
        {
          id: "branch_manager",
          name: "مدير فرع",
          isSystem: true,
          permissions: [
            "manage_branches", "manage_systems", "manage_players",
            "use_cashier", "record_attendance", "record_payments", "perform_stocktake",
            "edit_stocktake", "sell_products", "manage_expenses",
            "view_reports", "export_data"
          ]
        },
        {
          id: "shift_supervisor",
          name: "مشرف شيفت",
          isSystem: true,
          permissions: ["manage_players", "use_cashier", "record_attendance", "record_payments", "perform_stocktake", "sell_products"]
        },
        {
          id: "reception",
          name: "استقبال",
          isSystem: true,
          permissions: ["manage_players", "use_cashier", "record_attendance", "record_payments", "sell_products"]
        },
        {
          id: "accountant",
          name: "محاسب",
          isSystem: true,
          permissions: ["record_payments", "manage_expenses", "view_reports", "export_data"]
        },
        {
          id: "storekeeper",
          name: "أمين مخزن",
          isSystem: true,
          permissions: ["perform_stocktake", "sell_products"]
        }
      ];
      await this.storage.bulkPut("roles", roles.map((r) => ({ ...r, updatedAt: now, syncStatus: "pending" })));

      // Default Super Admin
      const adminCred = await CryptoService.hashPassword("Energy@2026");
      await this.storage.put("users", {
        id: "user_super_admin",
        username: "admin",
        fullName: "المدير العام",
        phone: "01000000000",
        roleId: "super_admin",
        branchIds: [],
        customPermissions: null,
        passwordHash: adminCred.hash,
        passwordSalt: adminCred.salt,
        passwordAlgo: adminCred.algo,
        mustChangePassword: true,
        active: true,
        createdAt: now,
        updatedAt: now,
        syncStatus: "pending"
      });

      // 3 Initial Branches
      const branches = [
        {
          id: "br_nasr",
          name: "فرع مدينة نصر",
          address: "شارع عباس العقاد - القاهرة",
          phone: "01011111111",
          active: true,
          daySchedules: {
            sat: "mixed", sun: "male", mon: "female", tue: "male", wed: "female", thu: "mixed", fri: "male"
          },
          createdAt: now, updatedAt: now, syncStatus: "pending"
        },
        {
          id: "br_maadi",
          name: "فرع المعادي",
          address: "كورنيش المعادي - القاهرة",
          phone: "01022222222",
          active: true,
          daySchedules: {
            sat: "female", sun: "mixed", mon: "male", tue: "female", wed: "mixed", thu: "male", fri: "male"
          },
          createdAt: now, updatedAt: now, syncStatus: "pending"
        },
        {
          id: "br_october",
          name: "فرع 6 أكتوبر",
          address: "المحور المركزي - الجيزة",
          phone: "01033333333",
          active: true,
          daySchedules: {
            sat: "male", sun: "male", mon: "female", tue: "mixed", wed: "male", thu: "female", fri: "mixed"
          },
          createdAt: now, updatedAt: now, syncStatus: "pending"
        }
      ];
      await this.storage.bulkPut("branches", branches);

      // Shifts
      const shifts = [
        { id: "sh_1", branchId: "br_nasr", name: "الشيفت الصباحي", startTime: "07:00", endTime: "15:00", staffIds: ["user_super_admin"], updatedAt: now, syncStatus: "pending" },
        { id: "sh_2", branchId: "br_nasr", name: "الشيفت المسائي", startTime: "15:00", endTime: "23:00", staffIds: [], updatedAt: now, syncStatus: "pending" },
        { id: "sh_3", branchId: "br_maadi", name: "الشيفت الصباحي", startTime: "08:00", endTime: "16:00", staffIds: [], updatedAt: now, syncStatus: "pending" },
        { id: "sh_4", branchId: "br_maadi", name: "الشيفت المسائي", startTime: "16:00", endTime: "23:30", staffIds: [], updatedAt: now, syncStatus: "pending" },
        { id: "sh_5", branchId: "br_october", name: "الشيفت الصباحي", startTime: "07:30", endTime: "15:30", staffIds: [], updatedAt: now, syncStatus: "pending" }
      ];
      await this.storage.bulkPut("shifts", shifts);

      // 5 Gym Systems
      const systems = [
        {
          id: "sys_iron",
          name: "حديد فقط",
          audience: "male",
          branchIds: ["br_nasr", "br_maadi", "br_october"],
          sessionRule: "دخول مفتوح لصالة الحديد حسب أيام الفرع.",
          pricing: { monthly: 600, quarterly: 1600, semiannual: 3000, annual: 5500, session: 70, custom: 900 },
          sessionsLimit: { monthly: 26, quarterly: 78, semiannual: 156, annual: 312, session: 1, custom: 20 },
          active: true, updatedAt: now, syncStatus: "pending"
        },
        {
          id: "sys_cardio",
          name: "كارديو فقط",
          audience: "mixed",
          branchIds: ["br_nasr", "br_maadi", "br_october"],
          sessionRule: "استخدام أجهزة المشي والدراجات والإليبتيكال لمدة 60 دقيقة.",
          pricing: { monthly: 500, quarterly: 1350, semiannual: 2500, annual: 4600, session: 60, custom: 750 },
          sessionsLimit: { monthly: 24, quarterly: 72, semiannual: 144, annual: 288, session: 1, custom: 18 },
          active: true, updatedAt: now, syncStatus: "pending"
        },
        {
          id: "sys_mixed",
          name: "دمج حديد + كارديو (مشترك)",
          audience: "mixed",
          branchIds: ["br_nasr", "br_maadi", "br_october"],
          sessionRule: "دخول كامل لصالة الحديد والكارديو في نفس الحصة.",
          pricing: { monthly: 800, quarterly: 2150, semiannual: 4000, annual: 7400, session: 90, custom: 1200 },
          sessionsLimit: { monthly: 28, quarterly: 84, semiannual: 168, annual: 336, session: 1, custom: 24 },
          active: true, updatedAt: now, syncStatus: "pending"
        },
        {
          id: "sys_zumba",
          name: "زومبا ولياقة بدنية (سيدات)",
          audience: "female",
          branchIds: ["br_nasr", "br_maadi", "br_october"],
          sessionRule: "حصص جماعية بإشراف مدربة في أيام السيدات.",
          pricing: { monthly: 700, quarterly: 1900, semiannual: 3500, annual: 6500, session: 85, custom: 1000 },
          sessionsLimit: { monthly: 12, quarterly: 36, semiannual: 72, annual: 144, session: 1, custom: 16 },
          active: true, updatedAt: now, syncStatus: "pending"
        },
        {
          id: "sys_military",
          name: "تأهيل كليات عسكرية (شباب)",
          audience: "male",
          branchIds: ["br_nasr", "br_october"],
          sessionRule: "برنامج مكثف للياقة والضغط والعقلة والسباحة والعدو بعدد حصص محدد.",
          pricing: { monthly: 1200, quarterly: 3200, semiannual: 6000, annual: 11000, session: 150, custom: 1500 },
          sessionsLimit: { monthly: 20, quarterly: 60, semiannual: 120, annual: 240, session: 1, custom: 25 },
          active: true, updatedAt: now, syncStatus: "pending"
        }
      ];
      await this.storage.bulkPut("systems", systems);

      // Sample Players
      const players = [
        {
          id: "pl_1",
          fullName: "أحمد محمد علي",
          phone: "01055511122",
          gender: "male",
          branchId: "br_nasr",
          systemId: "sys_mixed",
          subscriptionType: "monthly",
          startDate: daysOffsetStr(-10),
          endDate: daysOffsetStr(20),
          sessionsTotal: 28,
          sessionsRemaining: 22,
          totalFee: 800,
          paidAmount: 600,
          deferredAmount: 200,
          status: "active",
          notes: "متبقي قسط 200 ج.م",
          createdAt: now, updatedAt: now, syncStatus: "pending"
        },
        {
          id: "pl_2",
          fullName: "سارة محمود حسن",
          phone: "01144433322",
          gender: "female",
          branchId: "br_maadi",
          systemId: "sys_zumba",
          subscriptionType: "quarterly",
          startDate: daysOffsetStr(-5),
          endDate: daysOffsetStr(85),
          sessionsTotal: 36,
          sessionsRemaining: 34,
          totalFee: 1900,
          paidAmount: 1900,
          deferredAmount: 0,
          status: "active",
          notes: "",
          createdAt: now, updatedAt: now, syncStatus: "pending"
        },
        {
          id: "pl_3",
          fullName: "يوسف طارق إبراهيم",
          phone: "01277788899",
          gender: "male",
          branchId: "br_october",
          systemId: "sys_military",
          subscriptionType: "monthly",
          startDate: daysOffsetStr(-3),
          endDate: daysOffsetStr(27),
          sessionsTotal: 20,
          sessionsRemaining: 18,
          totalFee: 1200,
          paidAmount: 800,
          deferredAmount: 400,
          status: "active",
          notes: "تأهيل كلية حربية",
          createdAt: now, updatedAt: now, syncStatus: "pending"
        }
      ];
      await this.storage.bulkPut("players", players);

      // Payments
      const payments = [
        { id: "pay_1", playerId: "pl_1", branchId: "br_nasr", systemId: "sys_mixed", type: "subscription", amount: 600, date: daysOffsetStr(-10), note: "دفعة أولى اشتراك شهري", createdBy: "user_super_admin", updatedAt: now, syncStatus: "pending" },
        { id: "pay_2", playerId: "pl_2", branchId: "br_maadi", systemId: "sys_zumba", type: "subscription", amount: 1900, date: daysOffsetStr(-5), note: "سداد كامل ربع سنوي", createdBy: "user_super_admin", updatedAt: now, syncStatus: "pending" },
        { id: "pay_3", playerId: "pl_3", branchId: "br_october", systemId: "sys_military", type: "subscription", amount: 800, date: daysOffsetStr(-3), note: "دفعة أولى تأهيل عسكري", createdBy: "user_super_admin", updatedAt: now, syncStatus: "pending" },
        { id: "pay_4", playerId: null, branchId: "br_nasr", systemId: "sys_iron", type: "session", amount: 70, date: today, note: "حصة فردية", createdBy: "user_super_admin", updatedAt: now, syncStatus: "pending" }
      ];
      await this.storage.bulkPut("payments", payments);

      // Attendance
      await this.storage.bulkPut("attendance", [
        { id: "att_1", playerId: "pl_1", branchId: "br_nasr", systemId: "sys_mixed", date: today, note: "حضور عادي", recordedBy: "user_super_admin", updatedAt: now, syncStatus: "pending" }
      ]);

      // Inventory Items (with unit conversion)
      const inventory = [
        {
          id: "inv_1",
          sku: "SUP-001",
          name: "واي بروتين ساشيه (كيس)",
          category: "مكملات",
          branchId: "br_nasr",
          purchaseUnit: "كرتونة",
          saleUnit: "كيس",
          conversionFactor: 12,
          stockSaleUnits: 48,
          lowStockThreshold: 12,
          buyPricePerSaleUnit: 35,
          sellPricePerSaleUnit: 55,
          updatedAt: now, syncStatus: "pending"
        },
        {
          id: "inv_2",
          sku: "VIT-001",
          name: "أوميجا 3 فيتامينات",
          category: "فيتامينات",
          branchId: "br_maadi",
          purchaseUnit: "كرتونة",
          saleUnit: "عبوة",
          conversionFactor: 10,
          stockSaleUnits: 25,
          lowStockThreshold: 5,
          buyPricePerSaleUnit: 120,
          sellPricePerSaleUnit: 185,
          updatedAt: now, syncStatus: "pending"
        },
        {
          id: "inv_3",
          sku: "DRK-001",
          name: "مشروب طاقة طبيعي",
          category: "مشروبات",
          branchId: "br_nasr",
          purchaseUnit: "كرتونة",
          saleUnit: "عبوة",
          conversionFactor: 24,
          stockSaleUnits: 72,
          lowStockThreshold: 24,
          buyPricePerSaleUnit: 18,
          sellPricePerSaleUnit: 30,
          updatedAt: now, syncStatus: "pending"
        },
        {
          id: "inv_4",
          sku: "HNY-001",
          name: "عسل سدر جبلي للطاقة",
          category: "عسل",
          branchId: "br_october",
          purchaseUnit: "كرتونة",
          saleUnit: "عبوة",
          conversionFactor: 6,
          stockSaleUnits: 14,
          lowStockThreshold: 4,
          buyPricePerSaleUnit: 220,
          sellPricePerSaleUnit: 340,
          updatedAt: now, syncStatus: "pending"
        },
        {
          id: "inv_5",
          sku: "SNK-001",
          name: "بروتين بار شوكولاتة",
          category: "سناكس",
          branchId: "br_maadi",
          purchaseUnit: "كرتونة",
          saleUnit: "كيس",
          conversionFactor: 12,
          stockSaleUnits: 36,
          lowStockThreshold: 12,
          buyPricePerSaleUnit: 28,
          sellPricePerSaleUnit: 45,
          updatedAt: now, syncStatus: "pending"
        },
        {
          id: "inv_6",
          sku: "DIT-001",
          name: "نظام غذائي مكتوب (تنشيف)",
          category: "أنظمة غذائية",
          branchId: "br_october",
          purchaseUnit: "عبوة",
          saleUnit: "عبوة",
          conversionFactor: 1,
          stockSaleUnits: 50,
          lowStockThreshold: 5,
          buyPricePerSaleUnit: 50,
          sellPricePerSaleUnit: 250,
          updatedAt: now, syncStatus: "pending"
        }
      ];
      await this.storage.bulkPut("inventory", inventory);

      // Sample Product Sales
      const sales = [
        { id: "sal_1", itemId: "inv_1", itemName: "واي بروتين ساشيه (كيس)", branchId: "br_nasr", qty: 8, buyUnitPrice: 35, sellUnitPrice: 55, totalBuy: 280, totalSell: 440, profit: 160, date: today, soldBy: "user_super_admin", updatedAt: now, syncStatus: "pending" },
        { id: "sal_2", itemId: "inv_3", itemName: "مشروب طاقة طبيعي", branchId: "br_nasr", qty: 15, buyUnitPrice: 18, sellUnitPrice: 30, totalBuy: 270, totalSell: 450, profit: 180, date: today, soldBy: "user_super_admin", updatedAt: now, syncStatus: "pending" },
        { id: "sal_3", itemId: "inv_2", itemName: "أوميجا 3 فيتامينات", branchId: "br_maadi", qty: 4, buyUnitPrice: 120, sellUnitPrice: 185, totalBuy: 480, totalSell: 740, profit: 260, date: daysOffsetStr(-2), soldBy: "user_super_admin", updatedAt: now, syncStatus: "pending" },
        { id: "sal_4", itemId: "inv_4", itemName: "عسل سدر جبلي للطاقة", branchId: "br_october", qty: 3, buyUnitPrice: 220, sellUnitPrice: 340, totalBuy: 660, totalSell: 1020, profit: 360, date: daysOffsetStr(-1), soldBy: "user_super_admin", updatedAt: now, syncStatus: "pending" }
      ];
      await this.storage.bulkPut("sales", sales);

      // Sample Expenses (رواتب، إيجارات، مشتريات، كهرباء، نت، مياه، نظافة)
      const expenses = [
        { id: "exp_1", branchId: "br_nasr", category: "إيجارات", amount: 1500, date: daysOffsetStr(-5), description: "حصة إيجار جزئية فرع مدينة نصر", createdBy: "user_super_admin", updatedAt: now, syncStatus: "pending" },
        { id: "exp_2", branchId: "br_nasr", category: "كهرباء", amount: 420, date: daysOffsetStr(-2), description: "فاتورة كهرباء الفرع", createdBy: "user_super_admin", updatedAt: now, syncStatus: "pending" },
        { id: "exp_3", branchId: "br_maadi", category: "إنترنت", amount: 300, date: daysOffsetStr(-1), description: "باقة الإنترنت الشهرية", createdBy: "user_super_admin", updatedAt: now, syncStatus: "pending" },
        { id: "exp_4", branchId: "br_october", category: "مياه", amount: 180, date: today, description: "فاتورة مياه ومبردات", createdBy: "user_super_admin", updatedAt: now, syncStatus: "pending" },
        { id: "exp_5", branchId: "br_maadi", category: "نظافة", amount: 260, date: today, description: "مواد تنظيف وتعقيم للأجهزة", createdBy: "user_super_admin", updatedAt: now, syncStatus: "pending" },
        { id: "exp_6", branchId: "br_nasr", category: "رواتب", amount: 2000, date: daysOffsetStr(-4), description: "سلفة رواتب مدربين", createdBy: "user_super_admin", updatedAt: now, syncStatus: "pending" }
      ];
      await this.storage.bulkPut("expenses", expenses);

      await this.storage.put("auditLogs", {
        id: "aud_init",
        userId: "system",
        username: "system",
        action: "init_seed",
        entity: "system",
        entityId: "app_meta",
        details: "تم تهيئة بيانات Energy GYM الافتراضية (3 فروع، 5 أنظمة، مخزون، مصروفات).",
        createdAt: now,
        updatedAt: now,
        syncStatus: "pending"
      });
    }

    /* ---------------- Auth & RBAC (Strictly Enforced in Core) ---------------- */
    async login(username, password) {
      const uname = (username || "").trim().toLowerCase();
      const user = (this._cache.users || []).find(
        (u) => u.username.toLowerCase() === uname && u.active !== false
      );
      if (!user) throw new Error("اسم المستخدم غير موجود أو الحساب معطّل");
      const ok = await CryptoService.verifyPassword(password, user.passwordSalt, user.passwordHash);
      if (!ok) throw new Error("كلمة المرور غير صحيحة");
      this.currentUser = user;
      await this._log("login", "user", user.id, `تسجيل دخول المستخدم ${user.fullName} (${user.username})`);
      return user;
    }

    logout() {
      this.currentUser = null;
    }

    getUserPermissions(user = this.currentUser) {
      if (!user) return [];
      if (user.roleId === "super_admin") {
        return PERMISSIONS.map((p) => p.key);
      }
      if (Array.isArray(user.customPermissions)) {
        return user.customPermissions;
      }
      const role = (this._cache.roles || []).find((r) => r.id === user.roleId);
      return role ? role.permissions : [];
    }

    hasPermission(permKey, user = this.currentUser) {
      if (!user) return false;
      if (user.roleId === "super_admin") return true;
      return this.getUserPermissions(user).includes(permKey);
    }

    assertPermission(permKey, customMessage = null) {
      if (!this.currentUser) {
        throw new Error("يجب تسجيل الدخول أولاً");
      }
      if (!this.hasPermission(permKey)) {
        const meta = PERMISSIONS.find((p) => p.key === permKey);
        throw new Error(customMessage || `مرفوض من النظام (RBAC): ليس لديك صلاحية "${meta ? meta.label : permKey}"`);
      }
    }

    assertSuperAdmin(customMessage = "هذه العملية مقتصرة على المدير العام (Super Admin) فقط") {
      if (!this.currentUser || this.currentUser.roleId !== "super_admin") {
        throw new Error(customMessage);
      }
    }

    async _log(action, entity, entityId, details) {
      const entry = {
        id: uid("aud"),
        userId: this.currentUser ? this.currentUser.id : "system",
        username: this.currentUser ? this.currentUser.username : "system",
        userFullName: this.currentUser ? this.currentUser.fullName : "النظام",
        action,
        entity,
        entityId: entityId || "",
        details,
        createdAt: nowISO(),
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      await this._put("auditLogs", entry);
      return entry;
    }

    /* ---------------- Read Helpers ---------------- */
    getAll(store) { return [...(this._cache[store] || [])]; }
    getBranches() { return this.getAll("branches"); }
    getBranchName(id) {
      const b = (this._cache.branches || []).find((x) => x.id === id);
      return b ? b.name : "فرع غير محدد";
    }
    getSystemName(id) {
      const s = (this._cache.systems || []).find((x) => x.id === id);
      return s ? s.name : "نظام غير محدد";
    }
    getRoleName(id) {
      const r = (this._cache.roles || []).find((x) => x.id === id);
      return r ? r.name : id;
    }

    /* ---------------- Gym Settings ---------------- */
    async updateGymName(newName) {
      this.assertSuperAdmin("تغيير اسم الجيم متاح للمدير العام (Super Admin) فقط");
      const clean = (newName || "").trim();
      if (!clean) throw new Error("اسم الجيم لا يمكن أن يكون فارغاً");
      const oldName = this.getGymName();
      const existing = this.getSetting("gym_profile") || { id: "gym_profile", value: {} };
      await this._put("settings", {
        ...existing,
        value: { ...existing.value, name: clean },
        updatedAt: nowISO(),
        syncStatus: "pending"
      });
      await this._log("update_gym_name", "settings", "gym_profile", `تغيير اسم الجيم من "${oldName}" إلى "${clean}"`);
      return clean;
    }

    /* ---------------- Branches & Shifts ---------------- */
    async saveBranch(data) {
      this.assertPermission("manage_branches");
      const isEdit = Boolean(data.id);
      const old = isEdit ? (this._cache.branches || []).find((b) => b.id === data.id) : null;
      const record = {
        id: data.id || uid("br"),
        name: (data.name || "").trim(),
        address: (data.address || "").trim(),
        phone: (data.phone || "").trim(),
        active: data.active !== false,
        daySchedules: data.daySchedules || (old ? old.daySchedules : {
          sat: "mixed", sun: "male", mon: "female", tue: "male", wed: "female", thu: "mixed", fri: "male"
        }),
        createdAt: old ? old.createdAt : nowISO(),
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      if (!record.name) throw new Error("اسم الفرع مطلوب");
      await this._put("branches", record);
      if (isEdit && old && old.name !== record.name) {
        await this._log("rename_branch", "branch", record.id, `تغيير اسم الفرع من "${old.name}" إلى "${record.name}"`);
      } else {
        await this._log(isEdit ? "update_branch" : "create_branch", "branch", record.id, `${isEdit ? "تعديل" : "إضافة"} فرع: ${record.name}`);
      }
      return record;
    }

    async deleteBranch(id) {
      this.assertSuperAdmin("حذف الفروع مقتصر على المدير العام (Super Admin) فقط");
      const b = (this._cache.branches || []).find((x) => x.id === id);
      if (!b) throw new Error("الفرع غير موجود");
      await this._delete("branches", id);
      await this._log("delete_branch", "branch", id, `حذف الفرع: ${b.name}`);
    }

    async saveShift(data) {
      this.assertPermission("manage_branches");
      const record = {
        id: data.id || uid("sh"),
        branchId: data.branchId,
        name: (data.name || "").trim(),
        startTime: data.startTime || "08:00",
        endTime: data.endTime || "16:00",
        staffIds: Array.isArray(data.staffIds) ? data.staffIds : [],
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      if (!record.branchId || !record.name) throw new Error("الفرع واسم الشيفت مطلوبان");
      await this._put("shifts", record);
      await this._log("save_shift", "shift", record.id, `حفظ الشيفت "${record.name}" لفرع ${this.getBranchName(record.branchId)}`);
      return record;
    }

    async deleteShift(id) {
      this.assertPermission("delete_records");
      await this._delete("shifts", id);
      await this._log("delete_shift", "shift", id, `حذف الشيفت ${id}`);
    }

    /* ---------------- Gym Systems ---------------- */
    async saveSystem(data) {
      this.assertPermission("manage_systems");
      const record = {
        id: data.id || uid("sys"),
        name: (data.name || "").trim(),
        audience: data.audience || "mixed",
        branchIds: Array.isArray(data.branchIds) ? data.branchIds : [],
        sessionRule: (data.sessionRule || "").trim(),
        pricing: {
          monthly: Number(data.pricing?.monthly || 0),
          quarterly: Number(data.pricing?.quarterly || 0),
          semiannual: Number(data.pricing?.semiannual || 0),
          annual: Number(data.pricing?.annual || 0),
          session: Number(data.pricing?.session || 0),
          custom: Number(data.pricing?.custom || 0)
        },
        sessionsLimit: {
          monthly: Number(data.sessionsLimit?.monthly || 24),
          quarterly: Number(data.sessionsLimit?.quarterly || 72),
          semiannual: Number(data.sessionsLimit?.semiannual || 144),
          annual: Number(data.sessionsLimit?.annual || 288),
          session: Number(data.sessionsLimit?.session || 1),
          custom: Number(data.sessionsLimit?.custom || 20)
        },
        active: data.active !== false,
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      if (!record.name) throw new Error("اسم النظام مطلوب");
      await this._put("systems", record);
      await this._log("save_system", "system", record.id, `حفظ نظام الجيم: ${record.name}`);
      return record;
    }

    async deleteSystem(id) {
      this.assertPermission("delete_records");
      await this._delete("systems", id);
      await this._log("delete_system", "system", id, `حذف نظام الجيم ${id}`);
    }

    /* ---------------- Users & Roles ---------------- */
    async saveUser(data) {
      this.assertPermission("manage_users");
      const isEdit = Boolean(data.id);
      const old = isEdit ? (this._cache.users || []).find((u) => u.id === data.id) : null;
      const username = (data.username || (old ? old.username : "")).trim().toLowerCase();
      if (!username) throw new Error("اسم المستخدم مطلوب");
      const dup = (this._cache.users || []).find((u) => u.username.toLowerCase() === username && u.id !== data.id);
      if (dup) throw new Error("اسم المستخدم مستخدم بالفعل");

      if (old && old.roleId === "super_admin" && this.currentUser.roleId !== "super_admin") {
        throw new Error("لا يمكن تعديل حساب المدير العام إلا بواسطة المدير العام نفسه");
      }

      let passwordHash = old ? old.passwordHash : "";
      let passwordSalt = old ? old.passwordSalt : "";
      let passwordAlgo = old ? old.passwordAlgo : "PBKDF2-SHA256-100000";
      let mustChangePassword = old ? old.mustChangePassword : false;

      if (data.password && data.password.trim().length > 0) {
        if (data.password.length < 4) throw new Error("كلمة المرور يجب أن لا تقل عن 4 أحرف");
        const hashed = await CryptoService.hashPassword(data.password);
        passwordHash = hashed.hash;
        passwordSalt = hashed.salt;
        passwordAlgo = hashed.algo;
        mustChangePassword = Boolean(data.mustChangePassword);
      } else if (!isEdit) {
        throw new Error("كلمة المرور مطلوبة عند إنشاء حساب جديد");
      }

      const record = {
        id: data.id || uid("usr"),
        username,
        fullName: (data.fullName || "").trim() || username,
        phone: (data.phone || "").trim(),
        roleId: data.roleId || "reception",
        branchIds: Array.isArray(data.branchIds) ? data.branchIds : [],
        customPermissions: Array.isArray(data.customPermissions) ? data.customPermissions : null,
        passwordHash,
        passwordSalt,
        passwordAlgo,
        mustChangePassword,
        active: data.active !== false,
        createdAt: old ? old.createdAt : nowISO(),
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      await this._put("users", record);
      if (this.currentUser && this.currentUser.id === record.id) {
        this.currentUser = record;
      }
      await this._log(isEdit ? "update_user" : "create_user", "user", record.id, `${isEdit ? "تعديل" : "إنشاء"} حساب: ${record.username} (${this.getRoleName(record.roleId)})`);
      return record;
    }

    async changeOwnPassword(oldPassword, newPassword) {
      if (!this.currentUser) throw new Error("يجب تسجيل الدخول أولاً");
      const ok = await CryptoService.verifyPassword(oldPassword, this.currentUser.passwordSalt, this.currentUser.passwordHash);
      if (!ok) throw new Error("كلمة المرور الحالية غير صحيحة");
      if (!newPassword || newPassword.length < 6) throw new Error("كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل");
      const hashed = await CryptoService.hashPassword(newPassword);
      const updated = {
        ...this.currentUser,
        passwordHash: hashed.hash,
        passwordSalt: hashed.salt,
        passwordAlgo: hashed.algo,
        mustChangePassword: false,
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      await this._put("users", updated);
      this.currentUser = updated;
      await this._log("change_password", "user", updated.id, `تغيير كلمة مرور المستخدم ${updated.username}`);
      return true;
    }

    async deleteUser(id) {
      this.assertSuperAdmin("حذف المستخدمين مقتصر على المدير العام فقط");
      const u = (this._cache.users || []).find((x) => x.id === id);
      if (!u) throw new Error("المستخدم غير موجود");
      if (u.id === this.currentUser.id) throw new Error("لا يمكنك حذف حسابك الحالي");
      await this._delete("users", id);
      await this._log("delete_user", "user", id, `حذف حساب: ${u.username}`);
    }

    async saveRole(role) {
      this.assertSuperAdmin("تعديل الأدوار والصلاحيات مقتصر على المدير العام فقط");
      const record = {
        id: role.id || uid("role"),
        name: (role.name || "").trim(),
        isSystem: Boolean(role.isSystem),
        permissions: Array.isArray(role.permissions) ? role.permissions : [],
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      await this._put("roles", record);
      await this._log("save_role", "role", record.id, `تحديث صلاحيات الدور: ${record.name}`);
      return record;
    }

    /* ---------------- Players / Customers ---------------- */
    async savePlayer(data) {
      this.assertPermission("manage_players");
      const isEdit = Boolean(data.id);
      const old = isEdit ? (this._cache.players || []).find((p) => p.id === data.id) : null;
      const totalFee = round2(data.totalFee);
      const paidAmount = round2(data.paidAmount);
      const deferredAmount = round2(Math.max(0, totalFee - paidAmount));

      const record = {
        id: data.id || uid("pl"),
        fullName: (data.fullName || "").trim(),
        phone: (data.phone || "").trim(),
        gender: data.gender || "male",
        branchId: data.branchId,
        systemId: data.systemId,
        subscriptionType: data.subscriptionType || "monthly",
        startDate: data.startDate || todayStr(),
        endDate: data.endDate || daysOffsetStr(30),
        sessionsTotal: Number(data.sessionsTotal || 0),
        sessionsRemaining: data.sessionsRemaining !== undefined ? Number(data.sessionsRemaining) : Number(data.sessionsTotal || 0),
        totalFee,
        paidAmount,
        deferredAmount,
        status: data.status || "active",
        notes: (data.notes || "").trim(),
        createdAt: old ? old.createdAt : nowISO(),
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      if (!record.fullName || !record.phone) throw new Error("اسم اللاعب ورقم الهاتف مطلوبان");
      if (!record.branchId || !record.systemId) throw new Error("الفرع والنظام مطلوبان");

      await this._put("players", record);

      if (!isEdit && paidAmount > 0) {
        await this._put("payments", {
          id: uid("pay"),
          playerId: record.id,
          branchId: record.branchId,
          systemId: record.systemId,
          type: record.subscriptionType === "session" ? "session" : "subscription",
          amount: paidAmount,
          date: record.startDate || todayStr(),
          note: deferredAmount > 0 ? `دفعة أولى (مؤجل ${deferredAmount})` : "سداد كامل للاشتراك",
          createdBy: this.currentUser.id,
          updatedAt: nowISO(),
          syncStatus: "pending"
        });
      }

      await this._log(isEdit ? "update_player" : "create_player", "player", record.id, `${isEdit ? "تعديل" : "تسجيل"} لاعب: ${record.fullName} - فرع ${this.getBranchName(record.branchId)}`);
      return record;
    }

    async deletePlayer(id) {
      this.assertPermission("delete_records");
      const p = (this._cache.players || []).find((x) => x.id === id);
      if (!p) throw new Error("اللاعب غير موجود");
      await this._delete("players", id);
      await this._log("delete_player", "player", id, `حذف اللاعب: ${p.fullName}`);
    }

    async recordAttendance(playerId, note = "") {
      this.assertPermission("record_attendance");
      const player = (this._cache.players || []).find((p) => p.id === playerId);
      if (!player) throw new Error("اللاعب غير موجود");
      if (player.sessionsRemaining <= 0) throw new Error("رصيد الحصص المتبقية صفر — يرجى تجديد الاشتراك");
      const updated = {
        ...player,
        sessionsRemaining: player.sessionsRemaining - 1,
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      await this._put("players", updated);
      const att = await this._put("attendance", {
        id: uid("att"),
        playerId: player.id,
        branchId: player.branchId,
        systemId: player.systemId,
        date: todayStr(),
        note: note || "تسجيل حضور",
        recordedBy: this.currentUser.id,
        updatedAt: nowISO(),
        syncStatus: "pending"
      });
      await this._log("attendance", "player", player.id, `تسجيل حضور اللاعب ${player.fullName} (المتبقي: ${updated.sessionsRemaining})`);
      return { player: updated, attendance: att };
    }

    async recordPayment(playerId, amount, note = "", type = "installment") {
      this.assertPermission("record_payments");
      const amt = round2(amount);
      if (amt <= 0) throw new Error("المبلغ يجب أن يكون أكبر من صفر");
      const player = (this._cache.players || []).find((p) => p.id === playerId);
      if (!player) throw new Error("اللاعب غير موجود");

      const newPaid = round2(player.paidAmount + amt);
      const newDeferred = round2(Math.max(0, player.totalFee - newPaid));
      const updatedPlayer = {
        ...player,
        paidAmount: newPaid,
        deferredAmount: newDeferred,
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      await this._put("players", updatedPlayer);

      const pay = await this._put("payments", {
        id: uid("pay"),
        playerId: player.id,
        branchId: player.branchId,
        systemId: player.systemId,
        type,
        amount: amt,
        date: todayStr(),
        note: note || "تحصيل قسط / دفعة",
        createdBy: this.currentUser.id,
        updatedAt: nowISO(),
        syncStatus: "pending"
      });
      await this._log("payment", "player", player.id, `تحصيل مبلغ ${amt} من ${player.fullName} (المؤجل المتبقي: ${newDeferred})`);
      return { player: updatedPlayer, payment: pay };
    }

    async recordDropInSession({ branchId, systemId, amount, note }) {
      this.assertPermission("record_payments");
      const amt = round2(amount);
      if (amt <= 0) throw new Error("قيمة الحصة يجب أن تكون أكبر من صفر");
      const pay = await this._put("payments", {
        id: uid("pay"),
        playerId: null,
        branchId,
        systemId,
        type: "session",
        amount: amt,
        date: todayStr(),
        note: note || "حصة فردية (زائر)",
        createdBy: this.currentUser.id,
        updatedAt: nowISO(),
        syncStatus: "pending"
      });
      await this._log("dropin_session", "payment", pay.id, `تسجيل حصة فردية بقيمة ${amt} في ${this.getBranchName(branchId)}`);
      return pay;
    }

    /* ---------------- Inventory, Sales & Stocktake ---------------- */
    async saveInventoryItem(data) {
      // STRICT RBAC: Only Super Admin (or manage_inventory explicitly granted)
      if (this.currentUser.roleId !== "super_admin") {
        this.assertPermission("manage_inventory", "تعديل/إضافة أصناف المخزون مقتصر على المدير العام (Super Admin) أو من يملك صلاحية manage_inventory");
      }
      const isEdit = Boolean(data.id);
      const old = isEdit ? (this._cache.inventory || []).find((i) => i.id === data.id) : null;
      const conversionFactor = Math.max(1, Number(data.conversionFactor || 1));
      const stockSaleUnits = data.addCartons
        ? round2((old ? old.stockSaleUnits : 0) + Number(data.addCartons) * conversionFactor)
        : round2(data.stockSaleUnits !== undefined ? data.stockSaleUnits : (old ? old.stockSaleUnits : 0));

      const record = {
        id: data.id || uid("inv"),
        sku: (data.sku || "").trim() || `SKU-${Math.floor(1000 + Math.random() * 9000)}`,
        name: (data.name || "").trim(),
        category: data.category || "مكملات",
        branchId: data.branchId,
        purchaseUnit: data.purchaseUnit || "كرتونة",
        saleUnit: data.saleUnit || "كيس",
        conversionFactor,
        stockSaleUnits,
        lowStockThreshold: Number(data.lowStockThreshold || 5),
        buyPricePerSaleUnit: round2(data.buyPricePerSaleUnit),
        sellPricePerSaleUnit: round2(data.sellPricePerSaleUnit),
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      if (!record.name || !record.branchId) throw new Error("اسم الصنف والفرع مطلوبان");
      await this._put("inventory", record);
      await this._log(isEdit ? "update_inventory" : "create_inventory", "inventory", record.id, `${isEdit ? "تعديل" : "إضافة"} صنف: ${record.name} (الرصيد: ${record.stockSaleUnits} ${record.saleUnit})`);
      return record;
    }

    async deleteInventoryItem(id) {
      this.assertSuperAdmin("حذف أصناف المخزون مقتصر على المدير العام (Super Admin) فقط");
      const item = (this._cache.inventory || []).find((x) => x.id === id);
      if (!item) throw new Error("الصنف غير موجود");
      await this._delete("inventory", id);
      await this._log("delete_inventory", "inventory", id, `حذف الصنف: ${item.name}`);
    }

    async sellProduct(itemId, qty, note = "", date = null) {
      this.assertPermission("sell_products");
      const q = round2(qty);
      if (q <= 0) throw new Error("الكمية يجب أن تكون أكبر من صفر");
      const item = (this._cache.inventory || []).find((i) => i.id === itemId);
      if (!item) throw new Error("الصنف غير موجود");
      if (item.stockSaleUnits < q) throw new Error(`الرصيد غير كافٍ (المتاح: ${item.stockSaleUnits} ${item.saleUnit})`);

      const updatedItem = {
        ...item,
        stockSaleUnits: round2(item.stockSaleUnits - q),
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      await this._put("inventory", updatedItem);

      const totalBuy = round2(q * item.buyPricePerSaleUnit);
      const totalSell = round2(q * item.sellPricePerSaleUnit);
      const profit = round2(totalSell - totalBuy);
      const sale = await this._put("sales", {
        id: uid("sal"),
        itemId: item.id,
        itemName: item.name,
        branchId: item.branchId,
        qty: q,
        buyUnitPrice: item.buyPricePerSaleUnit,
        sellUnitPrice: item.sellPricePerSaleUnit,
        totalBuy,
        totalSell,
        profit,
        date: date || todayStr(),
        note,
        soldBy: this.currentUser.id,
        updatedAt: nowISO(),
        syncStatus: "pending"
      });
      await this._log("sell_product", "inventory", item.id, `بيع ${q} ${item.saleUnit} من ${item.name} بقيمة ${totalSell}`);
      return { item: updatedItem, sale };
    }

    async performStocktake(itemId, actualQty, reason = "", applyAdjustment = false) {
      this.assertPermission("perform_stocktake");
      if (applyAdjustment) {
        this.assertPermission("edit_stocktake", "تطبيق تعديل الرصيد بعد الجرد يتطلب صلاحية تعديل الجرد (Super Admin / مصرح له)");
      }
      const item = (this._cache.inventory || []).find((i) => i.id === itemId);
      if (!item) throw new Error("الصنف غير موجود");
      const actual = round2(actualQty);
      const theoretical = round2(item.stockSaleUnits);
      const diff = round2(actual - theoretical);

      const record = await this._put("stocktakes", {
        id: uid("stk"),
        itemId: item.id,
        itemName: item.name,
        branchId: item.branchId,
        date: todayStr(),
        theoreticalQty: theoretical,
        actualQty: actual,
        diffQty: diff,
        reason: (reason || "").trim() || (diff === 0 ? "مطابق" : "فرق جرد"),
        applied: Boolean(applyAdjustment),
        performedBy: this.currentUser.id,
        performedByName: this.currentUser.fullName,
        updatedAt: nowISO(),
        syncStatus: "pending"
      });

      if (applyAdjustment) {
        await this._put("inventory", {
          ...item,
          stockSaleUnits: actual,
          updatedAt: nowISO(),
          syncStatus: "pending"
        });
      }

      await this._log(
        "stocktake",
        "inventory",
        item.id,
        `جرد يومي للصنف ${item.name}: نظري ${theoretical} / فعلي ${actual} / فرق ${diff} (${record.reason})${applyAdjustment ? " [تم التعديل]" : ""}`
      );
      return record;
    }

    /* ---------------- Expenses ---------------- */
    async saveExpense(data) {
      this.assertPermission("manage_expenses");
      const isEdit = Boolean(data.id);
      const amt = round2(data.amount);
      if (amt <= 0) throw new Error("قيمة المصروف يجب أن تكون أكبر من صفر");
      const record = {
        id: data.id || uid("exp"),
        branchId: data.branchId,
        category: data.category || "أخرى",
        amount: amt,
        date: data.date || todayStr(),
        description: (data.description || "").trim(),
        createdBy: this.currentUser.id,
        updatedAt: nowISO(),
        syncStatus: "pending"
      };
      if (!record.branchId) throw new Error("يرجى اختيار الفرع");
      await this._put("expenses", record);
      await this._log(isEdit ? "update_expense" : "create_expense", "expense", record.id, `${isEdit ? "تعديل" : "إضافة"} مصروف ${record.category}: ${record.amount} (${this.getBranchName(record.branchId)})`);
      return record;
    }

    async deleteExpense(id) {
      this.assertPermission("delete_records");
      const e = (this._cache.expenses || []).find((x) => x.id === id);
      if (!e) throw new Error("المصروف غير موجود");
      await this._delete("expenses", id);
      await this._log("delete_expense", "expense", id, `حذف مصروف ${e.category}: ${e.amount}`);
    }

    /* ---------------- Analytics, Financial Reports & Product Profitability ---------------- */
    getPeriodRange(periodKey) {
      const today = todayStr();
      const d = new Date();
      if (periodKey === "daily") return { from: today, to: today };
      if (periodKey === "weekly") {
        const f = new Date(d); f.setDate(d.getDate() - 6);
        return { from: f.toISOString().slice(0, 10), to: today };
      }
      if (periodKey === "monthly") {
        const f = new Date(d.getFullYear(), d.getMonth(), 1);
        return { from: f.toISOString().slice(0, 10), to: today };
      }
      if (periodKey === "yearly") {
        return { from: `${d.getFullYear()}-01-01`, to: today };
      }
      return { from: "2000-01-01", to: "2099-12-31" };
    }

    _inRange(dateStr, from, to) {
      if (!dateStr) return false;
      const d = dateStr.slice(0, 10);
      return (!from || d >= from) && (!to || d <= to);
    }

    computeFinancialReport({ fromDate, toDate, branchId = "all" } = {}) {
      const branches = this.getBranches();
      const targetBranches = branchId && branchId !== "all"
        ? branches.filter((b) => b.id === branchId)
        : branches;

      const payments = (this._cache.payments || []).filter((p) => this._inRange(p.date, fromDate, toDate));
      const sales = (this._cache.sales || []).filter((s) => this._inRange(s.date, fromDate, toDate));
      const expenses = (this._cache.expenses || []).filter((e) => this._inRange(e.date, fromDate, toDate));
      const players = this._cache.players || [];

      const byBranch = targetBranches.map((b) => {
        const bp = payments.filter((p) => p.branchId === b.id);
        const bs = sales.filter((s) => s.branchId === b.id);
        const be = expenses.filter((e) => e.branchId === b.id);
        const bpl = players.filter((pl) => pl.branchId === b.id);

        const subscriptions = round2(bp.filter((p) => p.type === "subscription" || p.type === "installment").reduce((a, x) => a + x.amount, 0));
        const sessions = round2(bp.filter((p) => p.type === "session").reduce((a, x) => a + x.amount, 0));
        const productRevenue = round2(bs.reduce((a, x) => a + x.totalSell, 0));
        const productCost = round2(bs.reduce((a, x) => a + x.totalBuy, 0));
        const productProfit = round2(productRevenue - productCost);
        const totalRevenue = round2(subscriptions + sessions + productRevenue);
        const totalExpenses = round2(be.reduce((a, x) => a + x.amount, 0));
        const netCashflow = round2(totalRevenue - totalExpenses);
        const deferredTotal = round2(bpl.reduce((a, x) => a + (x.deferredAmount || 0), 0));

        const expenseBreakdown = {};
        be.forEach((e) => {
          expenseBreakdown[e.category] = round2((expenseBreakdown[e.category] || 0) + e.amount);
        });

        return {
          branchId: b.id,
          branchName: b.name,
          subscriptions,
          sessions,
          productRevenue,
          productCost,
          productProfit,
          totalRevenue,
          totalExpenses,
          netCashflow,
          deferredTotal,
          expenseBreakdown
        };
      });

      const totals = byBranch.reduce((acc, row) => {
        acc.subscriptions = round2(acc.subscriptions + row.subscriptions);
        acc.sessions = round2(acc.sessions + row.sessions);
        acc.productRevenue = round2(acc.productRevenue + row.productRevenue);
        acc.productCost = round2(acc.productCost + row.productCost);
        acc.productProfit = round2(acc.productProfit + row.productProfit);
        acc.totalRevenue = round2(acc.totalRevenue + row.totalRevenue);
        acc.totalExpenses = round2(acc.totalExpenses + row.totalExpenses);
        acc.netCashflow = round2(acc.netCashflow + row.netCashflow);
        acc.deferredTotal = round2(acc.deferredTotal + row.deferredTotal);
        Object.entries(row.expenseBreakdown).forEach(([cat, val]) => {
          acc.expenseBreakdown[cat] = round2((acc.expenseBreakdown[cat] || 0) + val);
        });
        return acc;
      }, {
        subscriptions: 0, sessions: 0, productRevenue: 0, productCost: 0, productProfit: 0,
        totalRevenue: 0, totalExpenses: 0, netCashflow: 0, deferredTotal: 0, expenseBreakdown: {}
      });

      return { fromDate, toDate, branchId, byBranch, totals };
    }

    computeProductProfitability({ fromDate, toDate, branchId = "all" } = {}) {
      const items = (this._cache.inventory || []).filter((i) => branchId === "all" || i.branchId === branchId);
      const sales = (this._cache.sales || []).filter((s) => {
        const branchOk = branchId === "all" || s.branchId === branchId;
        return branchOk && this._inRange(s.date, fromDate, toDate);
      });

      const rows = items.map((item) => {
        const itemSales = sales.filter((s) => s.itemId === item.id);
        const qtySold = round2(itemSales.reduce((a, x) => a + x.qty, 0));
        const totalRevenue = round2(itemSales.reduce((a, x) => a + x.totalSell, 0));
        const totalCost = round2(itemSales.reduce((a, x) => a + x.totalBuy, 0));
        const totalProfit = round2(totalRevenue - totalCost);
        const unitProfit = round2(item.sellPricePerSaleUnit - item.buyPricePerSaleUnit);
        const marginPct = item.sellPricePerSaleUnit > 0
          ? round2((unitProfit / item.sellPricePerSaleUnit) * 100)
          : 0;
        const realizedMarginPct = totalRevenue > 0 ? round2((totalProfit / totalRevenue) * 100) : marginPct;

        return {
          id: item.id,
          sku: item.sku,
          name: item.name,
          category: item.category,
          branchId: item.branchId,
          branchName: this.getBranchName(item.branchId),
          saleUnit: item.saleUnit,
          stockSaleUnits: item.stockSaleUnits,
          buyPrice: item.buyPricePerSaleUnit,
          sellPrice: item.sellPricePerSaleUnit,
          unitProfit,
          marginPct,
          qtySold,
          totalRevenue,
          totalCost,
          totalProfit,
          realizedMarginPct
        };
      });

      const summary = rows.reduce((acc, r) => {
        acc.qtySold = round2(acc.qtySold + r.qtySold);
        acc.totalRevenue = round2(acc.totalRevenue + r.totalRevenue);
        acc.totalCost = round2(acc.totalCost + r.totalCost);
        acc.totalProfit = round2(acc.totalProfit + r.totalProfit);
        return acc;
      }, { qtySold: 0, totalRevenue: 0, totalCost: 0, totalProfit: 0 });
      summary.avgMarginPct = summary.totalRevenue > 0
        ? round2((summary.totalProfit / summary.totalRevenue) * 100)
        : 0;

      return { fromDate, toDate, branchId, rows, summary };
    }


    /* ---------------- Cashier POS & Super Admin Daily Journal ---------------- */
    async checkoutCashierTransaction({ branchId, customerName = "", playerId = null, items = [], amountPaid = 0, paymentMethod = "cash", note = "" }) {
      this.assertPermission("use_cashier", "ليس لديك صلاحية استخدام الكاشير");
      if (!branchId) throw new Error("يرجى اختيار الفرع");
      if (!Array.isArray(items) || items.length === 0) throw new Error("سلة الكاشير فارغة — أضف خدمة أو منتجاً أولاً");

      let totalAmount = 0;
      const receiptItems = [];
      const lowStockAlerts = [];
      const today = todayStr();

      // Calculate total first and validate stock
      for (const it of items) {
        const qty = Math.max(1, Number(it.qty || 1));
        const unitPrice = round2(it.unitPrice || 0);
        if (it.kind === "product") {
          const inv = (this._cache.inventory || []).find((x) => x.id === it.itemId);
          if (!inv) throw new Error(`الصنف غير موجود: ${it.label}`);
          if (inv.stockSaleUnits < qty) {
            throw new Error(`الرصيد غير كافٍ للصنف "${inv.name}" (المتاح: ${inv.stockSaleUnits} ${inv.saleUnit})`);
          }
        }
        const lineTotal = round2(unitPrice * qty);
        totalAmount = round2(totalAmount + lineTotal);
      }

      const paid = round2(amountPaid);
      const changeDue = round2(paid - totalAmount);
      if (paid < totalAmount && paymentMethod === "cash") {
        // Allow partial only if clearly noted, otherwise warn
        throw new Error(`المبلغ المدفوع (${paid}) أقل من المطلوب (${totalAmount})`);
      }

      // Process each item into respective stores
      for (const it of items) {
        const qty = Math.max(1, Number(it.qty || 1));
        const unitPrice = round2(it.unitPrice || 0);
        const lineTotal = round2(unitPrice * qty);

        if (it.kind === "existing_checkin") {
          if (!it.playerId) throw new Error("يرجى اختيار اللاعب المشترك");
          const pl = (this._cache.players || []).find((p) => p.id === it.playerId);
          if (!pl) throw new Error("اللاعب غير موجود");
          if (pl.sessionsRemaining <= 0) throw new Error(`رصيد حصص "${pl.fullName}" صفر`);
          const updatedPl = {
            ...pl,
            sessionsRemaining: pl.sessionsRemaining - 1,
            updatedAt: nowISO(),
            syncStatus: "pending"
          };
          await this._put("players", updatedPl);
          await this._put("attendance", {
            id: uid("att"),
            playerId: pl.id,
            branchId,
            systemId: pl.systemId,
            date: today,
            note: `حضور من الكاشير — ${pl.fullName}`,
            recordedBy: this.currentUser.id,
            updatedAt: nowISO(),
            syncStatus: "pending"
          });
          receiptItems.push({ kind: it.kind, label: it.label || `حضور اشتراك: ${pl.fullName}`, qty: 1, unitPrice: 0, lineTotal: 0, remainingAfter: updatedPl.sessionsRemaining });
        } else if (it.kind === "dropin_session") {
          await this._put("payments", {
            id: uid("pay"),
            playerId: playerId || null,
            branchId,
            systemId: it.systemId || null,
            type: "session",
            amount: lineTotal,
            date: today,
            note: `${customerName ? customerName + " - " : ""}${it.label}`,
            createdBy: this.currentUser.id,
            updatedAt: nowISO(),
            syncStatus: "pending"
          });
          receiptItems.push({ kind: it.kind, label: it.label, qty, unitPrice, lineTotal, systemId: it.systemId || null });
        } else if (it.kind === "new_subscription") {
          const sys = (this._cache.systems || []).find((s) => s.id === it.systemId);
          const subType = it.subscriptionType || "monthly";
          const subMeta = SUBSCRIPTION_TYPES.find((t) => t.key === subType) || SUBSCRIPTION_TYPES[0];
          const sessions = sys ? (sys.sessionsLimit[subType] || subMeta.defaultSessions) : subMeta.defaultSessions;
          const endDate = daysOffsetStr(subMeta.days || 30);
          const newPlayer = await this._put("players", {
            id: uid("pl"),
            fullName: (customerName || it.customerName || "عميل جديد").trim(),
            phone: (it.phone || "0000000000").trim(),
            gender: it.gender || "male",
            branchId,
            systemId: it.systemId,
            subscriptionType: subType,
            startDate: today,
            endDate,
            sessionsTotal: sessions,
            sessionsRemaining: sessions,
            totalFee: lineTotal,
            paidAmount: lineTotal,
            deferredAmount: 0,
            status: "active",
            notes: `تم التسجيل من الكاشير`,
            createdAt: nowISO(),
            updatedAt: nowISO(),
            syncStatus: "pending"
          });
          await this._put("payments", {
            id: uid("pay"),
            playerId: newPlayer.id,
            branchId,
            systemId: it.systemId,
            type: "subscription",
            amount: lineTotal,
            date: today,
            note: `اشتراك جديد من الكاشير: ${newPlayer.fullName} (${subMeta.label})`,
            createdBy: this.currentUser.id,
            updatedAt: nowISO(),
            syncStatus: "pending"
          });
          receiptItems.push({ kind: it.kind, label: it.label, qty: 1, unitPrice, lineTotal, playerId: newPlayer.id });
        } else if (it.kind === "product") {
          const inv = (this._cache.inventory || []).find((x) => x.id === it.itemId);
          const newStock = round2(inv.stockSaleUnits - qty);
          await this._put("inventory", {
            ...inv,
            stockSaleUnits: newStock,
            updatedAt: nowISO(),
            syncStatus: "pending"
          });
          const totalBuy = round2(qty * inv.buyPricePerSaleUnit);
          const profit = round2(lineTotal - totalBuy);
          await this._put("sales", {
            id: uid("sal"),
            itemId: inv.id,
            itemName: inv.name,
            branchId,
            qty,
            buyUnitPrice: inv.buyPricePerSaleUnit,
            sellUnitPrice: unitPrice,
            totalBuy,
            totalSell: lineTotal,
            profit,
            date: today,
            note: `كاشير${customerName ? " - " + customerName : ""}`,
            soldBy: this.currentUser.id,
            updatedAt: nowISO(),
            syncStatus: "pending"
          });
          if (newStock <= inv.lowStockThreshold) {
            lowStockAlerts.push({ id: inv.id, name: inv.name, remaining: newStock, unit: inv.saleUnit, threshold: inv.lowStockThreshold });
          }
          receiptItems.push({ kind: it.kind, label: inv.name, qty, unitPrice, lineTotal, itemId: inv.id });
        }
      }

      const tx = await this._put("posTransactions", {
        id: uid("pos"),
        date: today,
        time: new Date().toTimeString().slice(0, 8),
        branchId,
        branchName: this.getBranchName(branchId),
        customerName: (customerName || "عميل نقدي").trim(),
        items: receiptItems,
        totalAmount,
        amountPaid: paid,
        changeDue: Math.max(0, changeDue),
        paymentMethod,
        note: (note || "").trim(),
        cashierId: this.currentUser.id,
        cashierName: this.currentUser.fullName,
        createdAt: nowISO(),
        updatedAt: nowISO(),
        syncStatus: "pending"
      });

      await this._log(
        "cashier_checkout",
        "posTransaction",
        tx.id,
        `إيصال كاشير #${tx.id.slice(-5)} (${tx.branchName}) - ${tx.customerName}: مطلوب ${totalAmount} / مدفوع ${paid} / باقي ${tx.changeDue}`
      );

      return { transaction: tx, lowStockAlerts };
    }

    getSuperAdminDailyJournal({ date = null, branchId = "all" } = {}) {
      this.assertSuperAdmin("داشبورد اليومية متاح للمدير العام (Super Admin) فقط");
      const targetDate = date || todayStr();
      const branches = this.getBranches();
      const targetBranches = branchId && branchId !== "all"
        ? branches.filter((b) => b.id === branchId)
        : branches;

      const txs = (this._cache.posTransactions || []).filter((t) => t.date === targetDate);
      const payments = (this._cache.payments || []).filter((p) => p.date === targetDate);
      const sales = (this._cache.sales || []).filter((s) => s.date === targetDate);
      const attendance = (this._cache.attendance || []).filter((a) => a.date === targetDate);

      const byBranch = targetBranches.map((b) => {
        const bt = txs.filter((t) => t.branchId === b.id);
        const bp = payments.filter((p) => p.branchId === b.id);
        const bs = sales.filter((s) => s.branchId === b.id);
        const ba = attendance.filter((a) => a.branchId === b.id);

        const sessionsCount = bp.filter((p) => p.type === "session").length;
        const sessionsRev = round2(bp.filter((p) => p.type === "session").reduce((a, x) => a + x.amount, 0));
        const subsRev = round2(bp.filter((p) => p.type === "subscription" || p.type === "installment").reduce((a, x) => a + x.amount, 0));
        const salesRev = round2(bs.reduce((a, x) => a + x.totalSell, 0));
        const salesProfit = round2(bs.reduce((a, x) => a + x.profit, 0));
        const totalRev = round2(sessionsRev + subsRev + salesRev);
        const totalPaidPOS = round2(bt.reduce((a, x) => a + x.amountPaid, 0));
        const totalChangePOS = round2(bt.reduce((a, x) => a + x.changeDue, 0));

        return {
          branchId: b.id,
          branchName: b.name,
          txCount: bt.length,
          checkinsCount: ba.length,
          sessionsCount,
          sessionsRev,
          subsRev,
          salesRev,
          salesProfit,
          totalRev,
          totalPaidPOS,
          totalChangePOS
        };
      });

      const totals = byBranch.reduce((acc, r) => {
        acc.txCount += r.txCount;
        acc.checkinsCount += r.checkinsCount;
        acc.sessionsCount += r.sessionsCount;
        acc.sessionsRev = round2(acc.sessionsRev + r.sessionsRev);
        acc.subsRev = round2(acc.subsRev + r.subsRev);
        acc.salesRev = round2(acc.salesRev + r.salesRev);
        acc.salesProfit = round2(acc.salesProfit + r.salesProfit);
        acc.totalRev = round2(acc.totalRev + r.totalRev);
        acc.totalPaidPOS = round2(acc.totalPaidPOS + r.totalPaidPOS);
        acc.totalChangePOS = round2(acc.totalChangePOS + r.totalChangePOS);
        return acc;
      }, { txCount: 0, checkinsCount: 0, sessionsCount: 0, sessionsRev: 0, subsRev: 0, salesRev: 0, salesProfit: 0, totalRev: 0, totalPaidPOS: 0, totalChangePOS: 0 });

      const filteredTxs = branchId === "all" ? txs : txs.filter((t) => t.branchId === branchId);
      const filteredSales = branchId === "all" ? sales : sales.filter((s) => s.branchId === branchId);
      const filteredPayments = branchId === "all" ? payments : payments.filter((p) => p.branchId === branchId);

      return {
        date: targetDate,
        branchId,
        byBranch,
        totals,
        transactions: filteredTxs.slice().reverse(),
        sales: filteredSales.slice().reverse(),
        payments: filteredPayments.slice().reverse()
      };
    }

    exportDailyJournalCSV(journal) {
      this.assertSuperAdmin("تصدير اليومية متاح للمدير العام فقط");
      const headers = ["الوقت", "الفرع", "العميل", "الكاشير", "التفاصيل", "المطلوب", "المدفوع", "الباقي", "طريقة الدفع"];
      const rows = journal.transactions.map((t) => [
        t.time || t.date,
        this.getBranchName(t.branchId),
        t.customerName,
        t.cashierName,
        (t.items || []).map((i) => `${i.label} ×${i.qty}`).join(" | "),
        t.totalAmount,
        t.amountPaid,
        t.changeDue,
        t.paymentMethod
      ]);
      return buildCSV(headers, rows);
    }

    /* ---------------- Exports (JSON, CSV UTF-8 BOM, Query/Qwery) ---------------- */
    exportFullSnapshotJSON() {
      this.assertPermission("export_data");
      const data = {};
      STORES.forEach((s) => { data[s] = this.getAll(s); });
      return {
        appName: this.getGymName(),
        schemaVersion: SCHEMA_VERSION,
        exportedAt: nowISO(),
        managerAccount: this.cloud.getStatus().managerAccountEmail,
        data
      };
    }

    exportAccountsSyncJSON() {
      this.assertPermission("manage_users");
      return {
        bundleType: "energy-gym-accounts-sync",
        schemaVersion: SCHEMA_VERSION,
        exportedAt: nowISO(),
        gymName: this.getGymName(),
        roles: this.getAll("roles"),
        branches: this.getAll("branches"),
        users: this.getAll("users")
      };
    }

    async importAccountsSyncJSON(bundle) {
      if (!bundle || bundle.bundleType !== "energy-gym-accounts-sync" || !Array.isArray(bundle.users)) {
        throw new Error("ملف مزامنة الحسابات غير صالح");
      }
      let imported = 0;
      for (const u of bundle.users) {
        const existing = (this._cache.users || []).find((x) => x.id === u.id || x.username === u.username);
        if (!existing || (u.updatedAt && u.updatedAt >= (existing.updatedAt || ""))) {
          await this._put("users", { ...u, syncStatus: "synced" });
          imported++;
        }
      }
      if (Array.isArray(bundle.roles)) {
        for (const r of bundle.roles) {
          await this._put("roles", { ...r, syncStatus: "synced" });
        }
      }
      if (Array.isArray(bundle.branches)) {
        for (const b of bundle.branches) {
          const ex = (this._cache.branches || []).find((x) => x.id === b.id);
          if (!ex) await this._put("branches", { ...b, syncStatus: "synced" });
        }
      }
      return { imported };
    }

    exportPlayersJSON() {
      this.assertPermission("export_data");
      const players = this.getAll("players").map((p) => ({
        ...p,
        branchName: this.getBranchName(p.branchId),
        systemName: this.getSystemName(p.systemId)
      }));
      return {
        appName: this.getGymName(),
        entity: "customers",
        schemaVersion: SCHEMA_VERSION,
        updatedAt: nowISO(),
        count: players.length,
        customers: players
      };
    }

    exportPlayersCSV() {
      this.assertPermission("export_data");
      const headers = [
        "المعرف", "اسم اللاعب", "الهاتف", "النوع", "الفرع", "النظام", "نوع الاشتراك",
        "تاريخ البداية", "تاريخ النهاية", "إجمالي الحصص", "الحصص المتبقية",
        "إجمالي الرسوم", "المدفوع", "المؤجل", "الحالة", "حالة المزامنة", "آخر تحديث"
      ];
      const rows = this.getAll("players").map((p) => [
        p.id, p.fullName, p.phone, p.gender === "female" ? "سيدة" : "شاب",
        this.getBranchName(p.branchId), this.getSystemName(p.systemId), p.subscriptionType,
        p.startDate, p.endDate, p.sessionsTotal, p.sessionsRemaining,
        p.totalFee, p.paidAmount, p.deferredAmount, p.status, p.syncStatus || "pending", p.updatedAt
      ]);
      return buildCSV(headers, rows);
    }

    exportQueryCompatiblePackage() {
      this.assertPermission("export_data");
      const customers = this.getAll("players").map((p) => ({
        customer_id: p.id,
        full_name: p.fullName,
        phone_number: p.phone,
        gender: p.gender,
        branch_id: p.branchId,
        branch_name: this.getBranchName(p.branchId),
        system_id: p.systemId,
        system_name: this.getSystemName(p.systemId),
        plan_type: p.subscriptionType,
        start_date: p.startDate,
        end_date: p.endDate,
        sessions_total: p.sessionsTotal,
        sessions_remaining: p.sessionsRemaining,
        total_fee: p.totalFee,
        paid_amount: p.paidAmount,
        due_amount: p.deferredAmount,
        membership_status: p.status,
        sync_status: p.syncStatus || "pending",
        updated_at: p.updatedAt
      }));
      return {
        fieldMapping: QUERY_FIELD_MAPPING,
        exportedAt: nowISO(),
        gymName: this.getGymName(),
        records: customers
      };
    }

    exportFinancialReportCSV(report) {
      this.assertPermission("export_data");
      const headers = [
        "الفرع", "اشتراكات", "حصص", "مبيعات منتجات", "تكلفة منتجات", "ربح منتجات",
        "إجمالي الإيرادات", "إجمالي المصروفات", "صافي التدفق النقدي", "المبالغ المؤجلة"
      ];
      const rows = report.byBranch.map((r) => [
        r.branchName, r.subscriptions, r.sessions, r.productRevenue, r.productCost,
        r.productProfit, r.totalRevenue, r.totalExpenses, r.netCashflow, r.deferredTotal
      ]);
      rows.push([
        "الإجمالي", report.totals.subscriptions, report.totals.sessions,
        report.totals.productRevenue, report.totals.productCost, report.totals.productProfit,
        report.totals.totalRevenue, report.totals.totalExpenses, report.totals.netCashflow, report.totals.deferredTotal
      ]);
      return buildCSV(headers, rows);
    }

    exportProfitabilityCSV(profReport) {
      this.assertPermission("export_data");
      const headers = [
        "SKU", "اسم الصنف", "الفئة", "الفرع", "الرصيد الحالي", "الوحدة",
        "سعر الشراء", "سعر البيع", "ربح الوحدة", "هامش الربح %",
        "الكمية المباعة", "إجمالي المبيعات", "إجمالي التكلفة", "صافي الربح"
      ];
      const rows = profReport.rows.map((r) => [
        r.sku, r.name, r.category, r.branchName, r.stockSaleUnits, r.saleUnit,
        r.buyPrice, r.sellPrice, r.unitProfit, r.marginPct,
        r.qtySold, r.totalRevenue, r.totalCost, r.totalProfit
      ]);
      return buildCSV(headers, rows);
    }

    /* ---------------- Import JSON (Replace or Smart Merge by updatedAt) ---------------- */
    async importSnapshotJSON(snapshot, mode = "merge") {
      this.assertPermission("manage_sync");
      if (!snapshot || !snapshot.schemaVersion || !snapshot.data) {
        throw new Error("ملف الاستيراد غير صالح أو ينقصه schemaVersion");
      }
      if (snapshot.schemaVersion.split(".")[0] !== SCHEMA_VERSION.split(".")[0]) {
        throw new Error(`إصدار المخطط (${snapshot.schemaVersion}) غير متوافق مع الإصدار الحالي (${SCHEMA_VERSION})`);
      }

      const changelog = { mode, added: 0, updated: 0, skipped: 0, conflicts: 0 };

      if (mode === "replace") {
        for (const store of STORES) {
          if (Array.isArray(snapshot.data[store])) {
            await this.storage.clearStore(store);
            await this.storage.bulkPut(store, snapshot.data[store]);
            changelog.updated += snapshot.data[store].length;
          }
        }
        await this._loadAllIntoCache();
      } else {
        for (const store of STORES) {
          const incomingList = snapshot.data[store];
          if (!Array.isArray(incomingList)) continue;
          const localMap = new Map((this._cache[store] || []).map((x) => [x.id, x]));
          for (const inc of incomingList) {
            const loc = localMap.get(inc.id);
            if (!loc) {
              await this._put(store, { ...inc, syncStatus: "synced" });
              changelog.added++;
            } else {
              const incT = Date.parse(inc.updatedAt || 0);
              const locT = Date.parse(loc.updatedAt || 0);
              if (incT > locT) {
                await this._put(store, { ...inc, syncStatus: "synced" });
                changelog.updated++;
              } else if (incT < locT) {
                changelog.skipped++;
              } else if (JSON.stringify(inc) !== JSON.stringify(loc)) {
                changelog.conflicts++;
                await this._put("syncConflicts", {
                  id: uid("cnf"),
                  store,
                  recordId: inc.id,
                  localUpdatedAt: loc.updatedAt,
                  remoteUpdatedAt: inc.updatedAt,
                  localSnapshot: loc,
                  remoteSnapshot: inc,
                  resolved: false,
                  createdAt: nowISO(),
                  updatedAt: nowISO(),
                  syncStatus: "conflict"
                });
              } else {
                changelog.skipped++;
              }
            }
          }
        }
      }

      await this._log("import_json", "sync", snapshot.schemaVersion, `استيراد بيانات (${mode}): إضافة ${changelog.added}، تحديث ${changelog.updated}، تخطي ${changelog.skipped}، تعارضات ${changelog.conflicts}`);
      return changelog;
    }

    /* ---------------- Sync Status & Cloud Config ---------------- */
    getSyncSummary() {
      let pendingCount = 0;
      let conflictCount = (this._cache.syncConflicts || []).filter((c) => !c.resolved).length;
      ["users", "branches", "shifts", "systems", "players", "payments", "inventory", "sales", "stocktakes", "expenses", "posTransactions"].forEach((s) => {
        pendingCount += (this._cache[s] || []).filter((x) => x.syncStatus === "pending").length;
      });
      return {
        ...this.cloud.getStatus(),
        pendingCount,
        conflictCount,
        schemaVersion: SCHEMA_VERSION,
        online: typeof navigator !== "undefined" ? navigator.onLine : true
      };
    }

    async saveSyncConfig(config) {
      this.assertSuperAdmin("إعدادات المزامنة السحابية مقتصرة على المدير العام فقط");
      const res = await this.cloud.connect(config);
      await this._put("settings", {
        id: "sync_config",
        value: this.cloud.config,
        updatedAt: nowISO(),
        syncStatus: "synced"
      });
      await this._log("update_sync_config", "settings", "sync_config", `تحديث إعدادات المزامنة السحابية (${this.cloud.config.managerAccountEmail || "Offline-First"})`);
      return res;
    }

    async triggerCloudSync() {
      this.assertPermission("manage_sync");
      const snapshot = this.exportFullSnapshotJSON();
      const pushRes = await this.cloud.pushSnapshot(snapshot);
      if (pushRes.ok) {
        await this._put("settings", {
          id: "sync_config",
          value: this.cloud.config,
          updatedAt: nowISO(),
          syncStatus: "synced"
        });
      }
      return pushRes;
    }

    async resetDemoData() {
      this.assertSuperAdmin("إعادة ضبط النظام مقتصرة على المدير العام فقط");
      for (const store of STORES) {
        await this.storage.clearStore(store);
      }
      await this._seedInitialData();
      await this._loadAllIntoCache();
      this.currentUser = (this._cache.users || []).find((u) => u.id === "user_super_admin") || null;
      return true;
    }
  }

  /* --------------------------------------------------------------------------
   * Export to global scope
   * -------------------------------------------------------------------------- */
  const storageAdapter = new IndexedDBStorageAdapter();
  const driveSyncAdapter = new DriveSyncAdapter();
  const core = new EnergyGymCoreEngine(storageAdapter, driveSyncAdapter);

  global.EnergyGymConstants = {
    SCHEMA_VERSION,
    PERMISSIONS,
    EXPENSE_CATEGORIES,
    INVENTORY_CATEGORIES,
    SUBSCRIPTION_TYPES,
    DAYS_OF_WEEK,
    QUERY_FIELD_MAPPING
  };
  global.EnergyGymCore = core;
  global.EnergyGymCrypto = CryptoService;
  global.EnergyGymStorageAdapter = StorageAdapter;
  global.EnergyGymCloudSyncProvider = CloudSyncProvider;
  global.EnergyGymDriveSyncAdapter = DriveSyncAdapter;
})(window);
