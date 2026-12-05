/* 设置面板：标题/图标、分类、目录、本地上传图列表、自动更新时间、密码设置与保存。
 *
 * 保存是**防抖自动保存**（400ms）：所有编辑都直接改 state 再 saveSettings()，
 * 不设"保存"按钮；reload=true 表示这次改动会影响图片归属（目录增删/改分类），需要重新拉图。
 *
 * 依赖方向：settings → state / dom / util / i18n / toast / auth / nav / dirtree / data / hooks。
 *   auth 需要在登录成功后重绘本面板，但本模块要用 auth 的 updateAuthUI ——
 *   互相 import 会成环，因此本模块自己注册到 hooks.setRenderSettingsImpl，auth 只调出口。
 */
import { state } from "./state.js";
import { dom } from "./dom.js";
import { escapeHTML } from "./util.js";
import { t } from "./i18n.js";
import { showNotification } from "./toast.js";
import { updateAuthUI, syncPasswordUI } from "./auth.js";
import { renderNavBtns } from "./nav.js";
import { renderDirTree } from "./dirtree.js";
import { loadAPIImages } from "./data.js";
import { requestRebuild, setRenderSettingsImpl } from "./hooks.js";

let saveTimer = null;

export function renderSettings() {
  dom.galleryTitleInput.value = state.galleryTitle;
  // 输入框空着时用品牌标题做占位提示：空 = 跟随品牌（env/.env/清单/默认）
  dom.galleryTitleInput.placeholder = String(state.brand.title || "").trim() || "My Gallery";
  dom.faviconInput.value = state.favicon;
  renderCategories();
  renderDirectories();
  renderUserImages();
  renderUpdateTime();
  // 自动更新卡片：blueprint 通用件（auto-update-card.js 自包含，mount 幂等）
  if (window.AutoUpdateCard && document.getElementById("autoUpdateToggle")) {
    window.AutoUpdateCard.mount();
  }
}

/** 更新时间：只读展示自动更新后端上报的 lastUpdatedAt，不含任何操作入口 */
export async function renderUpdateTime() {
  const el = document.getElementById("updateTimeText");
  if (!el) return;
  try {
    const res = await window.API.apiGet("/auto-update/status");
    const ts = (res && res.status && res.status.lastUpdatedAt) || 0;
    if (!ts) { el.textContent = t("updateTimeNever"); return; }
    const d = new Date(ts);
    const pad = n => String(n).padStart(2, "0");
    el.textContent = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} `
      + `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch (e) {
    // 后端未启用自动更新时接口可能不可达，保持提示文案即可
    el.textContent = t("updateTimeNever");
  }
}

export function renderCategories() {
  dom.categoryList.innerHTML = state.categories.map((c, i) => `
    <li class="category-item">
      <label class="category-color" title="${escapeHTML(t("editColor"))}">
        <input type="color" value="${c.color}" data-idx="${i}" class="cat-color-input"/>
      </label>
      <input type="text" value="${escapeHTML(c.label)}" data-idx="${i}" class="cat-name-input" placeholder="${escapeHTML(t("categoryName"))}"/>
      <button class="category-del" data-idx="${i}" title="${escapeHTML(t("delete"))}">✕</button>
    </li>
  `).join("");

  dom.categoryList.querySelectorAll(".cat-name-input").forEach(inp => {
    inp.addEventListener("input", e => {
      const idx = +e.target.dataset.idx;
      state.categories[idx].label = e.target.value;
      renderNavBtns(); renderDirTree(); renderDirectories(); requestRebuild();
    });
  });
  dom.categoryList.querySelectorAll(".cat-color-input").forEach(inp => {
    inp.addEventListener("input", e => {
      const idx = +e.target.dataset.idx;
      state.categories[idx].color = e.target.value;
      renderNavBtns(); renderDirTree(); renderDirectories(); requestRebuild();
    });
  });
  dom.categoryList.querySelectorAll(".category-del").forEach(btn => {
    btn.addEventListener("click", () => {
      const idx = +btn.dataset.idx;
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
      <span class="dir-icon">📁</span>
      <input type="text" value="${escapeHTML(d.path)}" data-idx="${i}" class="dir-path-input" placeholder="${escapeHTML(t("dirPath"))}"/>
      <select data-idx="${i}" class="dir-cat-select" title="${escapeHTML(t("belongsTo"))}">
        <option value="all" ${d.category === "all" || !d.category ? "selected" : ""}>${escapeHTML(t("all"))}</option>
        ${state.categories.map(c =>
          `<option value="${c.name}" ${d.category === c.name ? "selected" : ""}>${escapeHTML(c.label)}</option>`
        ).join("")}
      </select>
      <button class="dir-del" data-idx="${i}" title="${escapeHTML(t("delete"))}">✕</button>
    </li>
  `).join("");

  dom.dirList.querySelectorAll(".dir-path-input").forEach(inp => {
    inp.addEventListener("input", e => {
      state.directories[+e.target.dataset.idx].path = e.target.value;
      renderDirTree(); requestRebuild();
      saveSettings();
    });
  });
  dom.dirList.querySelectorAll(".dir-cat-select").forEach(sel => {
    sel.addEventListener("change", e => {
      state.directories[+e.target.dataset.idx].category = e.target.value;
      renderDirTree();
      saveSettings(true);   // 分类归属变了 ⇒ 重新拉图
    });
  });
  dom.dirList.querySelectorAll(".dir-del").forEach(btn => {
    btn.addEventListener("click", () => {
      state.directories.splice(+btn.dataset.idx, 1);
      if (state.activeDir && !state.directories.find(d => d.path === state.activeDir)) state.activeDir = null;
      renderDirectories(); renderDirTree(); requestRebuild();
      saveSettings(true);
    });
  });
}

export function renderUserImages() {
  dom.imageList.innerHTML = state.userImages.map((img, i) => `
    <li class="image-item">
      <img src="${escapeHTML(img.src)}" alt=""/>
      <span>${escapeHTML(img.title)}</span>
      <button class="img-del" data-idx="${i}" title="${escapeHTML(t("delete"))}">✕</button>
    </li>
  `).join("");
  dom.imageList.querySelectorAll(".img-del").forEach(btn => {
    btn.addEventListener("click", () => {
      state.userImages.splice(+btn.dataset.idx, 1);
      renderUserImages(); requestRebuild();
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

/** 设置/修改密码：首次进入无需旧密码，已设密码则须验旧密码 */
export async function submitPassword() {
  if (!dom.pwNewEl || !dom.pwSubmitBtn) return;
  const next = dom.pwNewEl.value || "";
  if (dom.pwErrorEl) dom.pwErrorEl.style.display = "none";
  if (dom.pwOkEl) dom.pwOkEl.style.display = "none";

  const fail = (msg) => { if (dom.pwErrorEl) { dom.pwErrorEl.textContent = msg; dom.pwErrorEl.style.display = "block"; } };
  if (next.length < 4) return fail(t("pwTooShort"));
  if (next !== (dom.pwConfirmEl ? dom.pwConfirmEl.value : "")) return fail(t("pwMismatch"));
  if (state.passwordSet && !(dom.pwOldEl && dom.pwOldEl.value)) return fail(t("pwNeedOld"));

  dom.pwSubmitBtn.disabled = true;
  try {
    await window.API.apiPost("/change-password", {
      password: next,
      oldPassword: dom.pwOldEl ? dom.pwOldEl.value : "",
    });
    // 首次设置后服务端即要求登录，本机已是设置态 → 标记为已登录
    state.passwordSet = true;
    state.authed = true;
    updateAuthUI();
    syncPasswordUI();
    if (dom.pwOldEl) dom.pwOldEl.value = "";
    dom.pwNewEl.value = "";
    if (dom.pwConfirmEl) dom.pwConfirmEl.value = "";
    if (dom.pwOkEl) dom.pwOkEl.style.display = "block";
  } catch (e) {
    fail(e && e.message ? e.message : t("pwFailed"));
  } finally {
    dom.pwSubmitBtn.disabled = false;
  }
}

// 自己注册成「设置面板重绘」的实现（auth.js 登录成功后通过 hooks 调用，避免循环 import）
setRenderSettingsImpl(renderSettings);
