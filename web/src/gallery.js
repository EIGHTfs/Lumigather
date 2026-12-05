/* 画廊卡片编排：当前层派生（子目录/图片/分组/折叠链）、卡片构造、每行 N 张切块。
 *
 * 职责边界：这里只做**展示编排**，不产生目录事实。目录事实来自服务端
 * （state.dirTreeByRoot，由 /api/images?recursive=true 的 dirs 字段合并而来），
 * 图片事实来自 state.apiImages / state.userImages。
 *
 * 编排规则：有子文件夹 → 分组（foldChain 逐层收拢）；无子文件夹 → 拍平图片；
 * 分组自身有直图时插一个「(直接图片)」叶子项，保证直图不丢。
 *
 * 依赖方向：gallery → state / util / i18n / lightbox。data.js 会 import 本模块的 arrangeLayer
 * 做「可见内容指纹」，因此本模块**不得**反向 import data（否则成环）。
 */
import { state } from "./state.js";
import { escapeHTML } from "./util.js";
import { t } from "./i18n.js";
import { openLightbox } from "./lightbox.js";

/** 按当前分类/目录/搜索词过滤图片池 */
export function getFiltered() {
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

/** 当前文件夹的内容：直接子文件夹（分组/折叠后）+ 直接图片 */
/* dsh-skip-func-length：既有渲染主流程，拆分易引入独立回归，待独立重构 */
export function arrangeLayer() { // dsh-skip-complexity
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

  // 变换：有子文件夹 → foldChain 分组；无子文件夹 → 保留原样（叶子/空目录）。
  // 判据只看 kids 是否存在：有直图也必须走分组，否则直图会把「本应成组的多层目录」拍平。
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

/** 卡片构造（图片/GIF/压缩包内图统一）；opts: { dir, zipName, noGif } */
export function makeCard(p, opts = {}) {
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
  // 已收藏的图片显示 ❤️ 角标（收藏视图里也是这些卡片平铺）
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
/** 每行图片数量：把每个图片行容器 `.dir-grid` 的子卡片按 N 张切块，包进 `.dir-rows`（竖向多行）。
 *  为什么放在重建末尾做一次后处理：图片行有多个生成点（叶子文件夹/分组/当前文件夹/压缩包分组…），
 *  统一后处理可一次覆盖全部，且不动任何卡片尺寸语义（卡片样式与尺寸完全不变，只是分行）。
 *  N 由服务端下发（.env LUMIGATHER_IMAGES_PER_ROW），前端不硬编码；不足一行时原样不动。 */
export function applyImageRowWrap(perRow) {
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
