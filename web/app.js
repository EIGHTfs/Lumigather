/* 本文件由 scripts/build-web.mjs 从 web/src/ 生成，请勿手改。 */
(() => {
  // web/src/state.js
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
    brand: {}
    // 品牌默认值（/api/lumigather → data.brand）：只兜底，绝不覆盖设置页的值
  };

  // web/src/dom.js
  var dom = {
    gallery: document.getElementById("gallery"),
    breadcrumb: document.getElementById("breadcrumb"),
    dirTree: document.getElementById("dirTree"),
    lightbox: document.getElementById("lightbox"),
    lbImgCur: document.getElementById("lbImgCur"),
    lbImgPrev: document.getElementById("lbImgPrev"),
    lbImgNext: document.getElementById("lbImgNext"),
    lbCarousel: document.getElementById("lbCarousel"),
    lbInfo: document.getElementById("lbInfo"),
    empty: document.getElementById("empty"),
    collapseBtn: document.getElementById("sidebarToggle"),
    app: document.querySelector(".app"),
    searchInput: document.getElementById("search"),
    langBtn: document.getElementById("langBtn"),
    settingsPanel: document.getElementById("settingsPanel"),
    settingsBtn: document.getElementById("settingsBtn"),
    settingsLogoutBtn: document.getElementById("settingsLogout"),
    galleryTitleInput: document.getElementById("galleryTitleInput"),
    faviconInput: document.getElementById("faviconInput"),
    categoryList: document.getElementById("categoryList"),
    dirList: document.getElementById("dirList"),
    imageList: document.getElementById("imageList"),
    loginBtn: document.getElementById("loginBtn"),
    loginModal: document.getElementById("loginModal"),
    loginClose: document.getElementById("loginClose"),
    loginPassword: document.getElementById("loginPassword"),
    loginError: document.getElementById("loginError"),
    loginSubmit: document.getElementById("loginSubmit"),
    pwOldEl: document.getElementById("pwOld"),
    pwNewEl: document.getElementById("pwNew"),
    pwConfirmEl: document.getElementById("pwConfirm"),
    pwSubmitBtn: document.getElementById("pwSubmit"),
    pwErrorEl: document.getElementById("pwError"),
    pwOkEl: document.getElementById("pwOk"),
    uploadBtn: document.getElementById("uploadBtn"),
    fileInput: document.getElementById("fileInput")
  };

  // web/src/util.js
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

  // web/src/toast.js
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

  // web/src/hooks.js
  var rebuildImpl = () => {
  };
  var langUiRefreshImpl = () => {
  };
  function setRebuildImpl(fn) {
    rebuildImpl = fn;
  }
  function setLangUiRefreshImpl(fn) {
    langUiRefreshImpl = fn;
  }
  function refreshLangDependentUi() {
    langUiRefreshImpl();
  }

  // web/src/i18n.js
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
      const key = el.dataset.i18n;
      if (state.i18n[key] != null) el.textContent = state.i18n[key];
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
      const key = el.dataset.i18nPh;
      if (state.i18n[key] != null) el.placeholder = state.i18n[key];
    });
    document.querySelectorAll("[data-i18n-title]").forEach((el) => {
      const key = el.dataset.i18nTitle;
      if (state.i18n[key] != null) el.title = state.i18n[key];
    });
  }

  // web/src/brand.js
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
    let logoContent = "◆";
    const fav = String(state.favicon || "").trim();
    if (fav) {
      if (isImageRef(fav)) {
        href = fav;
        logoContent = "";
      } else {
        logoContent = fav;
      }
    }
    if (isImageRef(href)) {
      let icon = document.querySelector('link[rel="icon"]');
      if (!icon) {
        icon = document.createElement("link");
        icon.rel = "icon";
        document.head.appendChild(icon);
      }
      icon.href = href;
    }
    const logoIcon = document.getElementById("logoIcon");
    if (logoIcon) {
      if (logoContent && !logoContent.startsWith("http")) {
        logoIcon.textContent = logoContent;
        logoIcon.innerHTML = "";
        logoIcon.textContent = logoContent;
      } else if (logoContent === "" && fav) {
        logoIcon.textContent = "";
        logoIcon.innerHTML = `<img src="${escapeHTML(fav)}" alt="" style="width:1.2em;height:1.2em;vertical-align:middle"/>`;
      }
    }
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
      searchInput,
      langBtn,
      settingsPanel,
      settingsBtn,
      settingsLogoutBtn,
      galleryTitleInput,
      faviconInput,
      categoryList,
      dirList,
      imageList,
      loginBtn,
      loginModal,
      loginClose,
      loginPassword,
      loginError,
      loginSubmit,
      pwOldEl,
      pwNewEl,
      pwConfirmEl,
      pwSubmitBtn,
      pwErrorEl,
      pwOkEl,
      uploadBtn,
      fileInput
    } = dom;
    let activeFilter = "all";
    let activeDir = null;
    let currentPath = "";
    let searchQuery = "";
    let sortBy = "name";
    let lightboxIdx = -1;
    let navHistory = [];
    let navHistoryIdx = -1;
    let navHistorySuppress = false;
    let favoriteImages = [];
    let favoriteSrcs = /* @__PURE__ */ new Set();
    let authedUser = false;
    let loading = false;
    let categories = [];
    let directories = [];
    let apiImages = [];
    let userImages = [];
    const dirTreeByRoot = /* @__PURE__ */ new Map();
    let uploadedImages = [];
    let lbList = [];
    let collapsedZips = /* @__PURE__ */ new Set();
    const ZIPS_KEY = "galleryCollapsedZips";
    const GROUPS_KEY = "galleryExpandedGroups";
    const TREENODES_KEY = "galleryCollapsedTreeNodes";
    let expandedGroups = /* @__PURE__ */ new Set();
    let collapsedTreeNodes = /* @__PURE__ */ new Set();
    function loadCollapsed() {
      try {
        const z = JSON.parse(localStorage.getItem(ZIPS_KEY) || "[]");
        if (Array.isArray(z)) collapsedZips = new Set(z);
        const g = JSON.parse(localStorage.getItem(GROUPS_KEY) || "[]");
        if (Array.isArray(g)) expandedGroups = new Set(g);
        const tn = JSON.parse(localStorage.getItem(TREENODES_KEY) || "[]");
        if (Array.isArray(tn)) collapsedTreeNodes = new Set(tn);
      } catch (_) {
      }
    }
    function saveCollapsed() {
      try {
        localStorage.setItem(ZIPS_KEY, JSON.stringify([...collapsedZips]));
        localStorage.setItem(GROUPS_KEY, JSON.stringify([...expandedGroups]));
        localStorage.setItem(TREENODES_KEY, JSON.stringify([...collapsedTreeNodes]));
      } catch (_) {
      }
    }
    let authed = false;
    let passwordSet = false;
    async function refreshAuth() {
      try {
        const s = await window.API.apiAuthStatus();
        authed = !!s.authed;
        passwordSet = !!s.passwordSet;
      } catch (e) {
        authed = false;
        passwordSet = false;
      }
      updateAuthUI();
    }
    function syncPasswordUI() {
      if (pwOldEl) pwOldEl.style.display = passwordSet ? "block" : "none";
      if (pwSubmitBtn) pwSubmitBtn.textContent = t(passwordSet ? "pwChange" : "pwSet");
    }
    function updateAuthUI() {
      if (!loginBtn || !settingsBtn) return;
      if (!passwordSet) {
        loginBtn.style.display = "none";
        settingsBtn.style.display = "inline-block";
      } else if (authed) {
        loginBtn.style.display = "none";
        settingsBtn.style.display = "inline-block";
      } else {
        loginBtn.style.display = "inline-block";
        loginBtn.textContent = "🔒";
        loginBtn.title = t("login");
        settingsBtn.style.display = "none";
      }
      const settingsLogout = document.getElementById("settingsLogout");
      if (settingsLogout) settingsLogout.style.display = passwordSet && authed ? "block" : "none";
      syncPasswordUI();
    }
    function openLoginModal() {
      if (!loginModal) return;
      loginModal.classList.add("open");
      loginError.style.display = "none";
      loginPassword.value = "";
      setTimeout(() => loginPassword.focus(), 50);
    }
    function closeLoginModal() {
      if (loginModal) loginModal.classList.remove("open");
    }
    async function doLogin() {
      const pw = loginPassword.value || "";
      const r = await window.API.apiLogin(pw);
      if (r && r.ok) {
        authed = true;
        authedUser = true;
        closeLoginModal();
        updateAuthUI();
        showNotification(t("loginSuccess") || "登录成功", "success");
        settingsPanel.classList.add("open");
        renderSettings();
        loadFavorites();
      } else {
        loginError.style.display = "block";
      }
    }
    async function doLogout() {
      await window.API.apiLogout();
      authed = false;
      authedUser = false;
      favoriteImages = [];
      favoriteSrcs = /* @__PURE__ */ new Set();
      updateAuthUI();
      settingsPanel.classList.remove("open");
      showNotification(t("logoutSuccess") || "已退出登录", "success");
    }
    async function init() {
      loadCollapsed();
      await refreshAuth();
      try {
        const data = await window.API.apiGet("/lumigather");
        state.galleryTitle = data.title || "";
        state.favicon = data.favicon || "";
        state.brand = data.brand || {};
        categories = Array.isArray(data.categories) ? data.categories : [];
        directories = Array.isArray(data.directories) ? data.directories : [];
        window.__LUMIGATHER_FS_ROOT = data.fsRoot || "/";
        window.__LUMIGATHER_IMAGES_PER_ROW = Number(data.imagesPerRow) > 0 ? Number(data.imagesPerRow) : 20;
      } catch (e) {
        console.warn("API init failed:", e);
      }
      restoreNav();
      try {
        const urlDir = new URLSearchParams(location.search).get("dir");
        if (urlDir && directories.length) {
          for (const d of directories) {
            const rootBasename = (d.path || "").split("/").pop();
            if (urlDir.startsWith(rootBasename)) {
              activeDir = d.path;
              const rest = urlDir.slice(rootBasename.length).replace(/^\//, "");
              currentPath = rest;
              navRestoredFromMemory = rest !== "";
              activeFilter = d.category || "all";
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
    async function loadUploaded() {
      try {
        const list = await window.API.apiGet("/uploaded");
        uploadedImages = Array.isArray(list) ? list : [];
      } catch (_) {
        uploadedImages = [];
      }
    }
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
          // 用 apiAuthStatus()（内部把框架 /status 的 needsAuth 转成 authed）判定登录态；
          // 不要直接 apiGet('/status')——框架返回 needsAuth 字段而非 authed，
          // 裸取 auth.authed 恒为 undefined → 已设密码时登录了 authedUser 仍为 false（收藏提示未登录）
          window.API.apiAuthStatus()
        ]);
        favoriteImages = (Array.isArray(favs) ? favs : []).map((f) => ({ ...f, src: normalizeFavSrc(f.src) }));
        favoriteSrcs = new Set(favoriteImages.map((f) => f.src));
        authedUser = auth.needsSetup === true ? true : auth.authed === true;
      } catch (_) {
        favoriteImages = [];
        favoriteSrcs = /* @__PURE__ */ new Set();
      }
    }
    function updateFavoriteMarks(p, src) {
      const on = favoriteSrcs.has(src);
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
          span.textContent = "❤️";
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
      if (!authedUser) {
        showNotification(t("loginFirst") || "请先登录", "warn");
        return;
      }
      const src = normalizeFavSrc(p.src);
      if (!src) return;
      if (favoriteSrcs.has(src)) {
        await window.API.apiDelete("/favorites", { src });
        favoriteSrcs.delete(src);
        favoriteImages = favoriteImages.filter((f) => f.src !== src);
      } else {
        const item = {
          src,
          name: p.name,
          title: p.title || p.name,
          cat: p.cat,
          dir: p.parentDir || p.dir,
          size: p.size,
          root: p.rootPath || activeDir,
          path: p.path || ""
          // 绝对路径（lightbox 显示用）
        };
        await window.API.apiPost("/favorites", item);
        favoriteSrcs.add(src);
        favoriteImages.push({ ...item, src });
      }
      updateFavoriteMarks(p, src);
      renderNavBtns();
      if (activeFilter === "favorites") render();
    }
    let loadRunId = 0;
    function mapRawImages(rawMap) {
      const deepest = [...directories].sort((a, b) => b.path.length - a.path.length);
      return Array.from(rawMap.values()).map((im) => {
        const d = deepest.find((x) => im.path.startsWith(x.path)) || directories[0] || { category: "all", path: "" };
        const rootPath = d.path || "";
        const relPath = rootPath && im.path.startsWith(rootPath + "/") ? im.path.slice(rootPath.length + 1) : im.path;
        const slashIdx = relPath.lastIndexOf("/");
        const parentDir = slashIdx > 0 ? relPath.slice(0, slashIdx) : "";
        return {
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
        };
      });
    }
    function mergeDirTree(root, baseRel, dirs) {
      if (!Array.isArray(dirs) || !dirs.length) return;
      let tree = dirTreeByRoot.get(root);
      if (!tree) {
        tree = /* @__PURE__ */ new Map();
        dirTreeByRoot.set(root, tree);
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
        apiImages = [...apiImages.filter((x) => x.rootPath !== onlyRoot), ...mapped];
      } else {
        apiImages = mapped;
      }
    }
    async function loadAPIImages(onlyRoot, noCache) {
      if (loading) return;
      loading = true;
      const runId = ++loadRunId;
      const targets = onlyRoot ? directories.filter((d) => d.path === onlyRoot) : directories;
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
      const firstTargets = activeDir && !onlyRoot ? [{ dir: directories.find((d) => d.path === activeDir), rel: currentPath || "" }] : targets.map((dir) => ({ dir, rel: activeDir && dir.path === activeDir ? currentPath || "" : "" }));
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
      render();
      showNotification(t("loadedImages", { n: firstMap.size }), "info");
      function scopeFingerprint() {
        try {
          const sc = arrangeLayer();
          const dirs = (sc.subDirs || []).map((d) => `${d.relPath || d.name}:${d.count || 0}`).join(",");
          const imgs = (sc.images || []).map((i) => i.relPath || i.path).join(",");
          return `${dirs}|${imgs}`;
        } catch (_) {
          return "unknown";
        }
      }
      const firstFp = scopeFingerprint();
      const step1Rel = activeDir && !onlyRoot ? currentPath || "" : "";
      const fullMap = /* @__PURE__ */ new Map();
      const results = await Promise.all(targets.map((dir) => fetchLayer(dir, "", true, step1Rel && dir.path === activeDir ? step1Rel : "")));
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
      loading = false;
      showNotification(t("loadedImages", { n: apiImages.length }), "success");
      layerLoaded = true;
      const afterFp = scopeFingerprint();
      if (afterFp === firstFp) {
        try {
          renderDirTree();
        } catch (_) {
        }
      } else {
        const keepTop = gallery.scrollTop;
        render();
        gallery.scrollTop = keepTop;
        requestAnimationFrame(() => {
          gallery.scrollTop = keepTop;
        });
      }
    }
    function renderNavBtns() {
      const nav = document.getElementById("nav");
      nav.innerHTML = `
      <button class="nav-btn ${activeDir === null && activeFilter !== "favorites" && activeFilter !== "guest" ? "active" : ""}" data-filter="all">${escapeHTML(t("all"))}</button>
      <button class="nav-btn ${activeFilter === "favorites" ? "active" : ""}" data-filter="favorites" style="${activeFilter === "favorites" ? "background:#e63946;color:#fff" : "color:#e63946"}">🩷 ${escapeHTML(t("favorites") || "收藏")}</button>
      <button class="nav-btn ${activeFilter === "guest" ? "active" : ""}" data-filter="guest" style="${activeFilter === "guest" ? "background:#2f9e44;color:#fff" : "color:#2f9e44"}">👤 ${escapeHTML(t("guest") || "游客")}</button>
      ${categories.map((c) => {
        const dirs = directories.filter((d) => d.category === c.name);
        const isActive = dirs.some((d) => d.path === activeDir);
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
          const filter = btn.dataset.filter;
          if (filter === "all") {
            if (activeDir) {
              navByDir[activeDir] = currentPath;
              saveNav();
            }
            activeDir = null;
            currentPath = "";
            activeFilter = "all";
            saveNav();
            pushNavHistory();
            renderNavBtns();
            renderDirTree();
            render();
          } else if (filter === "favorites") {
            if (activeDir) {
              navByDir[activeDir] = currentPath;
              saveNav();
            }
            activeDir = null;
            currentPath = "";
            activeFilter = "favorites";
            saveNav();
            pushNavHistory();
            renderNavBtns();
            renderDirTree();
            render();
          } else if (filter === "guest") {
            if (activeDir) {
              navByDir[activeDir] = currentPath;
              saveNav();
            }
            activeDir = null;
            currentPath = "";
            activeFilter = "guest";
            saveNav();
            pushNavHistory();
            renderNavBtns();
            renderDirTree();
            render();
          } else {
            const dir = directories.find((d) => d.category === filter);
            if (dir) switchDir(dir.path);
          }
        });
      });
    }
    function buildDirTreeFor(rootPath) {
      const root = { name: rootPath.split("/").pop() || rootPath, relPath: "", children: /* @__PURE__ */ new Map() };
      const tree = dirTreeByRoot.get(rootPath);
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
      if (!categories.length) {
        dirTree.innerHTML = "";
        return;
      }
      let html = `<li class="dir-item ${activeDir === null ? "active" : ""}"
        data-root="all"><span class="dir-icon">◈</span><span>${escapeHTML(t("all"))}</span></li>`;
      const catOrder = {};
      categories.forEach((c, i) => catOrder[c.name] = i);
      const grouped = {};
      directories.forEach((d) => {
        const cat = catOrder[d.category] !== void 0 ? d.category : categories[0]?.name || "all";
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(d);
      });
      const activeRoot = activeDir;
      const activePath = currentPath;
      categories.forEach((c) => {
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
          const cls = activeRoot === d.path && !currentPath ? "active" : "";
          html += `<li class="dir-item ${cls}" data-root="${escapeHTML(d.path)}" data-path="">
          <span class="dir-icon">${isActiveRoot ? "🗂" : "📁"}</span><span title="${escapeHTML(d.path)}">${escapeHTML(name)}</span>
        </li>`;
          if (isActiveRoot) {
            const tree = buildDirTreeFor(d.path);
            html += renderTreeChildren(tree, activePath, 1, d.path);
          }
        });
        html += `</ul></li>`;
      });
      dirTree.innerHTML = html;
    }
    function renderTreeChildren(parentNode, activePath, depth, rootPath) {
      let html = "";
      parentNode.children.forEach((child) => {
        const active = activePath === child.relPath;
        const isAncestor = !!activePath && (activePath === child.relPath || activePath.startsWith(child.relPath + "/"));
        const nodeKey = rootPath + "|" + child.relPath;
        const manuallyCollapsed = collapsedTreeNodes.has(nodeKey);
        const expanded = (active || isAncestor) && !manuallyCollapsed;
        const hasKids = child.children.size > 0;
        const icon = hasKids ? expanded ? "▾" : "▸" : "📁";
        html += `<li class="dir-item ${active ? "active" : ""} ${manuallyCollapsed ? "collapsed" : ""}" data-root="${escapeHTML(rootPath)}" data-path="${escapeHTML(child.relPath)}" data-node-key="${escapeHTML(nodeKey)}" style="padding-left:${30 + depth * 16}px">
        <span class="dir-icon">${icon}</span><span title="${escapeHTML(child.relPath)}">${escapeHTML(child.name)}</span>
      </li>`;
        if (expanded && hasKids) html += renderTreeChildren(child, activePath, depth + 1, rootPath);
      });
      return html;
    }
    function saveNav() {
      if (activeDir) navByDir[activeDir] = currentPath;
      try {
        localStorage.setItem("galleryNav", JSON.stringify({
          activeDir,
          navByDir
        }));
      } catch (_) {
      }
    }
    function pushNavHistory() {
      if (navHistorySuppress) return;
      const state2 = { activeDir, currentPath, activeFilter };
      navHistory = navHistory.slice(0, navHistoryIdx + 1);
      const last = navHistory[navHistory.length - 1];
      if (last && last.activeDir === state2.activeDir && last.currentPath === state2.currentPath) return;
      navHistory.push(state2);
      navHistoryIdx = navHistory.length - 1;
    }
    function navBack() {
      if (navHistoryIdx <= 0) return;
      navHistoryIdx--;
      const s = navHistory[navHistoryIdx];
      navHistorySuppress = true;
      activeDir = s.activeDir;
      currentPath = s.currentPath;
      activeFilter = s.activeFilter;
      saveNav();
      renderNavBtns();
      renderDirTree();
      render();
      navHistorySuppress = false;
    }
    function navForward() {
      if (navHistoryIdx >= navHistory.length - 1) return;
      navHistoryIdx++;
      const s = navHistory[navHistoryIdx];
      navHistorySuppress = true;
      activeDir = s.activeDir;
      currentPath = s.currentPath;
      activeFilter = s.activeFilter;
      saveNav();
      renderNavBtns();
      renderDirTree();
      render();
      navHistorySuppress = false;
    }
    let navByDir = {};
    let navRestoredFromMemory = false;
    let layerLoaded = false;
    function restoreNav() {
      try {
        const s = localStorage.getItem("galleryNav");
        if (!s) return;
        const o = JSON.parse(s);
        if (o && o.navByDir) navByDir = o.navByDir;
        if (o && o.activeDir && directories.some((d) => d.path === o.activeDir)) {
          activeDir = o.activeDir;
          currentPath = navByDir[activeDir] || "";
          navRestoredFromMemory = currentPath !== "";
        }
      } catch (_) {
      }
    }
    function switchDir(newDir) {
      if (activeDir) navByDir[activeDir] = currentPath;
      activeDir = newDir;
      currentPath = navByDir[newDir] || "";
      navRestoredFromMemory = currentPath !== "";
      activeFilter = "all";
      saveNav();
      pushNavHistory();
      renderNavBtns();
      renderDirTree();
      render();
    }
    const ZIP_EXT_RE = /\.(zip|7z|rar)$/i;
    function scanZipsInDir(absDir) {
      return window.API.apiGet(`/zip/scan?dir=${encodeURIComponent(absDir)}`).then((j) => j && j.zips || []).catch(() => []);
    }
    function zipImgUrl(zipPath, fileName) {
      return `${window.API.apiUrl(`/api/zip/img?path=${encodeURIComponent(zipPath)}&file=${encodeURIComponent(fileName)}`)}`;
    }
    function getFiltered() {
      let list = [...apiImages, ...userImages];
      if (activeFilter !== "all") list = list.filter((p) => p.cat === activeFilter);
      if (activeDir) list = list.filter((p) => p.dirId === activeDir);
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        list = list.filter(
          (p) => (p.title || "").toLowerCase().includes(q) || (p.cat || "").toLowerCase().includes(q) || (p.name || "").toLowerCase().includes(q)
        );
      }
      return list;
    }
    function arrangeLayer() {
      const images = [];
      const pool = [...apiImages, ...userImages];
      const baseRel = currentPath || "";
      const prefix = baseRel ? baseRel + "/" : "";
      const all = [];
      const childMap = /* @__PURE__ */ new Map();
      for (const [root, tree] of dirTreeByRoot) {
        if (activeDir && root !== activeDir) continue;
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
      for (const p of pool) {
        const root = p.rootPath || p.dirId || "Uploaded";
        if (activeFilter !== "all" && p.cat !== activeFilter) continue;
        if (p.rootPath && activeDir && root !== activeDir) continue;
        const rel = p.rootPath ? p.relPath || "" : "";
        const parts = rel.split("/").filter(Boolean);
        const dir = parts.slice(0, -1).join("/");
        if (dir) {
          dirHasImg.add(dir);
          if (!directImagesOf.has(dir)) directImagesOf.set(dir, []);
          directImagesOf.get(dir).push(p);
        }
        if (dir === baseRel) {
          if (!searchQuery || (p.title || p.name || "").toLowerCase().includes(searchQuery.toLowerCase())) images.push(p);
        }
      }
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
      const list = flat;
      if (sortBy === "count") list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      else if (sortBy === "time") list.sort((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name));
      else list.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
      return { subDirs: list, images };
    }
    function makeCard(p, opts = {}) {
      const card = document.createElement("div");
      card.className = "card" + (p.isGif ? " gif-card" : "");
      const title = p.title || p.name || "Untitled";
      const cat = p.cat || "unknown";
      const catMeta = categories.find((c) => c.name === cat);
      const dir = opts.dir || p.dirName || p.dir || "";
      const size = p.size || "";
      const tag = p.isGif ? `<span class="card-tag" style="background:rgba(244,114,182,.9)">GIF ${p.frameCount || ""}${escapeHTML(t("gifFramesUnit"))}</span>` : `<span class="card-tag" style="background:${catMeta?.color || "rgba(0,0,0,.5)"}">${escapeHTML(catMeta?.label || cat)}</span>`;
      const favMark = favoriteSrcs.has(p.src) ? `<span class="card-fav">❤️</span>` : "";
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
    function render() {
      if (activeFilter === "favorites") {
        gallery.innerHTML = "";
        empty.style.display = "none";
        gallery.style.display = "";
        const sortBar = document.createElement("div");
        sortBar.className = "sort-bar";
        sortBar.innerHTML = `<span class="sort-count">🩷 ${favoriteImages.length} ${escapeHTML(t("imagesCount"))}</span>`;
        gallery.appendChild(sortBar);
        const favCat = (p) => {
          if (p.cat) return p.cat;
          const roots = [p.root, p.dir, p.path].filter(Boolean);
          const byPath = [...directories].sort((a, b) => b.path.length - a.path.length);
          for (const r of roots) {
            const hit = byPath.find((d) => r && (r === d.path || r.startsWith(d.path + "/")));
            if (hit) return hit.category;
          }
          return "__uncat__";
        };
        const byCat = /* @__PURE__ */ new Map();
        for (const p of favoriteImages) {
          const cat = favCat(p);
          if (!byCat.has(cat)) byCat.set(cat, []);
          byCat.get(cat).push(p);
        }
        const catOrder = new Map(categories.map((c, i) => [c.name, i]));
        const keys = [...byCat.keys()].sort((a, b) => (catOrder.has(a) ? catOrder.get(a) : 999) - (catOrder.has(b) ? catOrder.get(b) : 999) || a.localeCompare(b, "zh-CN"));
        for (const cat of keys) {
          const imgs = byCat.get(cat);
          const catMeta = categories.find((c) => c.name === cat);
          const label = cat === "__uncat__" ? t("uncategorized") || "未分类" : catMeta?.label || cat;
          const section = document.createElement("div");
          section.className = "dir-section";
          const header = document.createElement("div");
          header.className = "dir-section-header group";
          header.innerHTML = `<span class="dir-section-icon">🩷</span><span class="dir-section-name">${escapeHTML(label)}</span><span class="dir-section-meta">${imgs.length} ${escapeHTML(t("imagesCount"))}</span>`;
          section.appendChild(header);
          const grid = document.createElement("div");
          grid.className = "dir-grid";
          imgs.forEach((p) => grid.appendChild(makeCard(p, { dir: p.dir || "", lbList: favoriteImages })));
          section.appendChild(grid);
          gallery.appendChild(section);
        }
        renderBreadcrumb(favoriteImages, favoriteImages.length);
        return;
      }
      if (activeFilter === "guest") {
        gallery.innerHTML = "";
        empty.style.display = "none";
        gallery.style.display = "";
        const seen = /* @__PURE__ */ new Set();
        const guestImgs = [];
        [...uploadedImages, ...userImages.filter((p) => p.cat === "guest")].forEach((p) => {
          const k = p.src || p.id || "";
          if (!k || seen.has(k)) return;
          seen.add(k);
          guestImgs.push(p);
        });
        const sortBar = document.createElement("div");
        sortBar.className = "sort-bar";
        sortBar.innerHTML = `<span class="sort-count">👤 ${guestImgs.length} ${escapeHTML(t("imagesCount"))}</span>`;
        gallery.appendChild(sortBar);
        const grid = document.createElement("div");
        grid.className = "dir-grid";
        guestImgs.forEach((p) => grid.appendChild(makeCard(p, { dir: p.dir || "", lbList: guestImgs })));
        gallery.appendChild(grid);
        renderBreadcrumb(guestImgs, guestImgs.length);
        return;
      }
      if (navRestoredFromMemory && currentPath && layerLoaded) {
        const restoredScope = arrangeLayer();
        if (!restoredScope.subDirs.length && !restoredScope.images.length) {
          const parentPath = currentPath.split("/").slice(0, -1).join("/");
          currentPath = parentPath;
          saveNav();
        }
        navRestoredFromMemory = false;
      }
      let guard = 0;
      while (guard++ < 40) {
        const sc = arrangeLayer();
        if (sc.images.length) break;
        if (sc.subDirs.length !== 1) break;
        const only = sc.subDirs[0];
        if (!only.isGroup && !only.hasSub) break;
        if (currentPath === only.relPath) break;
        currentPath = only.relPath;
        saveNav();
      }
      const { subDirs, images } = arrangeLayer();
      const groups = subDirs.filter((sd) => sd.isGroup);
      const cardDirs = subDirs.filter((sd) => !sd.isGroup && sd.hasSub);
      const leafDirs = subDirs.filter((sd) => !sd.isGroup && !sd.hasSub && sd.leafImages.length);
      const totalImgs = images.length + leafDirs.reduce((s, d) => s + d.leafImages.length, 0);
      gallery.innerHTML = "";
      const curAbs0 = activeDir ? activeDir + (currentPath ? "/" + currentPath : "") : "";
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
        const sortBar = document.createElement("div");
        sortBar.className = "sort-bar";
        sortBar.innerHTML = `
        <span class="sort-label">${escapeHTML(t("sort"))}</span>
        <button class="sort-btn ${sortBy === "name" ? "active" : ""}" data-sort="name">${escapeHTML(t("sortName"))}</button>
        <button class="sort-btn ${sortBy === "count" ? "active" : ""}" data-sort="count">${escapeHTML(t("sortCount"))}</button>
        <button class="sort-btn ${sortBy === "time" ? "active" : ""}" data-sort="time">${escapeHTML(t("sortTime"))}</button>
        <span class="sort-count">${subDirs.length} ${escapeHTML(t("folderCount"))}</span>`;
        sortBar.querySelectorAll(".sort-btn").forEach(
          (btn) => btn.addEventListener("click", () => {
            sortBy = btn.dataset.sort;
            render();
          })
        );
        gallery.appendChild(sortBar);
      }
      groups.forEach((g) => {
        const section = document.createElement("div");
        section.className = "dir-section";
        const header = document.createElement("div");
        header.className = "dir-section-header group";
        const collapsed = !expandedGroups.has(g.name);
        const timeStr = g.mtime ? fmtTime(g.mtime) : "";
        const metaText = `${timeStr ? timeStr : ""}${timeStr && g.count ? " · " : ""}${g.count ? g.count + " 张" : ""}${g.children && g.children.length ? " · " + g.children.length + " 项" : ""}`;
        const namePart = document.createElement("span");
        namePart.className = "dir-section-name enter-name";
        namePart.textContent = g.name;
        namePart.style.cursor = "pointer";
        namePart.title = t("enterDir") || "进入";
        namePart.addEventListener("click", () => {
          if (activeDir) {
            currentPath = g.relPath;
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
          if (activeDir) {
            currentPath = g.relPath;
            saveNav();
            renderDirTree();
            render();
          }
        });
        const togglePart = document.createElement("span");
        togglePart.className = "dir-section-toggle";
        togglePart.textContent = collapsed ? "▲" : "▼";
        togglePart.style.cursor = "pointer";
        togglePart.style.fontSize = "1.1em";
        togglePart.style.marginLeft = "auto";
        togglePart.title = t("toggle") || "展开/折叠";
        togglePart.addEventListener("click", (e) => {
          e.stopPropagation();
          if (expandedGroups.has(g.name)) expandedGroups.delete(g.name);
          else expandedGroups.add(g.name);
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
              const subCollapsed = !expandedGroups.has(sd.name);
              const subHeader = document.createElement("div");
              subHeader.className = "dir-section-header group nested";
              subHeader.style.fontSize = "0.85em";
              const subName = document.createElement("span");
              subName.className = "dir-section-name";
              subName.textContent = sd.name;
              subName.style.cursor = "pointer";
              subName.addEventListener("click", () => {
                if (activeDir) {
                  currentPath = sd.relPath;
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
                if (activeDir) {
                  currentPath = sd.relPath;
                  saveNav();
                  pushNavHistory();
                  renderDirTree();
                  render();
                }
              });
              const subToggle = document.createElement("span");
              subToggle.className = "dir-section-toggle";
              subToggle.textContent = subCollapsed ? "▲" : "▼";
              subToggle.style.cursor = "pointer";
              subToggle.style.marginLeft = "auto";
              subToggle.addEventListener("click", (e) => {
                e.stopPropagation();
                if (expandedGroups.has(sd.name)) expandedGroups.delete(sd.name);
                else expandedGroups.add(sd.name);
                saveCollapsed();
                render();
              });
              subHeader.appendChild(subName);
              subHeader.appendChild(subMeta);
              subHeader.appendChild(subToggle);
              subSection.appendChild(subHeader);
              if (!subCollapsed) {
                const subKids = (sd.children || []).slice();
                if (sortBy === "count") subKids.sort((a, b) => (b.count || 0) - (a.count || 0) || a.name.localeCompare(b.name));
                else if (sortBy === "time") subKids.sort((a, b) => (b.mtime || 0) - (a.mtime || 0) || a.name.localeCompare(b.name));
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
              leafHeader.innerHTML = `<span class="dir-section-icon">📂</span><span class="dir-section-name">${escapeHTML(sd.name)}</span>`;
              leafHeader.addEventListener("click", () => {
                if (!activeDir && sd.root) activeDir = sd.root;
                currentPath = sd.relPath;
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
            <span class="folder-icon">📁</span>
            <span class="folder-name">${escapeHTML(sd.name)}</span>
            <span class="folder-meta">${escapeHTML(ctime)}${ctime && sd.count ? " · " : ""}${sd.count ? sd.count + " 张" : ""}</span>`;
            fc.addEventListener("click", () => {
              if (!activeDir && sd.root) activeDir = sd.root;
              currentPath = sd.relPath;
              saveNav();
              pushNavHistory();
              renderDirTree();
              render();
            });
            return fc;
          };
          const kids = (g.children || []).slice();
          if (sortBy === "count") kids.sort((a, b) => (b.count || 0) - (a.count || 0) || a.name.localeCompare(b.name));
          else if (sortBy === "time") kids.sort((a, b) => (b.mtime || 0) - (a.mtime || 0) || a.name.localeCompare(b.name));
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
          <span class="folder-icon">📁</span>
          <span class="folder-name">${escapeHTML(sd.name)}</span>
          <span class="folder-meta">${escapeHTML(timeStr)}${timeStr && sd.count ? " · " : ""}${sd.count ? sd.count + " 张" : ""}</span>`;
          fc.addEventListener("click", () => {
            if (!activeDir && sd.root) activeDir = sd.root;
            currentPath = sd.relPath;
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
        header.innerHTML = `<span class="dir-section-icon">📂</span><span class="dir-section-name">${escapeHTML(sd.name)}</span>`;
        header.addEventListener("click", () => {
          if (!activeDir && sd.root) activeDir = sd.root;
          currentPath = sd.relPath;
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
        images.forEach((p) => grid.appendChild(makeCard(p, { dir: currentPath, lbList: images })));
        gallery.appendChild(grid);
      }
      const curAbs = activeDir ? activeDir + (currentPath ? "/" + currentPath : "") : "";
      if (curAbs) {
        scanZipsInDir(curAbs).then((zips) => {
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
            const collapsed = collapsedZips.has(z.path);
            const group = document.createElement("div");
            group.className = "zip-group" + (collapsed ? " collapsed" : "");
            const useGif = !!z.gifUrl;
            const head = document.createElement("div");
            head.className = "zip-group-head";
            head.innerHTML = `
            <span class="zip-toggle">${collapsed ? "▸" : "▾"}</span>
            <span class="zip-icon">🗜</span>
            <span class="zip-name">${escapeHTML(z.name)}</span>
            <span class="zip-count">${z.images.length} ${escapeHTML(t("imagesCount"))}</span>`;
            head.addEventListener("click", () => {
              if (collapsedZips.has(z.path)) collapsedZips.delete(z.path);
              else collapsedZips.add(z.path);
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
          gallery.appendChild(zipWrap);
        });
      }
      renderBreadcrumb(images, totalImgs);
      applyImageRowWrap(window.__LUMIGATHER_IMAGES_PER_ROW);
    }
    function renderBreadcrumb(items, totalImgs) {
      const count = totalImgs != null ? totalImgs : items && items.length || 0;
      const canBack = navHistoryIdx > 0;
      const canForward = navHistoryIdx < navHistory.length - 1;
      let html = `<button class="nav-arrow ${canBack ? "" : "disabled"}" id="navBack" title="${escapeHTML(t("back") || "后退")}" ${canBack ? "" : "disabled"}>‹</button>`;
      html += `<span class="crumb ${!activeDir ? "active" : ""}" data-nav-root data-root="all">${escapeHTML(t("home"))}</span>`;
      if (activeDir) {
        const rootName = activeDir.split("/").pop() || activeDir;
        const rootActive = !currentPath;
        html += `<span class="crumb-sep">›</span><span class="crumb ${rootActive ? "active" : ""}" data-nav-root data-root="${escapeHTML(activeDir)}" data-path="">${escapeHTML(rootName)}</span>`;
        if (currentPath) {
          const parts = currentPath.split("/");
          let acc = "";
          parts.forEach((part, i) => {
            acc = acc ? acc + "/" + part : part;
            const isLast = i === parts.length - 1;
            html += `<span class="crumb-sep">›</span><span class="crumb ${isLast ? "active" : ""}" data-nav-root data-root="${escapeHTML(activeDir)}" data-path="${escapeHTML(acc)}">${escapeHTML(part)}</span>`;
          });
        }
      }
      html += `<span class="crumb-sep" style="margin-left:auto;font-size:12px;color:var(--muted)">${count} ${escapeHTML(t("imagesCount"))}</span>`;
      html += `<button class="nav-arrow ${canForward ? "" : "disabled"}" id="navForward" title="${escapeHTML(t("forward") || "前进")}" ${canForward ? "" : "disabled"}>›</button>`;
      breadcrumb.innerHTML = html;
      breadcrumb.querySelectorAll("[data-nav-root]").forEach(
        (el) => el.addEventListener("click", () => {
          const root = el.dataset.root;
          const path = el.dataset.path || "";
          if (root === "all") {
            activeDir = null;
            currentPath = "";
          } else {
            activeDir = root;
            currentPath = path;
          }
          saveNav();
          pushNavHistory();
          renderNavBtns();
          renderDirTree();
          render();
        })
      );
      document.getElementById("navBack")?.addEventListener("click", navBack);
      document.getElementById("navForward")?.addEventListener("click", navForward);
    }
    function openLightbox(idx, items) {
      lbList = items || [];
      lightboxIdx = idx;
      updateLightbox(lbList);
      lightbox.classList.add("open");
      document.body.style.overflow = "hidden";
    }
    function updateLightbox(items) {
      const total = items.length;
      const cur = items[Math.min(lightboxIdx, total - 1)];
      if (!cur) return;
      const prev = items[(lightboxIdx - 1 + total) % total];
      const next = items[(lightboxIdx + 1) % total];
      lbImgCur.src = cur.src || "";
      lbImgPrev.src = prev ? prev.src : "";
      lbImgNext.src = next ? next.src : "";
      lbCarousel.style.transform = "";
      const title = cur.title || cur.name || "Untitled";
      const catMeta = categories.find((c) => c.name === cur.cat);
      const dir = cur.dirName || cur.dir || "";
      const srcPath = activeFilter === "favorites" ? cur.path || getPathFromSrc(cur.src) || cur.root || "" : "";
      lbInfo.innerHTML = `
      <div class="lb-title">${escapeHTML(title)}</div>
      <div class="lb-cat">${escapeHTML(dir)}${cur.size ? " · " + cur.size : ""} · ${escapeHTML(catMeta?.label || cur.cat || "")}</div>
      ${srcPath ? `<div class="lb-path">📁 ${escapeHTML(srcPath)}</div>` : ""}`;
      const lbFav = document.getElementById("lbFav");
      if (lbFav) {
        const isFav = favoriteSrcs.has(cur.src);
        lbFav.textContent = isFav ? "❤️" : "🩷";
        lbFav.style.opacity = authedUser ? "1" : "0.5";
        lbFav.title = authedUser ? isFav ? t("removeFav") || "取消收藏" : t("addFav") || "收藏" : t("loginFirst") || "请先登录";
      }
    }
    function closeLightbox() {
      lightbox.classList.remove("open");
      document.body.style.overflow = "";
    }
    let lbAnimating = false;
    function lbSlide(dir) {
      if (!lbList.length || lbAnimating) return;
      lbAnimating = true;
      const slideW = (lbImgCur.offsetWidth || Math.min(window.innerWidth * 0.7, 600)) + 40;
      lbCarousel.style.transition = "transform .32s cubic-bezier(.25,.8,.35,1)";
      lbCarousel.style.transform = `translateX(${-dir * slideW}px)`;
      const done = () => {
        if (!lbAnimating) return;
        lbAnimating = false;
        lbCarousel.style.transition = "none";
        lightboxIdx = (lightboxIdx + dir + lbList.length) % lbList.length;
        updateLightbox(lbList);
        setTimeout(() => {
          lbCarousel.style.transition = "";
        }, 50);
      };
      const onEnd = (ev) => {
        if (ev.propertyName === "transform") {
          lbCarousel.removeEventListener("transitionend", onEnd);
          done();
        }
      };
      lbCarousel.addEventListener("transitionend", onEnd);
      setTimeout(done, 420);
    }
    function lbPrev() {
      lbSlide(-1);
    }
    function lbNext() {
      lbSlide(1);
    }
    dirTree.addEventListener("click", (e) => {
      const item = e.target.closest(".dir-item");
      if (!item) return;
      const root = item.dataset.root;
      const path = item.dataset.path || "";
      const nodeKey = item.dataset.nodeKey || "";
      const isAncestor = !!path && (currentPath === path || currentPath && currentPath.startsWith(path + "/"));
      const isExpanded = isAncestor && !collapsedTreeNodes.has(nodeKey);
      const hasKids = item.querySelector(".dir-icon")?.textContent === "▾" || item.querySelector(".dir-icon")?.textContent === "▸";
      if (root === "all" || !hasKids) {
        if (root === "all") {
          activeDir = null;
          currentPath = "";
          activeFilter = "all";
        } else {
          if (root) activeDir = root;
          currentPath = path;
          const dir = directories.find((d) => d.path === root);
          if (dir) activeFilter = dir.category;
        }
      } else if (isExpanded) {
        collapsedTreeNodes.add(nodeKey);
        saveCollapsed();
        renderDirTree();
        return;
      } else {
        collapsedTreeNodes.delete(nodeKey);
        if (root) activeDir = root;
        currentPath = path;
        if (root) {
          const dir = directories.find((d) => d.path === root);
          if (dir) activeFilter = dir.category;
        }
      }
      renderNavBtns();
      saveNav();
      pushNavHistory();
      renderDirTree();
      render();
    });
    searchInput.addEventListener("input", (e) => {
      searchQuery = e.target.value;
      render();
    });
    langBtn.addEventListener("click", () => {
      const next = state.lang === "en" ? "zh-CN" : "en";
      loadLang(next);
    });
    document.getElementById("lbDownload").addEventListener("click", async () => {
      const p = lbList[Math.min(lightboxIdx, lbList.length - 1)];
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
      const p = lbList[Math.min(lightboxIdx, lbList.length - 1)];
      if (p) toggleFavorite(p).then(() => updateLightbox(lbList));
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
    let lbDrag = null;
    function lbDragStart(x, y) {
      lbDrag = { startX: x, startY: y, moved: false };
      lbCarousel.style.transition = "none";
    }
    function lbDragMove(x, y) {
      if (!lbDrag) return;
      const dx = x - lbDrag.startX;
      const dy = y - lbDrag.startY;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) lbDrag.moved = true;
      if (lbDrag.moved && Math.abs(dx) > Math.abs(dy)) {
        lbCarousel.style.transform = `translateX(${dx}px)`;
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
        lbCarousel.style.transition = "transform .3s ease";
        lbCarousel.style.transform = "";
        setTimeout(() => {
          lbCarousel.style.transition = "";
        }, 350);
      }
    }
    lightbox.addEventListener("touchstart", (e) => {
      lbDragStart(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    lightbox.addEventListener("touchmove", (e) => {
      if (lbDrag && lbDrag.moved) e.preventDefault();
      lbDragMove(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: false });
    lightbox.addEventListener("touchend", (e) => {
      lbDragEnd(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
    }, { passive: true });
    lightbox.addEventListener("mousedown", (e) => {
      if (e.target.closest("button")) return;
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
    collapseBtn.addEventListener("click", () => {
      app.classList.toggle("collapsed");
      collapseBtn.textContent = app.classList.contains("collapsed") ? "▶" : "◀";
    });
    settingsBtn.addEventListener("click", () => {
      if (passwordSet && !authed) {
        openLoginModal();
        return;
      }
      const isOpen = settingsPanel.classList.toggle("open");
      if (isOpen) renderSettings();
    });
    loginBtn.addEventListener("click", () => {
      if (!authed) openLoginModal();
    });
    if (settingsLogoutBtn) settingsLogoutBtn.addEventListener("click", () => doLogout());
    async function submitPassword() {
      if (!pwNewEl || !pwSubmitBtn) return;
      const next = pwNewEl.value || "";
      if (pwErrorEl) pwErrorEl.style.display = "none";
      if (pwOkEl) pwOkEl.style.display = "none";
      const fail = (msg) => {
        if (pwErrorEl) {
          pwErrorEl.textContent = msg;
          pwErrorEl.style.display = "block";
        }
      };
      if (next.length < 4) return fail(t("pwTooShort"));
      if (next !== (pwConfirmEl ? pwConfirmEl.value : "")) return fail(t("pwMismatch"));
      if (passwordSet && !(pwOldEl && pwOldEl.value)) return fail(t("pwNeedOld"));
      pwSubmitBtn.disabled = true;
      try {
        await window.API.apiPost("/change-password", {
          password: next,
          oldPassword: pwOldEl ? pwOldEl.value : ""
        });
        passwordSet = true;
        authed = true;
        updateAuthUI();
        syncPasswordUI();
        if (pwOldEl) pwOldEl.value = "";
        pwNewEl.value = "";
        if (pwConfirmEl) pwConfirmEl.value = "";
        if (pwOkEl) pwOkEl.style.display = "block";
      } catch (e) {
        fail(e && e.message ? e.message : t("pwFailed"));
      } finally {
        pwSubmitBtn.disabled = false;
      }
    }
    if (pwSubmitBtn) pwSubmitBtn.addEventListener("click", submitPassword);
    if (pwConfirmEl) pwConfirmEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter") submitPassword();
    });
    loginClose.addEventListener("click", closeLoginModal);
    loginSubmit.addEventListener("click", doLogin);
    loginModal.addEventListener("click", (e) => {
      if (e.target === loginModal) closeLoginModal();
    });
    loginPassword.addEventListener("keydown", (e) => {
      if (e.key === "Enter") doLogin();
    });
    galleryTitleInput.addEventListener("input", (e) => {
      state.galleryTitle = e.target.value;
      applyBrandText();
      applyTabMeta();
      saveSettings();
    });
    faviconInput.addEventListener("input", (e) => {
      state.favicon = e.target.value || "";
      applyTabMeta();
      saveSettings();
    });
    function renderSettings() {
      galleryTitleInput.value = state.galleryTitle;
      galleryTitleInput.placeholder = String(state.brand.title || "").trim() || "My Gallery";
      faviconInput.value = state.favicon;
      renderCategories();
      renderDirectories();
      renderUserImages();
      renderUpdateTime();
      if (window.AutoUpdateCard && document.getElementById("autoUpdateToggle")) {
        window.AutoUpdateCard.mount();
      }
    }
    async function renderUpdateTime() {
      const el = document.getElementById("updateTimeText");
      if (!el) return;
      try {
        const res = await window.API.apiGet("/auto-update/status");
        const ts = res && res.status && res.status.lastUpdatedAt || 0;
        if (!ts) {
          el.textContent = t("updateTimeNever");
          return;
        }
        const d = new Date(ts);
        const pad = (n) => String(n).padStart(2, "0");
        el.textContent = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
      } catch (e) {
        el.textContent = t("updateTimeNever");
      }
    }
    function renderCategories() {
      categoryList.innerHTML = categories.map((c, i) => `
      <li class="category-item">
        <label class="category-color" title="${escapeHTML(t("editColor"))}">
          <input type="color" value="${c.color}" data-idx="${i}" class="cat-color-input"/>
        </label>
        <input type="text" value="${escapeHTML(c.label)}" data-idx="${i}" class="cat-name-input" placeholder="${escapeHTML(t("categoryName"))}"/>
        <button class="category-del" data-idx="${i}" title="${escapeHTML(t("delete"))}">✕</button>
      </li>
    `).join("");
      categoryList.querySelectorAll(".cat-name-input").forEach((inp) => {
        inp.addEventListener("input", (e) => {
          const idx = +e.target.dataset.idx;
          categories[idx].label = e.target.value;
          renderNavBtns();
          renderDirTree();
          renderDirectories();
          render();
        });
      });
      categoryList.querySelectorAll(".cat-color-input").forEach((inp) => {
        inp.addEventListener("input", (e) => {
          const idx = +e.target.dataset.idx;
          categories[idx].color = e.target.value;
          renderNavBtns();
          renderDirTree();
          renderDirectories();
          render();
        });
      });
      categoryList.querySelectorAll(".category-del").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = +btn.dataset.idx;
          const removed = categories[idx].name;
          categories.splice(idx, 1);
          directories.forEach((d) => {
            if (d.category === removed) d.category = "all";
          });
          if (activeFilter === removed) activeFilter = "all";
          renderCategories();
          renderNavBtns();
          renderDirTree();
          renderDirectories();
          render();
          saveSettings();
        });
      });
    }
    function renderDirectories() {
      dirList.innerHTML = directories.map((d, i) => `
      <li class="dir-item-settings">
        <span class="dir-icon">📁</span>
        <input type="text" value="${escapeHTML(d.path)}" data-idx="${i}" class="dir-path-input" placeholder="${escapeHTML(t("dirPath"))}"/>
        <select data-idx="${i}" class="dir-cat-select" title="${escapeHTML(t("belongsTo"))}">
          <option value="all" ${d.category === "all" || !d.category ? "selected" : ""}>${escapeHTML(t("all"))}</option>
          ${categories.map(
        (c) => `<option value="${c.name}" ${d.category === c.name ? "selected" : ""}>${escapeHTML(c.label)}</option>`
      ).join("")}
        </select>
        <button class="dir-del" data-idx="${i}" title="${escapeHTML(t("delete"))}">✕</button>
      </li>
    `).join("");
      dirList.querySelectorAll(".dir-path-input").forEach((inp) => {
        inp.addEventListener("input", (e) => {
          directories[+e.target.dataset.idx].path = e.target.value;
          renderDirTree();
          render();
          saveSettings();
        });
      });
      dirList.querySelectorAll(".dir-cat-select").forEach((sel) => {
        sel.addEventListener("change", (e) => {
          directories[+e.target.dataset.idx].category = e.target.value;
          renderDirTree();
          saveSettings(true);
        });
      });
      dirList.querySelectorAll(".dir-del").forEach((btn) => {
        btn.addEventListener("click", () => {
          directories.splice(+btn.dataset.idx, 1);
          if (activeDir && !directories.find((d) => d.path === activeDir)) activeDir = null;
          renderDirectories();
          renderDirTree();
          render();
          saveSettings(true);
        });
      });
    }
    function renderUserImages() {
      imageList.innerHTML = userImages.map((img, i) => `
      <li class="image-item">
        <img src="${escapeHTML(img.src)}" alt=""/>
        <span>${escapeHTML(img.title)}</span>
        <button class="img-del" data-idx="${i}" title="${escapeHTML(t("delete"))}">✕</button>
      </li>
    `).join("");
      imageList.querySelectorAll(".img-del").forEach((btn) => {
        btn.addEventListener("click", () => {
          userImages.splice(+btn.dataset.idx, 1);
          renderUserImages();
          render();
        });
      });
    }
    document.getElementById("addCategoryBtn").addEventListener("click", () => {
      const li = document.createElement("li");
      li.className = "category-add-inline";
      li.innerHTML = `<input type="text" class="cat-name-input" placeholder="${escapeHTML(t("newCategoryName"))}" autofocus/><button class="cat-confirm">✓</button>`;
      categoryList.appendChild(li);
      const input = li.querySelector(".cat-name-input");
      const btn = li.querySelector(".cat-confirm");
      input.focus();
      function confirmAdd() {
        const name = input.value.trim();
        if (!name) {
          li.remove();
          return;
        }
        const colors = ["#c084fc", "#4ade80", "#f472b6", "#60a5fa", "#fbbf24", "#fb923c", "#38bdf8", "#34d399"];
        categories.push({ name, label: name, color: colors[categories.length % colors.length] });
        renderCategories();
        renderNavBtns();
        renderDirTree();
        renderDirectories();
        render();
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
    });
    let dirBrowserOpen = false;
    document.getElementById("addDirBtn").addEventListener("click", () => {
      if (dirBrowserOpen) return;
      dirBrowserOpen = true;
      const li = document.createElement("li");
      li.className = "dir-browser-inline";
      li.innerHTML = `
      <div class="dir-browser">
        <div class="dir-browser-path">
          <button class="db-up" title="上级">📁↑</button>
          <span class="db-cwd">/</span>
        </div>
        <ul class="db-list"></ul>
        <div class="db-actions">
          <button class="db-select">📂 选择此目录</button>
          <button class="db-cancel">取消</button>
        </div>
      </div>
    `;
      dirList.appendChild(li);
      let cwd = window.__LUMIGATHER_FS_ROOT || "/";
      const upBtn = li.querySelector(".db-up");
      async function loadDirList(root) {
        try {
          const data = await window.API.apiGet(`/directories?root=${encodeURIComponent(root)}`);
          cwd = data.root;
          li.querySelector(".db-cwd").textContent = cwd;
          if (data.clamped) showNotification(t("browseTopReached"), "info");
          upBtn.disabled = !data.canUp;
          upBtn.title = data.canUp ? t("dirUp") : t("browseTopReached");
          const ul = li.querySelector(".db-list");
          ul.innerHTML = (data.items || []).map((name) => `<li class="db-item" data-name="${escapeHTML(name)}">📁 ${escapeHTML(name)}</li>`).join("");
          ul.querySelectorAll(".db-item").forEach((item) => {
            item.addEventListener("click", () => loadDirList((cwd === "/" ? "" : cwd) + "/" + item.dataset.name));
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
        directories.push({ path: cwd, category: "all" });
        li.remove();
        dirBrowserOpen = false;
        renderDirectories();
        renderNavBtns();
        renderDirTree();
        render();
        saveSettings(true);
        showNotification(t("settingsSaved"), "success");
      });
      li.querySelector(".db-cancel").addEventListener("click", () => {
        li.remove();
        dirBrowserOpen = false;
      });
      loadDirList(cwd);
    });
    let saveTimer = null;
    function saveSettings(reload = false) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(async () => {
        try {
          await window.API.apiPost("/lumigather", { title: state.galleryTitle, categories, directories });
          showNotification(t("settingsSaved"), "success");
          if (reload) await loadAPIImages();
        } catch (e) {
          console.warn("save failed:", e);
          showNotification(t("saveFailed") + e.message, "error");
        }
      }, 400);
    }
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
    async function handleFiles(files) {
      if (activeFilter === "favorites") {
        showNotification(t("favNoUpload") || "收藏分类不可上传", "error");
        return;
      }
      const isGuest = !authedUser;
      let targetCat, targetDir = "";
      if (isGuest) {
        targetCat = "guest";
      } else {
        targetCat = activeFilter !== "all" && activeFilter !== "guest" ? activeFilter : categories[0]?.name || "";
        if (!targetCat) {
          window.alert("请先在设置里创建分类，或先进入某个分类再上传");
          return;
        }
        if (activeDir) targetDir = activeDir;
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
          userImages.push({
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
            userImages.push({
              src: ev.target.result,
              w: 600,
              h: 800,
              title: file.name.replace(/\.[^/.]+$/, ""),
              cat: targetCat,
              dirId: "Uploaded",
              dirName: "Uploaded",
              size: (file.size / 1024 / 1024).toFixed(1) + " MB"
            });
            renderUserImages();
            render();
          };
          reader.readAsDataURL(file);
          continue;
        }
      }
      if (targetDir) {
        const root = directories.map((d) => d.path).filter((p) => targetDir === p || targetDir.startsWith(p + "/")).sort((a, b) => b.length - a.length)[0];
        if (root) await loadAPIImages(root, true);
      }
      renderUserImages();
      render();
    }
    let gridDrag = null;
    let gridDragMoved = false;
    document.addEventListener("mousedown", (e) => {
      const grid = e.target.closest(".dir-grid");
      if (!grid) return;
      if (e.target.closest("button, input, a, label")) return;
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
