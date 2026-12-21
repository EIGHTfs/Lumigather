/* 本文件由 scripts/build-web.mjs 从 web/src/ 生成，请勿手改。 */
(() => {
  // web/src/core/state.js
  var SUPPORTED_LANGS = ["zh-CN", "en"];
  var storedLang = localStorage.getItem("galleryLang");
  var state = {
    /* ── 语言 ── */
    lang: SUPPORTED_LANGS.includes(storedLang) ? storedLang : "zh-CN",
    i18n: {},
    // 当前语言字典（loadLang 填入）
    /* ── 品牌与标题（设置页 > 品牌链；品牌只做兜底） ── */
    galleryTitle: "",
    // 设置页的标题（/api/lumigather → data.title）；空 = 没设过，回退品牌链
    favicon: "",
    // 由设置页决定：emoji 或图片 URL
    brand: {},
    // 品牌默认值（/api/lumigather → data.brand）：只兜底，绝不覆盖设置页的值
    /* ── 当前浏览位置 ── */
    activeFilter: "all",
    // 选中的分类名，或 "all" / "favorites" / "guest" / "search"
    searchQuery: "",
    // 当前搜索词（仅搜索视图显示用）
    searchResult: null,
    // null=没搜过；有值=按仓库分段的目录条目 [{category, entries:[{k,dir,dirMtime,items}]}]
    activeDir: null,
    // 当前配置根目录 path
    currentPath: "",
    // 当前相对路径（相对根目录，""=根）
    sortBy: "name",
    // "name" | "count" | "time"
    sortOrder: "asc",
    // "asc" | "desc"；切换字段时由排序栏给出该字段默认方向
    /* ── 导航历史（顶部 < > 后退前进）─── */
    navHistory: [],
    // 路径历史栈 [{activeDir, currentPath, activeFilter}, ...]
    navHistoryIdx: -1,
    // 当前指针（-1=空栈）
    navHistorySuppress: false,
    // 恢复历史时不 push（防循环）
    navRestoredFromMemory: false,
    // 本层是否刚从"记忆路径"恢复（决定路径失效时能否自动回退）
    /* ── 收藏 ── */
    favoriteImages: [],
    // [{src, name, title, cat, ...}]
    favoriteSrcs: /* @__PURE__ */ new Set(),
    // 收藏 src 集合（快速查找）
    authedUser: false,
    // 是否登录（登录后才能点收藏）
    /* ── 登录态 ── */
    authed: false,
    // 当前会话已登录
    passwordSet: false,
    // 服务端是否设置了访问密码
    /* ── 数据 ── */
    loading: false,
    layerLoaded: false,
    // 本层数据是否已至少加载过一次（区分"还没加载"与"路径已失效"）
    categories: [],
    // [{ name, label, color }]
    directories: [],
    // [{ path, category }]
    apiImages: [],
    // 来自服务端文件系统
    userImages: [],
    // 本地上传
    uploadedImages: [],
    // 服务端 uploads/ 目录图片（游客上传，重启后仍可见）
    dirTreeByRoot: /* @__PURE__ */ new Map(),
    // 服务端子目录结构：root → Map(绝对 relPath → {name, relPath, count, mtime, hasSub})
    /* ── 灯箱 ── */
    lightboxIdx: -1,
    lbList: [],
    // 当前 lightbox 可浏览数组
    /* ── 折叠/展开（localStorage 持久化）─── */
    collapsedZips: /* @__PURE__ */ new Set(),
    // 手动收起的压缩包（key=zip路径）
    expandedGroups: /* @__PURE__ */ new Set(),
    // 手动展开的分组（默认折叠，key=分组名）
    collapsedTreeNodes: /* @__PURE__ */ new Set()
    // 手动折叠的侧边栏节点（key=rootPath|relPath）
  };

  // web/src/core/dom.js
  var dom = {
    gallery: document.getElementById("gallery"),
    breadcrumb: document.getElementById("breadcrumb"),
    dirTree: document.getElementById("dirTree"),
    lightbox: document.getElementById("lightbox"),
    lbImgCur: (
      /** @type {HTMLImageElement} */
      document.getElementById("lbImgCur")
    ),
    lbImgPrev: (
      /** @type {HTMLImageElement} */
      document.getElementById("lbImgPrev")
    ),
    lbImgNext: (
      /** @type {HTMLImageElement} */
      document.getElementById("lbImgNext")
    ),
    lbCarousel: document.getElementById("lbCarousel"),
    lbInfo: document.getElementById("lbInfo"),
    empty: document.getElementById("empty"),
    collapseBtn: document.getElementById("sidebarToggle"),
    app: document.querySelector(".app"),
    sidebar: document.querySelector(".sidebar"),
    drawerBackdrop: document.getElementById("drawerBackdrop"),
    searchBar: document.getElementById("searchBar"),
    langBtn: document.getElementById("langBtn"),
    settingsPanel: document.getElementById("settingsPanel"),
    settingsBtn: document.getElementById("settingsBtn"),
    settingsLogoutBtn: document.getElementById("settingsLogout"),
    galleryTitleInput: (
      /** @type {HTMLInputElement} */
      document.getElementById("galleryTitleInput")
    ),
    faviconInput: (
      /** @type {HTMLInputElement} */
      document.getElementById("faviconInput")
    ),
    categoryList: document.getElementById("categoryList"),
    dirList: document.getElementById("dirList"),
    loginBtn: document.getElementById("loginBtn"),
    loginModal: document.getElementById("loginModal"),
    loginClose: document.getElementById("loginClose"),
    loginPassword: (
      /** @type {HTMLInputElement} */
      document.getElementById("loginPassword")
    ),
    loginError: document.getElementById("loginError"),
    loginSubmit: document.getElementById("loginSubmit"),
    passwordSettings: document.getElementById("passwordSettings"),
    uploadBtn: document.getElementById("uploadBtn"),
    fileInput: (
      /** @type {HTMLInputElement} */
      document.getElementById("fileInput")
    )
  };

  // web/src/core/util.js
  function icon(name, { size = "", rotate = "", fill = false } = {}) {
    const cls = ["icon", size ? `icon--${size}` : "", rotate ? `icon--${rotate}` : "", fill ? "icon--fill" : ""].filter(Boolean).join(" ");
    return `<svg class="${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
  }
  function escapeHTML(str) {
    return String(str ?? "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[m]);
  }
  function fmtTime(ts) {
    if (!ts) return "";
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function fmtSize(bytes) {
    if (bytes == null) return "";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }
  function isImageRef(value) {
    const v = String(value || "").trim();
    if (!v) return false;
    if (/^(?:https?:|data:|\/|\.\/|\.\.\/)/i.test(v)) return true;
    return /\.(?:png|jpe?g|gif|webp|svg|ico|avif|bmp)(?:[?#]|$)/i.test(v);
  }

  // web/src/core/toast.js
  var toastTimer = null;
  function showNotification(msg, type = "info") {
    let toast = document.getElementById("toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "toast";
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.className = "toast show " + type;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
  }

  // web/src/core/hooks.js
  var rebuildImpl = () => {
  };
  var langUiRefreshImpl = () => {
  };
  var renderSettingsImpl = () => {
  };
  function setRebuildImpl(fn) {
    rebuildImpl = fn;
  }
  function requestRebuild() {
    rebuildImpl();
  }
  function setLangUiRefreshImpl(fn) {
    langUiRefreshImpl = fn;
  }
  function refreshLangDependentUi() {
    langUiRefreshImpl();
  }
  function setRenderSettingsImpl(fn) {
    renderSettingsImpl = fn;
  }
  function requestRenderSettings() {
    renderSettingsImpl();
  }

  // web/src/core/i18n.js
  async function loadLang(l) {
    state.lang = l;
    localStorage.setItem("galleryLang", state.lang);
    try {
      const res = await fetch(`./locales/${state.lang}.json?t=${Date.now()}`);
      state.i18n = await res.json();
    } catch (e) {
      console.warn("lang load failed:", e);
      state.i18n = {};
    }
    document.documentElement.lang = state.lang;
    applyI18nStatic();
    if (dom.langBtn) {
      dom.langBtn.textContent = state.lang === "en" ? "EN" : "中";
      dom.langBtn.title = t("langSwitch");
    }
    refreshLangDependentUi();
  }
  function t(key, vars) {
    let s = state.i18n[key] != null ? state.i18n[key] : key;
    if (vars) for (const k in vars) s = s.split("{" + k + "}").join(vars[k]);
    return s;
  }
  function applyI18nStatic() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = (
        /** @type {HTMLElement} */
        el.dataset.i18n
      );
      if (state.i18n[key] != null) el.textContent = state.i18n[key];
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
      const key = (
        /** @type {HTMLElement} */
        el.dataset.i18nPh
      );
      if (state.i18n[key] != null) /** @type {HTMLInputElement} */
      el.placeholder = state.i18n[key];
    });
    document.querySelectorAll("[data-i18n-title]").forEach((el) => {
      const key = (
        /** @type {HTMLElement} */
        el.dataset.i18nTitle
      );
      if (state.i18n[key] != null) /** @type {HTMLElement} */
      el.title = state.i18n[key];
    });
  }

  // web/src/core/brand.js
  function effectiveTitle() {
    return String(state.galleryTitle || "").trim() || String(state.brand.title || "").trim();
  }
  function applyBrandText() {
    const text = String(state.galleryTitle || "").trim() || String(state.brand.displayTitle || "").trim() || String(state.brand.title || "").trim();
    if (!text) return;
    const el = document.querySelector(".logo-text");
    if (el) el.textContent = text;
  }
  function applyTabMeta() {
    const title = effectiveTitle();
    if (title) document.title = title;
    const brandIcon = String(state.brand.icon || "").trim();
    let href = isImageRef(brandIcon) ? brandIcon : "./favicon.svg";
    let logoHtml = icon("diamond", { fill: true });
    let logoText = "";
    const fav = String(state.favicon || "").trim();
    if (fav) {
      if (isImageRef(fav)) {
        href = fav;
        logoHtml = "";
      } else {
        logoHtml = "";
        logoText = fav;
      }
    }
    if (isImageRef(href)) {
      let iconLink = document.querySelector('link[rel="icon"]');
      if (!iconLink) {
        iconLink = document.createElement("link");
        iconLink.rel = "icon";
        document.head.appendChild(iconLink);
      }
      iconLink.href = href;
    }
    const logoIcon = document.getElementById("logoIcon");
    if (logoIcon) {
      if (logoText) {
        logoIcon.textContent = logoText;
      } else if (logoHtml) {
        logoIcon.innerHTML = logoHtml;
      } else if (fav) {
        logoIcon.textContent = "";
        logoIcon.innerHTML = `<img src="${escapeHTML(fav)}" alt="" style="width:1.2em;height:1.2em;vertical-align:middle"/>`;
      }
    }
  }

  // web/src/ui/dirtree.js
  function buildDirTreeFor(rootPath) {
    const root = { name: rootPath.split("/").pop() || rootPath, relPath: "", children: /* @__PURE__ */ new Map() };
    const tree = state.dirTreeByRoot.get(rootPath);
    if (!tree) return root;
    for (const rel of tree.keys()) {
      let node = root;
      let acc = "";
      for (const part of rel.split("/")) {
        acc = acc ? acc + "/" + part : part;
        if (!node.children.has(part)) node.children.set(part, { name: part, relPath: acc, children: /* @__PURE__ */ new Map() });
        node = node.children.get(part);
      }
    }
    return root;
  }
  function renderDirTree() {
    if (!state.categories.length) {
      dom.dirTree.innerHTML = "";
      return;
    }
    let html = `<li class="dir-item ${state.activeDir === null ? "active" : ""}"
      data-root="all"><span class="dir-icon">${icon("diamond", { fill: true })}</span><span>${escapeHTML(t("all"))}</span></li>`;
    const catOrder = {};
    state.categories.forEach((c, i) => catOrder[c.name] = i);
    const grouped = {};
    state.directories.forEach((d) => {
      const cat = catOrder[d.category] !== void 0 ? d.category : state.categories[0]?.name || "all";
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(d);
    });
    const activeRoot = state.activeDir;
    const activePath = state.currentPath;
    state.categories.forEach((c) => {
      const dirs = grouped[c.name] || [];
      if (!dirs.length) return;
      html += `<li class="dir-group">
      <span class="dir-group-label" style="color:${c.color}">
        <span class="dot" style="background:${c.color}"></span>${escapeHTML(c.label)}
      </span>
      <ul>`;
      dirs.forEach((d) => {
        const name = d.path.split("/").pop() || d.path;
        const isActiveRoot = activeRoot === d.path;
        const cls = activeRoot === d.path && !state.currentPath ? "active" : "";
        html += `<li class="dir-item ${cls}" data-root="${escapeHTML(d.path)}" data-path="">
        <span class="dir-icon">${icon(isActiveRoot ? "folder-open" : "folder")}</span><span title="${escapeHTML(d.path)}">${escapeHTML(name)}</span>
      </li>`;
        if (isActiveRoot) {
          const tree = buildDirTreeFor(d.path);
          html += renderTreeChildren(tree, activePath, 1, d.path);
        }
      });
      html += `</ul></li>`;
    });
    dom.dirTree.innerHTML = html;
  }
  function renderTreeChildren(parentNode, activePath, depth, rootPath) {
    let html = "";
    parentNode.children.forEach((child) => {
      const active = activePath === child.relPath;
      const isAncestor = !!activePath && (activePath === child.relPath || activePath.startsWith(child.relPath + "/"));
      const nodeKey = rootPath + "|" + child.relPath;
      const manuallyCollapsed = state.collapsedTreeNodes.has(nodeKey);
      const expanded = (active || isAncestor) && !manuallyCollapsed;
      const hasKids = child.children.size > 0;
      const glyph = hasKids ? icon("caret", { size: "sm", rotate: expanded ? "down" : "right", fill: true }) : icon("folder", { size: "sm" });
      html += `<li class="dir-item ${active ? "active" : ""} ${manuallyCollapsed ? "collapsed" : ""}" data-root="${escapeHTML(rootPath)}" data-path="${escapeHTML(child.relPath)}" data-node-key="${escapeHTML(nodeKey)}" data-has-kids="${hasKids ? "1" : "0"}" style="padding-left:${30 + depth * 16}px">
      <span class="dir-icon">${glyph}</span><span title="${escapeHTML(child.relPath)}">${escapeHTML(child.name)}</span>
    </li>`;
      if (expanded && hasKids) html += renderTreeChildren(child, activePath, depth + 1, rootPath);
    });
    return html;
  }

  // web/src/ui/nav.js
  var navByDir = {};
  function renderNavBtns() {
    const nav = document.getElementById("nav");
    nav.innerHTML = `
    <button class="nav-btn ${state.activeDir === null && state.activeFilter !== "favorites" && state.activeFilter !== "guest" && state.activeFilter !== "search" ? "active" : ""}" data-filter="all">${escapeHTML(t("all"))}</button>
    <button class="nav-btn ${state.activeFilter === "favorites" ? "active" : ""}" data-filter="favorites" style="${state.activeFilter === "favorites" ? "background:#e63946;color:#fff" : "color:#e63946"}">${icon("heart", { size: "sm" })} ${escapeHTML(t("favorites") || "收藏")}</button>
    <button class="nav-btn ${state.activeFilter === "guest" ? "active" : ""}" data-filter="guest" style="${state.activeFilter === "guest" ? "background:#2f9e44;color:#fff" : "color:#2f9e44"}">${icon("user", { size: "sm" })} ${escapeHTML(t("guest") || "游客")}</button>
    ${Array.isArray(state.searchResult) && state.searchResult.length ? `
    <button class="nav-btn ${state.activeFilter === "search" ? "active" : ""}" data-filter="search">${escapeHTML(t("search") || "搜索")}</button>` : ""}
    ${state.categories.map((c) => {
      const dirs = state.directories.filter((d) => d.category === c.name);
      const isActive = dirs.some((d) => d.path === state.activeDir);
      return `
      <button class="nav-btn ${isActive ? "active" : ""}"
              data-filter="${c.name}"
              style="${isActive ? `background:${c.color};color:#fff` : ""}">
        ${escapeHTML(c.label)}
      </button>`;
    }).join("")}
  `;
    nav.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const filter = (
          /** @type {HTMLElement} */
          btn.dataset.filter
        );
        if (filter === "all") {
          if (state.activeDir) {
            navByDir[state.activeDir] = state.currentPath;
            saveNav();
          }
          state.activeDir = null;
          state.currentPath = "";
          state.activeFilter = "all";
          saveNav();
          pushNavHistory();
          renderNavBtns();
          renderDirTree();
          requestRebuild();
        } else if (filter === "favorites") {
          if (state.activeDir) {
            navByDir[state.activeDir] = state.currentPath;
            saveNav();
          }
          state.activeDir = null;
          state.currentPath = "";
          state.activeFilter = "favorites";
          saveNav();
          pushNavHistory();
          renderNavBtns();
          renderDirTree();
          requestRebuild();
        } else if (filter === "search") {
          state.activeFilter = "search";
          renderNavBtns();
          requestRebuild();
        } else if (filter === "guest") {
          if (state.activeDir) {
            navByDir[state.activeDir] = state.currentPath;
            saveNav();
          }
          state.activeDir = null;
          state.currentPath = "";
          state.activeFilter = "guest";
          saveNav();
          pushNavHistory();
          renderNavBtns();
          renderDirTree();
          requestRebuild();
        } else {
          const dir = state.directories.find((d) => d.category === filter);
          if (dir) switchDir(dir.path);
        }
      });
    });
  }
  function saveNav() {
    if (state.activeDir) navByDir[state.activeDir] = state.currentPath;
    try {
      localStorage.setItem("galleryNav", JSON.stringify({
        activeDir: state.activeDir,
        navByDir,
        activeFilter: state.activeFilter === "search" ? "all" : state.activeFilter
      }));
    } catch (_) {
    }
  }
  function pushNavHistory() {
    if (state.navHistorySuppress) return;
    const navPoint = { activeDir: state.activeDir, currentPath: state.currentPath, activeFilter: state.activeFilter };
    state.navHistory = state.navHistory.slice(0, state.navHistoryIdx + 1);
    const last = state.navHistory[state.navHistory.length - 1];
    if (last && last.activeDir === navPoint.activeDir && last.currentPath === navPoint.currentPath) return;
    state.navHistory.push(navPoint);
    state.navHistoryIdx = state.navHistory.length - 1;
  }
  function navBack() {
    if (state.navHistoryIdx <= 0) return;
    state.navHistoryIdx--;
    const s = state.navHistory[state.navHistoryIdx];
    state.navHistorySuppress = true;
    state.activeDir = s.activeDir;
    state.currentPath = s.currentPath;
    state.activeFilter = s.activeFilter;
    saveNav();
    renderNavBtns();
    renderDirTree();
    requestRebuild();
    state.navHistorySuppress = false;
  }
  function navForward() {
    if (state.navHistoryIdx >= state.navHistory.length - 1) return;
    state.navHistoryIdx++;
    const s = state.navHistory[state.navHistoryIdx];
    state.navHistorySuppress = true;
    state.activeDir = s.activeDir;
    state.currentPath = s.currentPath;
    state.activeFilter = s.activeFilter;
    saveNav();
    renderNavBtns();
    renderDirTree();
    requestRebuild();
    state.navHistorySuppress = false;
  }
  function restoreNav() {
    try {
      const s = localStorage.getItem("galleryNav");
      if (!s) return;
      const o = JSON.parse(s);
      if (o && o.navByDir) navByDir = o.navByDir;
      if (o && o.activeDir && state.directories.some((d) => d.path === o.activeDir)) {
        state.activeDir = o.activeDir;
        state.currentPath = navByDir[state.activeDir] || "";
        state.navRestoredFromMemory = state.currentPath !== "";
      }
      const savedFilter = o && o.activeFilter;
      if (savedFilter === "favorites" || savedFilter === "guest") {
        state.activeDir = null;
        state.currentPath = "";
        state.activeFilter = savedFilter;
      } else if (savedFilter && savedFilter !== "all" && (state.categories || []).some((c) => c.name === savedFilter)) {
        state.activeFilter = savedFilter;
      } else {
        state.activeFilter = "all";
      }
    } catch (_) {
    }
  }
  function switchDir(newDir) {
    if (state.activeDir) navByDir[state.activeDir] = state.currentPath;
    state.activeDir = newDir;
    state.currentPath = navByDir[newDir] || "";
    state.navRestoredFromMemory = state.currentPath !== "";
    state.activeFilter = "all";
    saveNav();
    pushNavHistory();
    renderNavBtns();
    renderDirTree();
    requestRebuild();
  }
  function renderBreadcrumb(items, totalImgs) {
    const count = totalImgs != null ? totalImgs : items && items.length || 0;
    const canBack = state.navHistoryIdx > 0;
    const canForward = state.navHistoryIdx < state.navHistory.length - 1;
    let html = `<button class="nav-arrow ${canBack ? "" : "disabled"}" id="navBack" title="${escapeHTML(t("back") || "后退")}" ${canBack ? "" : "disabled"}>${icon("caret", { size: "sm", rotate: "left" })}</button>`;
    html += `<span class="crumb ${!state.activeDir ? "active" : ""}" data-nav-root data-root="all">${escapeHTML(t("home"))}</span>`;
    if (state.activeDir) {
      const rootName = state.activeDir.split("/").pop() || state.activeDir;
      const rootActive = !state.currentPath;
      html += `<span class="crumb-sep">›</span><span class="crumb ${rootActive ? "active" : ""}" data-nav-root data-root="${escapeHTML(state.activeDir)}" data-path="">${escapeHTML(rootName)}</span>`;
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
    dom.breadcrumb.querySelectorAll("[data-nav-root]").forEach(
      (el) => el.addEventListener("click", () => {
        const root = (
          /** @type {HTMLElement} */
          el.dataset.root
        );
        const path = (
          /** @type {HTMLElement} */
          el.dataset.path || ""
        );
        if (root === "all") {
          state.activeDir = null;
          state.currentPath = "";
        } else {
          state.activeDir = root;
          state.currentPath = path;
        }
        saveNav();
        pushNavHistory();
        renderNavBtns();
        renderDirTree();
        requestRebuild();
      })
    );
    document.getElementById("navBack")?.addEventListener("click", navBack);
    document.getElementById("navForward")?.addEventListener("click", navForward);
  }

  // web/src/data/favorites.js
  function normalizeFavSrc(src) {
    if (!src) return src;
    if (!/^https?:\/\//i.test(src)) return src;
    try {
      const u = new URL(src);
      return u.pathname + u.search;
    } catch (_) {
      return src;
    }
  }
  function getPathFromSrc(src) {
    if (!src) return "";
    try {
      let file = src;
      if (/^https?:\/\//i.test(src)) {
        const u = new URL(src);
        file = u.pathname + u.search;
      }
      const m = file.match(/[?&]file=([^&]+)/);
      if (!m) return "";
      const decoded = decodeURIComponent(m[1]);
      return decoded;
    } catch (_) {
      return "";
    }
  }
  async function loadFavorites() {
    try {
      const [favs, auth] = await Promise.all([
        window.API.apiGet("/favorites"),
        window.API.apiAuthStatus()
      ]);
      state.favoriteImages = (Array.isArray(favs) ? favs : []).map((f) => ({ ...f, src: normalizeFavSrc(f.src) }));
      state.favoriteSrcs = new Set(state.favoriteImages.map((f) => f.src));
      state.authedUser = auth.needsSetup === true ? true : auth.authed === true;
    } catch (_) {
      state.favoriteImages = [];
      state.favoriteSrcs = /* @__PURE__ */ new Set();
    }
  }
  function updateFavoriteMarks(p, src) {
    const on = state.favoriteSrcs.has(src);
    const targets = [p && p.src, src].filter(Boolean);
    let touched = 0;
    document.querySelectorAll("#gallery .card img").forEach((img) => {
      const s = img.getAttribute("src");
      if (!s || targets.indexOf(s) === -1) return;
      const card = img.closest(".card");
      if (!card) return;
      const mark = card.querySelector(".card-fav");
      if (on && !mark) {
        const span = document.createElement("span");
        span.className = "card-fav";
        span.innerHTML = icon("heart", { fill: true });
        card.appendChild(span);
        touched++;
      } else if (!on && mark) {
        mark.remove();
        touched++;
      }
    });
    return touched;
  }
  async function toggleFavorite(p) {
    if (!state.authedUser) {
      showNotification(t("loginFirst") || "请先登录", "warn");
      return;
    }
    const src = normalizeFavSrc(p.src);
    if (!src) return;
    if (state.favoriteSrcs.has(src)) {
      await window.API.apiDelete("/favorites", { src });
      state.favoriteSrcs.delete(src);
      state.favoriteImages = state.favoriteImages.filter((f) => f.src !== src);
    } else {
      const item = {
        src,
        name: p.name,
        title: p.title || p.name,
        cat: p.cat,
        dir: p.parentDir || p.dir,
        size: p.size,
        root: p.rootPath || state.activeDir,
        path: p.path || "",
        // 绝对路径（lightbox 显示用）
        // 尺寸（宽×高）：详情页要显示；服务端没拿到会自己读文件头兜底，
        // 但客户端带上更省一次 IO（Android 端消费同一份收藏记录）
        width: Number(p.width) > 0 ? Number(p.width) : null,
        height: Number(p.height) > 0 ? Number(p.height) : null
      };
      await window.API.apiPost("/favorites", item);
      state.favoriteSrcs.add(src);
      state.favoriteImages.push({ ...item, src });
    }
    updateFavoriteMarks(p, src);
    renderNavBtns();
    if (state.activeFilter === "favorites") requestRebuild();
  }

  // web/src/ui/lightbox.js
  var lbAnimating = false;
  var lbDrag = null;
  function openLightbox(idx, items) {
    state.lbList = items || [];
    state.lightboxIdx = idx;
    updateLightbox(state.lbList);
    dom.lightbox.classList.add("open");
    document.body.style.overflow = "hidden";
  }
  function updateLightbox(items) {
    const total = items.length;
    const cur = items[Math.min(state.lightboxIdx, total - 1)];
    if (!cur) return;
    const prev = items[(state.lightboxIdx - 1 + total) % total];
    const next = items[(state.lightboxIdx + 1) % total];
    dom.lbImgCur.src = cur.src || "";
    dom.lbImgPrev.src = prev ? prev.src : "";
    dom.lbImgNext.src = next ? next.src : "";
    dom.lbCarousel.style.transform = "";
    const title = cur.title || cur.name || "Untitled";
    const catMeta = state.categories.find((c) => c.name === cur.cat);
    const dir = cur.dirName || cur.dir || "";
    const srcPath = state.activeFilter === "favorites" ? cur.path || getPathFromSrc(cur.src) || cur.root || "" : "";
    dom.lbInfo.innerHTML = `
    <div class="lb-title">${escapeHTML(title)}</div>
    <div class="lb-cat">${escapeHTML(dir)}${cur.size ? " · " + cur.size : ""} · ${escapeHTML(catMeta?.label || cur.cat || "")}</div>
    ${srcPath ? `<div class="lb-path icon-text">${icon("folder", { size: "sm" })} ${escapeHTML(srcPath)}</div>` : ""}`;
    const lbFav = document.getElementById("lbFav");
    if (lbFav) {
      const isFav = state.favoriteSrcs.has(cur.src);
      lbFav.innerHTML = isFav ? icon("heart", { fill: true }) : icon("heart-o");
      lbFav.style.opacity = state.authedUser ? "1" : "0.5";
      lbFav.title = state.authedUser ? isFav ? t("removeFav") || "取消收藏" : t("addFav") || "收藏" : t("loginFirst") || "请先登录";
    }
  }
  function closeLightbox() {
    dom.lightbox.classList.remove("open");
    document.body.style.overflow = "";
  }
  function lbSlide(dir) {
    if (!state.lbList.length || lbAnimating) return;
    lbAnimating = true;
    const slideW = (dom.lbImgCur.offsetWidth || Math.min(window.innerWidth * 0.7, 600)) + 40;
    dom.lbCarousel.style.transition = "transform .32s cubic-bezier(.25,.8,.35,1)";
    dom.lbCarousel.style.transform = `translateX(${-dir * slideW}px)`;
    const done = () => {
      if (!lbAnimating) return;
      lbAnimating = false;
      dom.lbCarousel.style.transition = "none";
      state.lightboxIdx = (state.lightboxIdx + dir + state.lbList.length) % state.lbList.length;
      updateLightbox(state.lbList);
      setTimeout(() => {
        dom.lbCarousel.style.transition = "";
      }, 50);
    };
    const onEnd = (ev) => {
      if (ev.propertyName === "transform") {
        dom.lbCarousel.removeEventListener("transitionend", onEnd);
        done();
      }
    };
    dom.lbCarousel.addEventListener("transitionend", onEnd);
    setTimeout(done, 420);
  }
  function lbPrev() {
    lbSlide(-1);
  }
  function lbNext() {
    lbSlide(1);
  }
  function isLbDragging() {
    return !!(lbDrag && lbDrag.moved);
  }
  function lbDragStart(x, y) {
    lbDrag = { startX: x, startY: y, moved: false };
    dom.lbCarousel.style.transition = "none";
  }
  function lbDragMove(x, y) {
    if (!lbDrag) return;
    const dx = x - lbDrag.startX;
    const dy = y - lbDrag.startY;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) lbDrag.moved = true;
    if (lbDrag.moved && Math.abs(dx) > Math.abs(dy)) {
      dom.lbCarousel.style.transform = `translateX(${dx}px)`;
    }
  }
  function lbDragEnd(x, y) {
    if (!lbDrag) return;
    const dx = x - lbDrag.startX;
    const moved = lbDrag.moved;
    lbDrag = null;
    if (moved && Math.abs(dx) > 80) {
      if (dx > 0) lbPrev();
      else lbNext();
    } else {
      dom.lbCarousel.style.transition = "transform .3s ease";
      dom.lbCarousel.style.transform = "";
      setTimeout(() => {
        dom.lbCarousel.style.transition = "";
      }, 350);
    }
  }

  // web/src/ui/search.js
  function parseSearchNdjson(text, resolveCategory) {
    const groups = [];
    const groupByCategory = /* @__PURE__ */ new Map();
    let headerCategory = "";
    const raw = String(text == null ? "" : text);
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch (_) {
        continue;
      }
      if (!record || typeof record !== "object") continue;
      if (!record.k) {
        headerCategory = record.category || "";
        continue;
      }
      const derived = headerCategory || (resolveCategory ? resolveCategory(String(record.dir || "")) : "");
      let group = groupByCategory.get(derived);
      if (!group) {
        group = { category: derived, entries: [] };
        groupByCategory.set(derived, group);
        groups.push(group);
      }
      group.entries.push(record);
    }
    return groups;
  }
  function categoryOfDir(absDir) {
    const hit = state.directories.filter((d) => absDir === d.path || absDir.startsWith(d.path + "/")).sort((a, b) => b.path.length - a.path.length)[0];
    return hit ? hit.category : "";
  }
  function clearSearchResult() {
    const hadResult = !!state.searchResult;
    const inSearchView = state.activeFilter === "search";
    state.searchResult = null;
    state.searchQuery = "";
    if (inSearchView) state.activeFilter = "all";
    if (hadResult || inSearchView) {
      renderNavBtns();
      requestRebuild();
    }
  }
  async function runSearch(query) {
    const keyword = String(query == null ? "" : query).trim();
    if (!keyword) {
      clearSearchResult();
      return;
    }
    let response;
    try {
      response = await fetch(`/api/search?q=${encodeURIComponent(keyword)}`, { credentials: "same-origin" });
    } catch (_) {
      return;
    }
    if (!response.ok) return;
    let text = "";
    try {
      text = await response.text();
    } catch (_) {
      return;
    }
    const groups = parseSearchNdjson(text, categoryOfDir).filter((group) => group.entries.length > 0);
    state.searchQuery = keyword;
    state.searchResult = groups;
    state.activeFilter = "search";
    renderNavBtns();
    requestRebuild();
  }

  // web/src/data/data.js
  var loadRunId = 0;
  async function loadUploaded() {
    try {
      const list = await window.API.apiGet("/uploaded");
      state.uploadedImages = Array.isArray(list) ? list : [];
    } catch (_) {
      state.uploadedImages = [];
    }
  }
  var mappedByPath = /* @__PURE__ */ new Map();
  var mappedDirectoriesSig = "";
  var imagesByDir = /* @__PURE__ */ new Map();
  function directoriesSignature() {
    return state.directories.map((d) => `${d.path}|${d.category}`).join("");
  }
  function rebuildImageIndexes() {
    mappedByPath = /* @__PURE__ */ new Map();
    imagesByDir = /* @__PURE__ */ new Map();
    for (const im of state.apiImages) {
      mappedByPath.set(im.path, im);
      const dir = im.rootPath ? im.parentDir || "" : "";
      const bucket = imagesByDir.get(dir);
      if (bucket) bucket.push(im);
      else imagesByDir.set(dir, [im]);
    }
    mappedDirectoriesSig = directoriesSignature();
  }
  function directImagesInDir(dir) {
    return imagesByDir.get(dir) || [];
  }
  function mapRawImages(rawMap) {
    const dirsSig = directoriesSignature();
    const reusable = dirsSig === mappedDirectoriesSig ? mappedByPath : null;
    const deepest = [...state.directories].sort((a, b) => b.path.length - a.path.length);
    const out = [];
    for (const [key, im] of rawMap) {
      const prev = reusable ? reusable.get(key) : null;
      if (prev && prev.path === im.path && prev.size === im.size && prev.modified === im.modified) {
        out.push(prev);
        continue;
      }
      const d = deepest.find((x) => im.path.startsWith(x.path)) || state.directories[0] || { category: "all", path: "" };
      const rootPath = d.path || "";
      const relPath = rootPath && im.path.startsWith(rootPath + "/") ? im.path.slice(rootPath.length + 1) : im.path;
      const slashIdx = relPath.lastIndexOf("/");
      const parentDir = slashIdx > 0 ? relPath.slice(0, slashIdx) : "";
      out.push({
        ...im,
        src: window.API.apiUrl(im.url),
        rootPath,
        // 所属配置根目录
        relPath,
        // 相对根目录的完整相对路径（含文件名）
        parentDir,
        // 相对根目录的父目录路径（"" 表示直接在根目录）
        cat: d.category,
        dirId: d.path,
        dirName: d.path.split("/").pop() || "Root",
        title: im.name.replace(/\.(jpg|jpeg|png|webp|gif)$/i, "")
      });
    }
    return out;
  }
  function mergeDirTree(root, baseRel, dirs) {
    if (!Array.isArray(dirs) || !dirs.length) return;
    let tree = state.dirTreeByRoot.get(root);
    if (!tree) {
      tree = /* @__PURE__ */ new Map();
      state.dirTreeByRoot.set(root, tree);
    }
    for (const d of dirs) {
      const abs = baseRel ? baseRel + "/" + d.relPath : d.relPath;
      const prev = tree.get(abs);
      if (!prev || (d.count || 0) >= (prev.count || 0)) {
        tree.set(abs, { name: d.name, relPath: abs, count: d.count || 0, mtime: d.mtime || 0, hasSub: !!d.hasSub });
      }
    }
  }
  function applyImages(mapped, onlyRoot) {
    if (onlyRoot) {
      state.apiImages = [...state.apiImages.filter((x) => x.rootPath !== onlyRoot), ...mapped];
    } else {
      state.apiImages = mapped;
    }
    rebuildImageIndexes();
  }
  async function loadAPIImages(onlyRoot, noCache) {
    if (state.loading) return;
    state.loading = true;
    const runId = ++loadRunId;
    const targets = onlyRoot ? state.directories.filter((d) => d.path === onlyRoot) : state.directories;
    async function fetchLayer(dir, relPath, recursive, skipRel) {
      try {
        const qs = `/images?root=${encodeURIComponent(dir.path)}` + (relPath ? `&path=${encodeURIComponent(relPath)}` : "") + (recursive ? "&recursive=true" : "") + (skipRel ? `&skip=${encodeURIComponent(skipRel)}` : "") + (noCache ? "&noCache=true" : "");
        return await window.API.apiGet(qs);
      } catch (e) {
        console.warn(`Failed to load ${dir.path}:`, e.message);
        return null;
      }
    }
    showNotification(t("loadingImages"), "info");
    const firstMap = /* @__PURE__ */ new Map();
    const firstTargets = state.activeDir && !onlyRoot ? [{ dir: state.directories.find((d) => d.path === state.activeDir), rel: state.currentPath || "" }] : targets.map((dir) => ({ dir, rel: state.activeDir && dir.path === state.activeDir ? state.currentPath || "" : "" }));
    const firstPairs = firstTargets.filter((t2) => t2.dir);
    const firsts = await Promise.all(firstPairs.map((t2) => fetchLayer(t2.dir, t2.rel, true)));
    if (runId !== loadRunId) return;
    firstPairs.forEach((t2, i) => {
      if (firsts[i]) mergeDirTree(t2.dir.path, t2.rel || "", firsts[i].dirs);
    });
    for (const imgData of firsts) {
      if (!imgData) continue;
      for (const im of imgData.images || []) firstMap.set(im.path, im);
    }
    applyImages(mapRawImages(firstMap), onlyRoot);
    requestRebuild();
    showNotification(t("loadedImages", { n: firstMap.size }), "info");
    function scopeFingerprint() {
      try {
        const baseRel = state.currentPath || "";
        const prefix = baseRel ? baseRel + "/" : "";
        const dirKeys = [];
        for (const [root, tree] of state.dirTreeByRoot) {
          if (state.activeDir && root !== state.activeDir) continue;
          for (const e of tree.values()) {
            if (baseRel && !e.relPath.startsWith(prefix)) continue;
            const rest = baseRel ? e.relPath.slice(prefix.length) : e.relPath;
            if (!rest || rest.includes("/")) continue;
            dirKeys.push(`${e.relPath}:${e.count || 0}`);
          }
        }
        dirKeys.sort();
        const imgKeys = [];
        for (const p of directImagesInDir(baseRel)) {
          const root = p.rootPath || p.dirId || "Uploaded";
          if (state.activeFilter !== "all" && p.cat !== state.activeFilter) continue;
          if (p.rootPath && state.activeDir && root !== state.activeDir) continue;
          imgKeys.push(p.relPath || p.path);
        }
        const order = state.sortOrder || state.sortBy || "";
        return `${dirKeys.join(",")}|${imgKeys.join(",")}|${state.activeFilter}|${state.activeDir}|${baseRel}|${state.sortBy}|${order}`;
      } catch (_) {
        return "unknown";
      }
    }
    const firstFp = scopeFingerprint();
    const step1Rel = state.activeDir && !onlyRoot ? state.currentPath || "" : "";
    const fullMap = /* @__PURE__ */ new Map();
    const results = await Promise.all(targets.map((dir) => fetchLayer(dir, "", true, step1Rel && dir.path === state.activeDir ? step1Rel : "")));
    if (runId !== loadRunId) return;
    targets.forEach((dir, i) => {
      if (results[i]) mergeDirTree(dir.path, "", results[i].dirs);
    });
    const mergedMap = new Map(firstMap);
    for (const imgData of results) {
      if (!imgData) continue;
      for (const im of imgData.images || []) mergedMap.set(im.path, im);
    }
    applyImages(mapRawImages(mergedMap), onlyRoot);
    state.loading = false;
    showNotification(t("loadedImages", { n: state.apiImages.length }), "success");
    state.layerLoaded = true;
    const afterFp = scopeFingerprint();
    if (afterFp === firstFp) {
      try {
        renderDirTree();
      } catch (_) {
      }
    } else {
      const keepTop = dom.gallery.scrollTop;
      requestRebuild();
      dom.gallery.scrollTop = keepTop;
      requestAnimationFrame(() => {
        dom.gallery.scrollTop = keepTop;
      });
    }
  }
  var zipScansInFlight = /* @__PURE__ */ new Map();
  function scanZipsInDir(absDir) {
    const inFlight = zipScansInFlight.get(absDir);
    if (inFlight) return inFlight;
    const task = window.API.apiGet(`/zip/scan?dir=${encodeURIComponent(absDir)}`).then((j) => j && j.zips || []).catch(() => []).then((zips) => {
      zipScansInFlight.delete(absDir);
      return zips;
    });
    zipScansInFlight.set(absDir, task);
    return task;
  }
  function zipImgUrl(zipPath, fileName) {
    return `${window.API.apiUrl(`/api/zip/img?path=${encodeURIComponent(zipPath)}&file=${encodeURIComponent(fileName)}`)}`;
  }

  // web/src/sort/client.js
  var collator = new Intl.Collator("zh-CN");
  var FIELD_ACCESSORS = {
    name: (item) => item.name,
    count: (item) => item.count,
    time: (item) => item.mtime
  };
  var DEFAULT_ORDER = { name: "asc", count: "desc", time: "desc" };
  var SUPPORTED_FIELDS = Object.keys(FIELD_ACCESSORS);
  function isMissing(value) {
    return value === null || value === void 0 || Number.isNaN(value);
  }
  var PRIMARY_COMPARATORS = {
    name: (a, b) => collator.compare(a.name, b.name),
    count: (a, b) => a.count - b.count,
    time: (a, b) => a.mtime - b.mtime
  };
  function sortInMemory(items, spec) {
    const field = spec && spec.field;
    const order = spec && spec.order === "desc" ? "desc" : "asc";
    const accessor = FIELD_ACCESSORS[field];
    const primary = PRIMARY_COMPARATORS[field];
    if (!accessor || !primary) throw new Error(`未知排序字段: ${field}`);
    const direction = order === "desc" ? -1 : 1;
    return [...items].sort((a, b) => {
      const aMissing = isMissing(accessor(a));
      const bMissing = isMissing(accessor(b));
      if (aMissing || bMissing) {
        if (aMissing && bMissing) return collator.compare(a.name, b.name);
        return aMissing ? 1 : -1;
      }
      const delta = direction * primary(a, b);
      return delta !== 0 ? delta : collator.compare(a.name, b.name);
    });
  }

  // web/src/sort/index.js
  var strategies = {
    client: sortInMemory
    // server: 预留 —— 后端排序需要服务端先支持 sort 参数，且必须解决 small-icu
    // 导致的中文排序退化（详见 docs/部署与运维.md）。未实现前不注册，避免假成功。
  };
  var currentBackend = "client";
  function sortItems(items, spec) {
    const strategy = strategies[currentBackend];
    if (!strategy) throw new Error(`排序实现未就绪: ${currentBackend}`);
    return strategy(items, spec);
  }

  // web/src/ui/gallery.js
  function arrangeLayer() {
    const images = [];
    const baseRel = state.currentPath || "";
    const prefix = baseRel ? baseRel + "/" : "";
    const all = [];
    const childMap = /* @__PURE__ */ new Map();
    for (const [root, tree] of state.dirTreeByRoot) {
      if (state.activeDir && root !== state.activeDir) continue;
      for (const e of tree.values()) {
        if (baseRel && !e.relPath.startsWith(prefix)) continue;
        all.push({ name: e.name, relPath: e.relPath, count: e.count || 0, mtime: e.mtime || 0, hasSub: !!e.hasSub, root });
        const parent = e.relPath.includes("/") ? e.relPath.slice(0, e.relPath.lastIndexOf("/")) : "";
        if (!childMap.has(parent)) childMap.set(parent, []);
        childMap.get(parent).push(e.relPath);
      }
    }
    const dirHasImg = /* @__PURE__ */ new Set();
    const directImagesOf = /* @__PURE__ */ new Map();
    const subDirs = /* @__PURE__ */ new Map();
    for (const rel of childMap.get(baseRel) || []) {
      const hit = all.find((x) => x.relPath === rel);
      if (!hit) continue;
      const name = baseRel ? rel.slice(baseRel.length + 1) : rel;
      if (!subDirs.has(name)) {
        subDirs.set(name, { name, relPath: rel, root: hit.root, count: hit.count, mtime: hit.mtime, hasSub: hit.hasSub, leafImages: [] });
      }
    }
    const collectImage = (p) => {
      const root = p.rootPath || p.dirId || "Uploaded";
      if (state.activeFilter !== "all" && p.cat !== state.activeFilter) return;
      if (p.rootPath && state.activeDir && root !== state.activeDir) return;
      const rel = p.rootPath ? p.relPath || "" : "";
      const parts = rel.split("/").filter(Boolean);
      const dir = parts.slice(0, -1).join("/");
      if (dir) {
        dirHasImg.add(dir);
        if (!directImagesOf.has(dir)) directImagesOf.set(dir, []);
        directImagesOf.get(dir).push(p);
      }
      if (dir === baseRel) images.push(p);
    };
    for (const p of state.apiImages) collectImage(p);
    for (const p of state.userImages) collectImage(p);
    for (const sd of subDirs.values()) {
      sd.leafImages = sd.hasSub ? [] : directImagesOf.get(sd.relPath) || [];
    }
    function dirCard(relPath, root, displayName) {
      const hit = all.find((x) => x.relPath === relPath && x.root === root) || all.find((x) => x.relPath === relPath) || { count: 0, mtime: 0 };
      const hasSub = (childMap.get(relPath) || []).length > 0;
      const leafImgs = hasSub ? [] : directImagesOf.get(relPath) || [];
      return { name: displayName, relPath, root, count: hit.count || 0, mtime: hit.mtime || 0, hasSub, leafImages: leafImgs };
    }
    function foldChain(rel, displayName, root) {
      const kids = childMap.get(rel) || [];
      if (kids.length > 0) {
        const children = kids.map((k) => {
          const r = foldChain(k, k.split("/").pop(), root);
          if (r && r.card) return r.card;
          if (r && r.group) return r.group;
          return dirCard(k, root, k.split("/").pop());
        });
        const ownImgs = directImagesOf.get(rel) || [];
        if (ownImgs.length) {
          children.unshift({
            name: "(" + t("directImg") + ")",
            relPath: rel,
            root,
            count: ownImgs.length,
            mtime: dirCard(rel, root, rel).mtime,
            hasSub: false,
            leafImages: ownImgs
          });
        }
        return { group: {
          isGroup: true,
          name: displayName,
          relPath: rel,
          root,
          count: children.reduce((s, c) => s + (c.count || 0), 0),
          mtime: Math.max(0, ...children.map((c) => c.mtime || 0)),
          children
        } };
      }
      if (dirHasImg.has(rel)) return { card: dirCard(rel, root, displayName) };
      return null;
    }
    const flat = [];
    for (const sd of Array.from(subDirs.values())) {
      const kids = childMap.get(sd.relPath) || [];
      if (!kids.length) {
        flat.push(sd);
        continue;
      }
      const r = foldChain(sd.relPath, sd.name, sd.root);
      if (r && r.group) {
        const g = r.group;
        if (!flat.find((x) => x.isGroup && x.name === g.name)) flat.push(g);
      } else if (r && r.card) {
        const c = r.card;
        if (!flat.find((x) => x.relPath === c.relPath)) flat.push(c);
      }
    }
    const order = state.sortOrder || DEFAULT_ORDER[state.sortBy] || "asc";
    const list = sortItems(flat, { field: state.sortBy, order });
    return { subDirs: list, images };
  }
  function makeCard(p, opts = {}) {
    const card = document.createElement("div");
    card.className = "card" + (p.isGif ? " gif-card" : "");
    const title = p.title || p.name || "Untitled";
    const cat = p.cat || "unknown";
    const catMeta = state.categories.find((c) => c.name === cat);
    const dir = opts.dir || p.dirName || p.dir || "";
    const size = p.size || "";
    const tag = p.isGif ? `<span class="card-tag" style="background:rgba(244,114,182,.9)">GIF ${p.frameCount || ""}${escapeHTML(t("gifFramesUnit"))}</span>` : `<span class="card-tag" style="background:${catMeta?.color || "rgba(0,0,0,.5)"}">${escapeHTML(catMeta?.label || cat)}</span>`;
    const favMark = state.favoriteSrcs.has(p.src) ? `<span class="card-fav">${icon("heart", { fill: true })}</span>` : "";
    card.innerHTML = `
    <img src="${escapeHTML(p.src || "")}" alt="${escapeHTML(title)}" loading="lazy" decoding="async" draggable="false"/>
    ${tag}
    ${favMark}
    <div class="card-overlay">
      <div class="card-title">${escapeHTML(title)}</div>
      <div class="card-meta">${escapeHTML(dir)}${size ? " · " + size : ""}</div>
    </div>`;
    card.addEventListener("click", () => {
      const arr = opts.lbList || [p];
      const idx = arr.findIndex((x) => (x.path || x.src) === (p.path || p.src));
      openLightbox(idx >= 0 ? idx : 0, arr);
    });
    return card;
  }

  // web/src/ui/view.js
  var ZIPS_KEY = "galleryCollapsedZips";
  var GROUPS_KEY = "galleryExpandedGroups";
  var TREENODES_KEY = "galleryCollapsedTreeNodes";
  function loadCollapsed() {
    try {
      const z = JSON.parse(localStorage.getItem(ZIPS_KEY) || "[]");
      if (Array.isArray(z)) state.collapsedZips = new Set(z);
      const g = JSON.parse(localStorage.getItem(GROUPS_KEY) || "[]");
      if (Array.isArray(g)) state.expandedGroups = new Set(g);
      const tn = JSON.parse(localStorage.getItem(TREENODES_KEY) || "[]");
      if (Array.isArray(tn)) state.collapsedTreeNodes = new Set(tn);
    } catch (_) {
    }
  }
  function saveCollapsed() {
    try {
      localStorage.setItem(ZIPS_KEY, JSON.stringify([...state.collapsedZips]));
      localStorage.setItem(GROUPS_KEY, JSON.stringify([...state.expandedGroups]));
      localStorage.setItem(TREENODES_KEY, JSON.stringify([...state.collapsedTreeNodes]));
    } catch (_) {
    }
  }
  function applyImageRowWrap(perRow) {
    const n = Number(perRow) > 0 ? Math.floor(Number(perRow)) : 20;
    const grids = Array.from(document.querySelectorAll("#gallery .dir-grid"));
    for (const gridEl of grids) {
      const kids = Array.from(gridEl.children);
      if (kids.length <= n) continue;
      const wrap = document.createElement("div");
      wrap.className = "dir-rows";
      for (let i = 0; i < kids.length; i += n) {
        const row = document.createElement("div");
        row.className = "dir-grid";
        for (const k of kids.slice(i, i + n)) row.appendChild(k);
        wrap.appendChild(row);
      }
      gridEl.parentNode.replaceChild(wrap, gridEl);
    }
  }

  // web/src/data/auth.js
  async function refreshAuth() {
    try {
      const s = await window.API.apiAuthStatus();
      state.authed = !!s.authed;
      state.passwordSet = !!s.passwordSet;
    } catch (e) {
      state.authed = false;
      state.passwordSet = false;
    }
    updateAuthUI();
  }
  function syncPasswordUI() {
    const component = dom.passwordSettings;
    if (!component) return;
    if (state.passwordSet) component.setAttribute("has-password", "");
    else component.removeAttribute("has-password");
  }
  function updateAuthUI() {
    if (!dom.loginBtn || !dom.settingsBtn) return;
    if (!state.passwordSet) {
      dom.loginBtn.style.display = "none";
      dom.settingsBtn.style.display = "inline-block";
    } else if (state.authed) {
      dom.loginBtn.style.display = "none";
      dom.settingsBtn.style.display = "inline-block";
    } else {
      dom.loginBtn.style.display = "inline-block";
      dom.loginBtn.innerHTML = icon("lock");
      dom.loginBtn.title = t("login");
      dom.settingsBtn.style.display = "none";
    }
    if (dom.settingsLogoutBtn) {
      dom.settingsLogoutBtn.style.display = state.passwordSet && state.authed ? "block" : "none";
    }
    syncPasswordUI();
  }
  function openLoginModal() {
    if (!dom.loginModal) return;
    dom.loginModal.classList.add("open");
    dom.loginError.style.display = "none";
    dom.loginPassword.value = "";
    setTimeout(() => dom.loginPassword.focus(), 50);
  }
  function closeLoginModal() {
    if (dom.loginModal) dom.loginModal.classList.remove("open");
  }
  async function doLogin() {
    const pw = dom.loginPassword.value || "";
    const r = await window.API.apiLogin(pw);
    if (r && r.ok) {
      state.authed = true;
      state.authedUser = true;
      closeLoginModal();
      updateAuthUI();
      showNotification(t("loginSuccess") || "登录成功", "success");
      dom.settingsPanel.classList.add("open");
      requestRenderSettings();
      loadFavorites();
      refreshAutoUpdateSettings();
    } else {
      dom.loginError.style.display = "block";
    }
  }
  function refreshAutoUpdateSettings() {
    const el = (
      /** @type {{ refresh?: () => void } | null} */
      document.querySelector("auto-update-settings")
    );
    if (el && typeof el.refresh === "function") el.refresh();
  }
  async function doLogout() {
    await window.API.apiLogout();
    state.authed = false;
    state.authedUser = false;
    state.favoriteImages = [];
    state.favoriteSrcs = /* @__PURE__ */ new Set();
    updateAuthUI();
    dom.settingsPanel.classList.remove("open");
    refreshAutoUpdateSettings();
    showNotification(t("logoutSuccess") || "已退出登录", "success");
  }

  // web/src/ui/settings.js
  var saveTimer = null;
  function renderSettings() {
    dom.galleryTitleInput.value = state.galleryTitle;
    dom.galleryTitleInput.placeholder = String(state.brand.title || "").trim() || "My Gallery";
    dom.faviconInput.value = state.favicon;
    renderCategories();
    renderDirectories();
  }
  function renderCategories() {
    dom.categoryList.innerHTML = state.categories.map((c, i) => `
    <li class="category-item">
      <label class="category-color" title="${escapeHTML(t("editColor"))}">
        <input type="color" value="${c.color || "#7c5cfc"}" data-idx="${i}" class="cat-color-input"/>
      </label>
      <input type="text" value="${escapeHTML(c.label)}" data-idx="${i}" class="cat-name-input" placeholder="${escapeHTML(t("categoryName"))}"/>
      <button class="category-del" data-idx="${i}" title="${escapeHTML(t("delete"))}">${icon("close", { size: "sm" })}</button>
    </li>
  `).join("");
    dom.categoryList.querySelectorAll(".cat-name-input").forEach((inp) => {
      inp.addEventListener("input", (e) => {
        const input = (
          /** @type {HTMLInputElement} */
          e.target
        );
        const idx = +input.dataset.idx;
        state.categories[idx].label = input.value;
        renderNavBtns();
        renderDirTree();
        renderDirectories();
        requestRebuild();
        saveSettings();
      });
    });
    dom.categoryList.querySelectorAll(".cat-color-input").forEach((inp) => {
      inp.addEventListener("input", (e) => {
        const input = (
          /** @type {HTMLInputElement} */
          e.target
        );
        const idx = +input.dataset.idx;
        state.categories[idx].color = input.value;
        renderNavBtns();
        renderDirTree();
        renderDirectories();
        requestRebuild();
        saveSettings();
      });
    });
    dom.categoryList.querySelectorAll(".category-del").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = +/** @type {HTMLElement} */
        btn.dataset.idx;
        const removed = state.categories[idx].name;
        state.categories.splice(idx, 1);
        state.directories.forEach((d) => {
          if (d.category === removed) d.category = "all";
        });
        if (state.activeFilter === removed) state.activeFilter = "all";
        renderCategories();
        renderNavBtns();
        renderDirTree();
        renderDirectories();
        requestRebuild();
        saveSettings();
      });
    });
  }
  function renderDirectories() {
    dom.dirList.innerHTML = state.directories.map((d, i) => `
    <li class="dir-item-settings">
      <span class="dir-icon">${icon("folder")}</span>
      <input type="text" value="${escapeHTML(d.path)}" data-idx="${i}" class="dir-path-input" placeholder="${escapeHTML(t("dirPath"))}"/>
      <select data-idx="${i}" class="dir-cat-select" title="${escapeHTML(t("belongsTo"))}">
        <option value="all" ${d.category === "all" || !d.category ? "selected" : ""}>${escapeHTML(t("all"))}</option>
        ${state.categories.map(
      (c) => `<option value="${c.name}" ${d.category === c.name ? "selected" : ""}>${escapeHTML(c.label)}</option>`
    ).join("")}
      </select>
      <button class="dir-del" data-idx="${i}" title="${escapeHTML(t("delete"))}">${icon("close", { size: "sm" })}</button>
    </li>
  `).join("");
    dom.dirList.querySelectorAll(".dir-path-input").forEach((inp) => {
      inp.addEventListener("input", (e) => {
        const input = (
          /** @type {HTMLInputElement} */
          e.target
        );
        state.directories[+input.dataset.idx].path = input.value;
        renderDirTree();
        requestRebuild();
        saveSettings();
      });
    });
    dom.dirList.querySelectorAll(".dir-cat-select").forEach((sel) => {
      sel.addEventListener("change", (e) => {
        const select = (
          /** @type {HTMLSelectElement} */
          e.target
        );
        state.directories[+select.dataset.idx].category = select.value;
        renderDirTree();
        saveSettings(true);
      });
    });
    dom.dirList.querySelectorAll(".dir-del").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.directories.splice(+/** @type {HTMLElement} */
        btn.dataset.idx, 1);
        if (state.activeDir && !state.directories.find((d) => d.path === state.activeDir)) state.activeDir = null;
        renderDirectories();
        renderDirTree();
        requestRebuild();
        saveSettings(true);
      });
    });
  }
  function saveSettings(reload = false) {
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
  function openAddCategoryInline() {
    const li = document.createElement("li");
    li.className = "category-add-inline";
    li.innerHTML = `<input type="text" class="cat-name-input" placeholder="${escapeHTML(t("newCategoryName"))}" autofocus/><button class="cat-confirm">${icon("check", { size: "sm" })}</button>`;
    dom.categoryList.appendChild(li);
    const input = (
      /** @type {HTMLInputElement} */
      li.querySelector(".cat-name-input")
    );
    const btn = li.querySelector(".cat-confirm");
    input.focus();
    function confirmAdd() {
      const name = input.value.trim();
      if (!name) {
        li.remove();
        return;
      }
      const colors = ["#c084fc", "#4ade80", "#f472b6", "#60a5fa", "#fbbf24", "#fb923c", "#38bdf8", "#34d399"];
      state.categories.push({ name, label: name, color: colors[state.categories.length % colors.length] });
      renderCategories();
      renderNavBtns();
      renderDirTree();
      renderDirectories();
      requestRebuild();
      saveSettings();
    }
    btn.addEventListener("click", confirmAdd);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        confirmAdd();
      }
      if (e.key === "Escape") li.remove();
    });
  }
  var dirBrowserOpen = false;
  function openAddDirectoryBrowser() {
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
    const upBtn = (
      /** @type {HTMLButtonElement} */
      li.querySelector(".db-up")
    );
    async function loadDirList(root) {
      try {
        const data = await window.API.apiGet(`/directories?root=${encodeURIComponent(root)}`);
        cwd = data.root;
        li.querySelector(".db-cwd").textContent = cwd;
        if (data.clamped) showNotification(t("browseTopReached"), "info");
        upBtn.disabled = !data.canUp;
        upBtn.title = data.canUp ? t("dirUp") : t("browseTopReached");
        const ul = li.querySelector(".db-list");
        ul.innerHTML = (data.items || []).map((name) => `<li class="db-item" data-name="${escapeHTML(name)}">${icon("folder", { size: "sm" })} ${escapeHTML(name)}</li>`).join("");
        ul.querySelectorAll(".db-item").forEach((item) => {
          item.addEventListener("click", () => loadDirList((cwd === "/" ? "" : cwd) + "/" + /** @type {HTMLElement} */
          item.dataset.name));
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
      state.directories.push({ path: cwd, category: "all" });
      li.remove();
      dirBrowserOpen = false;
      renderDirectories();
      renderNavBtns();
      renderDirTree();
      requestRebuild();
      saveSettings(true);
      showNotification(t("settingsSaved"), "success");
    });
    li.querySelector(".db-cancel").addEventListener("click", () => {
      li.remove();
      dirBrowserOpen = false;
    });
    loadDirList(cwd);
  }
  setRenderSettingsImpl(renderSettings);

  // web/src/ui/upload.js
  async function handleFiles(files) {
    if (state.activeFilter === "favorites") {
      showNotification(t("favNoUpload") || "收藏分类不可上传", "error");
      return;
    }
    const isGuest = !state.authedUser;
    let targetCat, targetDir = "";
    if (isGuest) {
      targetCat = "guest";
    } else {
      targetCat = state.activeFilter !== "all" && state.activeFilter !== "guest" ? state.activeFilter : state.categories[0]?.name || "";
      if (!targetCat) {
        window.alert("请先在设置里创建分类，或先进入某个分类再上传");
        return;
      }
      if (state.activeDir) targetDir = state.activeDir;
    }
    for (const file of files) {
      if (!file.type.startsWith("image/")) continue;
      const form = new FormData();
      form.append("image", file);
      try {
        const result = await window.API.apiUpload(form, targetDir || void 0);
        if (result.targetDir) {
          continue;
        }
        state.userImages.push({
          id: result.id,
          src: window.API.apiUrl(result.url),
          w: 600,
          h: 800,
          title: file.name.replace(/\.[^/.]+$/, ""),
          cat: targetCat,
          dirId: "Uploaded",
          dirName: "Uploaded",
          size: result.size
        });
      } catch (e) {
        const reader = new FileReader();
        reader.onload = (ev) => {
          state.userImages.push({
            src: ev.target.result,
            w: 600,
            h: 800,
            title: file.name.replace(/\.[^/.]+$/, ""),
            cat: targetCat,
            dirId: "Uploaded",
            dirName: "Uploaded",
            size: (file.size / 1024 / 1024).toFixed(1) + " MB"
          });
          requestRebuild();
        };
        reader.readAsDataURL(file);
        continue;
      }
    }
    if (targetDir) {
      const root = state.directories.map((d) => d.path).filter((p) => targetDir === p || targetDir.startsWith(p + "/")).sort((a, b) => b.length - a.length)[0];
      if (root) await loadAPIImages(root, true);
    }
    requestRebuild();
  }

  // web/src/main.js
  (() => {
    const {
      gallery,
      breadcrumb,
      dirTree,
      lightbox,
      lbImgCur,
      lbImgPrev,
      lbImgNext,
      lbCarousel,
      lbInfo,
      empty,
      collapseBtn,
      app,
      langBtn,
      searchBar,
      settingsPanel,
      settingsBtn,
      settingsLogoutBtn,
      galleryTitleInput,
      faviconInput,
      categoryList,
      dirList,
      passwordSettings,
      loginBtn,
      loginModal,
      loginClose,
      loginPassword,
      loginError,
      loginSubmit,
      uploadBtn,
      fileInput
    } = dom;
    function bindHeaderLayout() {
      const header = (
        /** @type {HTMLElement | null} */
        document.querySelector(".header")
      );
      if (!header) return;
      const applyHeaderHeight = () => {
        const height = header.offsetHeight;
        if (height > 0) document.documentElement.style.setProperty("--header-h", height + "px");
      };
      applyHeaderHeight();
      if (typeof ResizeObserver !== "undefined") new ResizeObserver(applyHeaderHeight).observe(header);
      else window.addEventListener("resize", applyHeaderHeight);
    }
    async function init() {
      loadCollapsed();
      bindHeaderLayout();
      await refreshAuth();
      try {
        const data = await window.API.apiGet("/lumigather");
        state.galleryTitle = data.title || "";
        state.favicon = data.favicon || "";
        state.brand = data.brand || {};
        state.categories = Array.isArray(data.categories) ? data.categories : [];
        state.directories = Array.isArray(data.directories) ? data.directories : [];
        window.__LUMIGATHER_FS_ROOT = data.fsRoot || "/";
        window.__LUMIGATHER_IMAGES_PER_ROW = Number(data.imagesPerRow) > 0 ? Number(data.imagesPerRow) : 20;
      } catch (e) {
        console.warn("API init failed:", e);
      }
      restoreNav();
      try {
        const urlDir = new URLSearchParams(location.search).get("dir");
        if (urlDir && state.directories.length) {
          for (const d of state.directories) {
            const rootBasename = (d.path || "").split("/").pop();
            if (urlDir.startsWith(rootBasename)) {
              state.activeDir = d.path;
              const rest = urlDir.slice(rootBasename.length).replace(/^\//, "");
              state.currentPath = rest;
              state.navRestoredFromMemory = rest !== "";
              state.activeFilter = d.category || "all";
              break;
            }
          }
        }
      } catch (_) {
      } finally {
        try {
          history.replaceState(null, "", location.pathname);
        } catch (_) {
        }
      }
      await loadLang(state.lang);
      applyBrandText();
      galleryTitleInput.value = state.galleryTitle;
      faviconInput.value = state.favicon;
      applyTabMeta();
      renderNavBtns();
      renderDirTree();
      render();
      await loadAPIImages();
      pushNavHistory();
      await loadFavorites();
      await loadUploaded();
      renderDirTree();
      render();
    }
    function normalizeFavoriteCat(rawCat) {
      if (rawCat == null) return null;
      const raw = String(rawCat);
      if (!raw) return null;
      const cats = state.categories || [];
      const squeeze = (s) => String(s == null ? "" : s).replace(/\s+/g, "");
      const hitName = cats.find((c) => c.name === raw);
      if (hitName) return hitName.name;
      const hitLabel = cats.find((c) => c.label === raw);
      if (hitLabel) return hitLabel.name;
      const tight = squeeze(raw);
      if (!tight) return null;
      const hitTightName = cats.find((c) => squeeze(c.name) === tight);
      if (hitTightName) return hitTightName.name;
      const hitTightLabel = cats.find((c) => squeeze(c.label) === tight);
      if (hitTightLabel) return hitTightLabel.name;
      return null;
    }
    function openSearchResult(category, absDir) {
      const depthDesc = (a, b) => b.path.length - a.path.length;
      const sameCategory = state.directories.filter((d) => d.category === category && (absDir === d.path || absDir.startsWith(d.path + "/"))).sort(depthDesc);
      const anyRoot = state.directories.filter((d) => absDir === d.path || absDir.startsWith(d.path + "/")).sort(depthDesc);
      const root = sameCategory[0] || anyRoot[0];
      if (!root) return;
      state.activeDir = root.path;
      state.currentPath = absDir === root.path ? "" : absDir.slice(root.path.length + 1);
      state.activeFilter = "all";
      saveNav();
      pushNavHistory();
      renderDirTree();
      renderNavBtns();
      render();
    }
    function render() {
      if (state.activeFilter === "search") {
        gallery.innerHTML = "";
        empty.style.display = "none";
        gallery.style.display = "";
        const groups2 = Array.isArray(state.searchResult) ? state.searchResult : [];
        const totalDirs = groups2.reduce((sum, group) => sum + group.entries.length, 0);
        const bar = document.createElement("div");
        bar.className = "sort-bar";
        bar.innerHTML = `<span class="sort-count icon-text">${totalDirs} ${escapeHTML(t("dirsCount") || "个目录")} · ${escapeHTML(state.searchQuery)}</span>`;
        gallery.appendChild(bar);
        for (const group of groups2) {
          const catMeta = state.categories.find((c) => c.name === group.category);
          const section = document.createElement("div");
          section.className = "dir-section";
          const header = document.createElement("div");
          header.className = "dir-section-header group";
          header.innerHTML = `<span class="dir-section-icon">${icon("folder")}</span><span class="dir-section-name">${escapeHTML(catMeta ? catMeta.label : group.category || "未分类")}</span><span class="dir-section-meta">${group.entries.length} ${escapeHTML(t("dirsCount") || "个目录")}</span>`;
          section.appendChild(header);
          const wrap = document.createElement("div");
          wrap.className = "folder-wrap";
          for (const entry of group.entries) {
            const absDir = String(entry.dir || "");
            const name = absDir.split("/").filter(Boolean).pop() || absDir;
            const imgCount = (entry.items || []).filter((it) => it && it.t === "f").length;
            const card = document.createElement("div");
            card.className = "folder-card";
            card.title = absDir;
            card.innerHTML = `<span class="folder-icon">${icon("folder")}</span><span class="folder-name">${escapeHTML(name)}</span><span class="folder-meta">${imgCount} ${escapeHTML(t("imagesCount"))}</span>`;
            card.addEventListener("click", () => openSearchResult(group.category, absDir));
            wrap.appendChild(card);
          }
          section.appendChild(wrap);
          gallery.appendChild(section);
        }
        breadcrumb.innerHTML = "";
        return;
      }
      if (state.activeFilter === "favorites") {
        gallery.innerHTML = "";
        empty.style.display = "none";
        gallery.style.display = "";
        const sortBar = document.createElement("div");
        sortBar.className = "sort-bar";
        sortBar.innerHTML = `<span class="sort-count icon-text">${icon("heart", { size: "sm", fill: true })} ${state.favoriteImages.length} ${escapeHTML(t("imagesCount"))}</span>`;
        gallery.appendChild(sortBar);
        const favCat = (p) => {
          if (p.cat) return normalizeFavoriteCat(p.cat) || p.cat;
          const roots = [p.root, p.dir, p.path].filter(Boolean);
          const byPath = [...state.directories].sort((a, b) => b.path.length - a.path.length);
          for (const r of roots) {
            const hit = byPath.find((d) => r && (r === d.path || r.startsWith(d.path + "/")));
            if (hit) return hit.category;
          }
          return "__uncat__";
        };
        const byCat = /* @__PURE__ */ new Map();
        for (const p of state.favoriteImages) {
          const cat = favCat(p);
          if (!byCat.has(cat)) byCat.set(cat, []);
          byCat.get(cat).push(p);
        }
        const catOrder = new Map(state.categories.map((c, i) => [c.name, i]));
        const keys = [...byCat.keys()].sort((a, b) => (catOrder.has(a) ? catOrder.get(a) : 999) - (catOrder.has(b) ? catOrder.get(b) : 999) || a.localeCompare(b, "zh-CN"));
        for (const cat of keys) {
          const imgs = byCat.get(cat);
          const catMeta = state.categories.find((c) => c.name === cat);
          const label = cat === "__uncat__" ? t("uncategorized") || "未分类" : catMeta?.label || cat;
          const section = document.createElement("div");
          section.className = "dir-section";
          const header = document.createElement("div");
          header.className = "dir-section-header group";
          header.innerHTML = `<span class="dir-section-icon">${icon("heart", { fill: true })}</span><span class="dir-section-name">${escapeHTML(label)}</span><span class="dir-section-meta">${imgs.length} ${escapeHTML(t("imagesCount"))}</span>`;
          section.appendChild(header);
          const grid = document.createElement("div");
          grid.className = "dir-grid";
          imgs.forEach((p) => grid.appendChild(makeCard(p, { dir: p.dir || "", lbList: state.favoriteImages })));
          section.appendChild(grid);
          gallery.appendChild(section);
        }
        renderBreadcrumb(state.favoriteImages, state.favoriteImages.length);
        return;
      }
      if (state.activeFilter === "guest") {
        gallery.innerHTML = "";
        empty.style.display = "none";
        gallery.style.display = "";
        const seen = /* @__PURE__ */ new Set();
        const guestImgs = [];
        [...state.uploadedImages, ...state.userImages.filter((p) => p.cat === "guest")].forEach((p) => {
          const k = p.src || p.id || "";
          if (!k || seen.has(k)) return;
          seen.add(k);
          guestImgs.push(p);
        });
        const sortBar = document.createElement("div");
        sortBar.className = "sort-bar";
        sortBar.innerHTML = `<span class="sort-count icon-text">${icon("user", { size: "sm" })} ${guestImgs.length} ${escapeHTML(t("imagesCount"))}</span>`;
        gallery.appendChild(sortBar);
        const grid = document.createElement("div");
        grid.className = "dir-grid";
        guestImgs.forEach((p) => grid.appendChild(makeCard(p, { dir: p.dir || "", lbList: guestImgs })));
        gallery.appendChild(grid);
        renderBreadcrumb(guestImgs, guestImgs.length);
        return;
      }
      if (state.navRestoredFromMemory && state.currentPath && state.layerLoaded) {
        const restoredScope = arrangeLayer();
        if (!restoredScope.subDirs.length && !restoredScope.images.length) {
          const parentPath = state.currentPath.split("/").slice(0, -1).join("/");
          state.currentPath = parentPath;
          saveNav();
        }
        state.navRestoredFromMemory = false;
      }
      let guard = 0;
      while (guard++ < 40) {
        const sc = arrangeLayer();
        if (sc.images.length) break;
        if (sc.subDirs.length !== 1) break;
        const only = sc.subDirs[0];
        if (!only.isGroup && !only.hasSub) break;
        if (state.currentPath === only.relPath) break;
        state.currentPath = only.relPath;
        saveNav();
      }
      const { subDirs, images } = arrangeLayer();
      const groups = subDirs.filter((sd) => sd.isGroup);
      const cardDirs = subDirs.filter((sd) => !sd.isGroup && sd.hasSub);
      const leafDirs = subDirs.filter((sd) => !sd.isGroup && !sd.hasSub && sd.leafImages.length);
      const totalImgs = images.length + leafDirs.reduce((s, d) => s + d.leafImages.length, 0);
      gallery.innerHTML = "";
      const curAbs0 = state.activeDir ? state.activeDir + (state.currentPath ? "/" + state.currentPath : "") : "";
      if (!groups.length && !cardDirs.length && !leafDirs.length && !images.length && !curAbs0) {
        const pe = empty.querySelector("p");
        if (pe) pe.textContent = t("emptyDir");
        empty.style.display = "flex";
        gallery.style.display = "none";
        return;
      }
      empty.style.display = "none";
      gallery.style.display = "";
      if (subDirs.length) {
        const sortBarWrap = document.createElement("div");
        sortBarWrap.className = "sort-bar";
        const sortBar = document.createElement("sort-bar");
        sortBar.setAttribute("label", t("sort"));
        sortBar.setAttribute("label-name", t("sortName"));
        sortBar.setAttribute("label-count", t("sortCount"));
        sortBar.setAttribute("label-time", t("sortTime"));
        sortBar.setAttribute("field", state.sortBy);
        sortBar.setAttribute("order", state.sortOrder || DEFAULT_ORDER[state.sortBy] || "asc");
        sortBar.setAttribute("count", String(subDirs.length));
        sortBar.setAttribute("count-label", t("folderCount"));
        sortBar.addEventListener("sort-change", (event) => {
          const detail = (
            /** @type {CustomEvent<{ field: string, order: string }>} */
            event.detail
          );
          state.sortBy = detail.field;
          state.sortOrder = detail.order;
          render();
        });
        sortBarWrap.appendChild(sortBar);
        gallery.appendChild(sortBarWrap);
      }
      groups.forEach((g) => {
        const section = document.createElement("div");
        section.className = "dir-section";
        const header = document.createElement("div");
        header.className = "dir-section-header group";
        const collapsed = !state.expandedGroups.has(g.name);
        const timeStr = g.mtime ? fmtTime(g.mtime) : "";
        const metaText = `${timeStr ? timeStr : ""}${timeStr && g.count ? " · " : ""}${g.count ? g.count + " 张" : ""}${g.children && g.children.length ? " · " + g.children.length + " 项" : ""}`;
        const namePart = document.createElement("span");
        namePart.className = "dir-section-name enter-name";
        namePart.textContent = g.name;
        namePart.style.cursor = "pointer";
        namePart.title = t("enterDir") || "进入";
        namePart.addEventListener("click", () => {
          if (state.activeDir) {
            state.currentPath = g.relPath;
            saveNav();
            renderDirTree();
            render();
          }
        });
        const metaPart = document.createElement("span");
        metaPart.className = "dir-section-meta enter-name";
        metaPart.textContent = metaText;
        metaPart.style.cursor = "pointer";
        metaPart.addEventListener("click", () => {
          if (state.activeDir) {
            state.currentPath = g.relPath;
            saveNav();
            renderDirTree();
            render();
          }
        });
        const togglePart = document.createElement("span");
        togglePart.className = "dir-section-toggle";
        togglePart.innerHTML = icon("caret", { size: "sm", rotate: collapsed ? "up" : "down", fill: true });
        togglePart.style.cursor = "pointer";
        togglePart.style.fontSize = "1.1em";
        togglePart.style.marginLeft = "auto";
        togglePart.title = t("toggle") || "展开/折叠";
        togglePart.addEventListener("click", (e) => {
          e.stopPropagation();
          if (state.expandedGroups.has(g.name)) state.expandedGroups.delete(g.name);
          else state.expandedGroups.add(g.name);
          saveCollapsed();
          render();
        });
        header.appendChild(namePart);
        header.appendChild(metaPart);
        header.appendChild(togglePart);
        section.appendChild(header);
        if (!collapsed) {
          const renderChild = (sd, depth) => {
            if (sd.isGroup) {
              const subSection = document.createElement("div");
              subSection.className = "dir-section nested-group";
              subSection.style.marginLeft = depth * 12 + "px";
              const subCollapsed = !state.expandedGroups.has(sd.name);
              const subHeader = document.createElement("div");
              subHeader.className = "dir-section-header group nested";
              subHeader.style.fontSize = "0.85em";
              const subName = document.createElement("span");
              subName.className = "dir-section-name";
              subName.textContent = sd.name;
              subName.style.cursor = "pointer";
              subName.addEventListener("click", () => {
                if (state.activeDir) {
                  state.currentPath = sd.relPath;
                  saveNav();
                  pushNavHistory();
                  renderDirTree();
                  render();
                }
              });
              const subMeta = document.createElement("span");
              subMeta.className = "dir-section-meta";
              const st = sd.mtime ? fmtTime(sd.mtime) : "";
              subMeta.textContent = `${st ? st : ""}${st && sd.count ? " · " : ""}${sd.count ? sd.count + " 张" : ""}`;
              subMeta.style.cursor = "pointer";
              subMeta.addEventListener("click", () => {
                if (state.activeDir) {
                  state.currentPath = sd.relPath;
                  saveNav();
                  pushNavHistory();
                  renderDirTree();
                  render();
                }
              });
              const subToggle = document.createElement("span");
              subToggle.className = "dir-section-toggle";
              subToggle.innerHTML = icon("caret", { size: "sm", rotate: subCollapsed ? "up" : "down", fill: true });
              subToggle.style.cursor = "pointer";
              subToggle.style.marginLeft = "auto";
              subToggle.addEventListener("click", (e) => {
                e.stopPropagation();
                if (state.expandedGroups.has(sd.name)) state.expandedGroups.delete(sd.name);
                else state.expandedGroups.add(sd.name);
                saveCollapsed();
                render();
              });
              subHeader.appendChild(subName);
              subHeader.appendChild(subMeta);
              subHeader.appendChild(subToggle);
              subSection.appendChild(subHeader);
              if (!subCollapsed) {
                const subKids = (sd.children || []).slice();
                if (state.sortBy === "count") subKids.sort((a, b) => (b.count || 0) - (a.count || 0) || a.name.localeCompare(b.name));
                else if (state.sortBy === "time") subKids.sort((a, b) => (b.mtime || 0) - (a.mtime || 0) || a.name.localeCompare(b.name));
                else subKids.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
                subKids.forEach((k) => subSection.appendChild(renderChild(k, depth + 1)));
              }
              return subSection;
            }
            if (!sd.hasSub && sd.leafImages && sd.leafImages.length) {
              const leafSection = document.createElement("div");
              leafSection.className = "dir-section";
              const leafHeader = document.createElement("div");
              leafHeader.className = "dir-section-header leaf";
              leafHeader.style.fontSize = "0.8em";
              leafHeader.innerHTML = `<span class="dir-section-icon">${icon("folder-open")}</span><span class="dir-section-name">${escapeHTML(sd.name)}</span>`;
              leafHeader.addEventListener("click", () => {
                if (!state.activeDir && sd.root) state.activeDir = sd.root;
                state.currentPath = sd.relPath;
                saveNav();
                renderDirTree();
                render();
              });
              leafSection.appendChild(leafHeader);
              const grid = document.createElement("div");
              grid.className = "dir-grid";
              sd.leafImages.forEach((p) => grid.appendChild(makeCard(p, { dir: sd.name, lbList: sd.leafImages })));
              leafSection.appendChild(grid);
              return leafSection;
            }
            const fc = document.createElement("div");
            fc.className = "folder-card";
            const ctime = sd.mtime ? fmtTime(sd.mtime) : "";
            fc.innerHTML = `
            <span class="folder-icon">${icon("folder")}</span>
            <span class="folder-name">${escapeHTML(sd.name)}</span>
            <span class="folder-meta">${escapeHTML(ctime)}${ctime && sd.count ? " · " : ""}${sd.count ? sd.count + " 张" : ""}</span>`;
            fc.addEventListener("click", () => {
              if (!state.activeDir && sd.root) state.activeDir = sd.root;
              state.currentPath = sd.relPath;
              saveNav();
              pushNavHistory();
              renderDirTree();
              render();
            });
            return fc;
          };
          const kids = (g.children || []).slice();
          if (state.sortBy === "count") kids.sort((a, b) => (b.count || 0) - (a.count || 0) || a.name.localeCompare(b.name));
          else if (state.sortBy === "time") kids.sort((a, b) => (b.mtime || 0) - (a.mtime || 0) || a.name.localeCompare(b.name));
          else kids.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
          let wrap = null;
          const flushWrap = () => {
            if (wrap && wrap.children.length) {
              section.appendChild(wrap);
              wrap = null;
            }
          };
          kids.forEach((sd) => {
            const el = renderChild(sd, 1);
            if (el.classList.contains("folder-card")) {
              if (!wrap) {
                wrap = document.createElement("div");
                wrap.className = "folder-wrap";
              }
              wrap.appendChild(el);
            } else {
              flushWrap();
              section.appendChild(el);
            }
          });
          flushWrap();
        }
        gallery.appendChild(section);
      });
      if (cardDirs.length) {
        const folderWrap = document.createElement("div");
        folderWrap.className = "folder-wrap";
        cardDirs.forEach((sd) => {
          const fc = document.createElement("div");
          fc.className = "folder-card";
          const timeStr = sd.mtime ? fmtTime(sd.mtime) : "";
          fc.innerHTML = `
          <span class="folder-icon">${icon("folder")}</span>
          <span class="folder-name">${escapeHTML(sd.name)}</span>
          <span class="folder-meta">${escapeHTML(timeStr)}${timeStr && sd.count ? " · " : ""}${sd.count ? sd.count + " 张" : ""}</span>`;
          fc.addEventListener("click", () => {
            if (!state.activeDir && sd.root) state.activeDir = sd.root;
            state.currentPath = sd.relPath;
            saveNav();
            pushNavHistory();
            renderDirTree();
            render();
          });
          folderWrap.appendChild(fc);
        });
        gallery.appendChild(folderWrap);
      }
      leafDirs.forEach((sd) => {
        const section = document.createElement("div");
        section.className = "dir-section";
        const header = document.createElement("div");
        header.className = "dir-section-header leaf";
        header.innerHTML = `<span class="dir-section-icon">${icon("folder-open")}</span><span class="dir-section-name">${escapeHTML(sd.name)}</span>`;
        header.addEventListener("click", () => {
          if (!state.activeDir && sd.root) state.activeDir = sd.root;
          state.currentPath = sd.relPath;
          saveNav();
          pushNavHistory();
          renderDirTree();
          render();
        });
        section.appendChild(header);
        const grid = document.createElement("div");
        grid.className = "dir-grid";
        sd.leafImages.forEach((p) => grid.appendChild(makeCard(p, { dir: sd.name, lbList: sd.leafImages })));
        section.appendChild(grid);
        gallery.appendChild(section);
      });
      if (images.length) {
        const grid = document.createElement("div");
        grid.className = "dir-grid";
        images.forEach((p) => grid.appendChild(makeCard(p, { dir: state.currentPath, lbList: images })));
        gallery.appendChild(grid);
      }
      const curAbs = state.activeDir ? state.activeDir + (state.currentPath ? "/" + state.currentPath : "") : "";
      if (curAbs) {
        scanZipsInDir(curAbs).then((zips) => {
          const nowAbs = state.activeDir ? state.activeDir + (state.currentPath ? "/" + state.currentPath : "") : "";
          if (nowAbs !== curAbs) return;
          const zipList = zips.filter((z) => z.images && z.images.length);
          if (!zipList.length) {
            if (!cardDirs.length && !leafDirs.length && !groups.length && !images.length) {
              const pe = empty.querySelector("p");
              if (pe) pe.textContent = t("emptyDir");
              empty.style.display = "flex";
              gallery.style.display = "none";
            }
            return;
          }
          const zipWrap = document.createElement("div");
          zipWrap.className = "zip-wrap";
          zipList.forEach((z) => {
            const collapsed = state.collapsedZips.has(z.path);
            const group = document.createElement("div");
            group.className = "zip-group" + (collapsed ? " collapsed" : "");
            const useGif = !!z.gifUrl;
            const head = document.createElement("div");
            head.className = "zip-group-head";
            head.innerHTML = `
            <span class="zip-toggle">${icon("caret", { size: "sm", rotate: collapsed ? "right" : "down", fill: true })}</span>
            <span class="zip-icon">${icon("archive")}</span>
            <span class="zip-name">${escapeHTML(z.name)}</span>
            <span class="zip-count">${z.images.length} ${escapeHTML(t("imagesCount"))}</span>`;
            head.addEventListener("click", () => {
              if (state.collapsedZips.has(z.path)) state.collapsedZips.delete(z.path);
              else state.collapsedZips.add(z.path);
              saveCollapsed();
              render();
            });
            const body = document.createElement("div");
            body.className = "zip-group-body";
            if (!collapsed) {
              const grid = document.createElement("div");
              grid.className = "dir-grid";
              if (useGif) {
                const gifItem = { src: z.gifUrl, title: t("gifTitle", { name: z.name, n: z.images.length }), name: z.name, isGif: true, frameCount: z.images.length };
                grid.appendChild(makeCard(gifItem, { dir: z.name, lbList: [gifItem] }));
              } else {
                const items = z.images.map((im) => ({ src: zipImgUrl(z.path, im.name), title: im.name, name: im.name, size: im.size ? fmtSize(im.size) : "" }));
                items.forEach((p) => grid.appendChild(makeCard(p, { dir: z.name, lbList: items })));
              }
              body.appendChild(grid);
            }
            group.appendChild(head);
            group.appendChild(body);
            zipWrap.appendChild(group);
          });
          gallery.querySelectorAll(".zip-wrap").forEach((node) => node.remove());
          gallery.appendChild(zipWrap);
        });
      }
      renderBreadcrumb(images, totalImgs);
      applyImageRowWrap(window.__LUMIGATHER_IMAGES_PER_ROW);
    }
    dirTree.addEventListener("click", (e) => {
      const target = (
        /** @type {HTMLElement} */
        e.target
      );
      const item = (
        /** @type {HTMLElement | null} */
        target.closest(".dir-item")
      );
      if (!item) return;
      const root = item.dataset.root;
      const path = item.dataset.path || "";
      const nodeKey = item.dataset.nodeKey || "";
      const isAncestor = !!path && (state.currentPath === path || state.currentPath && state.currentPath.startsWith(path + "/"));
      const isExpanded = isAncestor && !state.collapsedTreeNodes.has(nodeKey);
      const hasKids = item.dataset.hasKids === "1";
      if (root === "all" || !hasKids) {
        if (root === "all") {
          state.activeDir = null;
          state.currentPath = "";
          state.activeFilter = "all";
        } else {
          if (root) state.activeDir = root;
          state.currentPath = path;
          const dir = state.directories.find((d) => d.path === root);
          if (dir) state.activeFilter = dir.category;
        }
      } else if (isExpanded) {
        state.collapsedTreeNodes.add(nodeKey);
        saveCollapsed();
        renderDirTree();
        return;
      } else {
        state.collapsedTreeNodes.delete(nodeKey);
        if (root) state.activeDir = root;
        state.currentPath = path;
        if (root) {
          const dir = state.directories.find((d) => d.path === root);
          if (dir) state.activeFilter = dir.category;
        }
      }
      renderNavBtns();
      saveNav();
      pushNavHistory();
      renderDirTree();
      render();
    });
    langBtn.addEventListener("click", () => {
      const next = state.lang === "en" ? "zh-CN" : "en";
      loadLang(next);
    });
    if (searchBar) {
      searchBar.addEventListener("search-change", (event) => {
        const detail = (
          /** @type {CustomEvent<{ query?: string }>} */
          event.detail
        );
        const query = detail && detail.query;
        if (String(query || "").trim()) runSearch(query);
        else clearSearchResult();
      });
    }
    document.getElementById("lbDownload").addEventListener("click", async () => {
      const p = state.lbList[Math.min(state.lightboxIdx, state.lbList.length - 1)];
      if (!p || !p.src) return;
      const filename = (p.name || "image").replace(/[\\/:*?"<>|]/g, "_");
      try {
        const resp = await fetch(p.src, { credentials: "include" });
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1e3);
      } catch (_) {
        window.open(p.src, "_blank");
      }
    });
    document.getElementById("lbClose").addEventListener("click", closeLightbox);
    document.getElementById("lbPrev").addEventListener("click", (e) => {
      e.stopPropagation();
      lbPrev();
    });
    document.getElementById("lbNext").addEventListener("click", (e) => {
      e.stopPropagation();
      lbNext();
    });
    document.getElementById("lbFav").addEventListener("click", (e) => {
      e.stopPropagation();
      const p = state.lbList[Math.min(state.lightboxIdx, state.lbList.length - 1)];
      if (p) toggleFavorite(p).then(() => updateLightbox(state.lbList));
    });
    lightbox.addEventListener("click", (e) => {
      if (e.target === lightbox) closeLightbox();
    });
    document.addEventListener("keydown", (e) => {
      if (!lightbox.classList.contains("open")) return;
      if (e.key === "Escape") closeLightbox();
      if (e.key === "ArrowLeft") lbPrev();
      if (e.key === "ArrowRight") lbNext();
    });
    lightbox.addEventListener("touchstart", (e) => {
      lbDragStart(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    lightbox.addEventListener("touchmove", (e) => {
      if (isLbDragging()) e.preventDefault();
      lbDragMove(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: false });
    lightbox.addEventListener("touchend", (e) => {
      lbDragEnd(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
    }, { passive: true });
    lightbox.addEventListener("mousedown", (e) => {
      if (
        /** @type {HTMLElement} */
        e.target.closest("button")
      ) return;
      e.preventDefault();
      lbDragStart(e.clientX, e.clientY);
    });
    document.addEventListener("mousemove", (e) => lbDragMove(e.clientX, e.clientY));
    document.addEventListener("mouseup", (e) => lbDragEnd(e.clientX, e.clientY));
    lightbox.addEventListener("wheel", (e) => {
      if (!lightbox.classList.contains("open")) return;
      e.preventDefault();
      if (e.deltaY > 0 || e.deltaX > 0) lbNext();
      else lbPrev();
    }, { passive: false });
    const narrowScreen = window.matchMedia("(max-width: 640px)");
    function syncSidebarCaret() {
      if (!narrowScreen.matches || !dom.sidebar) return;
      const opened = dom.sidebar.classList.contains("open");
      collapseBtn.innerHTML = icon("caret", { rotate: opened ? "left" : "right" });
    }
    function closeDrawers() {
      if (dom.sidebar) dom.sidebar.classList.remove("open");
      dom.settingsPanel.classList.remove("open");
      syncSidebarCaret();
    }
    collapseBtn.addEventListener("click", () => {
      if (narrowScreen.matches) {
        if (dom.sidebar) dom.sidebar.classList.toggle("open");
        syncSidebarCaret();
        return;
      }
      app.classList.toggle("collapsed");
      collapseBtn.innerHTML = icon("caret", { rotate: app.classList.contains("collapsed") ? "right" : "left" });
    });
    narrowScreen.addEventListener("change", () => {
      if (narrowScreen.matches) {
        syncSidebarCaret();
      } else {
        collapseBtn.innerHTML = icon("caret", { rotate: app.classList.contains("collapsed") ? "right" : "left" });
      }
    });
    syncSidebarCaret();
    if (dom.drawerBackdrop) dom.drawerBackdrop.addEventListener("click", closeDrawers);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeDrawers();
    });
    settingsBtn.addEventListener("click", () => {
      if (state.passwordSet && !state.authed) {
        openLoginModal();
        return;
      }
      const isOpen = settingsPanel.classList.toggle("open");
      if (isOpen) renderSettings();
    });
    loginBtn.addEventListener("click", () => {
      if (!state.authed) openLoginModal();
    });
    if (settingsLogoutBtn) settingsLogoutBtn.addEventListener("click", () => doLogout());
    if (passwordSettings) {
      passwordSettings.addEventListener("password-change", () => {
        state.passwordSet = true;
        state.authed = true;
        updateAuthUI();
        syncPasswordUI();
      });
    }
    loginClose.addEventListener("click", closeLoginModal);
    loginSubmit.addEventListener("click", doLogin);
    loginModal.addEventListener("click", (e) => {
      if (e.target === loginModal) closeLoginModal();
    });
    loginPassword.addEventListener("keydown", (e) => {
      if (e.key === "Enter") doLogin();
    });
    galleryTitleInput.addEventListener("input", (e) => {
      state.galleryTitle = /** @type {HTMLInputElement} */
      e.target.value;
      applyBrandText();
      applyTabMeta();
      saveSettings();
    });
    faviconInput.addEventListener("input", (e) => {
      state.favicon = /** @type {HTMLInputElement} */
      e.target.value || "";
      applyTabMeta();
      saveSettings();
    });
    document.getElementById("addCategoryBtn").addEventListener("click", () => openAddCategoryInline());
    document.getElementById("addDirBtn").addEventListener("click", () => openAddDirectoryBrowser());
    uploadBtn.addEventListener("click", () => fileInput.click());
    let dragDepth = 0;
    document.addEventListener("dragenter", (e) => {
      if (!e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return;
      dragDepth++;
      document.body.classList.add("drag-uploading");
      e.preventDefault();
    });
    document.addEventListener("dragover", (e) => {
      if (!e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return;
      e.preventDefault();
    });
    document.addEventListener("dragleave", (e) => {
      if (!e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return;
      if (--dragDepth <= 0) {
        dragDepth = 0;
        document.body.classList.remove("drag-uploading");
      }
      e.preventDefault();
    });
    document.addEventListener("drop", (e) => {
      dragDepth = 0;
      document.body.classList.remove("drag-uploading");
      if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      e.preventDefault();
      handleFiles(e.dataTransfer.files);
    });
    fileInput.addEventListener("change", () => handleFiles(fileInput.files));
    let gridDrag = null;
    let gridDragMoved = false;
    document.addEventListener("mousedown", (e) => {
      const target = (
        /** @type {HTMLElement} */
        e.target
      );
      const grid = (
        /** @type {HTMLElement | null} */
        target.closest(".dir-grid")
      );
      if (!grid) return;
      if (target.closest("button, input, a, label")) return;
      gridDrag = { grid, startX: e.clientX, scrollLeft: grid.scrollLeft };
      gridDragMoved = false;
    });
    document.addEventListener("mousemove", (e) => {
      if (!gridDrag) return;
      const dx = e.clientX - gridDrag.startX;
      const dy = e.clientY - (gridDrag.startY || e.clientY);
      if (!gridDragMoved && Math.abs(dx) > 4 && Math.abs(dx) > Math.abs(dy)) gridDragMoved = true;
      if (gridDragMoved) {
        gridDrag.grid.scrollLeft = gridDrag.scrollLeft - dx;
        e.preventDefault();
      }
    });
    document.addEventListener("mouseup", () => {
      gridDrag = null;
    });
    document.addEventListener("click", (e) => {
      if (gridDragMoved) {
        e.stopPropagation();
        e.preventDefault();
        gridDragMoved = false;
      }
    }, true);
    function refreshLangUi() {
      renderNavBtns();
      renderDirTree();
      render();
      renderSettings();
    }
    setRebuildImpl(render);
    setLangUiRefreshImpl(refreshLangUi);
    init();
  })();
})();
