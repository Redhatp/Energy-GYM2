/* ============================================================================
 * Energy GYM PWA - UI Application Layer (app.js)
 * Connects strictly to window.EnergyGymCore (zero direct IndexedDB access)
 * ============================================================================ */
(function () {
  "use strict";

  const core = window.EnergyGymCore;
  const C = window.EnergyGymConstants;

  const state = {
    view: "dashboard",
    globalBranch: "all",
    reportPeriod: "monthly",
    reportFrom: "",
    reportTo: "",
    profitFrom: "",
    profitTo: "",
    profitBranch: "all",
    playerSearch: "",
    playerStatusFilter: "all",
    expenseCategoryFilter: "all",
    auditSearch: "",
    dailyDate: new Date().toISOString().slice(0, 10),
    dailyBranch: "all",
    cashierBranch: "",
    cashierCustomerName: "",
    cashierCart: [],
    cashierPaid: "",
    cashierMethod: "cash",
    cashierNote: "",
    cashierProductSearch: "",
    deferredInstallPrompt: null
  };

  const NAV_ITEMS = [
    { id: "dashboard", label: "لوحة التحكم", icon: "📊" },
    { id: "cashier", label: "الكاشير (اليومية)", icon: "🧾", perm: "use_cashier" },
    { id: "daily_journal", label: "يومية المدير العام", icon: "🛡️", superOnly: true },
    { id: "players", label: "اللاعبون والاشتراكات", icon: "👥", perm: "manage_players" },
    { id: "branches", label: "الفروع والشيفتات", icon: "🏢" },
    { id: "systems", label: "أنظمة الجيم", icon: "🏋️" },
    { id: "inventory", label: "المخزون والجرد اليومي", icon: "📦" },
    { id: "profitability", label: "داشبورد أرباح المنتجات", icon: "💹", perm: "view_reports" },
    { id: "expenses", label: "المصروفات والتقارير", icon: "💰", perm: "view_reports" },
    { id: "users", label: "المستخدمون والصلاحيات", icon: "🔐", perm: "manage_users" },
    { id: "audit", label: "سجل التدقيق", icon: "📝" },
    { id: "settings", label: "الإعدادات والمزامنة", icon: "☁️" }
  ];

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtNum(n) {
    return Number(n || 0).toLocaleString("ar-EG", { maximumFractionDigits: 2 });
  }

  function fmtDate(iso) {
    if (!iso) return "-";
    return String(iso).slice(0, 10);
  }

  function toast(msg, type = "info") {
    const c = document.getElementById("toast-container");
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    c.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  function downloadFile(filename, content, mime = "application/json;charset=utf-8") {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openModal(title, bodyHTML, footerHTML = "") {
    const root = document.getElementById("modal-root");
    root.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="card-title">${esc(title)}</h3>
          <button type="button" class="btn btn-secondary btn-sm" id="modal-close-x">✕</button>
        </div>
        <div class="modal-body">${bodyHTML}</div>
        ${footerHTML ? `<div class="modal-footer">${footerHTML}</div>` : ""}
      </div>
    `;
    root.classList.remove("hidden");
    root.querySelector("#modal-close-x").onclick = closeModal;
    root.onclick = (e) => { if (e.target === root) closeModal(); };
  }

  function closeModal() {
    const root = document.getElementById("modal-root");
    root.classList.add("hidden");
    root.innerHTML = "";
  }

  function safeRun(fn) {
    return async (...args) => {
      try {
        await fn(...args);
      } catch (err) {
        toast(err.message || "حدث خطأ غير متوقع", "danger");
      }
    };
  }

  function syncGymBranding() {
    const name = core.getGymName();
    document.title = `${name} - إدارة سلسلة الأندية الرياضية`;
    const l = document.getElementById("login-gym-name");
    const s = document.getElementById("sidebar-gym-name");
    if (l) l.textContent = name;
    if (s) s.textContent = name;
  }

  function populateGlobalBranchFilter() {
    const sel = document.getElementById("global-branch-filter");
    const branches = core.getBranches();
    sel.innerHTML = `<option value="all">كل الفروع (${branches.length})</option>` +
      branches.map((b) => `<option value="${esc(b.id)}" ${state.globalBranch === b.id ? "selected" : ""}>${esc(b.name)}${b.active ? "" : " (معطّل)"}</option>`).join("");
  }

  function renderNav() {
    const nav = document.getElementById("nav-list");
    nav.innerHTML = NAV_ITEMS.filter((item) => (!item.superOnly || core.currentUser?.roleId === "super_admin") && (!item.perm || core.hasPermission(item.perm))).map((item) => `
      <button type="button" class="nav-item ${state.view === item.id ? "active" : ""}" data-view="${item.id}">
        <span>${item.icon}</span>
        <span>${esc(item.label)}</span>
      </button>
    `).join("");
    nav.querySelectorAll(".nav-item").forEach((btn) => {
      btn.onclick = () => {
        state.view = btn.dataset.view;
        document.getElementById("sidebar").classList.remove("open");
        document.getElementById("sidebar-overlay").classList.remove("open");
        renderApp();
      };
    });
  }

  function updateNetworkBadge() {
    const badge = document.getElementById("network-status");
    if (!badge) return;
    if (navigator.onLine) {
      badge.className = "badge badge-success";
      badge.textContent = "أونلاين (تخزين محلي)";
    } else {
      badge.className = "badge badge-warning";
      badge.textContent = "وضع Offline";
    }
  }

  function renderApp() {
    syncGymBranding();
    populateGlobalBranchFilter();
    renderNav();
    const userBadge = document.getElementById("sidebar-user-badge");
    if (userBadge && core.currentUser) {
      userBadge.textContent = `${core.currentUser.fullName} • ${core.getRoleName(core.currentUser.roleId)}`;
    }
    const navMeta = NAV_ITEMS.find((n) => n.id === state.view);
    document.getElementById("page-title").textContent = navMeta ? navMeta.label : core.getGymName();

    const syncSum = core.getSyncSummary();
    const syncBtn = document.getElementById("quick-sync-status-btn");
    if (syncBtn) syncBtn.textContent = `مزامنة (${syncSum.pendingCount} معلّق)`;

    const content = document.getElementById("main-content");
    switch (state.view) {
      case "dashboard": renderDashboard(content); break;
      case "cashier": renderCashier(content); break;
      case "daily_journal": renderDailyJournal(content); break;
      case "players": renderPlayers(content); break;
      case "branches": renderBranches(content); break;
      case "systems": renderSystems(content); break;
      case "inventory": renderInventory(content); break;
      case "profitability": renderProfitability(content); break;
      case "expenses": renderExpenses(content); break;
      case "users": renderUsers(content); break;
      case "audit": renderAudit(content); break;
      case "settings": renderSettings(content); break;
      default: renderDashboard(content);
    }
  }

  /* --------------------------------------------------------------------------
   * 1. Dashboard View
   * -------------------------------------------------------------------------- */
  function renderDashboard(el) {
    const range = core.getPeriodRange("monthly");
    const fin = core.computeFinancialReport({ fromDate: range.from, toDate: range.to, branchId: state.globalBranch });
    const players = core.getAll("players").filter((p) => state.globalBranch === "all" || p.branchId === state.globalBranch);
    const activePlayers = players.filter((p) => p.status === "active").length;
    const lowStock = core.getAll("inventory").filter((i) => (state.globalBranch === "all" || i.branchId === state.globalBranch) && i.stockSaleUnits <= i.lowStockThreshold);
    const pendingWarn = core.currentUser?.mustChangePassword
      ? `<div class="notice notice-warning flex justify-between">
           <span>⚠️ أنت تستخدم كلمة المرور الافتراضية للمدير العام. يُنصح بتغييرها فوراً.</span>
           <button class="btn btn-primary btn-sm" id="dash-go-settings">تغيير كلمة المرور</button>
         </div>` : "";

    el.innerHTML = `
      ${pendingWarn}
      <div class="kpi-grid">
        <div class="kpi-card success">
          <div class="kpi-label">إيرادات الشهر</div>
          <div class="kpi-value">${fmtNum(fin.totals.totalRevenue)} ج.م</div>
          <div class="kpi-sub">اشتراكات: ${fmtNum(fin.totals.subscriptions)} | حصص: ${fmtNum(fin.totals.sessions)} | منتجات: ${fmtNum(fin.totals.productRevenue)}</div>
        </div>
        <div class="kpi-card danger">
          <div class="kpi-label">مصروفات الشهر</div>
          <div class="kpi-value">${fmtNum(fin.totals.totalExpenses)} ج.م</div>
          <div class="kpi-sub">رواتب، إيجارات، كهرباء، نت، مياه، نظافة</div>
        </div>
        <div class="kpi-card accent primary">
          <div class="kpi-label">صافي التدفق النقدي</div>
          <div class="kpi-value">${fmtNum(fin.totals.netCashflow)} ج.م</div>
          <div class="kpi-sub">ربح المنتجات: ${fmtNum(fin.totals.productProfit)} ج.م</div>
        </div>
        <div class="kpi-card info">
          <div class="kpi-label">اللاعبون النشطون</div>
          <div class="kpi-value">${fmtNum(activePlayers)} / ${fmtNum(players.length)}</div>
          <div class="kpi-sub">مبالغ مؤجلة مستحقة: ${fmtNum(fin.totals.deferredTotal)} ج.م</div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">ملخص الأداء لكل فرع (هذا الشهر)</h3>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الفرع</th>
                  <th>الإيرادات</th>
                  <th>المصروفات</th>
                  <th>الصافي</th>
                  <th>المؤجل</th>
                </tr>
              </thead>
              <tbody>
                ${fin.byBranch.map((b) => `
                  <tr>
                    <td class="fw-bold">${esc(b.branchName)}</td>
                    <td class="text-success">${fmtNum(b.totalRevenue)}</td>
                    <td class="text-danger">${fmtNum(b.totalExpenses)}</td>
                    <td class="fw-bold ${b.netCashflow >= 0 ? "text-success" : "text-danger"}">${fmtNum(b.netCashflow)}</td>
                    <td class="text-primary">${fmtNum(b.deferredTotal)}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">تنبيهات المخزون المنخفض (${lowStock.length})</h3>
            <button class="btn btn-secondary btn-sm" id="dash-go-inv">فتح المخزون</button>
          </div>
          ${lowStock.length === 0 ? `<p class="text-muted">جميع الأصناف في مستوى آمن حالياً.</p>` : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>الصنف</th><th>الفرع</th><th>المتاح</th><th>الحد الأدنى</th></tr></thead>
                <tbody>
                  ${lowStock.map((i) => `
                    <tr>
                      <td>${esc(i.name)}</td>
                      <td>${esc(core.getBranchName(i.branchId))}</td>
                      <td><span class="badge badge-danger">${i.stockSaleUnits} ${esc(i.saleUnit)}</span></td>
                      <td>${i.lowStockThreshold}</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">اختصارات سريعة</h3></div>
        <div class="flex">
          ${core.hasPermission("manage_players") ? `<button class="btn btn-primary" id="q-add-player">+ تسجيل لاعب جديد</button>` : ""}
          ${core.hasPermission("record_payments") ? `<button class="btn btn-info" id="q-dropin">+ تسجيل حصة فردية</button>` : ""}
          ${core.hasPermission("sell_products") ? `<button class="btn btn-success" id="q-sell">+ بيع منتج</button>` : ""}
          ${core.hasPermission("manage_expenses") ? `<button class="btn btn-danger" id="q-expense">+ إضافة مصروف</button>` : ""}
          ${core.hasPermission("view_reports") ? `<button class="btn btn-secondary" id="q-profit">💹 داشبورد أرباح المنتجات</button>` : ""}
        </div>
      </div>
    `;

    el.querySelector("#dash-go-settings")?.addEventListener("click", () => { state.view = "settings"; renderApp(); });
    el.querySelector("#dash-go-inv")?.addEventListener("click", () => { state.view = "inventory"; renderApp(); });
    el.querySelector("#q-add-player")?.addEventListener("click", () => openPlayerModal(null));
    el.querySelector("#q-dropin")?.addEventListener("click", openDropInModal);
    el.querySelector("#q-sell")?.addEventListener("click", () => { state.view = "inventory"; renderApp(); });
    el.querySelector("#q-expense")?.addEventListener("click", () => openExpenseModal(null));
    el.querySelector("#q-profit")?.addEventListener("click", () => { state.view = "profitability"; renderApp(); });
  }

  /* --------------------------------------------------------------------------
   * 2. Players / Customers View
   * -------------------------------------------------------------------------- */
  function renderPlayers(el) {
    let players = core.getAll("players");
    if (state.globalBranch !== "all") players = players.filter((p) => p.branchId === state.globalBranch);
    if (state.playerStatusFilter === "deferred") players = players.filter((p) => p.deferredAmount > 0);
    else if (state.playerStatusFilter !== "all") players = players.filter((p) => p.status === state.playerStatusFilter);
    if (state.playerSearch.trim()) {
      const q = state.playerSearch.trim().toLowerCase();
      players = players.filter((p) => p.fullName.toLowerCase().includes(q) || p.phone.includes(q));
    }

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">قاعدة بيانات اللاعبين (${players.length})</h3>
          <div class="flex">
            ${core.hasPermission("manage_players") ? `<button class="btn btn-primary btn-sm" id="add-player-btn">+ لاعب جديد</button>` : ""}
            ${core.hasPermission("record_payments") ? `<button class="btn btn-info btn-sm" id="add-dropin-btn">+ حصة فردية</button>` : ""}
            ${core.hasPermission("export_data") ? `
              <button class="btn btn-secondary btn-sm" id="exp-players-json">JSON</button>
              <button class="btn btn-success btn-sm" id="exp-players-csv">Excel / CSV</button>
              <button class="btn btn-secondary btn-sm" id="exp-players-query">قالب Query/Qwery</button>
            ` : ""}
          </div>
        </div>
        <div class="toolbar">
          <input type="text" id="player-search" placeholder="بحث بالاسم أو الهاتف..." value="${esc(state.playerSearch)}" />
          <select id="player-status-filter">
            <option value="all" ${state.playerStatusFilter === "all" ? "selected" : ""}>كل الحالات</option>
            <option value="active" ${state.playerStatusFilter === "active" ? "selected" : ""}>نشط</option>
            <option value="deferred" ${state.playerStatusFilter === "deferred" ? "selected" : ""}>عليهم مبالغ مؤجلة</option>
            <option value="expired" ${state.playerStatusFilter === "expired" ? "selected" : ""}>منتهي</option>
          </select>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>اللاعب</th>
                <th>الفرع / النظام</th>
                <th>الاشتراك</th>
                <th>الحصص المتبقية</th>
                <th>المدفوع / الإجمالي</th>
                <th>المؤجل</th>
                <th>المزامنة</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              ${players.length === 0 ? `<tr><td colspan="8" class="text-muted" style="text-align:center;">لا توجد بيانات مطابقة</td></tr>` : players.map((p) => {
                const subLabel = (C.SUBSCRIPTION_TYPES.find((t) => t.key === p.subscriptionType) || {}).label || p.subscriptionType;
                return `
                  <tr>
                    <td>
                      <div class="fw-bold">${esc(p.fullName)}</div>
                      <small class="text-muted">${esc(p.phone)}</small>
                    </td>
                    <td>
                      <div>${esc(core.getBranchName(p.branchId))}</div>
                      <small class="text-muted">${esc(core.getSystemName(p.systemId))}</small>
                    </td>
                    <td>
                      <span class="badge badge-info">${esc(subLabel)}</span>
                      <div class="text-muted" style="font-size:11px;">حتى ${esc(p.endDate)}</div>
                    </td>
                    <td>
                      <span class="badge ${p.sessionsRemaining > 3 ? "badge-success" : "badge-danger"}">${p.sessionsRemaining} / ${p.sessionsTotal}</span>
                    </td>
                    <td>${fmtNum(p.paidAmount)} / ${fmtNum(p.totalFee)}</td>
                    <td class="${p.deferredAmount > 0 ? "text-danger fw-bold" : "text-success"}">${fmtNum(p.deferredAmount)}</td>
                    <td><span class="badge ${p.syncStatus === "synced" ? "badge-success" : "badge-warning"}">${esc(p.syncStatus || "pending")}</span></td>
                    <td>
                      <div class="flex">
                        ${core.hasPermission("record_attendance") ? `<button class="btn btn-success btn-sm" data-att="${esc(p.id)}">حضور</button>` : ""}
                        ${core.hasPermission("record_payments") && p.deferredAmount > 0 ? `<button class="btn btn-info btn-sm" data-pay="${esc(p.id)}">سداد</button>` : ""}
                        ${core.hasPermission("manage_players") ? `<button class="btn btn-secondary btn-sm" data-edit="${esc(p.id)}">تعديل</button>` : ""}
                        ${core.hasPermission("delete_records") ? `<button class="btn btn-danger btn-sm" data-del="${esc(p.id)}">حذف</button>` : ""}
                      </div>
                    </td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelector("#player-search").oninput = (e) => { state.playerSearch = e.target.value; renderPlayers(el); };
    el.querySelector("#player-status-filter").onchange = (e) => { state.playerStatusFilter = e.target.value; renderPlayers(el); };
    el.querySelector("#add-player-btn")?.addEventListener("click", () => openPlayerModal(null));
    el.querySelector("#add-dropin-btn")?.addEventListener("click", openDropInModal);
    el.querySelector("#exp-players-json")?.addEventListener("click", safeRun(() => {
      downloadFile(`energy-gym-customers-${Date.now()}.json`, JSON.stringify(core.exportPlayersJSON(), null, 2));
      toast("تم تصدير قاعدة بيانات العملاء JSON", "success");
    }));
    el.querySelector("#exp-players-csv")?.addEventListener("click", safeRun(() => {
      downloadFile(`energy-gym-customers-${Date.now()}.csv`, core.exportPlayersCSV(), "text/csv;charset=utf-8");
      toast("تم تصدير Excel/CSV بالترميز العربي UTF-8 BOM", "success");
    }));
    el.querySelector("#exp-players-query")?.addEventListener("click", safeRun(() => {
      downloadFile(`energy-gym-query-mapping-${Date.now()}.json`, JSON.stringify(core.exportQueryCompatiblePackage(), null, 2));
      toast("تم تصدير قالب Query/Qwery مع خريطة الحقول", "success");
    }));

    el.querySelectorAll("[data-att]").forEach((b) => b.onclick = safeRun(async () => {
      const res = await core.recordAttendance(b.dataset.att);
      toast(`تم تسجيل حضور ${res.player.fullName} — المتبقي ${res.player.sessionsRemaining} حصة`, "success");
      renderPlayers(el);
    }));
    el.querySelectorAll("[data-pay]").forEach((b) => b.onclick = () => openPaymentModal(b.dataset.pay));
    el.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => {
      const p = core.getAll("players").find((x) => x.id === b.dataset.edit);
      openPlayerModal(p);
    });
    el.querySelectorAll("[data-del]").forEach((b) => b.onclick = safeRun(async () => {
      if (!confirm("هل أنت متأكد من حذف هذا اللاعب؟")) return;
      await core.deletePlayer(b.dataset.del);
      toast("تم حذف اللاعب", "success");
      renderApp();
    }));
  }

  function openPlayerModal(player) {
    const branches = core.getBranches();
    const systems = core.getAll("systems");
    const isEdit = Boolean(player);
    const body = `
      <form id="player-form">
        <div class="form-grid">
          <div class="form-group"><label>اسم اللاعب</label><input name="fullName" required value="${esc(player?.fullName || "")}" /></div>
          <div class="form-group"><label>رقم الهاتف</label><input name="phone" required value="${esc(player?.phone || "")}" /></div>
          <div class="form-group"><label>النوع</label>
            <select name="gender">
              <option value="male" ${player?.gender === "male" ? "selected" : ""}>شاب / رجالي</option>
              <option value="female" ${player?.gender === "female" ? "selected" : ""}>سيدة / حريمي</option>
            </select>
          </div>
          <div class="form-group"><label>الفرع</label>
            <select name="branchId" required>
              ${branches.map((b) => `<option value="${esc(b.id)}" ${player?.branchId === b.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group"><label>نظام الجيم</label>
            <select name="systemId" id="pm-system" required>
              ${systems.map((s) => `<option value="${esc(s.id)}" ${player?.systemId === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group"><label>نوع الاشتراك</label>
            <select name="subscriptionType" id="pm-sub">
              ${C.SUBSCRIPTION_TYPES.map((t) => `<option value="${t.key}" ${player?.subscriptionType === t.key ? "selected" : ""}>${t.label}</option>`).join("")}
            </select>
          </div>
          <div class="form-group"><label>تاريخ البداية</label><input type="date" name="startDate" value="${esc(player?.startDate || new Date().toISOString().slice(0, 10))}" /></div>
          <div class="form-group"><label>تاريخ النهاية</label><input type="date" name="endDate" value="${esc(player?.endDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10))}" /></div>
          <div class="form-group"><label>إجمالي الحصص</label><input type="number" name="sessionsTotal" id="pm-sessions" value="${player?.sessionsTotal ?? 24}" required /></div>
          <div class="form-group"><label>الحصص المتبقية</label><input type="number" name="sessionsRemaining" id="pm-rem" value="${player?.sessionsRemaining ?? 24}" required /></div>
          <div class="form-group"><label>إجمالي الرسوم (ج.م)</label><input type="number" step="0.01" name="totalFee" id="pm-fee" value="${player?.totalFee ?? 0}" required /></div>
          <div class="form-group"><label>المدفوع فعلياً (ج.م)</label><input type="number" step="0.01" name="paidAmount" value="${player?.paidAmount ?? 0}" required /></div>
        </div>
        <div class="form-group"><label>ملاحظات</label><textarea name="notes">${esc(player?.notes || "")}</textarea></div>
      </form>
    `;
    openModal(isEdit ? "تعديل ملف لاعب" : "تسجيل لاعب جديد", body, `
      <button type="button" class="btn btn-secondary" id="pm-cancel">إلغاء</button>
      <button type="button" class="btn btn-primary" id="pm-save">حفظ</button>
    `);
    document.getElementById("pm-cancel").onclick = closeModal;

    const autoFillPricing = () => {
      if (isEdit) return;
      const sys = systems.find((s) => s.id === document.getElementById("pm-system").value);
      const subKey = document.getElementById("pm-sub").value;
      if (sys) {
        document.getElementById("pm-fee").value = sys.pricing[subKey] || 0;
        document.getElementById("pm-sessions").value = sys.sessionsLimit[subKey] || 1;
        document.getElementById("pm-rem").value = sys.sessionsLimit[subKey] || 1;
      }
    };
    document.getElementById("pm-system").onchange = autoFillPricing;
    document.getElementById("pm-sub").onchange = autoFillPricing;
    if (!isEdit) autoFillPricing();

    document.getElementById("pm-save").onclick = safeRun(async () => {
      const fd = new FormData(document.getElementById("player-form"));
      await core.savePlayer({
        id: player?.id,
        fullName: fd.get("fullName"),
        phone: fd.get("phone"),
        gender: fd.get("gender"),
        branchId: fd.get("branchId"),
        systemId: fd.get("systemId"),
        subscriptionType: fd.get("subscriptionType"),
        startDate: fd.get("startDate"),
        endDate: fd.get("endDate"),
        sessionsTotal: Number(fd.get("sessionsTotal")),
        sessionsRemaining: Number(fd.get("sessionsRemaining")),
        totalFee: Number(fd.get("totalFee")),
        paidAmount: Number(fd.get("paidAmount")),
        notes: fd.get("notes")
      });
      closeModal();
      toast(isEdit ? "تم تحديث بيانات اللاعب" : "تم تسجيل اللاعب بنجاح", "success");
      renderApp();
    });
  }

  function openPaymentModal(playerId) {
    const p = core.getAll("players").find((x) => x.id === playerId);
    if (!p) return;
    openModal(`تحصيل قسط / دفعة — ${p.fullName}`, `
      <p class="text-muted">المبلغ المؤجل الحالي: <strong class="text-danger">${fmtNum(p.deferredAmount)} ج.م</strong></p>
      <div class="form-group"><label>المبلغ المحصل (ج.م)</label><input type="number" step="0.01" id="pay-amt" value="${p.deferredAmount}" /></div>
      <div class="form-group"><label>ملاحظة</label><input type="text" id="pay-note" value="سداد جزء من المبلغ المؤجل" /></div>
    `, `
      <button type="button" class="btn btn-secondary" id="pay-cancel">إلغاء</button>
      <button type="button" class="btn btn-success" id="pay-save">تأكيد التحصيل</button>
    `);
    document.getElementById("pay-cancel").onclick = closeModal;
    document.getElementById("pay-save").onclick = safeRun(async () => {
      const amt = Number(document.getElementById("pay-amt").value);
      const note = document.getElementById("pay-note").value;
      await core.recordPayment(p.id, amt, note, "installment");
      closeModal();
      toast(`تم تحصيل ${fmtNum(amt)} ج.م بنجاح`, "success");
      renderApp();
    });
  }

  function openDropInModal() {
    const branches = core.getBranches();
    const systems = core.getAll("systems");
    openModal("تسجيل حصة فردية (زائر)", `
      <div class="form-group"><label>الفرع</label><select id="di-br">${branches.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("")}</select></div>
      <div class="form-group"><label>النظام</label><select id="di-sys">${systems.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} (${s.pricing.session || 0} ج.م)</option>`).join("")}</select></div>
      <div class="form-group"><label>قيمة الحصة (ج.م)</label><input type="number" id="di-amt" value="70" /></div>
      <div class="form-group"><label>ملاحظة</label><input type="text" id="di-note" placeholder="اسم الزائر أو ملاحظة" /></div>
    `, `
      <button type="button" class="btn btn-secondary" id="di-cancel">إلغاء</button>
      <button type="button" class="btn btn-primary" id="di-save">حفظ الحصة</button>
    `);
    document.getElementById("di-cancel").onclick = closeModal;
    document.getElementById("di-save").onclick = safeRun(async () => {
      await core.recordDropInSession({
        branchId: document.getElementById("di-br").value,
        systemId: document.getElementById("di-sys").value,
        amount: Number(document.getElementById("di-amt").value),
        note: document.getElementById("di-note").value
      });
      closeModal();
      toast("تم تسجيل الحصة الفردية", "success");
      renderApp();
    });
  }

  /* --------------------------------------------------------------------------
   * 3. Branches & Shifts View
   * -------------------------------------------------------------------------- */
  function renderBranches(el) {
    const branches = core.getBranches();
    const shifts = core.getAll("shifts");
    const dayLabels = { male: "رجالي", female: "حريمي", mixed: "مختلط" };

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">إدارة الفروع (${branches.length})</h3>
          ${core.hasPermission("manage_branches") ? `<button class="btn btn-primary btn-sm" id="add-branch-btn">+ إضافة فرع</button>` : ""}
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>اسم الفرع</th><th>العنوان / الهاتف</th><th>الأيام (رجالي/حريمي/مختلط)</th><th>الحالة</th><th>إجراءات</th></tr>
            </thead>
            <tbody>
              ${branches.map((b) => `
                <tr>
                  <td class="fw-bold">${esc(b.name)}</td>
                  <td><div>${esc(b.address)}</div><small class="text-muted">${esc(b.phone)}</small></td>
                  <td style="font-size:11px;">
                    ${C.DAYS_OF_WEEK.map((d) => `<span class="badge ${b.daySchedules?.[d.key] === "female" ? "badge-info" : b.daySchedules?.[d.key] === "mixed" ? "badge-warning" : "badge-muted"}" style="margin:2px;">${d.label}: ${dayLabels[b.daySchedules?.[d.key] || "male"]}</span>`).join("")}
                  </td>
                  <td><span class="badge ${b.active ? "badge-success" : "badge-danger"}">${b.active ? "نشط" : "معطّل"}</span></td>
                  <td>
                    <div class="flex">
                      ${core.hasPermission("manage_branches") ? `<button class="btn btn-secondary btn-sm" data-br-edit="${esc(b.id)}">تعديل / تغيير الاسم</button>` : ""}
                      ${core.currentUser?.roleId === "super_admin" ? `<button class="btn btn-danger btn-sm" data-br-del="${esc(b.id)}">حذف</button>` : ""}
                    </div>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">الشيفتات وطاقم العمل (${shifts.length})</h3>
          ${core.hasPermission("manage_branches") ? `<button class="btn btn-info btn-sm" id="add-shift-btn">+ إضافة شيفت</button>` : ""}
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الشيفت</th><th>الفرع</th><th>الوقت</th><th>الموظفون المرتبطون</th><th>إجراء</th></tr></thead>
            <tbody>
              ${shifts.map((s) => `
                <tr>
                  <td class="fw-bold">${esc(s.name)}</td>
                  <td>${esc(core.getBranchName(s.branchId))}</td>
                  <td>${esc(s.startTime)} - ${esc(s.endTime)}</td>
                  <td>${(s.staffIds || []).map((id) => {
                    const u = core.getAll("users").find((x) => x.id === id);
                    return u ? `<span class="badge badge-muted">${esc(u.fullName)}</span>` : "";
                  }).join(" ") || "-"}</td>
                  <td>
                    ${core.hasPermission("delete_records") ? `<button class="btn btn-danger btn-sm" data-sh-del="${esc(s.id)}">حذف</button>` : "-"}
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelector("#add-branch-btn")?.addEventListener("click", () => openBranchModal(null));
    el.querySelectorAll("[data-br-edit]").forEach((btn) => btn.onclick = () => {
      const b = branches.find((x) => x.id === btn.dataset.brEdit);
      openBranchModal(b);
    });
    el.querySelectorAll("[data-br-del]").forEach((btn) => btn.onclick = safeRun(async () => {
      if (!confirm("حذف الفرع سيُزيله من القوائم. متابعة؟")) return;
      await core.deleteBranch(btn.dataset.brDel);
      toast("تم حذف الفرع", "success");
      renderApp();
    }));
    el.querySelector("#add-shift-btn")?.addEventListener("click", openShiftModal);
    el.querySelectorAll("[data-sh-del]").forEach((btn) => btn.onclick = safeRun(async () => {
      await core.deleteShift(btn.dataset.shDel);
      toast("تم حذف الشيفت", "success");
      renderApp();
    }));
  }

  function openBranchModal(branch) {
    const isEdit = Boolean(branch);
    const body = `
      <form id="br-form">
        <div class="form-grid">
          <div class="form-group"><label>اسم الفرع</label><input name="name" required value="${esc(branch?.name || "")}" /></div>
          <div class="form-group"><label>الهاتف</label><input name="phone" value="${esc(branch?.phone || "")}" /></div>
          <div class="form-group"><label>العنوان</label><input name="address" value="${esc(branch?.address || "")}" /></div>
          <div class="form-group"><label>الحالة</label>
            <select name="active">
              <option value="true" ${branch?.active !== false ? "selected" : ""}>نشط</option>
              <option value="false" ${branch?.active === false ? "selected" : ""}>معطّل</option>
            </select>
          </div>
        </div>
        <h4 class="card-title mt-3 mb-2">جدول الأيام (رجالي / حريمي / مختلط)</h4>
        <div class="form-grid">
          ${C.DAYS_OF_WEEK.map((d) => `
            <div class="form-group"><label>${d.label}</label>
              <select name="day_${d.key}">
                <option value="male" ${(branch?.daySchedules?.[d.key] || "male") === "male" ? "selected" : ""}>رجالي</option>
                <option value="female" ${branch?.daySchedules?.[d.key] === "female" ? "selected" : ""}>حريمي</option>
                <option value="mixed" ${branch?.daySchedules?.[d.key] === "mixed" ? "selected" : ""}>مختلط</option>
              </select>
            </div>
          `).join("")}
        </div>
      </form>
    `;
    openModal(isEdit ? "تعديل الفرع" : "إضافة فرع جديد", body, `
      <button type="button" class="btn btn-secondary" id="br-cancel">إلغاء</button>
      <button type="button" class="btn btn-primary" id="br-save">حفظ</button>
    `);
    document.getElementById("br-cancel").onclick = closeModal;
    document.getElementById("br-save").onclick = safeRun(async () => {
      const fd = new FormData(document.getElementById("br-form"));
      const daySchedules = {};
      C.DAYS_OF_WEEK.forEach((d) => { daySchedules[d.key] = fd.get(`day_${d.key}`); });
      await core.saveBranch({
        id: branch?.id,
        name: fd.get("name"),
        phone: fd.get("phone"),
        address: fd.get("address"),
        active: fd.get("active") === "true",
        daySchedules
      });
      closeModal();
      toast("تم حفظ الفرع وتحديث التسمية في كل التقارير", "success");
      renderApp();
    });
  }

  function openShiftModal() {
    const branches = core.getBranches();
    const users = core.getAll("users");
    openModal("إضافة شيفت جديد", `
      <form id="sh-form">
        <div class="form-grid">
          <div class="form-group"><label>الفرع</label><select name="branchId">${branches.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("")}</select></div>
          <div class="form-group"><label>اسم الشيفت</label><input name="name" placeholder="مثلاً: الشيفت المسائي" required /></div>
          <div class="form-group"><label>بداية</label><input type="time" name="startTime" value="08:00" /></div>
          <div class="form-group"><label>نهاية</label><input type="time" name="endTime" value="16:00" /></div>
        </div>
        <div class="form-group"><label>الموظفون المرتبطون بالشيفت</label>
          <div class="perm-grid">${users.map((u) => `<label class="perm-item"><input type="checkbox" name="staffIds" value="${esc(u.id)}" /> ${esc(u.fullName)}</label>`).join("")}</div>
        </div>
      </form>
    `, `
      <button type="button" class="btn btn-secondary" id="sh-cancel">إلغاء</button>
      <button type="button" class="btn btn-primary" id="sh-save">حفظ</button>
    `);
    document.getElementById("sh-cancel").onclick = closeModal;
    document.getElementById("sh-save").onclick = safeRun(async () => {
      const form = document.getElementById("sh-form");
      const fd = new FormData(form);
      await core.saveShift({
        branchId: fd.get("branchId"),
        name: fd.get("name"),
        startTime: fd.get("startTime"),
        endTime: fd.get("endTime"),
        staffIds: fd.getAll("staffIds")
      });
      closeModal();
      toast("تم حفظ الشيفت", "success");
      renderApp();
    });
  }

  /* --------------------------------------------------------------------------
   * 4. Gym Systems View
   * -------------------------------------------------------------------------- */
  function renderSystems(el) {
    const systems = core.getAll("systems");
    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">أنظمة الجيم والباقات (${systems.length})</h3>
          ${core.hasPermission("manage_systems") ? `<button class="btn btn-primary btn-sm" id="add-sys-btn">+ إضافة نظام</button>` : ""}
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>النظام</th><th>الفروع المرتبطة</th><th>شهري (سعر / حصص)</th><th>ربع سنوي</th><th>نصف سنوي</th><th>سنوي</th><th>حصة</th><th>إجراء</th></tr></thead>
            <tbody>
              ${systems.map((s) => `
                <tr>
                  <td><div class="fw-bold">${esc(s.name)}</div><small class="text-muted">${esc(s.sessionRule)}</small></td>
                  <td>${(s.branchIds || []).map((id) => `<span class="badge badge-info" style="margin:2px;">${esc(core.getBranchName(id))}</span>`).join("") || "كل الفروع"}</td>
                  <td>${fmtNum(s.pricing.monthly)} / ${s.sessionsLimit.monthly}</td>
                  <td>${fmtNum(s.pricing.quarterly)} / ${s.sessionsLimit.quarterly}</td>
                  <td>${fmtNum(s.pricing.semiannual)} / ${s.sessionsLimit.semiannual}</td>
                  <td>${fmtNum(s.pricing.annual)} / ${s.sessionsLimit.annual}</td>
                  <td>${fmtNum(s.pricing.session)}</td>
                  <td>
                    <div class="flex">
                      ${core.hasPermission("manage_systems") ? `<button class="btn btn-secondary btn-sm" data-sys-edit="${esc(s.id)}">تعديل</button>` : ""}
                      ${core.hasPermission("delete_records") ? `<button class="btn btn-danger btn-sm" data-sys-del="${esc(s.id)}">حذف</button>` : ""}
                    </div>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
    el.querySelector("#add-sys-btn")?.addEventListener("click", () => openSystemModal(null));
    el.querySelectorAll("[data-sys-edit]").forEach((b) => b.onclick = () => {
      openSystemModal(systems.find((x) => x.id === b.dataset.sysEdit));
    });
    el.querySelectorAll("[data-sys-del]").forEach((b) => b.onclick = safeRun(async () => {
      await core.deleteSystem(b.dataset.sysDel);
      toast("تم حذف النظام", "success");
      renderApp();
    }));
  }

  function openSystemModal(sys) {
    const branches = core.getBranches();
    const isEdit = Boolean(sys);
    const body = `
      <form id="sys-form">
        <div class="form-grid">
          <div class="form-group"><label>اسم النظام</label><input name="name" required value="${esc(sys?.name || "")}" /></div>
          <div class="form-group"><label>الجمهور</label>
            <select name="audience">
              <option value="mixed" ${sys?.audience === "mixed" ? "selected" : ""}>مشترك</option>
              <option value="male" ${sys?.audience === "male" ? "selected" : ""}>رجالي / شباب</option>
              <option value="female" ${sys?.audience === "female" ? "selected" : ""}>حريمي / سيدات</option>
            </select>
          </div>
        </div>
        <div class="form-group"><label>قواعد الحصة</label><input name="sessionRule" value="${esc(sys?.sessionRule || "")}" /></div>
        <div class="form-group"><label>الفروع المرتبطة</label>
          <div class="perm-grid">${branches.map((b) => `<label class="perm-item"><input type="checkbox" name="branchIds" value="${esc(b.id)}" ${(sys?.branchIds || []).includes(b.id) ? "checked" : ""} /> ${esc(b.name)}</label>`).join("")}</div>
        </div>
        <div class="form-grid">
          ${C.SUBSCRIPTION_TYPES.map((t) => `
            <div class="form-group"><label>${t.label} - السعر</label><input type="number" name="price_${t.key}" value="${sys?.pricing?.[t.key] ?? 0}" /></div>
            <div class="form-group"><label>${t.label} - عدد الحصص</label><input type="number" name="sess_${t.key}" value="${sys?.sessionsLimit?.[t.key] ?? t.defaultSessions}" /></div>
          `).join("")}
        </div>
      </form>
    `;
    openModal(isEdit ? "تعديل نظام جيم" : "إضافة نظام جيم", body, `
      <button type="button" class="btn btn-secondary" id="sys-cancel">إلغاء</button>
      <button type="button" class="btn btn-primary" id="sys-save">حفظ</button>
    `);
    document.getElementById("sys-cancel").onclick = closeModal;
    document.getElementById("sys-save").onclick = safeRun(async () => {
      const fd = new FormData(document.getElementById("sys-form"));
      const pricing = {}; const sessionsLimit = {};
      C.SUBSCRIPTION_TYPES.forEach((t) => {
        pricing[t.key] = Number(fd.get(`price_${t.key}`));
        sessionsLimit[t.key] = Number(fd.get(`sess_${t.key}`));
      });
      await core.saveSystem({
        id: sys?.id,
        name: fd.get("name"),
        audience: fd.get("audience"),
        branchIds: fd.getAll("branchIds"),
        sessionRule: fd.get("sessionRule"),
        pricing,
        sessionsLimit
      });
      closeModal();
      toast("تم حفظ النظام", "success");
      renderApp();
    });
  }

  /* --------------------------------------------------------------------------
   * 5. Inventory & Daily Stocktake View
   * -------------------------------------------------------------------------- */
  function renderInventory(el) {
    let items = core.getAll("inventory");
    if (state.globalBranch !== "all") items = items.filter((i) => i.branchId === state.globalBranch);
    const stocktakes = core.getAll("stocktakes").slice(-20).reverse();
    const canManageInv = core.currentUser?.roleId === "super_admin" || core.hasPermission("manage_inventory");

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">المخزون والمنتجات (${items.length})</h3>
          ${canManageInv ? `<button class="btn btn-primary btn-sm" id="add-inv-btn">+ إضافة صنف</button>` : `<span class="badge badge-warning">تعديل/حذف الأصناف مقتصر على المدير العام</span>`}
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>الصنف</th><th>الفرع</th><th>التحويل</th><th>الرصيد الحالي</th><th>شراء / بيع</th><th>هامش الوحدة</th><th>إجراءات</th></tr>
            </thead>
            <tbody>
              ${items.map((i) => {
                const cartons = (i.stockSaleUnits / (i.conversionFactor || 1)).toFixed(2);
                const unitProfit = i.sellPricePerSaleUnit - i.buyPricePerSaleUnit;
                const margin = i.sellPricePerSaleUnit > 0 ? ((unitProfit / i.sellPricePerSaleUnit) * 100).toFixed(1) : "0";
                return `
                  <tr>
                    <td><div class="fw-bold">${esc(i.name)}</div><small class="text-muted">${esc(i.category)} • ${esc(i.sku)}</small></td>
                    <td>${esc(core.getBranchName(i.branchId))}</td>
                    <td>1 ${esc(i.purchaseUnit)} = ${i.conversionFactor} ${esc(i.saleUnit)}</td>
                    <td>
                      <span class="badge ${i.stockSaleUnits <= i.lowStockThreshold ? "badge-danger" : "badge-success"}">${i.stockSaleUnits} ${esc(i.saleUnit)}</span>
                      <div class="text-muted" style="font-size:11px;">≈ ${cartons} ${esc(i.purchaseUnit)}</div>
                    </td>
                    <td>${fmtNum(i.buyPricePerSaleUnit)} / ${fmtNum(i.sellPricePerSaleUnit)}</td>
                    <td class="text-success fw-bold">${fmtNum(unitProfit)} (${margin}%)</td>
                    <td>
                      <div class="flex">
                        ${core.hasPermission("sell_products") ? `<button class="btn btn-success btn-sm" data-sell="${esc(i.id)}">بيع</button>` : ""}
                        ${core.hasPermission("perform_stocktake") ? `<button class="btn btn-info btn-sm" data-stk="${esc(i.id)}">جرد</button>` : ""}
                        ${canManageInv ? `<button class="btn btn-secondary btn-sm" data-inv-edit="${esc(i.id)}">تعديل</button>` : ""}
                        ${core.currentUser?.roleId === "super_admin" ? `<button class="btn btn-danger btn-sm" data-inv-del="${esc(i.id)}">حذف</button>` : ""}
                      </div>
                    </td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">سجل الجرد اليومي الأخير</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>التاريخ</th><th>الصنف</th><th>الفرع</th><th>النظري</th><th>الفعلي</th><th>الفرق</th><th>السبب</th><th>بواسطة</th></tr></thead>
            <tbody>
              ${stocktakes.length === 0 ? `<tr><td colspan="8" class="text-muted" style="text-align:center;">لا توجد عمليات جرد بعد</td></tr>` : stocktakes.map((s) => `
                <tr>
                  <td>${esc(s.date)}</td>
                  <td class="fw-bold">${esc(s.itemName)}</td>
                  <td>${esc(core.getBranchName(s.branchId))}</td>
                  <td>${s.theoreticalQty}</td>
                  <td>${s.actualQty}</td>
                  <td class="${s.diffQty === 0 ? "text-success" : "text-danger fw-bold"}">${s.diffQty > 0 ? "+" : ""}${s.diffQty}</td>
                  <td>${esc(s.reason)} ${s.applied ? `<span class="badge badge-warning">مُعدّل</span>` : ""}</td>
                  <td>${esc(s.performedByName)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelector("#add-inv-btn")?.addEventListener("click", () => openInventoryModal(null));
    el.querySelectorAll("[data-inv-edit]").forEach((b) => b.onclick = () => openInventoryModal(items.find((x) => x.id === b.dataset.invEdit)));
    el.querySelectorAll("[data-inv-del]").forEach((b) => b.onclick = safeRun(async () => {
      if (!confirm("حذف الصنف نهائياً؟")) return;
      await core.deleteInventoryItem(b.dataset.invDel);
      toast("تم حذف الصنف", "success");
      renderApp();
    }));
    el.querySelectorAll("[data-sell]").forEach((b) => b.onclick = () => openSellModal(items.find((x) => x.id === b.dataset.sell)));
    el.querySelectorAll("[data-stk]").forEach((b) => b.onclick = () => openStocktakeModal(items.find((x) => x.id === b.dataset.stk)));
  }

  function openInventoryModal(item) {
    const branches = core.getBranches();
    const isEdit = Boolean(item);
    openModal(isEdit ? "تعديل صنف مخزون" : "إضافة صنف مخزون", `
      <form id="inv-form">
        <div class="form-grid">
          <div class="form-group"><label>اسم الصنف</label><input name="name" required value="${esc(item?.name || "")}" /></div>
          <div class="form-group"><label>الفئة</label><select name="category">${C.INVENTORY_CATEGORIES.map((c) => `<option value="${c}" ${item?.category === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
          <div class="form-group"><label>الفرع</label><select name="branchId">${branches.map((b) => `<option value="${esc(b.id)}" ${item?.branchId === b.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select></div>
          <div class="form-group"><label>SKU</label><input name="sku" value="${esc(item?.sku || "")}" /></div>
          <div class="form-group"><label>وحدة الشراء</label><select name="purchaseUnit"><option value="كرتونة" ${item?.purchaseUnit === "كرتونة" ? "selected" : ""}>كرتونة</option><option value="عبوة" ${item?.purchaseUnit === "عبوة" ? "selected" : ""}>عبوة</option><option value="كيس" ${item?.purchaseUnit === "كيس" ? "selected" : ""}>كيس</option></select></div>
          <div class="form-group"><label>وحدة البيع</label><select name="saleUnit"><option value="كيس" ${item?.saleUnit === "كيس" ? "selected" : ""}>كيس</option><option value="عبوة" ${item?.saleUnit === "عبوة" ? "selected" : ""}>عبوة</option></select></div>
          <div class="form-group"><label>معامل التحويل (كم وحدة بيع في وحدة الشراء)</label><input type="number" name="conversionFactor" value="${item?.conversionFactor ?? 12}" min="1" required /></div>
          <div class="form-group"><label>الرصيد الحالي بوحدة البيع</label><input type="number" step="0.01" name="stockSaleUnits" value="${item?.stockSaleUnits ?? 0}" /></div>
          <div class="form-group"><label>سعر الشراء للوحدة (ج.م)</label><input type="number" step="0.01" name="buyPricePerSaleUnit" value="${item?.buyPricePerSaleUnit ?? 0}" required /></div>
          <div class="form-group"><label>سعر البيع للوحدة (ج.م)</label><input type="number" step="0.01" name="sellPricePerSaleUnit" value="${item?.sellPricePerSaleUnit ?? 0}" required /></div>
          <div class="form-group"><label>حد التنبيه</label><input type="number" name="lowStockThreshold" value="${item?.lowStockThreshold ?? 5}" /></div>
        </div>
      </form>
    `, `
      <button type="button" class="btn btn-secondary" id="inv-cancel">إلغاء</button>
      <button type="button" class="btn btn-primary" id="inv-save">حفظ</button>
    `);
    document.getElementById("inv-cancel").onclick = closeModal;
    document.getElementById("inv-save").onclick = safeRun(async () => {
      const fd = new FormData(document.getElementById("inv-form"));
      await core.saveInventoryItem({
        id: item?.id,
        name: fd.get("name"),
        category: fd.get("category"),
        branchId: fd.get("branchId"),
        sku: fd.get("sku"),
        purchaseUnit: fd.get("purchaseUnit"),
        saleUnit: fd.get("saleUnit"),
        conversionFactor: Number(fd.get("conversionFactor")),
        stockSaleUnits: Number(fd.get("stockSaleUnits")),
        buyPricePerSaleUnit: Number(fd.get("buyPricePerSaleUnit")),
        sellPricePerSaleUnit: Number(fd.get("sellPricePerSaleUnit")),
        lowStockThreshold: Number(fd.get("lowStockThreshold"))
      });
      closeModal();
      toast("تم حفظ الصنف بنجاح", "success");
      renderApp();
    });
  }

  function openSellModal(item) {
    if (!item) return;
    openModal(`بيع منتج — ${item.name}`, `
      <p class="text-muted">المتاح: <strong>${item.stockSaleUnits} ${esc(item.saleUnit)}</strong> | السعر: <strong>${item.sellPricePerSaleUnit} ج.م</strong></p>
      <div class="form-group"><label>الكمية (${esc(item.saleUnit)})</label><input type="number" id="sell-qty" value="1" min="1" max="${item.stockSaleUnits}" /></div>
      <div class="form-group"><label>ملاحظة</label><input type="text" id="sell-note" placeholder="اختياري" /></div>
    `, `
      <button type="button" class="btn btn-secondary" id="sell-cancel">إلغاء</button>
      <button type="button" class="btn btn-success" id="sell-save">تأكيد البيع</button>
    `);
    document.getElementById("sell-cancel").onclick = closeModal;
    document.getElementById("sell-save").onclick = safeRun(async () => {
      const qty = Number(document.getElementById("sell-qty").value);
      const res = await core.sellProduct(item.id, qty, document.getElementById("sell-note").value);
      closeModal();
      toast(`تم بيع ${qty} ${item.saleUnit} — إجمالي ${fmtNum(res.sale.totalSell)} ج.م`, "success");
      renderApp();
    });
  }

  function openStocktakeModal(item) {
    if (!item) return;
    const canEditStock = core.hasPermission("edit_stocktake");
    openModal(`جرد يومي — ${item.name}`, `
      <p class="text-muted">الرصيد النظري بالنظام: <strong>${item.stockSaleUnits} ${esc(item.saleUnit)}</strong></p>
      <div class="form-group"><label>الكمية الفعلية (${esc(item.saleUnit)})</label><input type="number" step="0.01" id="stk-actual" value="${item.stockSaleUnits}" /></div>
      <div class="form-group"><label>سبب الفرق (إن وجد)</label><input type="text" id="stk-reason" placeholder="مثلاً: تالف / خطأ بيع / مطابق" /></div>
      ${canEditStock ? `<label class="perm-item"><input type="checkbox" id="stk-apply" /> تحديث رصيد المخزون بالكمية الفعلية مباشرة</label>` : `<p class="text-muted">سيتم تسجيل نتيجة الجرد فقط دون تعديل الرصيد (لعدم وجود صلاحية تعديل الجرد).</p>`}
    `, `
      <button type="button" class="btn btn-secondary" id="stk-cancel">إلغاء</button>
      <button type="button" class="btn btn-primary" id="stk-save">تسجيل الجرد</button>
    `);
    document.getElementById("stk-cancel").onclick = closeModal;
    document.getElementById("stk-save").onclick = safeRun(async () => {
      const actual = Number(document.getElementById("stk-actual").value);
      const reason = document.getElementById("stk-reason").value;
      const apply = Boolean(document.getElementById("stk-apply")?.checked);
      const rec = await core.performStocktake(item.id, actual, reason, apply);
      closeModal();
      toast(`تم تسجيل الجرد — الفرق: ${rec.diffQty > 0 ? "+" : ""}${rec.diffQty}`, "success");
      renderApp();
    });
  }

  /* --------------------------------------------------------------------------
   * 6. Product Profitability Dashboard (Custom Date Range)
   * -------------------------------------------------------------------------- */
  function renderProfitability(el) {
    if (!state.profitFrom || !state.profitTo) {
      const mr = core.getPeriodRange("monthly");
      state.profitFrom = mr.from;
      state.profitTo = mr.to;
    }
    const prof = core.computeProductProfitability({
      fromDate: state.profitFrom,
      toDate: state.profitTo,
      branchId: state.profitBranch
    });
    const maxProfit = Math.max(1, ...prof.rows.map((r) => Math.abs(r.totalProfit)));

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">داشبورد أرباح المنتجات وهامش الربح (لكل الفروع)</h3>
          ${core.hasPermission("export_data") ? `<button class="btn btn-success btn-sm" id="exp-prof-csv">تصدير Excel / CSV</button>` : ""}
        </div>
        <div class="toolbar">
          <label class="text-muted">من تاريخ:</label>
          <input type="date" id="prof-from" value="${esc(state.profitFrom)}" />
          <label class="text-muted">إلى تاريخ:</label>
          <input type="date" id="prof-to" value="${esc(state.profitTo)}" />
          <select id="prof-branch">
            <option value="all" ${state.profitBranch === "all" ? "selected" : ""}>كل الفروع</option>
            ${core.getBranches().map((b) => `<option value="${esc(b.id)}" ${state.profitBranch === b.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}
          </select>
          <button class="btn btn-primary btn-sm" id="prof-apply">تحديث التقرير</button>
        </div>

        <div class="kpi-grid">
          <div class="kpi-card info"><div class="kpi-label">إجمالي الكميات المباعة</div><div class="kpi-value">${fmtNum(prof.summary.qtySold)}</div></div>
          <div class="kpi-card primary"><div class="kpi-label">إجمالي المبيعات (الإيراد)</div><div class="kpi-value">${fmtNum(prof.summary.totalRevenue)} ج.م</div></div>
          <div class="kpi-card danger"><div class="kpi-label">إجمالي تكلفة الشراء</div><div class="kpi-value">${fmtNum(prof.summary.totalCost)} ج.م</div></div>
          <div class="kpi-card success"><div class="kpi-label">صافي الربح / متوسط الهامش</div><div class="kpi-value">${fmtNum(prof.summary.totalProfit)} ج.م</div><div class="kpi-sub">متوسط هامش الربح: ${prof.summary.avgMarginPct}%</div></div>
        </div>

        <h4 class="card-title mb-2">مقارنة صافي الربح بين المنتجات</h4>
        <div class="mb-2">
          ${prof.rows.map((r) => {
            const pct = Math.min(100, Math.round((Math.abs(r.totalProfit) / maxProfit) * 100));
            return `
              <div class="bar-row">
                <div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(r.name)}</div>
                <div class="bar-track"><div class="bar-fill ${r.totalProfit < 0 ? "danger" : ""}" style="width:${Math.max(2, pct)}%"></div></div>
                <div class="fw-bold ${r.totalProfit >= 0 ? "text-success" : "text-danger"}">${fmtNum(r.totalProfit)} ج.م</div>
              </div>
            `;
          }).join("")}
        </div>

        <div class="table-wrap mt-3">
          <table>
            <thead>
              <tr>
                <th>المنتج</th><th>الفرع</th><th>سعر الشراء</th><th>سعر البيع</th>
                <th>ربح الوحدة</th><th>هامش الربح %</th><th>الكمية المباعة</th>
                <th>إجمالي البيع</th><th>إجمالي التكلفة</th><th>صافي الربح</th>
              </tr>
            </thead>
            <tbody>
              ${prof.rows.map((r) => `
                <tr>
                  <td><div class="fw-bold">${esc(r.name)}</div><small class="text-muted">${esc(r.category)}</small></td>
                  <td>${esc(r.branchName)}</td>
                  <td>${fmtNum(r.buyPrice)}</td>
                  <td>${fmtNum(r.sellPrice)}</td>
                  <td class="text-success">${fmtNum(r.unitProfit)}</td>
                  <td><span class="badge ${r.marginPct >= 30 ? "badge-success" : "badge-warning"}">${r.marginPct}%</span></td>
                  <td>${fmtNum(r.qtySold)} ${esc(r.saleUnit)}</td>
                  <td>${fmtNum(r.totalRevenue)}</td>
                  <td class="text-danger">${fmtNum(r.totalCost)}</td>
                  <td class="fw-bold ${r.totalProfit >= 0 ? "text-success" : "text-danger"}">${fmtNum(r.totalProfit)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelector("#prof-apply").onclick = () => {
      state.profitFrom = el.querySelector("#prof-from").value;
      state.profitTo = el.querySelector("#prof-to").value;
      state.profitBranch = el.querySelector("#prof-branch").value;
      renderProfitability(el);
    };
    el.querySelector("#exp-prof-csv")?.addEventListener("click", safeRun(() => {
      downloadFile(`energy-gym-profitability-${state.profitFrom}_to_${state.profitTo}.csv`, core.exportProfitabilityCSV(prof), "text/csv;charset=utf-8");
      toast("تم تصدير تقرير أرباح المنتجات إلى Excel/CSV", "success");
    }));
  }

  /* --------------------------------------------------------------------------
   * 7. Expenses & Financial Reports View (Custom Date Range)
   * -------------------------------------------------------------------------- */
  function renderExpenses(el) {
    if (!state.reportFrom || !state.reportTo) {
      const r = core.getPeriodRange(state.reportPeriod);
      state.reportFrom = r.from;
      state.reportTo = r.to;
    }
    const report = core.computeFinancialReport({
      fromDate: state.reportFrom,
      toDate: state.reportTo,
      branchId: state.globalBranch
    });

    let expenses = core.getAll("expenses").filter((e) => {
      const brOk = state.globalBranch === "all" || e.branchId === state.globalBranch;
      const catOk = state.expenseCategoryFilter === "all" || e.category === state.expenseCategoryFilter;
      const d = (e.date || "").slice(0, 10);
      return brOk && catOk && d >= state.reportFrom && d <= state.reportTo;
    }).sort((a, b) => (b.date || "").localeCompare(a.date || ""));

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">التقارير والتدفقات النقدية</h3>
          <div class="flex">
            ${core.hasPermission("manage_expenses") ? `<button class="btn btn-danger btn-sm" id="add-exp-btn">+ إضافة مصروف</button>` : ""}
            ${core.hasPermission("export_data") ? `<button class="btn btn-success btn-sm" id="exp-fin-csv">تصدير Excel / CSV</button>` : ""}
            <button class="btn btn-secondary btn-sm no-print" onclick="window.print()">طباعة التقرير</button>
          </div>
        </div>
        <div class="toolbar">
          <select id="rep-period">
            <option value="daily" ${state.reportPeriod === "daily" ? "selected" : ""}>يومي</option>
            <option value="weekly" ${state.reportPeriod === "weekly" ? "selected" : ""}>أسبوعي</option>
            <option value="monthly" ${state.reportPeriod === "monthly" ? "selected" : ""}>شهري</option>
            <option value="yearly" ${state.reportPeriod === "yearly" ? "selected" : ""}>سنوي</option>
            <option value="custom" ${state.reportPeriod === "custom" ? "selected" : ""}>فترة مخصصة</option>
          </select>
          <input type="date" id="rep-from" value="${esc(state.reportFrom)}" />
          <input type="date" id="rep-to" value="${esc(state.reportTo)}" />
          <button class="btn btn-primary btn-sm" id="rep-apply">عرض الفترة</button>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>الفرع</th><th>اشتراكات</th><th>حصص</th><th>مبيعات منتجات</th><th>إجمالي الإيراد</th><th>المصروفات</th><th>صافي التدفق</th><th>مؤجل مستحق</th></tr>
            </thead>
            <tbody>
              ${report.byBranch.map((b) => `
                <tr>
                  <td class="fw-bold">${esc(b.branchName)}</td>
                  <td>${fmtNum(b.subscriptions)}</td>
                  <td>${fmtNum(b.sessions)}</td>
                  <td>${fmtNum(b.productRevenue)}</td>
                  <td class="text-success fw-bold">${fmtNum(b.totalRevenue)}</td>
                  <td class="text-danger fw-bold">${fmtNum(b.totalExpenses)}</td>
                  <td class="fw-bold ${b.netCashflow >= 0 ? "text-success" : "text-danger"}">${fmtNum(b.netCashflow)}</td>
                  <td class="text-primary">${fmtNum(b.deferredTotal)}</td>
                </tr>
              `).join("")}
              <tr style="background: rgba(245,158,11,0.12); font-weight:800;">
                <td>الإجمالي الكلي</td>
                <td>${fmtNum(report.totals.subscriptions)}</td>
                <td>${fmtNum(report.totals.sessions)}</td>
                <td>${fmtNum(report.totals.productRevenue)}</td>
                <td class="text-success">${fmtNum(report.totals.totalRevenue)}</td>
                <td class="text-danger">${fmtNum(report.totals.totalExpenses)}</td>
                <td class="${report.totals.netCashflow >= 0 ? "text-success" : "text-danger"}">${fmtNum(report.totals.netCashflow)}</td>
                <td class="text-primary">${fmtNum(report.totals.deferredTotal)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">تفصيل المصروفات حسب البند (${expenses.length})</h3>
          <select id="exp-cat-filter" style="width:auto;">
            <option value="all" ${state.expenseCategoryFilter === "all" ? "selected" : ""}>كل البنود</option>
            ${C.EXPENSE_CATEGORIES.map((cat) => `<option value="${cat}" ${state.expenseCategoryFilter === cat ? "selected" : ""}>${cat}</option>`).join("")}
          </select>
        </div>
        <div class="flex mb-2">
          ${Object.entries(report.totals.expenseBreakdown).map(([cat, amt]) => `<span class="badge badge-danger">${esc(cat)}: ${fmtNum(amt)} ج.م</span>`).join("") || `<span class="text-muted">لا توجد مصروفات في هذه الفترة</span>`}
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>التاريخ</th><th>الفرع</th><th>البند</th><th>المبلغ</th><th>الوصف</th><th>إجراءات</th></tr></thead>
            <tbody>
              ${expenses.map((e) => `
                <tr>
                  <td>${esc(e.date)}</td>
                  <td>${esc(core.getBranchName(e.branchId))}</td>
                  <td><span class="badge badge-warning">${esc(e.category)}</span></td>
                  <td class="text-danger fw-bold">${fmtNum(e.amount)} ج.م</td>
                  <td>${esc(e.description)}</td>
                  <td>
                    <div class="flex">
                      ${core.hasPermission("manage_expenses") ? `<button class="btn btn-secondary btn-sm" data-exp-edit="${esc(e.id)}">تعديل</button>` : ""}
                      ${core.hasPermission("delete_records") ? `<button class="btn btn-danger btn-sm" data-exp-del="${esc(e.id)}">حذف</button>` : ""}
                    </div>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelector("#rep-period").onchange = (e) => {
      state.reportPeriod = e.target.value;
      if (state.reportPeriod !== "custom") {
        const r = core.getPeriodRange(state.reportPeriod);
        state.reportFrom = r.from;
        state.reportTo = r.to;
        renderExpenses(el);
      }
    };
    el.querySelector("#rep-apply").onclick = () => {
      state.reportPeriod = "custom";
      state.reportFrom = el.querySelector("#rep-from").value;
      state.reportTo = el.querySelector("#rep-to").value;
      renderExpenses(el);
    };
    el.querySelector("#exp-cat-filter").onchange = (e) => { state.expenseCategoryFilter = e.target.value; renderExpenses(el); };
    el.querySelector("#add-exp-btn")?.addEventListener("click", () => openExpenseModal(null));
    el.querySelector("#exp-fin-csv")?.addEventListener("click", safeRun(() => {
      downloadFile(`energy-gym-financial-report-${state.reportFrom}_to_${state.reportTo}.csv`, core.exportFinancialReportCSV(report), "text/csv;charset=utf-8");
      toast("تم تصدير التقرير المالي إلى Excel/CSV", "success");
    }));
    el.querySelectorAll("[data-exp-edit]").forEach((b) => b.onclick = () => openExpenseModal(core.getAll("expenses").find((x) => x.id === b.dataset.expEdit)));
    el.querySelectorAll("[data-exp-del]").forEach((b) => b.onclick = safeRun(async () => {
      await core.deleteExpense(b.dataset.expDel);
      toast("تم حذف المصروف", "success");
      renderApp();
    }));
  }

  function openExpenseModal(exp) {
    const branches = core.getBranches();
    openModal(exp ? "تعديل مصروف" : "إضافة مصروف جديد", `
      <form id="exp-form">
        <div class="form-grid">
          <div class="form-group"><label>الفرع</label><select name="branchId">${branches.map((b) => `<option value="${esc(b.id)}" ${exp?.branchId === b.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select></div>
          <div class="form-group"><label>بند المصروف</label><select name="category">${C.EXPENSE_CATEGORIES.map((c) => `<option value="${c}" ${exp?.category === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
          <div class="form-group"><label>المبلغ (ج.م)</label><input type="number" step="0.01" name="amount" required value="${exp?.amount ?? ""}" /></div>
          <div class="form-group"><label>التاريخ</label><input type="date" name="date" required value="${esc(exp?.date || new Date().toISOString().slice(0, 10))}" /></div>
        </div>
        <div class="form-group"><label>الوصف / التفاصيل</label><input type="text" name="description" value="${esc(exp?.description || "")}" placeholder="مثلاً: فاتورة كهرباء شهر ديسمبر / راتب مدرب..." /></div>
      </form>
    `, `
      <button type="button" class="btn btn-secondary" id="exp-cancel">إلغاء</button>
      <button type="button" class="btn btn-primary" id="exp-save">حفظ المصروف</button>
    `);
    document.getElementById("exp-cancel").onclick = closeModal;
    document.getElementById("exp-save").onclick = safeRun(async () => {
      const fd = new FormData(document.getElementById("exp-form"));
      await core.saveExpense({
        id: exp?.id,
        branchId: fd.get("branchId"),
        category: fd.get("category"),
        amount: Number(fd.get("amount")),
        date: fd.get("date"),
        description: fd.get("description")
      });
      closeModal();
      toast("تم حفظ المصروف بنجاح", "success");
      renderApp();
    });
  }

  /* --------------------------------------------------------------------------
   * 8. Users, Roles & Permissions (RBAC)
   * -------------------------------------------------------------------------- */
  function renderUsers(el) {
    const users = core.getAll("users");
    el.innerHTML = `
      <div class="notice notice-info">
        <strong>مزامنة حسابات الموظفين:</strong> عند إنشاء حساب موظف جديد يتم تشفير كلمة المرور بـ <code>PBKDF2 + Salt</code> ويحمل حالة <code>pending</code>.
        في النسخة الحالية بدون خادم سحابي مربوط، استخدم زر <strong>تصدير حزمة الحسابات (.json)</strong> لإرسالها لجهاز الموظف أو ربط <code>Cloud Endpoint</code> في الإعدادات لتتم المزامنة التلقائية فور الاتصال بالإنترنت.
      </div>
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">حسابات المستخدمين والموظفين (${users.length})</h3>
          <div class="flex">
            <button class="btn btn-primary btn-sm" id="add-user-btn">+ إضافة موظف</button>
            <button class="btn btn-info btn-sm" id="exp-accounts-btn">تصدير حزمة الحسابات (.json)</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الاسم / المستخدم</th><th>الدور</th><th>الصلاحيات</th><th>الحالة</th><th>المزامنة</th><th>إجراءات</th></tr></thead>
            <tbody>
              ${users.map((u) => `
                <tr>
                  <td><div class="fw-bold">${esc(u.fullName)}</div><small class="text-muted">${esc(u.username)} • ${esc(u.phone)}</small></td>
                  <td><span class="badge badge-info">${esc(core.getRoleName(u.roleId))}</span></td>
                  <td>${u.customPermissions ? `${u.customPermissions.length} صلاحية مخصصة` : "صلاحيات الدور"}</td>
                  <td><span class="badge ${u.active !== false ? "badge-success" : "badge-danger"}">${u.active !== false ? "نشط" : "معطّل"}</span></td>
                  <td><span class="badge ${u.syncStatus === "synced" ? "badge-success" : "badge-warning"}">${esc(u.syncStatus || "pending")}</span></td>
                  <td>
                    <div class="flex">
                      <button class="btn btn-secondary btn-sm" data-u-edit="${esc(u.id)}">تعديل / صلاحيات</button>
                      ${core.currentUser?.roleId === "super_admin" && u.id !== core.currentUser.id ? `<button class="btn btn-danger btn-sm" data-u-del="${esc(u.id)}">حذف</button>` : ""}
                    </div>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelector("#add-user-btn").onclick = () => openUserModal(null);
    el.querySelector("#exp-accounts-btn").onclick = safeRun(() => {
      downloadFile(`energy-gym-accounts-sync-${Date.now()}.json`, JSON.stringify(core.exportAccountsSyncJSON(), null, 2));
      toast("تم تصدير حزمة الحسابات المشفرة", "success");
    });
    el.querySelectorAll("[data-u-edit]").forEach((b) => b.onclick = () => openUserModal(users.find((x) => x.id === b.dataset.uEdit)));
    el.querySelectorAll("[data-u-del]").forEach((b) => b.onclick = safeRun(async () => {
      if (!confirm("حذف حساب هذا المستخدم؟")) return;
      await core.deleteUser(b.dataset.uDel);
      toast("تم حذف المستخدم", "success");
      renderApp();
    }));
  }

  function openUserModal(user) {
    const roles = core.getAll("roles");
    const isEdit = Boolean(user);
    const activePerms = user ? core.getUserPermissions(user) : [];
    const useCustom = Array.isArray(user?.customPermissions);
    openModal(isEdit ? `تعديل حساب — ${user.username}` : "إنشاء حساب موظف جديد", `
      <form id="u-form">
        <div class="form-grid">
          <div class="form-group"><label>الاسم الكامل</label><input name="fullName" required value="${esc(user?.fullName || "")}" /></div>
          <div class="form-group"><label>اسم المستخدم (للدخول)</label><input name="username" required value="${esc(user?.username || "")}" ${isEdit ? "readonly" : ""} /></div>
          <div class="form-group"><label>رقم الهاتف</label><input name="phone" value="${esc(user?.phone || "")}" /></div>
          <div class="form-group"><label>الدور الأساسي</label>
            <select name="roleId">${roles.map((r) => `<option value="${esc(r.id)}" ${user?.roleId === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select>
          </div>
          <div class="form-group"><label>${isEdit ? "كلمة مرور جديدة (اختياري لإعادة التعيين)" : "كلمة المرور"}</label><input type="password" name="password" ${isEdit ? "" : "required"} /></div>
          <div class="form-group"><label>الحالة</label>
            <select name="active"><option value="true" ${user?.active !== false ? "selected" : ""}>نشط</option><option value="false" ${user?.active === false ? "selected" : ""}>معطّل</option></select>
          </div>
        </div>
        <label class="perm-item mt-2"><input type="checkbox" id="u-use-custom" ${useCustom ? "checked" : ""} /> تخصيص صلاحيات دقيقة لهذا المستخدم (تجاوز صلاحيات الدور)</label>
        <div id="u-perms-box" class="perm-grid mt-2">
          ${C.PERMISSIONS.map((p) => `<label class="perm-item"><input type="checkbox" name="perms" value="${p.key}" ${activePerms.includes(p.key) ? "checked" : ""} /> ${esc(p.label)}</label>`).join("")}
        </div>
      </form>
    `, `
      <button type="button" class="btn btn-secondary" id="u-cancel">إلغاء</button>
      <button type="button" class="btn btn-primary" id="u-save">حفظ الحساب</button>
    `);
    document.getElementById("u-cancel").onclick = closeModal;
    document.getElementById("u-save").onclick = safeRun(async () => {
      const fd = new FormData(document.getElementById("u-form"));
      const custom = document.getElementById("u-use-custom").checked;
      await core.saveUser({
        id: user?.id,
        fullName: fd.get("fullName"),
        username: fd.get("username"),
        phone: fd.get("phone"),
        roleId: fd.get("roleId"),
        password: fd.get("password"),
        active: fd.get("active") === "true",
        customPermissions: custom ? fd.getAll("perms") : null
      });
      closeModal();
      toast("تم حفظ الحساب بنجاح (PBKDF2)", "success");
      renderApp();
    });
  }

  /* --------------------------------------------------------------------------
   * 9. Audit Log View
   * -------------------------------------------------------------------------- */
  function renderAudit(el) {
    let logs = core.getAll("auditLogs").slice().reverse();
    if (state.auditSearch.trim()) {
      const q = state.auditSearch.trim().toLowerCase();
      logs = logs.filter((l) => (l.details || "").toLowerCase().includes(q) || (l.username || "").toLowerCase().includes(q));
    }
    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">سجل التدقيق (${logs.length})</h3>
          <input type="text" id="audit-search" placeholder="بحث في السجل..." value="${esc(state.auditSearch)}" style="width:220px;" />
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الوقت</th><th>المستخدم</th><th>العملية</th><th>التفاصيل</th></tr></thead>
            <tbody>
              ${logs.slice(0, 120).map((l) => `
                <tr>
                  <td>${fmtDate(l.createdAt)} ${String(l.createdAt).slice(11, 16)}</td>
                  <td>${esc(l.userFullName || l.username)}</td>
                  <td><span class="badge badge-info">${esc(l.action)}</span></td>
                  <td>${esc(l.details)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
    el.querySelector("#audit-search").oninput = (e) => { state.auditSearch = e.target.value; renderAudit(el); };
  }

  /* --------------------------------------------------------------------------
   * 10. Settings & Cloud Sync View
   * -------------------------------------------------------------------------- */
  function renderSettings(el) {
    const sync = core.getSyncSummary();
    const isAdmin = core.currentUser?.roleId === "super_admin";
    const conflicts = core.getAll("syncConflicts");

    el.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><h3 class="card-title">هوية الجيم وتغيير كلمة المرور</h3></div>
          <div class="form-group">
            <label>اسم الجيم (يظهر في كل الشاشات والتقارير)</label>
            <div class="flex">
              <input id="set-gym-name" value="${esc(core.getGymName())}" ${isAdmin ? "" : "disabled"} style="flex:1;" />
              ${isAdmin ? `<button class="btn btn-primary" id="save-gym-name-btn">حفظ الاسم</button>` : ""}
            </div>
          </div>
          <hr style="border-color:var(--border); margin:16px 0;" />
          <h4 class="card-title mb-2">تغيير كلمة المرور الخاصة بي</h4>
          <div class="form-group"><label>كلمة المرور الحالية</label><input type="password" id="cp-old" /></div>
          <div class="form-group"><label>كلمة المرور الجديدة</label><input type="password" id="cp-new" /></div>
          <button class="btn btn-info" id="cp-save-btn">تحديث كلمة المرور</button>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">المزامنة السحابية (Google Drive — جاهز للربط)</h3>
            <span class="badge ${sync.connected ? "badge-success" : "badge-warning"}">${sync.connected ? "متصل" : "Offline-First"}</span>
          </div>
          <p class="text-muted" style="font-size:12px;">
            إصدار المخطط: <code>${esc(sync.schemaVersion)}</code> |
            سجلات معلقة (pending): <strong>${sync.pendingCount}</strong> |
            تعارضات: <strong>${sync.conflictCount}</strong> |
            آخر مزامنة: ${sync.lastSyncAt ? fmtDate(sync.lastSyncAt) : "لم تتم بعد"}
          </p>
          <div class="form-group"><label>بريد حساب المدير العام (Google Drive)</label><input id="sync-email" value="${esc(sync.managerAccountEmail === "غير مربوط بعد" ? "" : sync.managerAccountEmail)}" placeholder="manager@gmail.com" ${isAdmin ? "" : "disabled"} /></div>
          <div class="form-group"><label>مسار المجلد الافتراضي على Drive</label><input id="sync-folder" value="${esc(sync.folderPath)}" ${isAdmin ? "" : "disabled"} /></div>
          <div class="form-group"><label>رابط Cloud / Apps Script Endpoint (مستقبلاً)</label><input id="sync-url" value="${esc(sync.endpointUrl)}" placeholder="https://script.google.com/macros/s/.../exec" ${isAdmin ? "" : "disabled"} /></div>
          <div class="flex mt-2">
            ${isAdmin ? `<button class="btn btn-primary btn-sm" id="save-sync-btn">حفظ إعدادات الربط</button>` : ""}
            <button class="btn btn-info btn-sm" id="test-sync-btn">اختبار / رفع المزامنة الآن</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">النسخ الاحتياطي والمزامنة اليدوية (.json) + Query/Qwery</h3></div>
        <div class="flex">
          <button class="btn btn-success" id="btn-export-full">تصدير نسخة كاملة (.json)</button>
          <button class="btn btn-secondary" id="btn-import-merge">استيراد ودمج ذكي (updatedAt)</button>
          <button class="btn btn-warning btn-secondary" id="btn-import-replace">استيراد واستبدال كامل</button>
          <button class="btn btn-info" id="btn-export-query-docs">تصدير مخطط Query/Qwery</button>
          ${isAdmin ? `<button class="btn btn-danger" id="btn-reset-demo">إعادة ضبط البيانات التجريبية</button>` : ""}
        </div>
        <input type="file" id="import-json-input" accept=".json,application/json" class="hidden" />
      </div>

      ${conflicts.length > 0 ? `
        <div class="card">
          <div class="card-header"><h3 class="card-title">سجل تعارضات المزامنة (${conflicts.length})</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>الجدول</th><th>المعرف</th><th>وقت المحلي</th><th>وقت البعيد</th></tr></thead>
              <tbody>${conflicts.map((c) => `<tr><td>${esc(c.store)}</td><td>${esc(c.recordId)}</td><td>${fmtDate(c.localUpdatedAt)}</td><td>${fmtDate(c.remoteUpdatedAt)}</td></tr>`).join("")}</tbody>
            </table>
          </div>
        </div>
      ` : ""}
    `;

    el.querySelector("#save-gym-name-btn")?.addEventListener("click", safeRun(async () => {
      await core.updateGymName(el.querySelector("#set-gym-name").value);
      toast("تم تحديث اسم الجيم في كل النظام", "success");
      renderApp();
    }));
    el.querySelector("#cp-save-btn").onclick = safeRun(async () => {
      await core.changeOwnPassword(el.querySelector("#cp-old").value, el.querySelector("#cp-new").value);
      el.querySelector("#cp-old").value = "";
      el.querySelector("#cp-new").value = "";
      toast("تم تغيير كلمة المرور بنجاح", "success");
      renderApp();
    });
    el.querySelector("#save-sync-btn")?.addEventListener("click", safeRun(async () => {
      const url = el.querySelector("#sync-url").value.trim();
      const res = await core.saveSyncConfig({
        enabled: Boolean(url),
        managerAccountEmail: el.querySelector("#sync-email").value.trim(),
        folderPath: el.querySelector("#sync-folder").value.trim() || "/EnergyGYM_Sync/",
        endpointUrl: url
      });
      toast(res.message, res.ok ? "success" : "info");
      renderApp();
    }));
    el.querySelector("#test-sync-btn").onclick = safeRun(async () => {
      const res = await core.triggerCloudSync();
      toast(res.message || "تمت المزامنة السحابية", res.ok ? "success" : "info");
      renderApp();
    });
    el.querySelector("#btn-export-full").onclick = safeRun(() => {
      downloadFile(`energy-gym-backup-${Date.now()}.json`, JSON.stringify(core.exportFullSnapshotJSON(), null, 2));
      toast("تم تصدير النسخة الاحتياطية الكاملة", "success");
    });
    el.querySelector("#btn-export-query-docs").onclick = safeRun(() => {
      downloadFile(`energy-gym-query-mapping.json`, JSON.stringify(core.exportQueryCompatiblePackage(), null, 2));
      toast("تم تصدير مخطط Query/Qwery", "success");
    });

    let pendingMode = "merge";
    const fileInput = el.querySelector("#import-json-input");
    el.querySelector("#btn-import-merge").onclick = () => { pendingMode = "merge"; fileInput.click(); };
    el.querySelector("#btn-import-replace").onclick = () => {
      if (!confirm("الاستبدال الكامل سيمسح البيانات الحالية. متابعة؟")) return;
      pendingMode = "replace";
      fileInput.click();
    };
    fileInput.onchange = safeRun(async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const text = await file.text();
      const json = JSON.parse(text);
      const log = await core.importSnapshotJSON(json, pendingMode);
      toast(`تم الاستيراد (${log.mode}): إضافة ${log.added}، تحديث ${log.updated}، تخطي ${log.skipped}، تعارضات ${log.conflicts}`, "success");
      fileInput.value = "";
      renderApp();
    });
    el.querySelector("#btn-reset-demo")?.addEventListener("click", safeRun(async () => {
      if (!confirm("سيتم مسح كل البيانات وإعادة تحميل البيانات التجريبية. متابعة؟")) return;
      await core.resetDemoData();
      toast("تمت إعادة ضبط البيانات التجريبية", "success");
      renderApp();
    }));
  }


  /* --------------------------------------------------------------------------
   * 11. Cashier / POS View (Combined Receipt, Change Calculator, Low Stock Alert)
   * -------------------------------------------------------------------------- */
  function renderCashier(el) {
    const branches = core.getBranches().filter((b) => b.active !== false);
    if (!state.cashierBranch || !branches.find((b) => b.id === state.cashierBranch)) {
      state.cashierBranch = (state.globalBranch !== "all" ? state.globalBranch : branches[0]?.id) || "";
    }
    const players = core.getAll("players").filter((p) => !state.cashierBranch || p.branchId === state.cashierBranch);
    const systems = core.getAll("systems").filter((s) => s.active !== false);
    const allProducts = core.getAll("inventory").filter((i) => !state.cashierBranch || i.branchId === state.cashierBranch);
    const pq = state.cashierProductSearch.trim().toLowerCase();
    const products = pq ? allProducts.filter((i) => i.name.toLowerCase().includes(pq) || i.category.toLowerCase().includes(pq)) : allProducts;

    const total = Math.round(state.cashierCart.reduce((acc, it) => acc + (Number(it.unitPrice) || 0) * (Number(it.qty) || 1), 0) * 100) / 100;
    const paidNum = state.cashierPaid === "" ? 0 : Number(state.cashierPaid);
    const change = Math.round((paidNum - total) * 100) / 100;

    const todayStr = new Date().toISOString().slice(0, 10);
    const recentTxs = core.getAll("posTransactions")
      .filter((t) => t.date === todayStr && (!state.cashierBranch || t.branchId === state.cashierBranch))
      .slice(-8).reverse();

    el.innerHTML = `
      <div class="grid-2" style="align-items:start;">
        <!-- Left/Start Column: Quick Actions & Products -->
        <div>
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">بيانات العملية (الكاشير)</h3>
              <select id="pos-branch" style="width:auto;">
                ${branches.map((b) => `<option value="${esc(b.id)}" ${state.cashierBranch === b.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}
              </select>
            </div>
            <div class="form-grid">
              <div class="form-group">
                <label>اسم العميل / اللاعب</label>
                <input id="pos-customer" type="text" placeholder="مثال: مازن سمير / أحمد سالم" value="${esc(state.cashierCustomerName)}" />
              </div>
              <div class="form-group">
                <label>تسجيل حضور اشتراك حالي</label>
                <div class="flex" style="flex-wrap:nowrap;">
                  <select id="pos-existing-player" style="flex:1;">
                    <option value="">-- اختر مشتركاً --</option>
                    ${players.map((p) => `<option value="${esc(p.id)}">${esc(p.fullName)} (${p.sessionsRemaining} حصة)</option>`).join("")}
                  </select>
                  <button type="button" class="btn btn-info btn-sm" id="pos-add-checkin">+ حضور</button>
                </div>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h3 class="card-title">إضافة حصة منفصلة أو اشتراك جديد</h3></div>
            <div class="form-grid">
              <div class="form-group">
                <label>نظام الجيم</label>
                <select id="pos-sys">
                  ${systems.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}
                </select>
              </div>
              <div class="form-group">
                <label>النوع</label>
                <select id="pos-service-type">
                  <option value="dropin_session">حصة منفصلة واحدة</option>
                  <option value="monthly">اشتراك جديد — شهري</option>
                  <option value="quarterly">اشتراك جديد — ربع سنوي</option>
                  <option value="semiannual">اشتراك جديد — نصف سنوي</option>
                  <option value="annual">اشتراك جديد — سنوي</option>
                  <option value="custom">اشتراك جديد — برنامج مخصص</option>
                </select>
              </div>
              <div class="form-group">
                <label>السعر (ج.م)</label>
                <input type="number" step="0.01" id="pos-service-price" value="0" />
              </div>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="pos-add-service">+ إضافة إلى الفاتورة</button>
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">منتجات المخزون (${products.length})</h3>
              <input id="pos-prod-search" type="text" placeholder="بحث عن منتج..." value="${esc(state.cashierProductSearch)}" style="width:180px;" />
            </div>
            <div class="form-grid" style="grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));">
              ${products.length === 0 ? `<p class="text-muted">لا توجد أصناف لهذا الفرع.</p>` : products.map((p) => {
                const isLow = p.stockSaleUnits <= p.lowStockThreshold;
                const isOut = p.stockSaleUnits <= 0;
                return `
                  <div class="kpi-card" style="padding:12px; border-color:${isOut ? "var(--danger)" : isLow ? "var(--primary)" : "var(--border)"}; display:flex; flex-direction:column; gap:6px;">
                    <div class="fw-bold" style="font-size:13px;">${esc(p.name)}</div>
                    <div class="text-muted" style="font-size:11px;">${esc(p.category)} • <strong>${fmtNum(p.sellPricePerSaleUnit)} ج.م</strong></div>
                    <div>
                      ${isOut
                        ? `<span class="badge badge-danger">نفذ المخزون!</span>`
                        : isLow
                          ? `<span class="badge badge-warning">تنبيه قرب نفاذ: ${p.stockSaleUnits} ${esc(p.saleUnit)}</span>`
                          : `<span class="badge badge-success">متاح: ${p.stockSaleUnits} ${esc(p.saleUnit)}</span>`}
                    </div>
                    <button type="button" class="btn btn-success btn-sm" data-pos-prod="${esc(p.id)}" ${isOut ? "disabled" : ""}>+ إضافة للسلة</button>
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        </div>

        <!-- Right/End Column: Cart & Checkout -->
        <div class="card" style="position:sticky; top:76px; border-color: rgba(245,158,11,0.45);">
          <div class="card-header">
            <h3 class="card-title">🧾 الفاتورة الحالية (${state.cashierCart.length})</h3>
            ${state.cashierCart.length ? `<button type="button" class="btn btn-danger btn-sm" id="pos-clear-cart">مسح السلة</button>` : ""}
          </div>

          <div class="table-wrap mb-2">
            <table>
              <thead><tr><th>البند</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th><th></th></tr></thead>
              <tbody>
                ${state.cashierCart.length === 0
                  ? `<tr><td colspan="5" class="text-muted" style="text-align:center;">السلة فارغة — أضف حصة أو اشتراكاً أو منتجاً</td></tr>`
                  : state.cashierCart.map((it, idx) => `
                    <tr>
                      <td>
                        <div class="fw-bold">${esc(it.label)}</div>
                        <small class="text-muted">${it.kind === "existing_checkin" ? "خصم حصة" : it.kind === "dropin_session" ? "حصة منفصلة" : it.kind === "new_subscription" ? "اشتراك جديد" : "منتج"}</small>
                      </td>
                      <td>
                        ${it.kind === "product"
                          ? `<input type="number" min="1" value="${it.qty}" data-cart-qty="${idx}" style="width:62px; padding:4px 6px;" />`
                          : it.qty}
                      </td>
                      <td>${fmtNum(it.unitPrice)}</td>
                      <td class="fw-bold">${fmtNum(it.unitPrice * it.qty)}</td>
                      <td><button type="button" class="btn btn-danger btn-sm" data-cart-del="${idx}">✕</button></td>
                    </tr>
                  `).join("")}
              </tbody>
            </table>
          </div>

          <div class="kpi-grid" style="grid-template-columns: 1fr 1fr; margin-bottom:12px;">
            <div class="kpi-card primary" style="padding:12px;">
              <div class="kpi-label">المبلغ المطلوب</div>
              <div class="kpi-value">${fmtNum(total)} ج.م</div>
            </div>
            <div class="kpi-card ${paidNum >= total && total > 0 ? "success" : "danger"}" style="padding:12px;">
              <div class="kpi-label">${change >= 0 ? "الباقي للعميل" : "المتبقي على العميل"}</div>
              <div class="kpi-value" id="pos-change-display">${fmtNum(Math.abs(change))} ج.م</div>
            </div>
          </div>

          <div class="form-grid">
            <div class="form-group">
              <label>المبلغ المدفوع (ج.م)</label>
              <input id="pos-paid" type="number" step="0.01" placeholder="مثلاً: 100" value="${esc(state.cashierPaid)}" />
            </div>
            <div class="form-group">
              <label>طريقة الدفع</label>
              <select id="pos-method">
                <option value="cash" ${state.cashierMethod === "cash" ? "selected" : ""}>نقدي (كاش)</option>
                <option value="card" ${state.cashierMethod === "card" ? "selected" : ""}>بطاقة / فيزا</option>
                <option value="wallet" ${state.cashierMethod === "wallet" ? "selected" : ""}>محفظة إلكترونية</option>
              </select>
            </div>
          </div>
          <div class="form-group">
            <label>ملاحظة</label>
            <input id="pos-note" type="text" placeholder="اختياري" value="${esc(state.cashierNote)}" />
          </div>
          <div class="flex mb-2">
            <button type="button" class="btn btn-secondary btn-sm" data-quick-paid="${total}">دفع المضبوط (${fmtNum(total)})</button>
            <button type="button" class="btn btn-secondary btn-sm" data-quick-paid="100">100</button>
            <button type="button" class="btn btn-secondary btn-sm" data-quick-paid="200">200</button>
            <button type="button" class="btn btn-secondary btn-sm" data-quick-paid="500">500</button>
          </div>
          <button type="button" class="btn btn-primary" id="pos-checkout-btn" style="width:100%; padding:12px; font-size:15px;" ${state.cashierCart.length === 0 ? "disabled" : ""}>
            ✅ تأكيد وحفظ في اليومية
          </button>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">آخر إيصالات اليوم في هذا الفرع (${recentTxs.length})</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الوقت</th><th>العميل</th><th>التفاصيل</th><th>المطلوب</th><th>المدفوع</th><th>الباقي</th></tr></thead>
            <tbody>
              ${recentTxs.length === 0 ? `<tr><td colspan="6" class="text-muted" style="text-align:center;">لا توجد إيصالات مسجلة اليوم بعد</td></tr>` : recentTxs.map((t) => `
                <tr>
                  <td>${esc(t.time || t.date)}</td>
                  <td class="fw-bold">${esc(t.customerName)}</td>
                  <td>${(t.items || []).map((i) => `<span class="badge badge-info" style="margin:2px;">${esc(i.label)} ×${i.qty}</span>`).join("")}</td>
                  <td>${fmtNum(t.totalAmount)}</td>
                  <td class="text-success">${fmtNum(t.amountPaid)}</td>
                  <td class="text-primary fw-bold">${fmtNum(t.changeDue)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    // Auto-fill service price based on system + service type
    const syncServicePrice = () => {
      const sys = systems.find((s) => s.id === el.querySelector("#pos-sys").value);
      const st = el.querySelector("#pos-service-type").value;
      const key = st === "dropin_session" ? "session" : st;
      el.querySelector("#pos-service-price").value = sys ? (sys.pricing[key] || 0) : 0;
    };
    syncServicePrice();
    el.querySelector("#pos-sys").onchange = syncServicePrice;
    el.querySelector("#pos-service-type").onchange = syncServicePrice;

    el.querySelector("#pos-branch").onchange = (e) => {
      state.cashierBranch = e.target.value;
      state.cashierCart = [];
      renderCashier(el);
    };
    el.querySelector("#pos-customer").oninput = (e) => { state.cashierCustomerName = e.target.value; };
    el.querySelector("#pos-prod-search").oninput = (e) => { state.cashierProductSearch = e.target.value; renderCashier(el); };
    el.querySelector("#pos-method").onchange = (e) => { state.cashierMethod = e.target.value; };
    el.querySelector("#pos-note").oninput = (e) => { state.cashierNote = e.target.value; };

    el.querySelector("#pos-paid").oninput = (e) => {
      state.cashierPaid = e.target.value;
      const pVal = e.target.value === "" ? 0 : Number(e.target.value);
      const ch = Math.round((pVal - total) * 100) / 100;
      el.querySelector("#pos-change-display").textContent = `${fmtNum(Math.abs(ch))} ج.م`;
    };
    el.querySelectorAll("[data-quick-paid]").forEach((b) => b.onclick = () => {
      state.cashierPaid = b.dataset.quickPaid;
      renderCashier(el);
    });

    el.querySelector("#pos-add-checkin").onclick = () => {
      const pid = el.querySelector("#pos-existing-player").value;
      if (!pid) return toast("اختر لاعباً مشتركاً أولاً", "warning");
      const pl = players.find((p) => p.id === pid);
      if (!pl) return;
      state.cashierCustomerName = pl.fullName;
      state.cashierCart.push({
        kind: "existing_checkin",
        playerId: pl.id,
        label: `حضور اشتراك: ${pl.fullName} (${core.getSystemName(pl.systemId)})`,
        qty: 1,
        unitPrice: 0
      });
      renderCashier(el);
    };

    el.querySelector("#pos-add-service").onclick = () => {
      const sysId = el.querySelector("#pos-sys").value;
      const sys = systems.find((s) => s.id === sysId);
      const st = el.querySelector("#pos-service-type").value;
      const price = Number(el.querySelector("#pos-service-price").value || 0);
      if (!sys) return;
      if (st === "dropin_session") {
        state.cashierCart.push({
          kind: "dropin_session",
          systemId: sys.id,
          label: `حصة منفصلة: ${sys.name}`,
          qty: 1,
          unitPrice: price
        });
      } else {
        const subMeta = C.SUBSCRIPTION_TYPES.find((t) => t.key === st);
        state.cashierCart.push({
          kind: "new_subscription",
          systemId: sys.id,
          subscriptionType: st,
          label: `اشتراك ${subMeta ? subMeta.label : st}: ${sys.name}`,
          qty: 1,
          unitPrice: price
        });
      }
      renderCashier(el);
    };

    el.querySelectorAll("[data-pos-prod]").forEach((btn) => btn.onclick = () => {
      const prod = allProducts.find((p) => p.id === btn.dataset.posProd);
      if (!prod) return;
      const existing = state.cashierCart.find((it) => it.kind === "product" && it.itemId === prod.id);
      if (existing) {
        if (existing.qty + 1 > prod.stockSaleUnits) return toast("الكمية المطلوبة أكبر من المتاح في المخزون", "danger");
        existing.qty += 1;
      } else {
        state.cashierCart.push({
          kind: "product",
          itemId: prod.id,
          label: prod.name,
          qty: 1,
          unitPrice: prod.sellPricePerSaleUnit
        });
      }
      renderCashier(el);
    });

    el.querySelectorAll("[data-cart-qty]").forEach((inp) => inp.onchange = () => {
      const idx = Number(inp.dataset.cartQty);
      state.cashierCart[idx].qty = Math.max(1, Number(inp.value || 1));
      renderCashier(el);
    });
    el.querySelectorAll("[data-cart-del]").forEach((btn) => btn.onclick = () => {
      state.cashierCart.splice(Number(btn.dataset.cartDel), 1);
      renderCashier(el);
    });
    el.querySelector("#pos-clear-cart")?.addEventListener("click", () => {
      state.cashierCart = [];
      state.cashierPaid = "";
      renderCashier(el);
    });

    el.querySelector("#pos-checkout-btn").onclick = safeRun(async () => {
      const res = await core.checkoutCashierTransaction({
        branchId: state.cashierBranch,
        customerName: state.cashierCustomerName,
        items: state.cashierCart,
        amountPaid: state.cashierPaid === "" ? total : Number(state.cashierPaid),
        paymentMethod: state.cashierMethod,
        note: state.cashierNote
      });
      toast(`تم حفظ الإيصال! المطلوب: ${fmtNum(res.transaction.totalAmount)} | المدفوع: ${fmtNum(res.transaction.amountPaid)} | الباقي: ${fmtNum(res.transaction.changeDue)} ج.م`, "success");
      if (res.lowStockAlerts.length > 0) {
        res.lowStockAlerts.forEach((a) => toast(`⚠️ تنبيه قرب نفاذ المخزون: ${a.name} (المتبقي ${a.remaining} ${a.unit})`, "danger"));
      }
      state.cashierCart = [];
      state.cashierPaid = "";
      state.cashierCustomerName = "";
      state.cashierNote = "";
      renderApp();
    });
  }

  /* --------------------------------------------------------------------------
   * 12. Super Admin Only Daily Journal Dashboard
   * -------------------------------------------------------------------------- */
  function renderDailyJournal(el) {
    if (core.currentUser?.roleId !== "super_admin") {
      el.innerHTML = `<div class="notice notice-danger">⛔ هذه الشاشة مخصصة للمدير العام (Super Admin) فقط.</div>`;
      return;
    }
    const journal = core.getSuperAdminDailyJournal({ date: state.dailyDate, branchId: state.dailyBranch });
    const branches = core.getBranches();

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">🛡️ داشبورد اليومية (المدير العام فقط) — ${esc(journal.date)}</h3>
          <div class="flex">
            <input type="date" id="dj-date" value="${esc(state.dailyDate)}" style="width:auto;" />
            <select id="dj-branch" style="width:auto;">
              <option value="all" ${state.dailyBranch === "all" ? "selected" : ""}>كل الفروع (${branches.length})</option>
              ${branches.map((b) => `<option value="${esc(b.id)}" ${state.dailyBranch === b.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}
            </select>
            <button class="btn btn-success btn-sm" id="dj-export-csv">تصدير Excel / CSV</button>
          </div>
        </div>

        <div class="kpi-grid">
          <div class="kpi-card success"><div class="kpi-label">إجمالي إيراد اليوم</div><div class="kpi-value">${fmtNum(journal.totals.totalRev)} ج.م</div><div class="kpi-sub">اشتراكات: ${fmtNum(journal.totals.subsRev)} | حصص: ${fmtNum(journal.totals.sessionsRev)} | مبيعات: ${fmtNum(journal.totals.salesRev)}</div></div>
          <div class="kpi-card info"><div class="kpi-label">إجمالي الحصص المسجلة</div><div class="kpi-value">${journal.totals.checkinsCount + journal.totals.sessionsCount}</div><div class="kpi-sub">حضور اشتراك: ${journal.totals.checkinsCount} | حصص منفصلة: ${journal.totals.sessionsCount}</div></div>
          <div class="kpi-card primary"><div class="kpi-label">صافي ربح مبيعات اليوم</div><div class="kpi-value">${fmtNum(journal.totals.salesProfit)} ج.م</div><div class="kpi-sub">إجمالي مبيعات المنتجات: ${fmtNum(journal.totals.salesRev)} ج.م</div></div>
          <div class="kpi-card"><div class="kpi-label">حركة الكاشير (إيصالات)</div><div class="kpi-value">${journal.totals.txCount}</div><div class="kpi-sub">مدفوع: ${fmtNum(journal.totals.totalPaidPOS)} | باقي مُردود: ${fmtNum(journal.totals.totalChangePOS)}</div></div>
        </div>

        <h4 class="card-title mb-2">تفصيل اليومية لكل فرع</h4>
        <div class="table-wrap mb-2">
          <table>
            <thead>
              <tr><th>الفرع</th><th>الإيصالات</th><th>حضور اشتراك</th><th>حصص منفصلة</th><th>إيراد اشتراكات</th><th>إيراد حصص</th><th>مبيعات منتجات</th><th>ربح المنتجات</th><th>إجمالي اليوم</th></tr>
            </thead>
            <tbody>
              ${journal.byBranch.map((b) => `
                <tr>
                  <td class="fw-bold">${esc(b.branchName)}</td>
                  <td>${b.txCount}</td>
                  <td>${b.checkinsCount}</td>
                  <td>${b.sessionsCount}</td>
                  <td>${fmtNum(b.subsRev)}</td>
                  <td>${fmtNum(b.sessionsRev)}</td>
                  <td>${fmtNum(b.salesRev)}</td>
                  <td class="text-success">${fmtNum(b.salesProfit)}</td>
                  <td class="fw-bold text-primary">${fmtNum(b.totalRev)} ج.م</td>
                </tr>
              `).join("")}
              <tr style="background: rgba(245,158,11,0.12); font-weight:800;">
                <td>الإجمالي الكلي</td>
                <td>${journal.totals.txCount}</td>
                <td>${journal.totals.checkinsCount}</td>
                <td>${journal.totals.sessionsCount}</td>
                <td>${fmtNum(journal.totals.subsRev)}</td>
                <td>${fmtNum(journal.totals.sessionsRev)}</td>
                <td>${fmtNum(journal.totals.salesRev)}</td>
                <td class="text-success">${fmtNum(journal.totals.salesProfit)}</td>
                <td class="text-primary">${fmtNum(journal.totals.totalRev)} ج.م</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">سجل جميع إيصالات الكاشير لهذا اليوم (${journal.transactions.length})</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الوقت</th><th>الفرع</th><th>العميل</th><th>الكاشير</th><th>التفاصيل</th><th>المطلوب</th><th>المدفوع</th><th>الباقي</th></tr></thead>
            <tbody>
              ${journal.transactions.length === 0 ? `<tr><td colspan="8" class="text-muted" style="text-align:center;">لا توجد إيصالات كاشير مسجلة في هذا التاريخ</td></tr>` : journal.transactions.map((t) => `
                <tr>
                  <td>${esc(t.time || t.date)}</td>
                  <td>${esc(core.getBranchName(t.branchId))}</td>
                  <td class="fw-bold">${esc(t.customerName)}</td>
                  <td>${esc(t.cashierName)}</td>
                  <td>${(t.items || []).map((i) => `<span class="badge badge-info" style="margin:2px;">${esc(i.label)} ×${i.qty}</span>`).join("")}</td>
                  <td>${fmtNum(t.totalAmount)}</td>
                  <td class="text-success">${fmtNum(t.amountPaid)}</td>
                  <td class="text-primary fw-bold">${fmtNum(t.changeDue)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelector("#dj-date").onchange = (e) => { state.dailyDate = e.target.value; renderDailyJournal(el); };
    el.querySelector("#dj-branch").onchange = (e) => { state.dailyBranch = e.target.value; renderDailyJournal(el); };
    el.querySelector("#dj-export-csv").onclick = safeRun(() => {
      downloadFile(`energy-gym-daily-journal-${journal.date}.csv`, core.exportDailyJournalCSV(journal), "text/csv;charset=utf-8");
      toast("تم تصدير تقرير اليومية إلى Excel/CSV", "success");
    });
  }

  /* --------------------------------------------------------------------------
   * Boot & Event Wiring
   * -------------------------------------------------------------------------- */
  async function boot() {
    await core.init();
    syncGymBranding();
    updateNetworkBadge();

    window.addEventListener("online", updateNetworkBadge);
    window.addEventListener("offline", updateNetworkBadge);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").then((reg) => {
        if (reg && reg.update) reg.update();
      }).catch(() => {});
      let swReloading = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!swReloading) {
          swReloading = true;
          window.location.reload();
        }
      });
    }

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      document.getElementById("install-pwa-btn").classList.remove("hidden");
    });
    document.getElementById("install-pwa-btn").onclick = async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      document.getElementById("install-pwa-btn").classList.add("hidden");
    };

    // Login handlers
    document.getElementById("login-form").onsubmit = async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("login-error");
      errEl.classList.add("hidden");
      try {
        await core.login(
          document.getElementById("login-username").value,
          document.getElementById("login-password").value
        );
        document.getElementById("login-screen").classList.add("hidden");
        document.getElementById("app-shell").classList.remove("hidden");
        state.view = "dashboard";
        renderApp();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      }
    };

    document.getElementById("login-import-accounts-btn").onclick = () => {
      document.getElementById("login-import-accounts-input").click();
    };
    document.getElementById("login-import-accounts-input").onchange = safeRun(async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const bundle = JSON.parse(await f.text());
      const res = await core.importAccountsSyncJSON(bundle);
      toast(`تم استيراد ${res.imported} حساب موظف بنجاح — يمكنك تسجيل الدخول الآن`, "success");
      e.target.value = "";
    });

    document.getElementById("logout-btn").onclick = () => {
      core.logout();
      document.getElementById("app-shell").classList.add("hidden");
      document.getElementById("login-screen").classList.remove("hidden");
      document.getElementById("login-password").value = "";
    };

    document.getElementById("global-branch-filter").onchange = (e) => {
      state.globalBranch = e.target.value;
      renderApp();
    };
    document.getElementById("quick-sync-status-btn").onclick = () => {
      state.view = "settings";
      renderApp();
    };
    document.getElementById("open-sidebar-btn").onclick = () => {
      document.getElementById("sidebar").classList.add("open");
      document.getElementById("sidebar-overlay").classList.add("open");
    };
    document.getElementById("close-sidebar-btn").onclick = () => {
      document.getElementById("sidebar").classList.remove("open");
      document.getElementById("sidebar-overlay").classList.remove("open");
    };
    document.getElementById("sidebar-overlay").onclick = () => {
      document.getElementById("sidebar").classList.remove("open");
      document.getElementById("sidebar-overlay").classList.remove("open");
    };
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
