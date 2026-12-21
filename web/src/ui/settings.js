// @ts-check
/* 设置面板：标题/图标、分类、目录、本地上传图列表、自动更新时间、密码设置与保存。
 *
 * 保存是**防抖自动保存**（400ms）：所有编辑都直接改 state 再 saveSettings()，
 * 不设"保存"按钮；reload=true 表示这次改动会影响图片归属（目录增删/改分类），需要重新拉图。
 *
 * 密码区与自动更新区都是独立的 Custom Element（password-settings / auto-update-settings），
 * 自己渲染标题与文案，本模块不再参与它们的表单逻辑。
 *
 * 依赖方向：settings → state / dom / util / i18n / toast / nav / dirtree / data / hooks。
 */
import { state } from "../core/state.js";
import { dom } from "../core/dom.js";
import { escapeHTML, icon } from "../core/util.js";
import { t } from "../core/i18n.js";
import { showNotification } from "../core/toast.js";
import { renderNavBtns } from "./nav.js";
import { renderDirTree } from "./dirtree.js";
import { loadAPIImages } from "../data/data.js";
import { requestRebuild, setRenderSettingsImpl } from "../core/hooks.js";

let saveTimer = null;

export function renderSettings() {
  dom.galleryTitleInput.value = state.galleryTitle;
  // 输入框空着时用品牌标题做占位提示：空 = 跟随品牌（env/.env/清单/默认）
  dom.galleryTitleInput.placeholder = String(state.brand.title || "").trim() || "My Gallery";
  dom.faviconInput.value = state.favicon;
  renderCategories();
  renderDirectories();
  // 自动更新区是 <auto-update-settings> 自定义元素：标题、状态与「更新时间」都由组件自己渲染，
  // 这里既不需要挂载代码，也不需要额外拉一次 status（组件已拉，避免重复请求）。
  // 密码区同上，是 <password-settings>；上传图列表已从设置面板移除。
}

export function renderCategories() {
  dom.categoryList.innerHTML = state.categories.map((c, i) => `
    <li class="category-item">
      <label class="category-color" title="${escapeHTML(t("editColor"))}">
        <input type="color" value="${c.color || '#7c5cfc'}" data-idx="${i}" class="cat-color-input"/>
      </label>
      <input type="text" value="${escapeHTML(c.label)}" data-idx="${i}" class="cat-name-input" placeholder="${escapeHTML(t("categoryName"))}"/>
      <button class="category-del" data-idx="${i}" title="${escapeHTML(t("delete"))}">${icon("close", { size: "sm" })}</button>
    </li>
  `).join("");

  dom.categoryList.querySelectorAll(".cat-name-input").forEach(inp => {
    inp.addEventListener("input", e => {
      const input = /** @type {HTMLInputElement} */ (e.target);
      const idx = +input.dataset.idx;
      state.categories[idx].label = input.value;
      renderNavBtns(); renderDirTree(); renderDirectories(); requestRebuild();
      saveSettings();
    });
  });
  dom.categoryList.querySelectorAll(".cat-color-input").forEach(inp => {
    inp.addEventListener("input", e => {
      const input = /** @type {HTMLInputElement} */ (e.target);
      const idx = +input.dataset.idx;
      state.categories[idx].color = input.value;
      renderNavBtns(); renderDirTree(); renderDirectories(); requestRebuild();
      saveSettings();
    });
  });
  dom.categoryList.querySelectorAll(".category-del").forEach(btn => {
    btn.addEventListener("click", () => {
      const idx = +(/** @type {HTMLElement} */ (btn)).dataset.idx;
      const removed = state.categories[idx].name;
      state.categories.splice(idx, 1);
      // 引用被删分类的目录 → 回退 "all"
      state.directories.forEach(d => { if (d.category === removed) d.category = "all"; });
      if (state.activeFilter === removed) state.activeFilter = "all";
      renderCategories(); renderNavBtns(); renderDirTree(); renderDirectories(); requestRebuild();
      saveSettings();
    });
  });
}

export function renderDirectories() {
  dom.dirList.innerHTML = state.directories.map((d, i) => `
    <li class="dir-item-settings">
      <span class="dir-icon">${icon("folder")}</span>
      <input type="text" value="${escapeHTML(d.path)}" data-idx="${i}" class="dir-path-input" placeholder="${escapeHTML(t("dirPath"))}"/>
      <select data-idx="${i}" class="dir-cat-select" title="${escapeHTML(t("belongsTo"))}">
        <option value="all" ${d.category === "all" || !d.category ? "selected" : ""}>${escapeHTML(t("all"))}</option>
        ${state.categories.map(c =>
          `<option value="${c.name}" ${d.category === c.name ? "selected" : ""}>${escapeHTML(c.label)}</option>`
        ).join("")}
      </select>
      <button class="dir-del" data-idx="${i}" title="${escapeHTML(t("delete"))}">${icon("close", { size: "sm" })}</button>
    </li>
  `).join("");

  dom.dirList.querySelectorAll(".dir-path-input").forEach(inp => {
    inp.addEventListener("input", e => {
      const input = /** @type {HTMLInputElement} */ (e.target);
      state.directories[+input.dataset.idx].path = input.value;
      renderDirTree(); requestRebuild();
      saveSettings();
    });
  });
  dom.dirList.querySelectorAll(".dir-cat-select").forEach(sel => {
    sel.addEventListener("change", e => {
      const select = /** @type {HTMLSelectElement} */ (e.target);
      state.directories[+select.dataset.idx].category = select.value;
      renderDirTree();
      saveSettings(true);   // 分类归属变了 ⇒ 重新拉图
    });
  });
  dom.dirList.querySelectorAll(".dir-del").forEach(btn => {
    btn.addEventListener("click", () => {
      state.directories.splice(+(/** @type {HTMLElement} */ (btn)).dataset.idx, 1);
      if (state.activeDir && !state.directories.find(d => d.path === state.activeDir)) state.activeDir = null;
      renderDirectories(); renderDirTree(); requestRebuild();
      saveSettings(true);
    });
  });
}

/** 防抖保存（400ms）；reload=true ⇒ 改动影响图片归属，保存后重新拉图 */
export function saveSettings(reload = false) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await window.API.apiPost("/lumigather", { title: state.galleryTitle, categories: state.categories, directories: state.directories });
      showNotification(t("settingsSaved"), "success");
      if (reload) await loadAPIImages();
    } catch (e) {
      console.warn("save failed:", e);
      showNotification(t("saveFailed") + e.message, "error");
    }
  }, 400);
}

/** 分类「+」：在列表下方插入内联编辑框（Enter 确认 / Esc 取消） */
export function openAddCategoryInline() {
  const li = document.createElement("li");
  li.className = "category-add-inline";
  li.innerHTML = `<input type="text" class="cat-name-input" placeholder="${escapeHTML(t("newCategoryName"))}" autofocus/><button class="cat-confirm">${icon("check", { size: "sm" })}</button>`;
  dom.categoryList.appendChild(li);
  const input = /** @type {HTMLInputElement} */ (li.querySelector(".cat-name-input"));
  const btn = li.querySelector(".cat-confirm");
  input.focus();
  function confirmAdd() {
    const name = input.value.trim();
    if (!name) { li.remove(); return; }
    const colors = ["#c084fc","#4ade80","#f472b6","#60a5fa","#fbbf24","#fb923c","#38bdf8","#34d399"];
    // 分类 id（name）与显示名（label）保持一致：索引目录按 id 命名（cache-index/<id>），
    // 若这里做 slug 化，前端显示「崩坏3」而索引目录叫「bh3」就对不上。
    // 目录名由服务端 index-store 的 slugKey() 负责文件系统安全，不需要在前端 slug 化。
    state.categories.push({ name: name, label: name, color: colors[state.categories.length % colors.length] });
    renderCategories(); renderNavBtns(); renderDirTree(); renderDirectories(); requestRebuild();
    saveSettings();
  }
  btn.addEventListener("click", confirmAdd);
  input.addEventListener("keydown", e => {
    if (e.key === "Enter") { e.preventDefault(); confirmAdd(); }
    if (e.key === "Escape") li.remove();
  });
}

/** 目录「+」：本机目录浏览器。选定后默认归到 all，之后可在列表里改分类 */
let dirBrowserOpen = false;
export function openAddDirectoryBrowser() {
  if (dirBrowserOpen) return;
  dirBrowserOpen = true;
  const li = document.createElement("li");
  li.className = "dir-browser-inline";
  li.innerHTML = `
    <div class="dir-browser">
      <div class="dir-browser-path">
        <button class="db-up icon-text" title="上级">${icon("caret", { size: "sm", rotate: "up", fill: true })}</button>
        <span class="db-cwd">/</span>
      </div>
      <ul class="db-list"></ul>
      <div class="db-actions">
        <button class="db-select icon-text">${icon("folder-open")} 选择此目录</button>
        <button class="db-cancel">取消</button>
      </div>
    </div>
  `;
  dom.dirList.appendChild(li);
  let cwd = window.__LUMIGATHER_FS_ROOT || "/";
  const upBtn = /** @type {HTMLButtonElement} */ (li.querySelector(".db-up"));
  async function loadDirList(root) {
    try {
      const data = await window.API.apiGet(`/directories?root=${encodeURIComponent(root)}`);
      cwd = data.root;
      li.querySelector(".db-cwd").textContent = cwd;
      // 请求越界被钳回 → 明确提示（静默回退会看起来像「📁↑ 按钮坏了」）
      if (data.clamped) showNotification(t("browseTopReached"), "info");
      // 到顶（浏览上限 / 文件系统根）时禁用 ↑ 并说明原因
      upBtn.disabled = !data.canUp;
      upBtn.title = data.canUp ? t("dirUp") : t("browseTopReached");
      const ul = li.querySelector(".db-list");
      ul.innerHTML = (data.items || []).map(name => `<li class="db-item" data-name="${escapeHTML(name)}">${icon("folder", { size: "sm" })} ${escapeHTML(name)}</li>`).join("");
      ul.querySelectorAll(".db-item").forEach(item => {
        // cwd 为 "/" 时不拼出 "//name"
        item.addEventListener("click", () => loadDirList((cwd === "/" ? "" : cwd) + "/" + (/** @type {HTMLElement} */ (item)).dataset.name));
      });
    } catch (e) {
      li.querySelector(".db-list").innerHTML = `<li style="color:var(--muted)">无法读取</li>`;
    }
  }
  upBtn.addEventListener("click", () => {
    const parts = cwd.split("/").filter(Boolean);
    parts.pop();
    loadDirList("/" + parts.join("/"));
  });
  li.querySelector(".db-select").addEventListener("click", () => {
    // 选定后默认归到 all，作为它的子文件夹，之后可在列表里改分类
    state.directories.push({ path: cwd, category: "all" });
    li.remove(); dirBrowserOpen = false;
    renderDirectories(); renderNavBtns(); renderDirTree(); requestRebuild();
    saveSettings(true);
    showNotification(t("settingsSaved"), "success");
  });
  li.querySelector(".db-cancel").addEventListener("click", () => { li.remove(); dirBrowserOpen = false; });
  loadDirList(cwd);
}

// 自己注册成「设置面板重绘」的实现（auth.js 登录成功后通过 hooks 调用，避免循环 import）
setRenderSettingsImpl(renderSettings);
