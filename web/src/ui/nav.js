// @ts-check
/* 导航：顶部分类按钮、面包屑、每个根目录各自的路径记忆、后退/前进历史栈。
 *
 * 三条容易踩的约束：
 * 1) 路径按**根目录**分别记忆（navByDir: rootPath → currentPath）：切目录不能覆盖上一个目录记的路径。
 * 2) 历史恢复期间必须置 navHistorySuppress，否则恢复动作本身又会 push 一条历史，形成自我循环。
 * 3) 点侧边栏/分类进入某目录时要把它所属分类同步回 activeFilter，
 *    否则「选了收藏/游客分类」后再点侧边栏会停留在错分类下。
 *
 * 依赖方向：nav → state / dom / util / i18n / dirtree / hooks（dirtree 不反向依赖 nav，无环）。
 */
import { state } from "../core/state.js";
import { dom } from "../core/dom.js";
import { escapeHTML, icon } from "../core/util.js";
import { t } from "../core/i18n.js";
import { renderDirTree } from "./dirtree.js";
import { requestRebuild } from "../core/hooks.js";

// 每个根目录各自记录的 currentPath（切换目录时恢复）
let navByDir = {};   // rootPath -> currentPath

/** 顶部导航：全部 / 收藏 / 游客 / 各分类按钮；点击分类进入该分类第一个根目录 */
export function renderNavBtns() {
  const nav = document.getElementById("nav");
  nav.innerHTML = `
    <button class="nav-btn ${state.activeDir === null && state.activeFilter !== "favorites" && state.activeFilter !== "guest" && state.activeFilter !== "search" ? "active" : ""}" data-filter="all">${escapeHTML(t("all"))}</button>
    <button class="nav-btn ${state.activeFilter === "favorites" ? "active" : ""}" data-filter="favorites" style="${state.activeFilter === "favorites" ? "background:#e63946;color:#fff" : "color:#e63946"}">${icon("heart", { size: "sm" })} ${escapeHTML(t("favorites") || "收藏")}</button>
    <button class="nav-btn ${state.activeFilter === "guest" ? "active" : ""}" data-filter="guest" style="${state.activeFilter === "guest" ? "background:#2f9e44;color:#fff" : "color:#2f9e44"}">${icon("user", { size: "sm" })} ${escapeHTML(t("guest") || "游客")}</button>
    ${Array.isArray(state.searchResult) && state.searchResult.length ? `
    <button class="nav-btn ${state.activeFilter === "search" ? "active" : ""}" data-filter="search">${escapeHTML(t("search") || "搜索")}</button>` : ""}
    ${state.categories.map(c => {
      // 该分类下第一个目录是否就是当前 state.activeDir
      const dirs = state.directories.filter(d => d.category === c.name);
      const isActive = dirs.some(d => d.path === state.activeDir);
      return `
      <button class="nav-btn ${isActive ? "active" : ""}"
              data-filter="${c.name}"
              style="${isActive ? `background:${c.color};color:#fff` : ""}">
        ${escapeHTML(c.label)}
      </button>`;
    }).join("")}
  `;
  nav.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const filter = (/** @type {HTMLElement} */ (btn)).dataset.filter;
      if (filter === "all") {
        // "全部" → 回到概览
        if (state.activeDir) { navByDir[state.activeDir] = state.currentPath; saveNav(); }
        state.activeDir = null;
        state.currentPath = "";
        state.activeFilter = "all";
        saveNav(); pushNavHistory();
        renderNavBtns();
        renderDirTree();
        requestRebuild();
      } else if (filter === "favorites") {
        // 收藏 → 进入收藏视图（收藏的图片在这里平铺）
        if (state.activeDir) { navByDir[state.activeDir] = state.currentPath; saveNav(); }
        state.activeDir = null;
        state.currentPath = "";
        state.activeFilter = "favorites";
        saveNav(); pushNavHistory();
        renderNavBtns();
        renderDirTree();
        requestRebuild();
      } else if (filter === "search") {
        // 搜索：临时虚拟视图，结果留在 state 里（不持久化），只切换视图
        state.activeFilter = "search";
        renderNavBtns();
        requestRebuild();
      } else if (filter === "guest") {
        // 游客 → 显示本地上传图片（预设分类，不可删改）
        if (state.activeDir) { navByDir[state.activeDir] = state.currentPath; saveNav(); }
        state.activeDir = null;
        state.currentPath = "";
        state.activeFilter = "guest";
        saveNav(); pushNavHistory();
        renderNavBtns();
        renderDirTree();
        requestRebuild();
      } else {
        // 点击分类 → 进入该分类对应的第一个根目录
        const dir = state.directories.find(d => d.category === filter);
        if (dir) switchDir(dir.path);
      }
    });
  });
}

/** 持久化当前浏览位置（activeDir + 每个根目录各自的路径 + 上次选中的视图）
 *  为什么要存 activeFilter：'favorites' / 'guest' 是**虚拟视图**（不挂在任何配置根上），
 *  只存 activeDir + 路径的话刷新后会掉回分类视图，用户上次选的收藏/游客就丢了。 */
export function saveNav() {
  if (state.activeDir) navByDir[state.activeDir] = state.currentPath;
  try {
    localStorage.setItem("galleryNav", JSON.stringify({
      activeDir: state.activeDir,
      navByDir: navByDir,
      activeFilter: state.activeFilter === "search" ? "all" : state.activeFilter
    }));
  } catch (_) {}
}

/** 记一条历史（恢复历史期间不记，防止自我循环） */
export function pushNavHistory() {
  if (state.navHistorySuppress) return;
  const navPoint = { activeDir: state.activeDir, currentPath: state.currentPath, activeFilter: state.activeFilter };
  // 截断前进栈（当前指针之后的历史丢弃）
  state.navHistory = state.navHistory.slice(0, state.navHistoryIdx + 1);
  // 避免连续重复
  const last = state.navHistory[state.navHistory.length - 1];
  if (last && last.activeDir === navPoint.activeDir && last.currentPath === navPoint.currentPath) return;
  state.navHistory.push(navPoint);
  state.navHistoryIdx = state.navHistory.length - 1;
}

export function navBack() {
  if (state.navHistoryIdx <= 0) return;
  state.navHistoryIdx--;
  const s = state.navHistory[state.navHistoryIdx];
  state.navHistorySuppress = true;
  state.activeDir = s.activeDir; state.currentPath = s.currentPath; state.activeFilter = s.activeFilter;
  saveNav(); renderNavBtns(); renderDirTree(); requestRebuild();
  state.navHistorySuppress = false;
}

export function navForward() {
  if (state.navHistoryIdx >= state.navHistory.length - 1) return;
  state.navHistoryIdx++;
  const s = state.navHistory[state.navHistoryIdx];
  state.navHistorySuppress = true;
  state.activeDir = s.activeDir; state.currentPath = s.currentPath; state.activeFilter = s.activeFilter;
  saveNav(); renderNavBtns(); renderDirTree(); requestRebuild();
  state.navHistorySuppress = false;
}

/** 刷新后回到上次浏览的目录（路径可能已失效，回退逻辑在 render() 里做） */
export function restoreNav() {
  try {
    const s = localStorage.getItem("galleryNav");
    if (!s) return;
    const o = JSON.parse(s);
    if (o && o.navByDir) navByDir = o.navByDir;
    if (o && o.activeDir && state.directories.some(d => d.path === o.activeDir)) {
      state.activeDir = o.activeDir;
      state.currentPath = navByDir[state.activeDir] || "";
      state.navRestoredFromMemory = state.currentPath !== "";
    }
    // 上次选中的视图。除了约定的 'all' | 'favorites' | 'guest'，进入某个分类目录时
    // activeFilter 会被置成**分类名**（用于 chip 高亮 + 按分类过滤图片，见 gallery.js 的图片过滤），
    // 这也属于"上次选中的状态"，一并恢复；但要校验它仍是个存在的分类，避免改名后恢复出空视图。
    // - 'favorites' / 'guest' 是虚拟视图，不依赖 activeDir：直接进入并清掉目录状态（与点击这两个 chip 后一致）
    //   —— 即使收藏/上传列表为空也照样进该视图（显示空态），这是「恢复上次选中」的要求
    // - 老的 galleryNav 没有 activeFilter 字段 ⇒ undefined ⇒ 落到 'all'，走原有分类视图恢复逻辑，不报错
    // - 其它任何异常/过期的值也一律当 'all'
    const savedFilter = o && o.activeFilter;
    if (savedFilter === "favorites" || savedFilter === "guest") {
      state.activeDir = null;
      state.currentPath = "";
      state.activeFilter = savedFilter;
    } else if (savedFilter && savedFilter !== "all" && (state.categories || []).some(c => c.name === savedFilter)) {
      state.activeFilter = savedFilter;
    } else {
      state.activeFilter = "all";
    }
  } catch (_) {}
}

/** 切换根目录：保存旧目录路径 → 设新 activeDir → 恢复新目录路径 */
export function switchDir(newDir) {
  if (state.activeDir) navByDir[state.activeDir] = state.currentPath;
  state.activeDir = newDir;
  state.currentPath = navByDir[newDir] || "";  // 恢复该目录上次路径（默认根目录）
  state.navRestoredFromMemory = state.currentPath !== "";   // 这次恢复的路径也可能是旧的
  state.activeFilter = "all";
  saveNav();
  pushNavHistory();
  renderNavBtns();
  renderDirTree();
  requestRebuild();
}

/** 面包屑：‹ 后退 / 首页 › 根目录 › 层级… / 张数 / 前进 › */
export function renderBreadcrumb(items, totalImgs) {
  const count = totalImgs != null ? totalImgs : (items && items.length) || 0;
  const canBack = state.navHistoryIdx > 0;
  const canForward = state.navHistoryIdx < state.navHistory.length - 1;
  let html = `<button class="nav-arrow ${canBack ? "" : "disabled"}" id="navBack" title="${escapeHTML(t("back") || "后退")}" ${canBack ? "" : "disabled"}>${icon("caret", { size: "sm", rotate: "left" })}</button>`;
  html += `<span class="crumb ${!state.activeDir ? "active" : ""}" data-nav-root data-root="all">${escapeHTML(t("home"))}</span>`;
  // 当前激活根目录
  if (state.activeDir) {
    const rootName = state.activeDir.split("/").pop() || state.activeDir;
    const rootActive = !state.currentPath;
    html += `<span class="crumb-sep">›</span><span class="crumb ${rootActive ? "active" : ""}" data-nav-root data-root="${escapeHTML(state.activeDir)}" data-path="">${escapeHTML(rootName)}</span>`;
    // 当前路径层级
    if (state.currentPath) {
      const parts = state.currentPath.split("/");
      let acc = "";
      parts.forEach((part, i) => {
        acc = acc ? acc + "/" + part : part;
        const isLast = i === parts.length - 1;
        html += `<span class="crumb-sep">›</span><span class="crumb ${isLast ? "active" : ""}" data-nav-root data-root="${escapeHTML(state.activeDir)}" data-path="${escapeHTML(acc)}">${escapeHTML(part)}</span>`;
      });
    }
  }
  html += `<span class="crumb-sep" style="margin-left:auto;font-size:12px;color:var(--muted)">${count} ${escapeHTML(t("imagesCount"))}</span>`;
  html += `<button class="nav-arrow ${canForward ? "" : "disabled"}" id="navForward" title="${escapeHTML(t("forward") || "前进")}" ${canForward ? "" : "disabled"}>${icon("caret", { size: "sm", rotate: "right" })}</button>`;
  dom.breadcrumb.innerHTML = html;
  dom.breadcrumb.querySelectorAll("[data-nav-root]").forEach(el =>
    el.addEventListener("click", () => {
      const root = (/** @type {HTMLElement} */ (el)).dataset.root;
      const path = (/** @type {HTMLElement} */ (el)).dataset.path || "";
      if (root === "all") { state.activeDir = null; state.currentPath = ""; }
      else { state.activeDir = root; state.currentPath = path; }
      saveNav();
      pushNavHistory();
      renderNavBtns(); renderDirTree(); requestRebuild();
    })
  );
  // 后退/前进按钮
  document.getElementById("navBack")?.addEventListener("click", navBack);
  document.getElementById("navForward")?.addEventListener("click", navForward);
}
