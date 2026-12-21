// @ts-check
/* 图库前端主脚本。
 *
 * GIF 合成判定在服务端：前端只读接口返回的 gifUrl（null = 不合成），不做任何帧/规则判定。
 */
import { state } from "./core/state.js";
import { dom } from "./core/dom.js";
import { escapeHTML, fmtTime, fmtSize, icon } from "./core/util.js";
import { showNotification } from "./core/toast.js";
import { t, loadLang } from "./core/i18n.js";
import { applyBrandText, applyTabMeta } from "./core/brand.js";
import { loadFavorites, toggleFavorite, updateFavoriteMarks, normalizeFavSrc, getPathFromSrc } from "./data/favorites.js";
import { openLightbox, updateLightbox, closeLightbox, lbSlide, lbPrev, lbNext, lbDragStart, lbDragMove, lbDragEnd, isLbDragging } from "./ui/lightbox.js";
import { renderNavBtns, saveNav, pushNavHistory, navBack, navForward, restoreNav, switchDir, renderBreadcrumb } from "./ui/nav.js";
import { runSearch, clearSearchResult } from "./ui/search.js";
import { renderDirTree } from "./ui/dirtree.js";
import { loadAPIImages, loadUploaded, scanZipsInDir, zipImgUrl } from "./data/data.js";
import { arrangeLayer, makeCard } from "./ui/gallery.js";
import { loadCollapsed, saveCollapsed, applyImageRowWrap } from "./ui/view.js";
import { refreshAuth, updateAuthUI, syncPasswordUI, openLoginModal, closeLoginModal, doLogin, doLogout } from "./data/auth.js";
import { renderSettings, renderCategories, renderDirectories, saveSettings, openAddCategoryInline, openAddDirectoryBrowser } from "./ui/settings.js";
import { handleFiles } from "./ui/upload.js";
import { setRebuildImpl, setLangUiRefreshImpl } from "./core/hooks.js";
import { DEFAULT_ORDER } from "./sort/index.js";

(() => { // dsh-skip-func-length 模块包装（模块体本身），不是可拆分的函数
  /* ─── DOM 引用（集中取自 dom.js；此处解构保持函数体内的短名字） ─── */
  const {
    gallery, breadcrumb, dirTree, lightbox, lbImgCur, lbImgPrev, lbImgNext, lbCarousel,
    lbInfo, empty, collapseBtn, app, langBtn, searchBar,
    settingsPanel, settingsBtn, settingsLogoutBtn,
    galleryTitleInput, faviconInput, categoryList, dirList, passwordSettings,
    loginBtn, loginModal, loginClose, loginPassword, loginError, loginSubmit,
    uploadBtn, fileInput,
  } = dom;

  /* ─── State ─── */
  // 可变共享状态全部集中在 state.js（跨模块共享同一引用），本文件不再声明状态变量。
  // 折叠偏好持久化（loadCollapsed / saveCollapsed）与渲染收尾（applyImageRowWrap）见 view.js。

  /* ─── 登录态：实现见 auth.js ─── */

  /* ─── 顶栏布局：高度回写 + 窄屏搜索展开 ─── */
  // 顶栏高度写进 --header-h：窄屏是两行，高度不再是 60px，而 .app 的 grid 行、
  // .sidebar 的 top、.settings-panel 的 top/height 三处都在消费它 ⇒ 用 ResizeObserver
  // 量真实 offsetHeight 回写，不写死估算值（顶栏行在窄屏改成 auto，所以不会反过来影响自身高度）。
  function bindHeaderLayout() {
    const header = /** @type {HTMLElement | null} */ (document.querySelector(".header"));
    if (!header) return;
    const applyHeaderHeight = () => {
      const height = header.offsetHeight;
      if (height > 0) document.documentElement.style.setProperty("--header-h", height + "px");
    };
    applyHeaderHeight();
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(applyHeaderHeight).observe(header);
    else window.addEventListener("resize", applyHeaderHeight);
  }

  /* ─── Init: load config ─── */
  async function init() {
    loadCollapsed();
    bindHeaderLayout();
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
  /* ─── 数据装载（上传列表/图片映射/目录树合并/两步加载）：实现见 data.js ─── */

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
  /* ─── 数据装载（图片映射 / 目录树合并 / 两步加载 / 压缩包扫描）：实现见 data.js ─── */

  /* ─── 导航与目录树：实现见 nav.js / dirtree.js ─── */

  /* ─── 画廊编排（派生/卡片/每行切块）：实现见 gallery.js ─── */

  /* ─── 画廊编排（派生 / 卡片 / 每行切块）：实现见 gallery.js ─── */

  /* 收藏记录里 cat 的口径归一 —— 只用于**显示分组**，绝不回写存储。
   * 为什么需要：cat 是各客户端在收藏时写下的快照，历史上有客户端写的是分类的 label 或带空白，
   * 而收藏视图按 cat 值精确分桶，口径不一致就会被拆成两个同名视觉分组（且不在分类表里的会排到最后）。
   * 归一顺序固定：name 精确 → label 精确 → 去空白后 name → 去空白后 label → 都不中返回 null。
   * 返回 null 时调用方保留原始 cat 值（当未知分类处理），原始值始终留在数据里，便于将来迁移追溯。 */
  function normalizeFavoriteCat(rawCat) {
    if (rawCat == null) return null;
    const raw = String(rawCat);
    if (!raw) return null;
    const cats = state.categories || [];
    const squeeze = (s) => String(s == null ? "" : s).replace(/\s+/g, "");
    const hitName = cats.find(c => c.name === raw);
    if (hitName) return hitName.name;
    const hitLabel = cats.find(c => c.label === raw);
    if (hitLabel) return hitLabel.name;
    const tight = squeeze(raw);
    if (!tight) return null;
    const hitTightName = cats.find(c => squeeze(c.name) === tight);
    if (hitTightName) return hitTightName.name;
    const hitTightLabel = cats.find(c => squeeze(c.label) === tight);
    if (hitTightLabel) return hitTightLabel.name;
    return null;
  }


  /* 搜索结果卡片 → 跳到该目录（退出搜索视图；搜索结果本身保留，chips 里可以再切回来） */
  function openSearchResult(category, absDir) {
    const depthDesc = (a, b) => b.path.length - a.path.length;
    const sameCategory = state.directories
      .filter(d => d.category === category && (absDir === d.path || absDir.startsWith(d.path + "/")))
      .sort(depthDesc);
    const anyRoot = state.directories
      .filter(d => absDir === d.path || absDir.startsWith(d.path + "/"))
      .sort(depthDesc);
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

  function render() {  // dsh-skip-func-length dsh-skip-complexity 既有渲染主流程，拆分易引入显示回归，待独立重构
    // 搜索：临时虚拟分类，结果就是索引里的目录条目 → 按「分类段 + 目录卡片」渲染，复用文件夹卡片样式
    if (state.activeFilter === "search") {
      gallery.innerHTML = "";
      empty.style.display = "none";
      gallery.style.display = "";
      const groups = Array.isArray(state.searchResult) ? state.searchResult : [];
      const totalDirs = groups.reduce((sum, group) => sum + group.entries.length, 0);
      const bar = document.createElement("div");
      bar.className = "sort-bar";
      bar.innerHTML = `<span class="sort-count icon-text">${totalDirs} ${escapeHTML(t("dirsCount") || "个目录")} · ${escapeHTML(state.searchQuery)}</span>`;
      gallery.appendChild(bar);
      for (const group of groups) {
        const catMeta = state.categories.find(c => c.name === group.category);
        const section = document.createElement("div");
        section.className = "dir-section";
        const header = document.createElement("div");
        header.className = "dir-section-header group";
        header.innerHTML =
          `<span class="dir-section-icon">${icon("folder")}</span>` +
          `<span class="dir-section-name">${escapeHTML(catMeta ? catMeta.label : (group.category || "未分类"))}</span>` +
          `<span class="dir-section-meta">${group.entries.length} ${escapeHTML(t("dirsCount") || "个目录")}</span>`;
        section.appendChild(header);
        const wrap = document.createElement("div");
        wrap.className = "folder-wrap";
        for (const entry of group.entries) {
          const absDir = String(entry.dir || "");
          const name = absDir.split("/").filter(Boolean).pop() || absDir;
          const imgCount = (entry.items || []).filter(it => it && it.t === "f").length;
          const card = document.createElement("div");
          card.className = "folder-card";
          card.title = absDir;
          card.innerHTML =
            `<span class="folder-icon">${icon("folder")}</span>` +
            `<span class="folder-name">${escapeHTML(name)}</span>` +
            `<span class="folder-meta">${imgCount} ${escapeHTML(t("imagesCount"))}</span>`;
          card.addEventListener("click", () => openSearchResult(group.category, absDir));
          wrap.appendChild(card);
        }
        section.appendChild(wrap);
        gallery.appendChild(section);
      }
      // 搜索视图没有层级：面包屑留空（计数已经在上面的状态条里）
      breadcrumb.innerHTML = "";
      return;
    }

    // “增加收藏功能🩷，预设个不可删改的收藏分类，点了收藏的图片都会在里面平铺”
    if (state.activeFilter === "favorites") {
      gallery.innerHTML = "";
      empty.style.display = "none";
      gallery.style.display = "";
      const sortBar = document.createElement("div");
      sortBar.className = "sort-bar";
      sortBar.innerHTML = `<span class="sort-count icon-text">${icon("heart", { size: "sm", fill: true })} ${state.favoriteImages.length} ${escapeHTML(t("imagesCount"))}</span>`;
      gallery.appendChild(sortBar);
      // “收藏里面来自每个分类各一行，不都在一行”→ 按分类分组，每分类一个 section
      // cat 非空：先做口径归一（各客户端写入口径不一致，见 normalizeFavoriteCat），归不到就保留原值当未知分类
      // cat 为空：用 root/dir/path 反推已配置目录的分类（老收藏），反推不到才归“未分类”
      const favCat = (p) => {
        if (p.cat) return normalizeFavoriteCat(p.cat) || p.cat;
        const roots = [p.root, p.dir, p.path].filter(Boolean);
        const byPath = [...state.directories].sort((a, b) => b.path.length - a.path.length);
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
          `<span class="dir-section-icon">${icon("heart", { fill: true })}</span>` +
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
      [...state.uploadedImages, ...state.userImages.filter(p => p.cat === "guest")].forEach(p => {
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
    // 组件是单文件 Web Component（../components/sort-bar.js）：只显示状态 + 派发 sort-change，
    // 不改数据、不取数据。这里把 state 灌进属性、把事件写回 state 后重渲染。
    // 外层保留 .sort-bar 容器：收藏页与游客页也用同一个类，保证三处布局一致
    // （padding / margin-bottom 由 .sort-bar 提供，组件 :host 不再重复设置）。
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
        const detail = /** @type {CustomEvent<{ field: string, order: string }>} */ (event).detail;
        state.sortBy = detail.field;
        state.sortOrder = detail.order;
        render();
      });
      sortBarWrap.appendChild(sortBar);
      gallery.appendChild(sortBarWrap);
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
      togglePart.innerHTML = icon("caret", { size: "sm", rotate: collapsed ? "up" : "down", fill: true });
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
            subToggle.innerHTML = icon("caret", { size: "sm", rotate: subCollapsed ? "up" : "down", fill: true });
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
            leafHeader.innerHTML = `<span class="dir-section-icon">${icon("folder-open")}</span><span class="dir-section-name">${escapeHTML(sd.name)}</span>`;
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
            <span class="folder-icon">${icon("folder")}</span>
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
          <span class="folder-icon">${icon("folder")}</span>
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
      header.innerHTML = `<span class="dir-section-icon">${icon("folder-open")}</span><span class="dir-section-name">${escapeHTML(sd.name)}</span>`;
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
        // 异步回调可能晚于后续渲染才回来，两件事要挡：
        // ① 目录已切走 → 丢弃，否则会把上一个目录的压缩包追加进新视图；
        // ② 同一轮里可能已追加过（去重后多个回调共享同一结果）→ 追加前先清旧的一份，保证不重复。
        const nowAbs = state.activeDir ? (state.activeDir + (state.currentPath ? "/" + state.currentPath : "")) : "";
        if (nowAbs !== curAbs) return;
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
            <span class="zip-toggle">${icon("caret", { size: "sm", rotate: collapsed ? "right" : "down", fill: true })}</span>
            <span class="zip-icon">${icon("archive")}</span>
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
        gallery.querySelectorAll(".zip-wrap").forEach(node => node.remove());
        gallery.appendChild(zipWrap);
      });
    }

    renderBreadcrumb(images, totalImgs);
    // 按「每行图片数量」把每个图片行切块成多行（行数 = ceil(张数/N)）
    applyImageRowWrap(window.__LUMIGATHER_IMAGES_PER_ROW);
  }

  /* ─── Breadcrumb (hierarchical navigation) ─── */
  /* ─── 面包屑：实现见 nav.js ─── */

  /* ─── Lightbox：实现见 lightbox.js ─── */

  /* ─── Events ─── */
  // “如果它已展开（是 ancestor），点击应该折叠它（而不是导航到它）。如果是未展开，点击就是展开它并导航到它”
  dirTree.addEventListener("click", e => {
    const target = /** @type {HTMLElement} */ (e.target);
    const item = /** @type {HTMLElement | null} */ (target.closest(".dir-item"));
    if (!item) return;
    const root = item.dataset.root;
    const path = item.dataset.path || "";
    const nodeKey = item.dataset.nodeKey || "";
    // 判断当前是否已展开（是 ancestor/active 且未被手动折叠）
    const isAncestor = !!path && (state.currentPath === path || (state.currentPath && state.currentPath.startsWith(path + "/")));
    const isExpanded = isAncestor && !state.collapsedTreeNodes.has(nodeKey);
    // 是否还有子节点：由目录树渲染时落到 data-has-kids 上（图标换 SVG 后没有字形可比较了）
    const hasKids = item.dataset.hasKids === "1";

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

  // ─── 语言切换 ───
  langBtn.addEventListener("click", () => {
    const next = state.lang === "en" ? "zh-CN" : "en";
    loadLang(next);
  });

  // 顶栏搜索：组件只派发 search-change（防抖 200ms），这里决定「搜」还是「清空」
  if (searchBar) {
    searchBar.addEventListener("search-change", (event) => {
      const detail = /** @type {CustomEvent<{ query?: string }>} */ (event).detail;
      const query = detail && detail.query;
      if (String(query || "").trim()) runSearch(query);
      else clearSearchResult();
    });
  }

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
    if ((/** @type {HTMLElement} */ (e.target)).closest("button")) return;   // 不拦截按钮点击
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

  /* ─── 侧栏 ☰：桌面折叠窄条 / 窄屏抽屉（两套语义不混，见 sidebar.css 的窄屏断点） ─── */
  const narrowScreen = window.matchMedia("(max-width: 640px)");
  /** 窄屏抽屉状态 → 折叠按钮箭头方向（展开时指左＝点击收起，收起时指右＝点击展开）。 */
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
      // 窄屏：侧栏是覆盖式抽屉，切 .open；不动 .app.collapsed（那是桌面折叠语义）
      if (dom.sidebar) dom.sidebar.classList.toggle("open");
      syncSidebarCaret();
      return;
    }
    app.classList.toggle("collapsed");
    collapseBtn.innerHTML = icon("caret", { rotate: app.classList.contains("collapsed") ? "right" : "left" });
  });

  // 跨断点时箭头语义会换（桌面看 .collapsed、窄屏看 .open），换完必须重算，
  // 否则从「窄屏抽屉关着（箭头指右）」切到桌面会出现「侧栏常驻但箭头指右」的矛盾状态。
  narrowScreen.addEventListener("change", () => {
    if (narrowScreen.matches) {
      syncSidebarCaret();
    } else {
      collapseBtn.innerHTML = icon("caret", { rotate: app.classList.contains("collapsed") ? "right" : "left" });
    }
  });
  // 首次加载：窄屏默认抽屉是收起的，箭头要指向「展开」方向；
  // 不做这次初始化会停在 HTML 里的默认值（指左）与实际状态矛盾。
  syncSidebarCaret();
  if (dom.drawerBackdrop) dom.drawerBackdrop.addEventListener("click", closeDrawers);
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeDrawers(); });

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

  /* ─── 设置面板（密码/标题/分类/目录/上传图/自动更新时间/保存）：实现见 settings.js ─── */

  // 密码组件（password-settings）自己做完校验与提交，这里只接它的结果：
  // 首次设置成功后服务端即要求登录，本机已是设置态 → 标记为已登录并刷新鉴权相关 UI。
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
  loginModal.addEventListener("click", e => { if (e.target === loginModal) closeLoginModal(); });
  loginPassword.addEventListener("keydown", e => { if (e.key === "Enter") doLogin(); });

  galleryTitleInput.addEventListener("input", e => {
    state.galleryTitle = (/** @type {HTMLInputElement} */ (e.target)).value;   // 清空 = 没设过 → 回退品牌链，不再写死 "Gallery"
    applyBrandText();
    applyTabMeta();
    saveSettings();
  });
  faviconInput.addEventListener("input", e => {
    state.favicon = (/** @type {HTMLInputElement} */ (e.target)).value || "";
    applyTabMeta();
    saveSettings();
  });

  /* ─── 添加分类 / 添加目录（本机目录浏览器）：实现见 settings.js ─── */
  document.getElementById("addCategoryBtn").addEventListener("click", () => openAddCategoryInline());
  document.getElementById("addDirBtn").addEventListener("click", () => openAddDirectoryBrowser());

  /* ─── 设置保存（防抖自动保存）：实现见 settings.js ─── */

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

  /* ─── 上传流程：实现见 upload.js ─── */

  /* ─── 卡片行预览滑动（“点开滑动确实实现了，但我其实想要的是没点开时那种的滑动”）
       在 dir-grid 上按住横向拖动 → 滚动行；轻点（无位移）→ 正常点开卡片 ─── */
  let gridDrag = null;
  let gridDragMoved = false;
  document.addEventListener("mousedown", e => {
    const target = /** @type {HTMLElement} */ (e.target);
    const grid = /** @type {HTMLElement | null} */ (target.closest(".dir-grid"));
    if (!grid) return;
    if (target.closest("button, input, a, label")) return;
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
