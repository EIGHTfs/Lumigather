/* 图库前端主脚本。
 *
 * GIF 合成判定在服务端：前端只读接口返回的 gifUrl（null = 不合成），不做任何帧/规则判定。
 */
import { state } from "./state.js";
import { dom } from "./dom.js";
import { escapeHTML, fmtTime, fmtSize } from "./util.js";
import { showNotification } from "./toast.js";
import { t, loadLang } from "./i18n.js";
import { applyBrandText, applyTabMeta } from "./brand.js";
import { loadFavorites, toggleFavorite, updateFavoriteMarks, normalizeFavSrc, getPathFromSrc } from "./favorites.js";
import { openLightbox, updateLightbox, closeLightbox, lbSlide, lbPrev, lbNext, lbDragStart, lbDragMove, lbDragEnd, isLbDragging } from "./lightbox.js";
import { setRebuildImpl, setLangUiRefreshImpl } from "./hooks.js";

(() => {
  /* ─── DOM 引用（集中取自 dom.js；此处解构保持函数体内的短名字） ─── */
  const {
    gallery, breadcrumb, dirTree, lightbox, lbImgCur, lbImgPrev, lbImgNext, lbCarousel,
    lbInfo, empty, collapseBtn, app, searchInput, langBtn,
    settingsPanel, settingsBtn, settingsLogoutBtn,
    galleryTitleInput, faviconInput, categoryList, dirList, imageList,
    loginBtn, loginModal, loginClose, loginPassword, loginError, loginSubmit,
    pwOldEl, pwNewEl, pwConfirmEl, pwSubmitBtn, pwErrorEl, pwOkEl,
    uploadBtn, fileInput,
  } = dom;

  /* ─── State ─── */
  // 可变共享状态全部集中在 state.js（跨模块共享同一引用），本文件不再声明状态变量。
  // 折叠状态持久化：localStorage
  const ZIPS_KEY = 'galleryCollapsedZips';
  const GROUPS_KEY = 'galleryExpandedGroups';
  const TREENODES_KEY = 'galleryCollapsedTreeNodes';

  function loadCollapsed() {
    try {
      const z = JSON.parse(localStorage.getItem(ZIPS_KEY) || '[]');
      if (Array.isArray(z)) state.collapsedZips = new Set(z);
      const g = JSON.parse(localStorage.getItem(GROUPS_KEY) || '[]');
      if (Array.isArray(g)) state.expandedGroups = new Set(g);
      const tn = JSON.parse(localStorage.getItem(TREENODES_KEY) || '[]');
      if (Array.isArray(tn)) state.collapsedTreeNodes = new Set(tn);
    } catch (_) {}
  }
  function saveCollapsed() {
    try {
      localStorage.setItem(ZIPS_KEY, JSON.stringify([...state.collapsedZips]));
      localStorage.setItem(GROUPS_KEY, JSON.stringify([...state.expandedGroups]));
      localStorage.setItem(TREENODES_KEY, JSON.stringify([...state.collapsedTreeNodes]));
    } catch (_) {}
  }

  /* ─── 登录：游客可浏览，登录后才能修改设置 ─── */
  async function refreshAuth() {
    try {
      const s = await window.API.apiAuthStatus();
      state.authed = !!s.authed;
      state.passwordSet = !!s.passwordSet;
    } catch (e) {
      state.authed = false; state.passwordSet = false;
    }
    updateAuthUI();
  }

  // 已设密码 → 显示旧密码框、按钮文案改「修改密码」；未设 → 首次设置
  function syncPasswordUI() {
    if (pwOldEl) pwOldEl.style.display = state.passwordSet ? "block" : "none";
    if (pwSubmitBtn) pwSubmitBtn.textContent = t(state.passwordSet ? "pwChange" : "pwSet");
  }

  function updateAuthUI() {
    if (!loginBtn || !settingsBtn) return;
    // “登录之前设置按钮不显示，点击锁了输入正确密码，显示设置按钮。然后不再显示🔒的图片”
    if (!state.passwordSet) {
      // 未设密码：无需登录，设置直接可用，不显锁
      loginBtn.style.display = "none";
      settingsBtn.style.display = "inline-block";
    } else if (state.authed) {
      // 已登录：只显⚙设置，不显🔒/🔓（logout 移到设置面板内）
      loginBtn.style.display = "none";
      settingsBtn.style.display = "inline-block";
    } else {
      // 游客：只显🔒登录，不显⚙设置
      loginBtn.style.display = "inline-block";
      loginBtn.textContent = "🔒";
      loginBtn.title = t("login");
      settingsBtn.style.display = "none";
    }
    // 设置面板内的 logout 按钮
    const settingsLogout = document.getElementById("settingsLogout");
    if (settingsLogout) settingsLogout.style.display = (state.passwordSet && state.authed) ? "block" : "none";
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
      state.authed = true;
      state.authedUser = true;            // 登录后立即可收藏（原来只设 authed，收藏按钮仍报未登录）
      closeLoginModal();
      updateAuthUI();
      showNotification(t("loginSuccess") || "登录成功", "success");
      // 登录后自动打开设置
      settingsPanel.classList.add("open");
      renderSettings();
      loadFavorites();              // 刷新收藏状态（authedUser / 收藏列表）
    } else {
      loginError.style.display = "block";
    }
  }
  async function doLogout() {
    await window.API.apiLogout();
    state.authed = false;
    state.authedUser = false;
    state.favoriteImages = [];
    state.favoriteSrcs = new Set();
    updateAuthUI();
    settingsPanel.classList.remove("open");
    showNotification(t("logoutSuccess") || "已退出登录", "success");
  }

  /* ─── Init: load config ─── */
  async function init() {
    loadCollapsed();
    await refreshAuth();
    try {
      const data = await window.API.apiGet("/lumigather");
      state.galleryTitle = data.title || "";   // 设置页的值；空 = 没设过（回退品牌链），不写死默认标题
      state.favicon      = data.favicon || "";
      state.brand        = data.brand || {};   // 品牌默认值（env/.env → 清单 brand 段 → 内置默认）
      state.categories   = Array.isArray(data.categories) ? data.categories : [];
      state.directories    = Array.isArray(data.directories) ? data.directories : [];
      window.__LUMIGATHER_FS_ROOT = data.fsRoot || "/";
      // 每行图片数量（服务端下发：.env LUMIGATHER_IMAGES_PER_ROW → /api/lumigather；前端不硬编码，取不到时兜底 20）
      window.__LUMIGATHER_IMAGES_PER_ROW = Number(data.imagesPerRow) > 0 ? Number(data.imagesPerRow) : 20;
    } catch (e) {
      console.warn("API init failed:", e);
    }
    // 刷新时直接呈现上次位置：restoreNav() 只依赖 localStorage 与已加载的 directories。
    // 必须放在**任何 render() 之前**——实测 loadLang() 内部会触发一次渲染（138ms 时视图为 "(null)|"），
    // 若放在 loadLang() 之后，首屏仍会先闪一下主页再跳回上次位置。
    restoreNav();
    // 支持 ?dir=<相对路径> 直达指定目录（例如 ?dir=崩坏3/Mods/.Mods/(gamebanana)/女武神/xxx）
    // 优先级高于 localStorage 里存的导航状态；root 名从 directories 匹配（后缀匹配），剩余部分作为 currentPath
    try {
      const urlDir = new URLSearchParams(location.search).get("dir");
      if (urlDir && state.directories.length) {
        for (const d of state.directories) {
          const rootBasename = (d.path || "").split("/").pop();
          if (urlDir.startsWith(rootBasename)) {
            state.activeDir = d.path;
            const rest = urlDir.slice(rootBasename.length).replace(/^\//, "");
            state.currentPath = rest;
            // 直达链接与记忆恢复是同一类风险：路径可能已经不存在。共用同一套回退。
            state.navRestoredFromMemory = rest !== "";
            state.activeFilter = d.category || "all";
            break;
          }
        }
      }
    } catch (_) { /* URL 参数解析失败不影响正常加载 */
    } finally {
      // 用完即清：地址栏不保留 ?dir=（交互约定：直达链接只用于本次跳转，不留在可分享的 URL 里）
      try { history.replaceState(null, "", location.pathname); } catch (_) {}
    }
    await loadLang(state.lang);
    applyBrandText();   // 顶部栏文字：设置页 → 品牌 displayTitle → 品牌 title
    galleryTitleInput.value = state.galleryTitle;
    faviconInput.value = state.favicon;
    applyTabMeta();
    renderNavBtns();
    renderDirTree();
    render();
    await loadAPIImages();
    // restoreNav();  // 【原位置】在首次 render() 之后 ⇒ 先画主页再跳，已提前到上面（保留痕迹，勿删）
    pushNavHistory();  // “顶部导航栏前后加< >实现后退前进”→ 初始状态入历史栈，导航后才能后退
    await loadFavorites();  // 加载收藏列表
    await loadUploaded();   // 加载服务端 uploads/ 目录图片（游客分类）
    renderDirTree();
    render();
  }

  /* ─── 游客分类图片（服务端 uploads/ 目录，重启后仍可见）─── */
  async function loadUploaded() {
    try {
      const list = await window.API.apiGet('/uploaded');
      state.uploadedImages = Array.isArray(list) ? list : [];
    } catch (_) { state.uploadedImages = []; }
  }

  /* ─── 收藏功能：实现见 favorites.js ─── */

  /* ─── Load images: assign each to deepest matching directory ─── */
  // onlyRoot：只刷新指定根目录（上传后局部刷新，其他目录保留旧数据）
  // noCache：强制服务端跳过扫描缓存重新扫描（上传后立即看到新图）
  //
  // 两步加载（设计约定：当前目录优先，其余随后补齐）：
  //   第一步：只取「当前正在看的那个目录」这一层（recursive=false）＋ 各配置根的根层
  //           —— 服务端只做一次 readdir，毫秒级返回 ⇒ 首屏立刻出图，不必等整棵子树
  //   第二步：再对全部配置根取全量（recursive=true，走按目录索引）⇒ 合并后补齐并更新总数
  // 竞态守卫 loadRunId：两步期间若用户又触发一次加载（切目录/刷新/上传），旧一轮结果直接丢弃，
  //   避免「慢的全量结果盖掉新的当前目录结果」。
  let loadRunId = 0;

  /** 把「路径 → 原始图片」映射成前端图片对象（与原实现完全一致，保证显示不变） */
  function mapRawImages(rawMap) {
    const deepest = [...state.directories].sort((a, b) => b.path.length - a.path.length);
    return Array.from(rawMap.values()).map(im => {
      const d = deepest.find(x => im.path.startsWith(x.path))
             || state.directories[0]
             || { category: "all", path: "" };
      // 真实目录层级：相对根目录的子路径
      const rootPath = d.path || "";
      const relPath = rootPath && im.path.startsWith(rootPath + "/")
        ? im.path.slice(rootPath.length + 1)
        : im.path;
      const slashIdx = relPath.lastIndexOf("/");
      const parentDir = slashIdx > 0 ? relPath.slice(0, slashIdx) : "";
      return {
        ...im,
        src:  window.API.apiUrl(im.url),
        rootPath,        // 所属配置根目录
        relPath,         // 相对根目录的完整相对路径（含文件名）
        parentDir,       // 相对根目录的父目录路径（"" 表示直接在根目录）
        cat:    d.category,
        dirId:  d.path,
        dirName: d.path.split("/").pop() || "Root",
        title: im.name.replace(/\.(jpg|jpeg|png|webp|gif)$/i, ""),
      };
    });
  }

  /** 合并一批服务端子目录到 root 的树（baseRel 为这批数据的相对基准；并集按 relPath，count 取较大者） */
  function mergeDirTree(root, baseRel, dirs) {
    if (!Array.isArray(dirs) || !dirs.length) return;
    let tree = state.dirTreeByRoot.get(root);
    if (!tree) { tree = new Map(); state.dirTreeByRoot.set(root, tree); }
    for (const d of dirs) {
      const abs = baseRel ? baseRel + "/" + d.relPath : d.relPath;
      const prev = tree.get(abs);
      if (!prev || (d.count || 0) >= (prev.count || 0)) {
        tree.set(abs, { name: d.name, relPath: abs, count: d.count || 0, mtime: d.mtime || 0, hasSub: !!d.hasSub });
      }
    }
  }

  /** 合并规则与原实现一致：onlyRoot 时只替换该 root 的图片，否则整体替换 */
  function applyImages(mapped, onlyRoot) {
    if (onlyRoot) {
      state.apiImages = [...state.apiImages.filter(x => x.rootPath !== onlyRoot), ...mapped];
    } else {
      state.apiImages = mapped;
    }
  }

  async function loadAPIImages(onlyRoot, noCache) {
    if (state.loading) return;
    state.loading = true;
    const runId = ++loadRunId;
    const targets = onlyRoot
      ? state.directories.filter(d => d.path === onlyRoot)
      : state.directories;

    /** 取一层：root 指定根，path 指定相对子路径（空=根层），recursive 决定是否整棵
     *  skipRel：本次**不下钻**的相对子树（第二步整根取数时跳过第一步已取过的当前目录，
     *           保证两个请求合计仍是一次完整遍历 —— 总耗时≈原来一次请求，不额外增加） */
    async function fetchLayer(dir, relPath, recursive, skipRel) {
      try {
        const qs = `/images?root=${encodeURIComponent(dir.path)}`
          + (relPath ? `&path=${encodeURIComponent(relPath)}` : '')
          + (recursive ? '&recursive=true' : '')
          + (skipRel ? `&skip=${encodeURIComponent(skipRel)}` : '')
          + (noCache ? '&noCache=true' : '');
        return await window.API.apiGet(qs);
      } catch (e) {
        console.warn(`Failed to load ${dir.path}:`, e.message);
        return null;
      }
    }

    // ── 第一步：只取「当前所在的这一层」⇒ 立刻出图 ──
    // 例：前端停在 星穹铁道/(gamebanana)/角色/Pearl – 真珠 时，
    //     只请求 root=<星穹铁道根>&path=(gamebanana)/角色/Pearl – 真珠&recursive=false —— 一个目录的一次 readdir，毫秒级。
    // 未选中具体目录（如在「全部」视图）时，退化为各配置根的根层（同样只一层）。
    showNotification(t("loadingImages"), "info");
    const firstMap = new Map();
    const firstTargets = (state.activeDir && !onlyRoot)
      ? [{ dir: state.directories.find(d => d.path === state.activeDir), rel: state.currentPath || "" }]
      : targets.map(dir => ({ dir, rel: (state.activeDir && dir.path === state.activeDir) ? (state.currentPath || "") : "" }));
    const firstPairs = firstTargets.filter(t => t.dir);
    const firsts = await Promise.all(firstPairs
      .map(t => fetchLayer(t.dir, t.rel, true)));   // true：当前目录的**整棵子树**（界面上几百张就是它的聚合数）
    if (runId !== loadRunId) return;                       // 已被新一轮取代 ⇒ 丢弃
    firstPairs.forEach((t, i) => { if (firsts[i]) mergeDirTree(t.dir.path, t.rel || "", firsts[i].dirs); });
    for (const imgData of firsts) {
      if (!imgData) continue;
      for (const im of (imgData.images || [])) firstMap.set(im.path, im);
    }
    applyImages(mapRawImages(firstMap), onlyRoot);
    render();                                             // 首屏：当前这一层先出来
    // 提示改成「当前这层」的张数 —— 不再一上来就报全局几十万张（那会让人以为要等很久）
    showNotification(t("loadedImages", { n: firstMap.size }), "info");

    /** 当前视图「可见内容」的指纹：直接取 render 实际用的那份派生结果
     *  （arrangeLayer() 就是 render() 内部算 {subDirs, images} 的那个函数）
     *  子目录卡片上显示的张数是聚合数（含更深层），所以把每个可见子目录的 count 也计入指纹 ——
     *  这样「深层新增了一张图」也会被识别为可见内容变化。 */
    function scopeFingerprint() {
      try {
        const sc = arrangeLayer();
        const dirs = (sc.subDirs || []).map(d => `${d.relPath || d.name}:${d.count || 0}`).join(',');
        const imgs = (sc.images || []).map(i => i.relPath || i.path).join(',');
        return `${dirs}|${imgs}`;
      } catch (_) {
        return "unknown";   // 取不到指纹时保守处理（当作「可能变了」）
      }
    }
    const firstFp = scopeFingerprint();

    // ── 第二步：剩下全部（走索引；首次未索引时较慢）──
    // 对「第一步已单独取过的那个当前目录子树」传 skip ⇒ 服务端不下钻它，避免重复遍历：
    //   两个请求合计 = 一次完整遍历（总耗时≈原来一次请求），而当前目录 0.3s 级先到手。
    const step1Rel = (state.activeDir && !onlyRoot) ? (state.currentPath || "") : "";
    const fullMap = new Map();
    const results = await Promise.all(targets.map(dir =>
      fetchLayer(dir, "", true, (step1Rel && dir.path === state.activeDir) ? step1Rel : "")));
    if (runId !== loadRunId) return;                       // 同上
    targets.forEach((dir, i) => { if (results[i]) mergeDirTree(dir.path, "", results[i].dirs); });
    // 关键：第二步带 skip 时**不会**返回第一步那棵子树，所以必须与第一步的结果求并集。
    //   原先直接 applyImages(mapRawImages(fullMap)) 是「整份替换」⇒ 当前目录那部分被抹掉，
    //   表现为「第二次渲染把第一次显示出来的图片变空」。
    const mergedMap = new Map(firstMap);
    for (const imgData of results) {
      if (!imgData) continue;
      for (const im of (imgData.images || [])) mergedMap.set(im.path, im);
    }
    applyImages(mapRawImages(mergedMap), onlyRoot);

    state.loading = false;
    showNotification(t("loadedImages", { n: state.apiImages.length }), "success");
    // ┌─ 本步已按「增量合并」实现：可见内容没变就不重建 DOM；确实变了才重建，并保住滚动位置 ────
    // │ 现状（代码事实）：render() 入口即 `gallery.innerHTML = ""`（对应 收藏视图 / 游客视图 /
    // │   常规视图 三个分支），随后由 arrangeLayer() 依据 state.apiImages
    // │   重新派生 {subDirs, images} 并重建排序条、分组 section、图片行 .dir-grid、卡片，
    // │   最后 renderBreadcrumb() 写右侧张数、applyImageRowWrap(N) 做每行 N 张切块。
    // │   ⇒ 每次 render 都是「全屏重画」：副作用一是画廊滚动位置被重置到顶部，
    // │     二是已显示图片的 DOM 被重建（解码有缓存、通常不闪白，但会有一次重排）。
    // │   同源约束：toggleFavorite 末尾只做 updateFavoriteMarks() 就地更新角标、不整体重渲染
    // │   （见 favorites.js），否则点收藏会把画廊弹回顶部。
    // │
    // │ 本处为什么现在会触发：第一步先把「当前目录」渲染出来之后，第二步全量数据到达又 render 一次，
    // │   如果用户已经往下滚着看第一步的内容，就会被弹回顶部。
    // │
    // │ 方案 2 概要（保滚动位置，约 20 行，不改分组/渲染结构）：
    // │   1) 渲染前记录：const keepTop = gallery.scrollTop（若有其它滚动容器一并记录）；
    // │   2) 渲染后恢复：把 keepTop 写回；由于图片是懒加载、恢复时布局高度可能还没稳定，
    // │      在 requestAnimationFrame 里再写一次（或恢复后校验 scrollHeight 是否已足够）；
    // │   3) 只在「同一视图补数据」时恢复；用户切目录/切筛选（state.activeDir / state.currentPath /
    // │      state.activeFilter 变化）时**不恢复**（切视图本来就该回到顶部），判据：进入本函数时快照这三个状态、渲染后比对；
    // │   4) 验收：进某目录 → 滚到中部 → 等第二步完成 → 滚动位置不变，且第一屏图片无重复闪烁。
    // │ 已采用的增量判据：第一步渲染后取一次可见指纹 firstFp（上面 scopeFingerprint），
    // │   第二步合并后再取一次 → 相同则完全不重建 DOM；不同才走下面的重建分支（并套用上面的保滚动做法）。
    // └────────────────────────────────────────────────────────────────────────────
    state.layerLoaded = true;   // 数据已合并进内存：此后 arrangeLayer() 的「空」才是真的空
    const afterFp = scopeFingerprint();
    if (afterFp === firstFp) {
      // 可见内容没变（典型：你停在某个目录里，第二步补的是其它目录/更深层的图，当前视图用不到）
      // ⇒ 不重建画廊 DOM：零重画、零闪烁、滚动位置不动；只刷新侧栏目录树（不碰画廊）
      try { renderDirTree(); } catch (_) { /* 侧栏刷新失败不影响浏览 */ }
    } else {
      // 可见内容确实变了（典型：停在「全部」或某层的聚合数变化）⇒ 该重建，但保住滚动位置
      const keepTop = gallery.scrollTop;
      render();
      gallery.scrollTop = keepTop;
      requestAnimationFrame(() => { gallery.scrollTop = keepTop; });   // 懒加载布局稳定后再校正一次
    }
  }

  /* ─── Nav buttons: one per category ─── */
  // “顶部的分类点了没有切换路径的功能，希望实现默认是根目录，分别记录用户点进去了哪个目录”
  // 点击分类 → 进入该分类对应根目录（默认根层），每个目录各自记录路径
  function renderNavBtns() {
    const nav = document.getElementById("nav");
    // "全部" 按钮 + "收藏" 按钮 + "游客"按钮（预设分类：收藏、游客不可删改）
    nav.innerHTML = `
      <button class="nav-btn ${state.activeDir === null && state.activeFilter !== "favorites" && state.activeFilter !== "guest" ? "active" : ""}" data-filter="all">${escapeHTML(t("all"))}</button>
      <button class="nav-btn ${state.activeFilter === "favorites" ? "active" : ""}" data-filter="favorites" style="${state.activeFilter === "favorites" ? "background:#e63946;color:#fff" : "color:#e63946"}">🩷 ${escapeHTML(t("favorites") || "收藏")}</button>
      <button class="nav-btn ${state.activeFilter === "guest" ? "active" : ""}" data-filter="guest" style="${state.activeFilter === "guest" ? "background:#2f9e44;color:#fff" : "color:#2f9e44"}">👤 ${escapeHTML(t("guest") || "游客")}</button>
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
        const filter = btn.dataset.filter;
        if (filter === "all") {
          // "全部" → 回到概览
          if (state.activeDir) { navByDir[state.activeDir] = state.currentPath; saveNav(); }
          state.activeDir = null;
          state.currentPath = "";
          state.activeFilter = "all";
          saveNav(); pushNavHistory();
          renderNavBtns();
          renderDirTree();
          render();
        } else if (filter === "favorites") {
          // 收藏 → 进入收藏视图（收藏的图片在这里平铺）
          if (state.activeDir) { navByDir[state.activeDir] = state.currentPath; saveNav(); }
          state.activeDir = null;
          state.currentPath = "";
          state.activeFilter = "favorites";
          saveNav(); pushNavHistory();
          renderNavBtns();
          renderDirTree();
          render();
        } else if (filter === "guest") {
          // 游客 → 显示本地上传图片（预设分类，不可删改）
          if (state.activeDir) { navByDir[state.activeDir] = state.currentPath; saveNav(); }
          state.activeDir = null;
          state.currentPath = "";
          state.activeFilter = "guest";
          saveNav(); pushNavHistory();
          renderNavBtns();
          renderDirTree();
          render();
        } else {
          // 点击分类 → 进入该分类对应的第一个根目录
          const dir = state.directories.find(d => d.category === filter);
          if (dir) switchDir(dir.path);
        }
      });
    });
  }

  /* ─── Directory tree (sidebar, hierarchical) ─── */
  // 侧栏目录树：目录事实来自服务端（state.dirTreeByRoot），这里只把绝对 relPath 组装成树形结构
  function buildDirTreeFor(rootPath) {
    const root = { name: rootPath.split("/").pop() || rootPath, relPath: "", children: new Map() };
    const tree = state.dirTreeByRoot.get(rootPath);
    if (!tree) return root;
    for (const rel of tree.keys()) {
      let node = root;
      let acc = "";
      for (const part of rel.split("/")) {
        acc = acc ? acc + "/" + part : part;
        if (!node.children.has(part)) node.children.set(part, { name: part, relPath: acc, children: new Map() });
        node = node.children.get(part);
      }
    }
    return root;
  }

  function renderDirTree() {
    if (!state.categories.length) { dirTree.innerHTML = ""; return; }
    let html = `<li class="dir-item ${state.activeDir === null ? "active" : ""}"
        data-root="all"><span class="dir-icon">◈</span><span>${escapeHTML(t("all"))}</span></li>`;

    // Group configured roots by category
    const catOrder = {};
    state.categories.forEach((c, i) => catOrder[c.name] = i);
    const grouped = {};
    state.directories.forEach(d => {
      const cat = catOrder[d.category] !== undefined ? d.category : (state.categories[0]?.name || "all");
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(d);
    });

    const activeRoot = state.activeDir;
    const activePath = state.currentPath;

    state.categories.forEach(c => {
      const dirs = grouped[c.name] || [];
      if (!dirs.length) return;
      html += `<li class="dir-group">
        <span class="dir-group-label" style="color:${c.color}">
          <span class="dot" style="background:${c.color}"></span>${escapeHTML(c.label)}
        </span>
        <ul>`;
      dirs.forEach(d => {
        const name = d.path.split("/").pop() || d.path;
        const isActiveRoot = activeRoot === d.path;
        // 高亮当前激活的文件夹节点
        const cls = (activeRoot === d.path && !state.currentPath) ? "active" : "";
        html += `<li class="dir-item ${cls}" data-root="${escapeHTML(d.path)}" data-path="">
          <span class="dir-icon">${isActiveRoot ? "🗂" : "📁"}</span><span title="${escapeHTML(d.path)}">${escapeHTML(name)}</span>
        </li>`;
        // 若当前就在这个根目录内，展开它的子目录树
        if (isActiveRoot) {
          const tree = buildDirTreeFor(d.path);
          html += renderTreeChildren(tree, activePath, 1, d.path);
        }
      });
      html += `</ul></li>`;
    });
    dirTree.innerHTML = html;
  }

  // 侧边栏节点「已展开=点击折叠不导航；未展开=点击展开并导航」；
  // 展开条件 = (当前节点 || 祖先) && 未被手动折叠 —— 手动折叠后不再自动展开
  function renderTreeChildren(parentNode, activePath, depth, rootPath) {
    let html = "";
    parentNode.children.forEach(child => {
      const active = activePath === child.relPath;
      const isAncestor = !!activePath && (activePath === child.relPath || activePath.startsWith(child.relPath + "/"));
      const nodeKey = rootPath + "|" + child.relPath;
      const manuallyCollapsed = state.collapsedTreeNodes.has(nodeKey);
      const expanded = (active || isAncestor) && !manuallyCollapsed;
      const hasKids = child.children.size > 0;
      // 有子节点且展开着 → ▾；有子节点但折叠 → ▸；无子节点 → 📁
      const icon = hasKids ? (expanded ? "▾" : "▸") : "📁";
      html += `<li class="dir-item ${active ? "active" : ""} ${manuallyCollapsed ? "collapsed" : ""}" data-root="${escapeHTML(rootPath)}" data-path="${escapeHTML(child.relPath)}" data-node-key="${escapeHTML(nodeKey)}" style="padding-left:${30 + depth * 16}px">
        <span class="dir-icon">${icon}</span><span title="${escapeHTML(child.relPath)}">${escapeHTML(child.name)}</span>
      </li>`;
      if (expanded && hasKids) html += renderTreeChildren(child, activePath, depth + 1, rootPath);
    });
    return html;
  }

  // ─── 路径保存/还原（刷新回到上次文件夹）───
  // 每个根目录独立记录路径（navByDir: rootPath -> currentPath），切换目录不会覆盖上一个目录的路径
  function saveNav() {
    // 同步当前目录路径到 navByDir（每个根目录各自记录）
    if (state.activeDir) navByDir[state.activeDir] = state.currentPath;
    try {
      localStorage.setItem("galleryNav", JSON.stringify({
        activeDir: state.activeDir,
        navByDir: navByDir
      }));
    } catch (_) {}
  }
  // 顶部导航栏 < > 的路径历史栈：每次导航 push 状态；后退/前进移动指针恢复状态
  function pushNavHistory() {
    if (state.navHistorySuppress) return;  // 恢复历史时不 push（防循环）
    const navPoint = { activeDir: state.activeDir, currentPath: state.currentPath, activeFilter: state.activeFilter };
    // 截断前进栈（当前指针之后的历史丢弃）
    state.navHistory = state.navHistory.slice(0, state.navHistoryIdx + 1);
    // 避免连续重复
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
    state.activeDir = s.activeDir; state.currentPath = s.currentPath; state.activeFilter = s.activeFilter;
    saveNav(); renderNavBtns(); renderDirTree(); render();
    state.navHistorySuppress = false;
  }
  function navForward() {
    if (state.navHistoryIdx >= state.navHistory.length - 1) return;
    state.navHistoryIdx++;
    const s = state.navHistory[state.navHistoryIdx];
    state.navHistorySuppress = true;
    state.activeDir = s.activeDir; state.currentPath = s.currentPath; state.activeFilter = s.activeFilter;
    saveNav(); renderNavBtns(); renderDirTree(); render();
    state.navHistorySuppress = false;
  }

  // 每个根目录各自记录的 currentPath（切换目录时恢复）
  let navByDir = {};   // rootPath -> currentPath

  function restoreNav() {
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
    } catch (_) {}
  }

  // 切换根目录时：保存旧目录路径 → 设新 activeDir → 恢复新目录路径
  function switchDir(newDir) {
    // 保存当前目录路径
    if (state.activeDir) navByDir[state.activeDir] = state.currentPath;
    state.activeDir = newDir;
    state.currentPath = navByDir[newDir] || "";  // 恢复该目录上次路径（默认根目录）
    state.navRestoredFromMemory = state.currentPath !== "";   // 同上：这次恢复的路径也可能是旧的
    state.activeFilter = "all";
    saveNav();
    pushNavHistory();
    renderNavBtns();
    renderDirTree();
    render();
  }

  // ─── 压缩包：当前目录下 zip/7z/rar 扫描 + 内图平铺 ───
  const ZIP_EXT_RE = /\.(zip|7z|rar)$/i;
  function scanZipsInDir(absDir) {
    return window.API.apiGet(`/zip/scan?dir=${encodeURIComponent(absDir)}`)
      .then(j => (j && j.zips) || [])
      .catch(() => []);
  }

  function zipImgUrl(zipPath, fileName) {
    return `${window.API.apiUrl(`/api/zip/img?path=${encodeURIComponent(zipPath)}&file=${encodeURIComponent(fileName)}`)}`;
  }

  /* ─── Filtering ─── */
  function getFiltered() {
    let list = [...state.apiImages, ...state.userImages];
    if (state.activeFilter !== "all") list = list.filter(p => p.cat === state.activeFilter);
    if (state.activeDir)             list = list.filter(p => p.dirId === state.activeDir);
    if (state.searchQuery) {
      const q = state.searchQuery.toLowerCase();
      list = list.filter(p =>
        (p.title || "").toLowerCase().includes(q) ||
        (p.cat || "").toLowerCase().includes(q) ||
        (p.name || "").toLowerCase().includes(q)
      );
    }
    return list;
  }

  /* ─── 当前文件夹的内容：直接子文件夹 + 直接图片 ───
     目录事实来自服务端（dirTreeByRoot，由 /api/images?recursive=true 的 dirs 字段合并而来）；
     这里只做「按当前层筛选 + 折叠/分组/排序」的展示编排，不从图片路径推导目录。 */
  /* dsh-skip-func-length：既有渲染主流程，拆分易引入独立回归，待独立重构 */
  function arrangeLayer() {
    const images = [];
    const pool = [...state.apiImages, ...state.userImages];
    const baseRel = state.currentPath || "";
    const prefix = baseRel ? baseRel + "/" : "";

    // 1) 服务端子目录（relPath 相对各自 root）：筛出当前层及其更深层，建父子关系
    const all = [];                       // [{name, relPath, count, mtime, hasSub, root}]
    const childMap = new Map();           // 父 relPath -> [子 relPath]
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

    // 2) 直接子目录（只有一层）+ 每个目录的直接图片（叶子平铺用）
    const dirHasImg = new Set();          // 有直接图片的目录（分组时插「直接图片」叶子项）
    const directImagesOf = new Map();     // 目录 relPath -> 该目录的直接图片
    const subDirs = new Map();            // name -> entry
    for (const rel of (childMap.get(baseRel) || [])) {
      const hit = all.find(x => x.relPath === rel);
      if (!hit) continue;
      const name = baseRel ? rel.slice(baseRel.length + 1) : rel;
      if (!subDirs.has(name)) {
        subDirs.set(name, { name, relPath: rel, root: hit.root, count: hit.count, mtime: hit.mtime, hasSub: hit.hasSub, leafImages: [] });
      }
    }

    // 3) 图片池：本层直接图片（受分类/搜索约束）+ 目录到直接图片的映射
    for (const p of pool) {
      const root = p.rootPath || p.dirId || "Uploaded";
      if (state.activeFilter !== "all" && p.cat !== state.activeFilter) continue;
      if (p.rootPath && state.activeDir && root !== state.activeDir) continue;
      const rel = p.rootPath ? (p.relPath || "") : "";
      const parts = rel.split("/").filter(Boolean);
      const dir = parts.slice(0, -1).join("/");
      if (dir) {
        dirHasImg.add(dir);
        if (!directImagesOf.has(dir)) directImagesOf.set(dir, []);
        directImagesOf.get(dir).push(p);
      }
      if (dir === baseRel) {
        if (!state.searchQuery || (p.title || p.name || "").toLowerCase().includes(state.searchQuery.toLowerCase())) images.push(p);
      }
    }
    for (const sd of subDirs.values()) {
      sd.leafImages = sd.hasSub ? [] : (directImagesOf.get(sd.relPath) || []);
    }

    /* ── 展示编排：折叠单链、分组、排序 ──
       输入是服务端给的子目录结构（all/childMap），这里只决定「怎么排、怎么折叠」，不产生目录事实。
       规则：有子文件夹 → 分组；无子文件夹 → 拍平图片；分组自身有直图时插一个「(直接图片)」叶子项。 */
    function dirCard(relPath, root, displayName) {
      const hit = all.find(x => x.relPath === relPath && x.root === root)
        || all.find(x => x.relPath === relPath)
        || { count: 0, mtime: 0 };
      const hasSub = (childMap.get(relPath) || []).length > 0;
      const leafImgs = hasSub ? [] : (directImagesOf.get(relPath) || []);
      return { name: displayName, relPath, root, count: hit.count || 0, mtime: hit.mtime || 0, hasSub, leafImages: leafImgs };
    }

    function foldChain(rel, displayName, root) {
      const kids = childMap.get(rel) || [];
      if (kids.length > 0) {
        // 有子文件夹 → 分组（不管 1 个还是多个、不管有没有直图）
        const children = kids.map(k => {
          const r = foldChain(k, k.split("/").pop(), root);
          if (r && r.card)  return r.card;
          if (r && r.group) return r.group;
          return dirCard(k, root, k.split("/").pop());
        });
        // 该目录自身也有直图 → 在 children 前面加一个直图叶子项（不丢失直图）
        const ownImgs = directImagesOf.get(rel) || [];
        if (ownImgs.length) {
          children.unshift({
            name: "(" + t("directImg") + ")", relPath: rel, root,
            count: ownImgs.length, mtime: dirCard(rel, root, rel).mtime,
            hasSub: false, leafImages: ownImgs
          });
        }
        return { group: {
          isGroup: true, name: displayName, relPath: rel, root,
          count: children.reduce((s, c) => s + (c.count || 0), 0),
          mtime: Math.max(0, ...children.map(c => c.mtime || 0)),
          children
        }};
      }
      // 无子文件夹 + 有直图 → 拍平 card
      if (dirHasImg.has(rel)) return { card: dirCard(rel, root, displayName) };
      return null; // 无子无图（不应出现）
    }

    // 变换：有子文件夹 → foldChain 分组；无子文件夹 → 保留原样（叶子/空目录）
    // 【旧逻辑】if (dirHasImg.has(sd.relPath) || !kids.length) → 有直图也直接 push 不分组
    // 【新逻辑】只有 !kids.length 才直接 push；有 kids 就走 foldChain → 统一分组
    const flat = [];
    for (const sd of Array.from(subDirs.values())) {
      const kids = childMap.get(sd.relPath) || [];
      if (!kids.length) { flat.push(sd); continue; }
      const r = foldChain(sd.relPath, sd.name, sd.root);
      if (r && r.group) { const g = r.group; if (!flat.find(x => x.isGroup && x.name === g.name)) flat.push(g); }
      else if (r && r.card) { const c = r.card; if (!flat.find(x => x.relPath === c.relPath)) flat.push(c); }
    }

    const list = flat;
    if (state.sortBy === "count") list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    else if (state.sortBy === "time") list.sort((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name));
    else list.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    return { subDirs: list, images };
  }

  /* ─── Render gallery (browser: current folder subdirs + images) ─── */
  // 卡片构造（图片/GIF/压缩包内图统一）；opts: { dir, zipName, noGif }
  function makeCard(p, opts = {}) {
    const card = document.createElement("div");
    card.className = "card" + (p.isGif ? " gif-card" : "");
    const title = p.title || p.name || "Untitled";
    const cat   = p.cat   || "unknown";
    const catMeta = state.categories.find(c => c.name === cat);
    const dir   = opts.dir || p.dirName || p.dir || "";
    const size  = p.size || "";
    const tag = p.isGif
      ? `<span class="card-tag" style="background:rgba(244,114,182,.9)">GIF ${p.frameCount || ""}${escapeHTML(t("gifFramesUnit"))}</span>`
      : `<span class="card-tag" style="background:${catMeta?.color || "rgba(0,0,0,.5)"}">${escapeHTML(catMeta?.label || cat)}</span>`;
    // 已收藏的图片显示 ❤️ 角标（“点了收藏的图片都会在里面平铺”）
    const favMark = state.favoriteSrcs.has(p.src) ? `<span class="card-fav">❤️</span>` : "";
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
      const idx = arr.findIndex(x => (x.path || x.src) === (p.path || p.src));
      openLightbox(idx >= 0 ? idx : 0, arr);
    });
    return card;
  }

  /* dsh-skip-func-length：既有渲染主流程，拆分易引入显示回归，待独立重构 */
  /** 每行图片数量（2026-10-14 新增）：把每个图片行容器 `.dir-grid` 的子卡片按 N 张切块，
   *  包进 `.dir-rows`（竖向多行）结构 —— 行数 = ceil(张数 / N)。
   *  为什么放在 render 末尾做一次后处理：图片行有 6 个生成点（叶子文件夹/分组/当前文件夹/压缩包分组…），
   *  统一后处理可一次覆盖全部，且不动任何卡片尺寸语义（卡片样式与尺寸完全不变，只是分行）。
   *  N 由服务端下发（.env LUMIGATHER_IMAGES_PER_ROW），前端不硬编码；<=1 行时原样不动。 */
  function applyImageRowWrap(perRow) {
    const n = Number(perRow) > 0 ? Math.floor(Number(perRow)) : 20;
    const grids = Array.from(document.querySelectorAll("#gallery .dir-grid"));
    for (const gridEl of grids) {
      const kids = Array.from(gridEl.children);
      if (kids.length <= n) continue;              // 不足一行：保持原样（单行横滚）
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

  function render() {  // dsh-skip-func-length 既有渲染主流程，拆分易引入显示回归，待独立重构
    // “增加收藏功能🩷，预设个不可删改的收藏分类，点了收藏的图片都会在里面平铺”
    if (state.activeFilter === "favorites") {
      gallery.innerHTML = "";
      empty.style.display = "none";
      gallery.style.display = "";
      const sortBar = document.createElement("div");
      sortBar.className = "sort-bar";
      sortBar.innerHTML = `<span class="sort-count">🩷 ${state.favoriteImages.length} ${escapeHTML(t("imagesCount"))}</span>`;
      gallery.appendChild(sortBar);
      // “收藏里面来自每个分类各一行，不都在一行”→ 按分类分组，每分类一个 section
      // cat 缺失的老收藏：用 root 路径匹配已配置目录反推分类，反推不到才归“未分类”
      const favCat = (p) => {
        if (p.cat) return p.cat;
        const roots = [p.root, p.dir, p.path].filter(Boolean);
        const byPath = [...directories].sort((a, b) => b.path.length - a.path.length);
        for (const r of roots) {
          const hit = byPath.find(d => r && (r === d.path || r.startsWith(d.path + "/")));
          if (hit) return hit.category;
        }
        return "__uncat__";
      };
      const byCat = new Map();
      for (const p of state.favoriteImages) {
        const cat = favCat(p);
        if (!byCat.has(cat)) byCat.set(cat, []);
        byCat.get(cat).push(p);
      }
      // 分类顺序：按已配置 categories 顺序，未知/未分类放最后
      const catOrder = new Map(state.categories.map((c, i) => [c.name, i]));
      const keys = [...byCat.keys()].sort((a, b) =>
        (catOrder.has(a) ? catOrder.get(a) : 999) - (catOrder.has(b) ? catOrder.get(b) : 999)
        || a.localeCompare(b, "zh-CN"));
      for (const cat of keys) {
        const imgs = byCat.get(cat);
        const catMeta = state.categories.find(c => c.name === cat);
        const label = cat === "__uncat__" ? (t("uncategorized") || "未分类") : (catMeta?.label || cat);
        const section = document.createElement("div");
        section.className = "dir-section";
        const header = document.createElement("div");
        header.className = "dir-section-header group";
        header.innerHTML =
          `<span class="dir-section-icon">🩷</span>` +
          `<span class="dir-section-name">${escapeHTML(label)}</span>` +
          `<span class="dir-section-meta">${imgs.length} ${escapeHTML(t("imagesCount"))}</span>`;
        section.appendChild(header);
        const grid = document.createElement("div");
        grid.className = "dir-grid";
        imgs.forEach(p => grid.appendChild(makeCard(p, { dir: p.dir || "", lbList: state.favoriteImages })));
        section.appendChild(grid);
        gallery.appendChild(section);
      }
      renderBreadcrumb(state.favoriteImages, state.favoriteImages.length);
      return;
    }
    // 游客分类（预设，“不登录只能上传到预设分类游客，项目本地实际存储”）
    if (state.activeFilter === "guest") {
      gallery.innerHTML = "";
      empty.style.display = "none";
      gallery.style.display = "";
      // 服务端 uploads/（持久）+ 本次浏览期内前端上传（去重，按 src）
      const seen = new Set();
      const guestImgs = [];
      [...uploadedImages, ...userImages.filter(p => p.cat === "guest")].forEach(p => {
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
      guestImgs.forEach(p => grid.appendChild(makeCard(p, { dir: p.dir || "", lbList: guestImgs })));
gallery.appendChild(grid);
      renderBreadcrumb(guestImgs, guestImgs.length);
      return;
    }
    // 恢复自记忆的路径可能已失效（目录被删/改名）。此时 arrangeLayer() 会算出空层，
    // 用户只看到一片空白、也不知道能往上退。这里自动退一级（只退一级，避免连发渲染）。
    // 只在"从记忆恢复"时生效：用户主动点进的真空目录必须保持原样，不能被弹走。
    // 必须等本层数据加载完成后再判空：首次 render() 早于 loadAPIImages()，那时空是「还没加载」而非「路径失效」。
    if (state.navRestoredFromMemory && state.currentPath && state.layerLoaded) {
      const restoredScope = arrangeLayer();
      if (!restoredScope.subDirs.length && !restoredScope.images.length) {
        const parentPath = state.currentPath.split("/").slice(0, -1).join("/");
        state.currentPath = parentPath;
        saveNav();
      }
      state.navRestoredFromMemory = false;   // 无论是否回退，校验只做一次
    }

    // 自动下钻：当前层无直图且只有一个折叠链子目录（如 Mods → Mods/.Mods）→ 直接进入内部
    let guard = 0;
    while (guard++ < 40) {
      const sc = arrangeLayer();
      if (sc.images.length) break;                       // 有直图 → 停
      if (sc.subDirs.length !== 1) break;                // 非单目录 → 停
      const only = sc.subDirs[0];
      if (!only.isGroup && !only.hasSub) break;          // 空子目录 → 停（防死循环）
      if (state.currentPath === only.relPath) break;           // 防重复
      state.currentPath = only.relPath;
      saveNav();
    }
    const { subDirs, images } = arrangeLayer();
    // 有子文件夹的 → 卡片；无子文件夹的（叶子）→ 平铺图片；分组 → 公共前缀链块
    const groups   = subDirs.filter(sd => sd.isGroup);
    const cardDirs = subDirs.filter(sd => !sd.isGroup && sd.hasSub);
    const leafDirs = subDirs.filter(sd => !sd.isGroup && !sd.hasSub && sd.leafImages.length);
    const totalImgs = images.length + leafDirs.reduce((s, d) => s + d.leafImages.length, 0);

    gallery.innerHTML = "";
    // 纯压缩包目录：无图无子文件夹但可能有压缩包 → 不在此处判空，交给 zip 扫描后决定
    const curAbs0 = state.activeDir ? (state.activeDir + (state.currentPath ? "/" + state.currentPath : "")) : "";
    if (!groups.length && !cardDirs.length && !leafDirs.length && !images.length && !curAbs0) {
      const pe = empty.querySelector("p"); if (pe) pe.textContent = t("emptyDir");
      empty.style.display = "flex"; gallery.style.display = "none"; return;
    }
    empty.style.display = "none";
    gallery.style.display = "";

    // 排序栏（作用于文件夹：卡片 + 叶子平铺分组）
    if (subDirs.length) {
      const sortBar = document.createElement("div");
      sortBar.className = "sort-bar";
      sortBar.innerHTML = `
        <span class="sort-label">${escapeHTML(t("sort"))}</span>
        <button class="sort-btn ${state.sortBy === "name" ? "active" : ""}" data-sort="name">${escapeHTML(t("sortName"))}</button>
        <button class="sort-btn ${state.sortBy === "count" ? "active" : ""}" data-sort="count">${escapeHTML(t("sortCount"))}</button>
        <button class="sort-btn ${state.sortBy === "time" ? "active" : ""}" data-sort="time">${escapeHTML(t("sortTime"))}</button>
        <span class="sort-count">${subDirs.length} ${escapeHTML(t("folderCount"))}</span>`;
      sortBar.querySelectorAll(".sort-btn").forEach(btn =>
        btn.addEventListener("click", () => {
          state.sortBy = btn.dataset.sort;
          render();
        })
      );
      gallery.appendChild(sortBar);
    }

    // “分组折叠用的▾太小了改成▲▼。位置应该在后面，点后面▲▼才折叠展开，否则进入”
    // 【原代码】图标在前面(▸)，点名称=展开/折叠，点图标=进入
    // 【改为】名称+meta 在前面(点击=进入)；▲▼符号在后面(点击=折叠/展开)
    groups.forEach(g => {
      const section = document.createElement("div");
      section.className = "dir-section";
      const header = document.createElement("div");
      header.className = "dir-section-header group";
      const collapsed = !state.expandedGroups.has(g.name);
      const timeStr = g.mtime ? fmtTime(g.mtime) : "";
      const metaText = `${timeStr ? timeStr : ""}${timeStr && g.count ? " · " : ""}${g.count ? g.count + " 张" : ""}${g.children && g.children.length ? " · " + g.children.length + " 项" : ""}`;
      // 前面：名称+meta → 点击=进入该分组目录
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
      // 后面：▲/▼ 折叠/展开符号
      const togglePart = document.createElement("span");
      togglePart.className = "dir-section-toggle";
      togglePart.textContent = collapsed ? "▲" : "▼";
      togglePart.style.cursor = "pointer";
      togglePart.style.fontSize = "1.1em";
      togglePart.style.marginLeft = "auto";
      togglePart.title = t("toggle") || "展开/折叠";
      togglePart.addEventListener("click", (e) => {
        e.stopPropagation();
        if (state.expandedGroups.has(g.name)) state.expandedGroups.delete(g.name); else state.expandedGroups.add(g.name);
        saveCollapsed();
        render();
      });
      header.appendChild(namePart);
      header.appendChild(metaPart);
      header.appendChild(togglePart);
      section.appendChild(header);

      if (!collapsed) {
        // “分组中的分组也是分组，具体区分靠字符大小，外面那层字体大些”
        // 递归渲染 children：嵌套 group → 内层分组(字体小)；card → 文件夹卡片/叶子平铺
        const renderChild = (sd, depth) => {
          // 嵌套分组
          if (sd.isGroup) {
            const subSection = document.createElement("div");
            subSection.className = "dir-section nested-group";
            subSection.style.marginLeft = (depth * 12) + "px";
            const subCollapsed = !state.expandedGroups.has(sd.name);
            const subHeader = document.createElement("div");
            subHeader.className = "dir-section-header group nested";
            // 内层字体小
            subHeader.style.fontSize = "0.85em";
            const subName = document.createElement("span");
            subName.className = "dir-section-name";
            subName.textContent = sd.name;
            subName.style.cursor = "pointer";
            subName.addEventListener("click", () => {
              if (state.activeDir) { state.currentPath = sd.relPath; saveNav(); pushNavHistory(); renderDirTree(); render(); }
            });
            const subMeta = document.createElement("span");
            subMeta.className = "dir-section-meta";
            const st = sd.mtime ? fmtTime(sd.mtime) : "";
            subMeta.textContent = `${st ? st : ""}${st && sd.count ? " · " : ""}${sd.count ? sd.count + " 张" : ""}`;
            subMeta.style.cursor = "pointer";
            subMeta.addEventListener("click", () => {
              if (state.activeDir) { state.currentPath = sd.relPath; saveNav(); pushNavHistory(); renderDirTree(); render(); }
            });
            const subToggle = document.createElement("span");
            subToggle.className = "dir-section-toggle";
            subToggle.textContent = subCollapsed ? "▲" : "▼";
            subToggle.style.cursor = "pointer";
            subToggle.style.marginLeft = "auto";
            subToggle.addEventListener("click", (e) => {
              e.stopPropagation();
              if (state.expandedGroups.has(sd.name)) state.expandedGroups.delete(sd.name); else state.expandedGroups.add(sd.name);
              saveCollapsed();
              render();
            });
            subHeader.appendChild(subName);
            subHeader.appendChild(subMeta);
            subHeader.appendChild(subToggle);
            subSection.appendChild(subHeader);
            if (!subCollapsed) {
              const subKids = (sd.children || []).slice();
              if (state.sortBy === "count") subKids.sort((a, b) => (b.count||0) - (a.count||0) || a.name.localeCompare(b.name));
              else if (state.sortBy === "time") subKids.sort((a, b) => (b.mtime||0) - (a.mtime||0) || a.name.localeCompare(b.name));
              else subKids.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
              subKids.forEach(k => subSection.appendChild(renderChild(k, depth + 1)));
            }
            return subSection;
          }
          // 叶子目录(hasSub=false 有 leafImages) → 平铺图片
          if (!sd.hasSub && sd.leafImages && sd.leafImages.length) {
            const leafSection = document.createElement("div");
            leafSection.className = "dir-section";
            const leafHeader = document.createElement("div");
            leafHeader.className = "dir-section-header leaf";
            leafHeader.style.fontSize = "0.8em";
            leafHeader.innerHTML = `<span class="dir-section-icon">📂</span><span class="dir-section-name">${escapeHTML(sd.name)}</span>`;
            leafHeader.addEventListener("click", () => {
              if (!state.activeDir && sd.root) state.activeDir = sd.root;
              state.currentPath = sd.relPath; saveNav(); renderDirTree(); render();
            });
            leafSection.appendChild(leafHeader);
            const grid = document.createElement("div");
            grid.className = "dir-grid";
            // 目录内图片一律平铺原图（是否合成由服务端口径决定，目录当前不合成）
            sd.leafImages.forEach(p => grid.appendChild(makeCard(p, { dir: sd.name, lbList: sd.leafImages })));
            leafSection.appendChild(grid);
            return leafSection;
          }
          // 有子目录的 → 文件夹卡片
          const fc = document.createElement("div");
          fc.className = "folder-card";
          const ctime = sd.mtime ? fmtTime(sd.mtime) : "";
          fc.innerHTML = `
            <span class="folder-icon">📁</span>
            <span class="folder-name">${escapeHTML(sd.name)}</span>
            <span class="folder-meta">${escapeHTML(ctime)}${ctime && sd.count ? " · " : ""}${sd.count ? sd.count + " 张" : ""}</span>`;
          fc.addEventListener("click", () => {
            if (!state.activeDir && sd.root) state.activeDir = sd.root;
            state.currentPath = sd.relPath; saveNav(); pushNavHistory(); renderDirTree(); render();
          });
          return fc;
        };

        const kids = (g.children || []).slice();
        if (state.sortBy === "count") kids.sort((a, b) => (b.count||0) - (a.count||0) || a.name.localeCompare(b.name));
        else if (state.sortBy === "time") kids.sort((a, b) => (b.mtime||0) - (a.mtime||0) || a.name.localeCompare(b.name));
        else kids.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
        // “分组中分组还是独占一行”→ group/leaf 独占一行直接挂 section；folder-card 放 wrap 横排
        let wrap = null;  // 延迟创建 wrap，只有 folder-card 才放进去
        const flushWrap = () => { if (wrap && wrap.children.length) { section.appendChild(wrap); wrap = null; } };
        kids.forEach(sd => {
          const el = renderChild(sd, 1);
          // folder-card → 放 wrap 横排；group/leaf → 先 flush wrap 再独占一行
          if (el.classList.contains("folder-card")) {
            if (!wrap) { wrap = document.createElement("div"); wrap.className = "folder-wrap"; }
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

    // 有子文件夹的：竖排卡片，可点击进入
    if (cardDirs.length) {
      const folderWrap = document.createElement("div");
      folderWrap.className = "folder-wrap";
      cardDirs.forEach(sd => {
        const fc = document.createElement("div");
        fc.className = "folder-card";
        const timeStr = sd.mtime ? fmtTime(sd.mtime) : "";
        fc.innerHTML = `
          <span class="folder-icon">📁</span>
          <span class="folder-name">${escapeHTML(sd.name)}</span>
          <span class="folder-meta">${escapeHTML(timeStr)}${timeStr && sd.count ? " · " : ""}${sd.count ? sd.count + " 张" : ""}</span>`;
        fc.addEventListener("click", () => {
          if (!state.activeDir && sd.root) state.activeDir = sd.root;
          state.currentPath = sd.relPath;
          saveNav();
          pushNavHistory();
          renderDirTree(); render();
        });
        folderWrap.appendChild(fc);
      });
      gallery.appendChild(folderWrap);
    }

    // 叶子文件夹：📂+名称 单行标题，下面平铺该文件夹图片（是否合成只读服务端 gifUrl）
    leafDirs.forEach(sd => {
      const section = document.createElement("div");
      section.className = "dir-section";
      const header = document.createElement("div");
      header.className = "dir-section-header leaf";
      header.innerHTML = `<span class="dir-section-icon">📂</span><span class="dir-section-name">${escapeHTML(sd.name)}</span>`;
      header.addEventListener("click", () => {
        if (!state.activeDir && sd.root) state.activeDir = sd.root;
        state.currentPath = sd.relPath;
        saveNav();
        pushNavHistory();
        renderDirTree(); render();
      });
      section.appendChild(header);

      const grid = document.createElement("div");
      grid.className = "dir-grid";
      // 目录内图片一律平铺原图（目录当前不合成，合成只针对压缩包）
      sd.leafImages.forEach(p => grid.appendChild(makeCard(p, { dir: sd.name, lbList: sd.leafImages })));
      section.appendChild(grid);
      gallery.appendChild(section);
    });

    // 当前文件夹直接图片：平铺原图（目录当前不合成）
    if (images.length) {
      const grid = document.createElement("div");
      grid.className = "dir-grid";
      images.forEach(p => grid.appendChild(makeCard(p, { dir: state.currentPath, lbList: images })));
      gallery.appendChild(grid);
    }

    // 压缩包分组（当前文件夹下 zip/7z/rar，默认展开，可手动收起）
    const curAbs = state.activeDir ? (state.activeDir + (state.currentPath ? "/" + state.currentPath : "")) : "";
    if (curAbs) {
      scanZipsInDir(curAbs).then(zips => {
        const zipList = zips.filter(z => z.images && z.images.length);
        if (!zipList.length) {
          // 无图无子文件夹（含分组）且无压缩包 → 真·空目录
          if (!cardDirs.length && !leafDirs.length && !groups.length && !images.length) {
            const pe = empty.querySelector("p"); if (pe) pe.textContent = t("emptyDir");
            empty.style.display = "flex"; gallery.style.display = "none";
          }
          return;
        }
        const zipWrap = document.createElement("div");
        zipWrap.className = "zip-wrap";
        zipList.forEach(z => {
          const collapsed = state.collapsedZips.has(z.path);
          const group = document.createElement("div");
          group.className = "zip-group" + (collapsed ? " collapsed" : "");
          // 是否合成由服务端判定并给出地址：z.gifUrl 非空即显示 GIF 卡（帧长与翻转都在服务端）。
          const useGif = !!z.gifUrl;
          const head = document.createElement("div");
          head.className = "zip-group-head";
          head.innerHTML = `
            <span class="zip-toggle">${collapsed ? "▸" : "▾"}</span>
            <span class="zip-icon">🗜</span>
            <span class="zip-name">${escapeHTML(z.name)}</span>
            <span class="zip-count">${z.images.length} ${escapeHTML(t("imagesCount"))}</span>`;
          head.addEventListener("click", () => {
            if (state.collapsedZips.has(z.path)) state.collapsedZips.delete(z.path); else state.collapsedZips.add(z.path);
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
              const items = z.images.map(im => ({ src: zipImgUrl(z.path, im.name), title: im.name, name: im.name, size: im.size ? fmtSize(im.size) : "" }));
              items.forEach(p => grid.appendChild(makeCard(p, { dir: z.name, lbList: items })));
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
    // 按「每行图片数量」把每个图片行切块成多行（行数 = ceil(张数/N)）
    applyImageRowWrap(window.__LUMIGATHER_IMAGES_PER_ROW);
  }

  /* ─── Breadcrumb (hierarchical navigation) ─── */
  function renderBreadcrumb(items, totalImgs) {
    const count = totalImgs != null ? totalImgs : (items && items.length) || 0;
    // “顶部导航栏前后加< >实现文件路径后退前进”
    const canBack = state.navHistoryIdx > 0;
    const canForward = state.navHistoryIdx < state.navHistory.length - 1;
    let html = `<button class="nav-arrow ${canBack ? "" : "disabled"}" id="navBack" title="${escapeHTML(t("back") || "后退")}" ${canBack ? "" : "disabled"}>‹</button>`;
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
    html += `<button class="nav-arrow ${canForward ? "" : "disabled"}" id="navForward" title="${escapeHTML(t("forward") || "前进")}" ${canForward ? "" : "disabled"}>›</button>`;
    breadcrumb.innerHTML = html;
    breadcrumb.querySelectorAll("[data-nav-root]").forEach(el =>
      el.addEventListener("click", () => {
        const root = el.dataset.root;
        const path = el.dataset.path || "";
        if (root === "all") { state.activeDir = null; state.currentPath = ""; }
        else { state.activeDir = root; state.currentPath = path; }
        saveNav();
        pushNavHistory();
        renderNavBtns(); renderDirTree(); render();
      })
    );
    // 后退/前进按钮
    document.getElementById("navBack")?.addEventListener("click", navBack);
    document.getElementById("navForward")?.addEventListener("click", navForward);
  }

  /* ─── Lightbox：实现见 lightbox.js ─── */

  /* ─── Events ─── */
  // “如果它已展开（是 ancestor），点击应该折叠它（而不是导航到它）。如果是未展开，点击就是展开它并导航到它”
  dirTree.addEventListener("click", e => {
    const item = e.target.closest(".dir-item");
    if (!item) return;
    const root = item.dataset.root;
    const path = item.dataset.path || "";
    const nodeKey = item.dataset.nodeKey || "";
    // 判断当前是否已展开（是 ancestor/active 且未被手动折叠）
    const isAncestor = !!path && (state.currentPath === path || (state.currentPath && state.currentPath.startsWith(path + "/")));
    const isExpanded = isAncestor && !state.collapsedTreeNodes.has(nodeKey);
    const hasKids = item.querySelector(".dir-icon")?.textContent === "▾" || item.querySelector(".dir-icon")?.textContent === "▸";

    if (root === "all" || !hasKids) {
      // "全部"或叶子节点 → 直接导航
      if (root === "all") { state.activeDir = null; state.currentPath = ""; state.activeFilter = "all"; }
      else {
        if (root) state.activeDir = root;
        state.currentPath = path;
        // “选择收藏/游客分类后，不能通过左侧边栏跳转其他分类”→ 点侧边栏目录时切回该目录所属分类
        const dir = state.directories.find(d => d.path === root);
        if (dir) state.activeFilter = dir.category;
      }
    } else if (isExpanded) {
      // 已展开 → 折叠（不导航）
      state.collapsedTreeNodes.add(nodeKey);
      saveCollapsed();
      renderDirTree();
      return;
    } else {
      // 未展开 → 展开 + 导航
      state.collapsedTreeNodes.delete(nodeKey);
      if (root) state.activeDir = root;
      state.currentPath = path;
      if (root) {
        const dir = state.directories.find(d => d.path === root);
        if (dir) state.activeFilter = dir.category;
      }
    }
    renderNavBtns();
    saveNav();
    pushNavHistory();
    renderDirTree();
    render();
  });

  searchInput.addEventListener("input", e => { state.searchQuery = e.target.value; render(); });

  // ─── 语言切换 ───
  langBtn.addEventListener("click", () => {
    const next = state.lang === "en" ? "zh-CN" : "en";
    loadLang(next);
  });

  // ─── 屏蔽图片右键菜单（已注释屏蔽逻辑：允许长按/右键保存图片）───
  // document.addEventListener("contextmenu", e => {
  //   if (e.target.closest("img")) e.preventDefault();
  // }, true);

  // “④下载功能并没有唤起浏览器下载图片，只是跳转到原图”
  // 【原代码】a.href=p.src; a.download=... → 跨源(:3000)图片浏览器忽略 download 属性，直接跳转
  // 【改为】fetch blob → URL.createObjectURL → a.download → 真正下载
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
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (_) {
      // 回退：直接跳转（至少能用）
      window.open(p.src, "_blank");
    }
  });

  document.getElementById("lbClose").addEventListener("click", closeLightbox);
  document.getElementById("lbPrev").addEventListener("click", e => { e.stopPropagation(); lbPrev(); });
  document.getElementById("lbNext").addEventListener("click", e => { e.stopPropagation(); lbNext(); });
  // “登录用户可点收藏，游客可以看”
  document.getElementById("lbFav").addEventListener("click", e => {
    e.stopPropagation();
    const p = state.lbList[Math.min(state.lightboxIdx, state.lbList.length - 1)];
    if (p) toggleFavorite(p).then(() => updateLightbox(state.lbList));
  });
  lightbox.addEventListener("click", e => { if (e.target === lightbox) closeLightbox(); });
  document.addEventListener("keydown", e => {
    if (!lightbox.classList.contains("open")) return;
    if (e.key === "Escape")     closeLightbox();
    if (e.key === "ArrowLeft")  lbPrev();
    if (e.key === "ArrowRight") lbNext();
  });

  // 触摸/鼠标拖拽切换：实现见 lightbox.js（lbDragStart / lbDragMove / lbDragEnd）
  // 触摸（绑定到 lightbox，前后图也可见时整体可拖动）
  lightbox.addEventListener("touchstart", e => { lbDragStart(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
  lightbox.addEventListener("touchmove", e => {
    if (isLbDragging()) e.preventDefault();
    lbDragMove(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: false });
  lightbox.addEventListener("touchend", e => { lbDragEnd(e.changedTouches[0].clientX, e.changedTouches[0].clientY); }, { passive: true });
  // 鼠标拖拽（桌面端，与卡片行预览滑动一致）
  lightbox.addEventListener("mousedown", e => {
    if (e.target.closest("button")) return;   // 不拦截按钮点击
    e.preventDefault();
    lbDragStart(e.clientX, e.clientY);
  });
  document.addEventListener("mousemove", e => lbDragMove(e.clientX, e.clientY));
  document.addEventListener("mouseup", e => lbDragEnd(e.clientX, e.clientY));
  // 鼠标滚轮切换（lightbox 打开时）
  lightbox.addEventListener("wheel", e => {
    if (!lightbox.classList.contains("open")) return;
    e.preventDefault();
    if (e.deltaY > 0 || e.deltaX > 0) lbNext();
    else lbPrev();
  }, { passive: false });

  collapseBtn.addEventListener("click", () => {
    app.classList.toggle("collapsed");
    collapseBtn.textContent = app.classList.contains("collapsed") ? "▶" : "◀";
  });

  /* ─── Settings ─── */
  // “展开折叠都是点设置按钮，单独搞个关闭按钮”→ ⚙ 切换 open，✕ 只关不切换
  settingsBtn.addEventListener("click", () => {
    if (state.passwordSet && !state.authed) { openLoginModal(); return; }  // 登录后才能修改设置
    const isOpen = settingsPanel.classList.toggle("open");
    if (isOpen) renderSettings();
  });
  // “展开折叠都是点设置按钮，单独搞个关闭按钮”→ 已删 ✕ 关闭按钮，⚙ 即可展开/折叠
  loginBtn.addEventListener("click", () => { if (!state.authed) openLoginModal(); });
  // 设置面板内 logout 按钮
  if (settingsLogoutBtn) settingsLogoutBtn.addEventListener("click", () => doLogout());

  // 设置面板内「设置/修改密码」：首次进入无需旧密码，已设密码则须验旧密码
  async function submitPassword() {
    if (!pwNewEl || !pwSubmitBtn) return;
    const next = pwNewEl.value || "";
    if (pwErrorEl) pwErrorEl.style.display = "none";
    if (pwOkEl) pwOkEl.style.display = "none";

    const fail = (msg) => { if (pwErrorEl) { pwErrorEl.textContent = msg; pwErrorEl.style.display = "block"; } };
    if (next.length < 4) return fail(t("pwTooShort"));
    if (next !== (pwConfirmEl ? pwConfirmEl.value : "")) return fail(t("pwMismatch"));
    if (state.passwordSet && !(pwOldEl && pwOldEl.value)) return fail(t("pwNeedOld"));

    pwSubmitBtn.disabled = true;
    try {
      await window.API.apiPost("/change-password", {
        password: next,
        oldPassword: pwOldEl ? pwOldEl.value : "",
      });
      // 首次设置后服务端即要求登录，本机已是设置态 → 标记为已登录
      state.passwordSet = true;
      state.authed = true;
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
  // 确认框回车直接提交
  if (pwConfirmEl) pwConfirmEl.addEventListener("keydown", e => { if (e.key === "Enter") submitPassword(); });

  loginClose.addEventListener("click", closeLoginModal);
  loginSubmit.addEventListener("click", doLogin);
  loginModal.addEventListener("click", e => { if (e.target === loginModal) closeLoginModal(); });
  loginPassword.addEventListener("keydown", e => { if (e.key === "Enter") doLogin(); });

  galleryTitleInput.addEventListener("input", e => {
    state.galleryTitle = e.target.value;   // 清空 = 没设过 → 回退品牌链，不再写死 "Gallery"
    applyBrandText();
    applyTabMeta();
    saveSettings();
  });
  faviconInput.addEventListener("input", e => {
    state.favicon = e.target.value || "";
    applyTabMeta();
    saveSettings();
  });

  function renderSettings() {
    galleryTitleInput.value = state.galleryTitle;
    // 输入框空着时用品牌标题做占位提示：空 = 跟随品牌（env/.env/清单/默认）
    galleryTitleInput.placeholder = String(state.brand.title || "").trim() || "My Gallery";
    faviconInput.value = state.favicon;
    renderCategories();
    renderDirectories();
    renderUserImages();
    renderUpdateTime();
    // 自动更新卡片：blueprint 通用件（auto-update-card.js 自包含，mount 幂等）
    if (window.AutoUpdateCard && document.getElementById("autoUpdateToggle")) {
      window.AutoUpdateCard.mount();
    }
  }

  // 更新时间：只读展示自动更新后端上报的 lastUpdatedAt，不含任何操作入口
  async function renderUpdateTime() {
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

  function renderCategories() {
    categoryList.innerHTML = state.categories.map((c, i) => `
      <li class="category-item">
        <label class="category-color" title="${escapeHTML(t("editColor"))}">
          <input type="color" value="${c.color}" data-idx="${i}" class="cat-color-input"/>
        </label>
        <input type="text" value="${escapeHTML(c.label)}" data-idx="${i}" class="cat-name-input" placeholder="${escapeHTML(t("categoryName"))}"/>
        <button class="category-del" data-idx="${i}" title="${escapeHTML(t("delete"))}">✕</button>
      </li>
    `).join("");

    categoryList.querySelectorAll(".cat-name-input").forEach(inp => {
      inp.addEventListener("input", e => {
        const idx = +e.target.dataset.idx;
        state.categories[idx].label = e.target.value;
        renderNavBtns(); renderDirTree(); renderDirectories(); render();
      });
    });
    categoryList.querySelectorAll(".cat-color-input").forEach(inp => {
      inp.addEventListener("input", e => {
        const idx = +e.target.dataset.idx;
        state.categories[idx].color = e.target.value;
        renderNavBtns(); renderDirTree(); renderDirectories(); render();
      });
    });
    categoryList.querySelectorAll(".category-del").forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = +btn.dataset.idx;
        const removed = state.categories[idx].name;
        state.categories.splice(idx, 1);
        // 引用被删分类的目录 → 回退 "all"
        state.directories.forEach(d => { if (d.category === removed) d.category = "all"; });
        if (state.activeFilter === removed) state.activeFilter = "all";
        renderCategories(); renderNavBtns(); renderDirTree(); renderDirectories(); render();
        saveSettings();
      });
    });
  }

  function renderDirectories() {
    dirList.innerHTML = state.directories.map((d, i) => `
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

    dirList.querySelectorAll(".dir-path-input").forEach(inp => {
      inp.addEventListener("input", e => {
        state.directories[+e.target.dataset.idx].path = e.target.value;
        renderDirTree(); render();
        saveSettings();
      });
    });
    dirList.querySelectorAll(".dir-cat-select").forEach(sel => {
      sel.addEventListener("change", e => {
        state.directories[+e.target.dataset.idx].category = e.target.value;
        renderDirTree();
        saveSettings(true); // reload images (category assignment changed)
      });
    });
    dirList.querySelectorAll(".dir-del").forEach(btn => {
      btn.addEventListener("click", () => {
        state.directories.splice(+btn.dataset.idx, 1);
        if (state.activeDir && !state.directories.find(d => d.path === state.activeDir)) state.activeDir = null;
        renderDirectories(); renderDirTree(); render();
        saveSettings(true);
      });
    });
  }

  function renderUserImages() {
    imageList.innerHTML = state.userImages.map((img, i) => `
      <li class="image-item">
        <img src="${escapeHTML(img.src)}" alt=""/>
        <span>${escapeHTML(img.title)}</span>
        <button class="img-del" data-idx="${i}" title="${escapeHTML(t("delete"))}">✕</button>
      </li>
    `).join("");
    imageList.querySelectorAll(".img-del").forEach(btn => {
      btn.addEventListener("click", () => {
        state.userImages.splice(+btn.dataset.idx, 1);
        renderUserImages(); render();
      });
    });
  }

  /* ─── Add Category (inline edit box — “分类的添加改成编辑框输入”) ─── */
  document.getElementById("addCategoryBtn").addEventListener("click", () => {
    // 在分类列表下方插入一个内联编辑框
    const li = document.createElement("li");
    li.className = "category-add-inline";
    li.innerHTML = `<input type="text" class="cat-name-input" placeholder="${escapeHTML(t("newCategoryName"))}" autofocus/><button class="cat-confirm">✓</button>`;
    categoryList.appendChild(li);
    const input = li.querySelector(".cat-name-input");
    const btn = li.querySelector(".cat-confirm");
    input.focus();
    function confirmAdd() {
      const name = input.value.trim();
      if (!name) { li.remove(); return; }
      const colors = ["#c084fc","#4ade80","#f472b6","#60a5fa","#fbbf24","#fb923c","#38bdf8","#34d399"];
      // 分类 id（name）与显示名（label）保持一致（2026-10-15 改）：
      //   原先 name = slugify(label)，会把「崩坏3」变成 id「bh3」——索引目录按 id 命名
      //   （cache-index/<id>），于是前端显示「崩坏3」而索引文件夹叫「bh3」，看着对不上。
      //   目录名由 index-store 的 slugKey() 负责文件系统安全，不需要在这里 slug 化。
      state.categories.push({ name: name, label: name, color: colors[state.categories.length % colors.length] });
      renderCategories(); renderNavBtns(); renderDirTree(); renderDirectories(); render();
      saveSettings();
    }
    btn.addEventListener("click", confirmAdd);
    input.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); confirmAdd(); }
      if (e.key === "Escape") li.remove();
    });
  });

  /* ─── Add Directory (本机目录浏览器 — “添加目录改成📂读取本机目录选择，选择之后不需要弹窗口马上指定分类，直接默认指向all”) ─── */
  let dirBrowserOpen = false;
  document.getElementById("addDirBtn").addEventListener("click", () => {
    if (dirBrowserOpen) return;
    dirBrowserOpen = true;
    // 在目录列表下方插入目录浏览器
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
        // 请求越界被钳回 → 明确提示。此前是静默回退到原目录，看起来就像「📁↑ 按钮坏了」
        if (data.clamped) showNotification(t("browseTopReached"), "info");
        // 到顶（浏览上限 / 文件系统根）时禁用 ↑ 并说明原因
        upBtn.disabled = !data.canUp;
        upBtn.title = data.canUp ? t("dirUp") : t("browseTopReached");
        const ul = li.querySelector(".db-list");
        ul.innerHTML = (data.items || []).map(name => `<li class="db-item" data-name="${escapeHTML(name)}">📁 ${escapeHTML(name)}</li>`).join("");
        ul.querySelectorAll(".db-item").forEach(item => {
          // cwd 为 "/" 时不拼出 "//name"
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
      // “直接默认指向all，作为里面的子文件夹。然后可以再分类”
      state.directories.push({ path: cwd, category: "all" });
      li.remove(); dirBrowserOpen = false;
      renderDirectories(); renderNavBtns(); renderDirTree(); render();
      saveSettings(true);
      showNotification(t("settingsSaved"), "success");
    });
    li.querySelector(".db-cancel").addEventListener("click", () => { li.remove(); dirBrowserOpen = false; });
    loadDirList(cwd);
  });

  let saveTimer = null;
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

  /* ─── Upload（上传区域搬到主页顶栏📤 + 全局拖拽，“上传区域搬到主页”）─── */
  uploadBtn.addEventListener("click", () => fileInput.click());
  // 全局拖拽上传：把图片拖到页面上任意位置即可上传
  let dragDepth = 0;
  document.addEventListener("dragenter", e => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return;
    dragDepth++;
    document.body.classList.add("drag-uploading");
    e.preventDefault();
  });
  document.addEventListener("dragover", e => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return;
    e.preventDefault();
  });
  document.addEventListener("dragleave", e => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return;
    if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("drag-uploading"); }
    e.preventDefault();
  });
  document.addEventListener("drop", e => {
    dragDepth = 0;
    document.body.classList.remove("drag-uploading");
    if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
    e.preventDefault();
    handleFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener("change", () => handleFiles(fileInput.files));

  async function handleFiles(files) {
    // 上传权限（“上传功能不能上传到收藏目录；不登录只能上传到预设分类游客”）
    if (state.activeFilter === "favorites") {
      showNotification(t("favNoUpload") || "收藏分类不可上传", "error");
      return;
    }
    const isGuest = !state.authedUser;
    let targetCat, targetDir = "";
    if (isGuest) {
      // 游客：只能上传到预设“游客”分类，实际存储项目本地 uploads/（无 targetDir）
      targetCat = "guest";
    } else {
      // 登录后：可以上传到其他目录（若当前在真实目录，则写文件到该目录；否则存本地）
      // 分类只从配置来（categories 由 /api/lumigather 下发）；拿不到就明确报错终止，不写死任何默认分类
      targetCat = state.activeFilter !== "all" && state.activeFilter !== "guest" ? state.activeFilter : (state.categories[0]?.name || "");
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
        const result = await window.API.apiUpload(form, targetDir || undefined);
        if (result.targetDir) {
          // 登录上传到真实目录 → 需要重新扫描以显示
          continue;
        }
        // 本地 uploads（游客 或 登录后无 activeDir 时）
        state.userImages.push({
          id:    result.id,
          src:   window.API.apiUrl(result.url),
          w:     600, h: 800,
          title: file.name.replace(/\.[^/.]+$/, ""),
          cat:   targetCat,
          dirId: "Uploaded",
          dirName: "Uploaded",
          size:  result.size,
        });
      } catch (e) {
        const reader = new FileReader();
        reader.onload = ev => {
          state.userImages.push({
            src: ev.target.result, w: 600, h: 800,
            title: file.name.replace(/\.[^/.]+$/, ""),
            cat: targetCat, dirId: "Uploaded", dirName: "Uploaded",
            size: (file.size / 1024 / 1024).toFixed(1) + " MB",
          });
          renderUserImages(); render();
        };
        reader.readAsDataURL(file);
        continue;
      }
    }
    // 如果有上传到真实目录，只刷新上传目录所属的根（带 noCache 强制服务端跳过 30s 缓存）
    if (targetDir) {
      const root = state.directories
        .map(d => d.path)
        .filter(p => targetDir === p || targetDir.startsWith(p + '/'))
        .sort((a, b) => b.length - a.length)[0];
      if (root) await loadAPIImages(root, true);
    }
    renderUserImages();
    render();
  }

  /* ─── 卡片行预览滑动（“点开滑动确实实现了，但我其实想要的是没点开时那种的滑动”）
       在 dir-grid 上按住横向拖动 → 滚动行；轻点（无位移）→ 正常点开卡片 ─── */
  let gridDrag = null;
  let gridDragMoved = false;
  document.addEventListener("mousedown", e => {
    const grid = e.target.closest(".dir-grid");
    if (!grid) return;
    if (e.target.closest("button, input, a, label")) return;
    gridDrag = { grid, startX: e.clientX, scrollLeft: grid.scrollLeft };
    gridDragMoved = false;
  });
  document.addEventListener("mousemove", e => {
    if (!gridDrag) return;
    const dx = e.clientX - gridDrag.startX;
    const dy = e.clientY - (gridDrag.startY || e.clientY);
    if (!gridDragMoved && Math.abs(dx) > 4 && Math.abs(dx) > Math.abs(dy)) gridDragMoved = true;
    if (gridDragMoved) {
      gridDrag.grid.scrollLeft = gridDrag.scrollLeft - dx;
      e.preventDefault();
    }
  });
  document.addEventListener("mouseup", () => { gridDrag = null; });
  // 捕获阶段拦截 click（拖动后不触发卡片打开）
  document.addEventListener("click", e => {
    if (gridDragMoved) { e.stopPropagation(); e.preventDefault(); gridDragMoved = false; }
  }, true);

  /* ─── 渲染入口注册（其他模块通过 hooks.js 调用，避免循环 import） ─── */
  // 语言字典换掉后，依赖语言的界面要整体刷新一遍（顺序：导航按钮 → 目录树 → 画廊 → 设置面板）
  function refreshLangUi() {
    renderNavBtns();
    renderDirTree();
    render();
    renderSettings();
  }
  setRebuildImpl(render);
  setLangUiRefreshImpl(refreshLangUi);

  /* ─── Init ─── */
  init();
})();
