/* 数据装载：把服务端扫描结果映射成前端图片对象、合并目录树、两步加载与竞态守卫。
 *
 * 两步加载（设计约定：当前目录优先，其余随后补齐）：
 *   第一步：只取「当前正在看的那个目录」这一层（recursive=false）＋ 各配置根的根层
 *           —— 服务端只做一次 readdir，毫秒级返回 ⇒ 首屏立刻出图，不必等整棵子树；
 *   第二步：再对全部配置根取全量（recursive=true，走按目录索引），并对第一步已单独取过的
 *           当前目录子树传 skip ⇒ 两个请求合计仍是一次完整遍历（总耗时≈一次请求）。
 * 竞态守卫 loadRunId：两步期间若用户又触发一次加载（切目录/刷新/上传），旧一轮结果直接丢弃，
 *   避免「慢的全量结果盖掉新的当前目录结果」。
 * 合并而非替换：第二步带 skip 时不会返回第一步那棵子树，必须与第一步结果求并集，
 *   否则当前目录那部分会被抹掉（表现为第二次渲染把已显示的图片变空）。
 *
 * 依赖方向：data → state / dom / toast / i18n / dirtree / gallery / hooks。
 *   gallery 不 import data（arrangeLayer 是纯派生函数），因此无环。
 */
import { state } from "./state.js";
import { dom } from "./dom.js";
import { showNotification } from "./toast.js";
import { t } from "./i18n.js";
import { renderDirTree } from "./dirtree.js";
import { arrangeLayer } from "./gallery.js";
import { requestRebuild } from "./hooks.js";

const ZIP_EXT_RE = /\.(zip|7z|rar)$/i;
let loadRunId = 0;
// 当前 state.dirTreeByRoot 是按哪个 sort 键建的（排序变了要整棵树重建，见 loadAPIImages）
let dirTreeSortKey = null;

export async function loadUploaded() {
  try {
    const list = await window.API.apiGet('/uploaded');
    state.uploadedImages = Array.isArray(list) ? list : [];
  } catch (_) { state.uploadedImages = []; }
}

/** 把「路径 → 原始图片」映射成前端图片对象 */
export function mapRawImages(rawMap) {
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
export function mergeDirTree(root, baseRel, dirs) {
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

/** onlyRoot 时只替换该 root 的图片，否则整体替换 */
export function applyImages(mapped, onlyRoot) {
  if (onlyRoot) {
    state.apiImages = [...state.apiImages.filter(x => x.rootPath !== onlyRoot), ...mapped];
  } else {
    state.apiImages = mapped;
  }
}

export async function loadAPIImages(onlyRoot, noCache) {
  if (state.loading) return;
  state.loading = true;
  const runId = ++loadRunId;
  // 目录树是 Map(relPath → 节点)，Map 会**保持首次写入顺序** —— 换了排序再 merge 进同一棵树，
  // 顺序仍是上一次 sort 的（表现为「切排序后目录顺序没变」）。所以排序变了就整棵树重建。
  if (!onlyRoot && dirTreeSortKey !== state.sortBy) {
    state.dirTreeByRoot.clear();
    dirTreeSortKey = state.sortBy;
  }
  const targets = onlyRoot
    ? state.directories.filter(d => d.path === onlyRoot)
    : state.directories;

  /** 取一层：root 指定根，path 指定相对子路径（空=根层），recursive 决定是否整棵
   *  skipRel：本次**不下钻**的相对子树（第二步整根取数时跳过第一步已取过的当前目录，
   *           保证两个请求合计仍是一次完整遍历 —— 总耗时≈原来一次请求，不额外增加） */
  async function fetchLayer(dir, relPath, recursive, skipRel) {
    try {
      // sort 随请求下发：目录顺序（递归请求的 dirs）由服务端按 sort 参数排好，前端不再本地排序。
      // 切排序时要重新请求一次（见 main.js 的排序按钮绑定），否则内存里还是上次的顺序。
      const qs = `/images?root=${encodeURIComponent(dir.path)}`
        + (relPath ? `&path=${encodeURIComponent(relPath)}` : '')
        + (recursive ? '&recursive=true' : '')
        + (skipRel ? `&skip=${encodeURIComponent(skipRel)}` : '')
        + (noCache ? '&noCache=true' : '')
        + `&sort=${encodeURIComponent(state.sortBy || "name")}`;
      return await window.API.apiGet(qs);
    } catch (e) {
      console.warn(`Failed to load ${dir.path}:`, e.message);
      return null;
    }
  }

  // ── 第一步：只取「当前所在的这一层」⇒ 立刻出图 ──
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
  requestRebuild();                                     // 首屏：当前这一层先出来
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
  const step1Rel = (state.activeDir && !onlyRoot) ? (state.currentPath || "") : "";
  const fullMap = new Map();
  const results = await Promise.all(targets.map(dir =>
    fetchLayer(dir, "", true, (step1Rel && dir.path === state.activeDir) ? step1Rel : "")));
  if (runId !== loadRunId) return;                       // 同上
  targets.forEach((dir, i) => { if (results[i]) mergeDirTree(dir.path, "", results[i].dirs); });
  // 第二步带 skip 时不会返回第一步那棵子树，所以必须与第一步的结果求并集（不能整份替换）
  const mergedMap = new Map(firstMap);
  for (const imgData of results) {
    if (!imgData) continue;
    for (const im of (imgData.images || [])) mergedMap.set(im.path, im);
  }
  applyImages(mapRawImages(mergedMap), onlyRoot);

  state.loading = false;
  showNotification(t("loadedImages", { n: state.apiImages.length }), "success");
  // ┌─ 增量合并：可见内容没变就不重建 DOM；确实变了才重建，并保住滚动位置 ────────────────
  // │ 为什么：重建画廊（gallery.innerHTML = "" 后重铺全部卡片）会把滚动位置重置到顶部。
  // │   第二步全量数据到达时如果无条件重建，用户正在往下滚看的内容就会被弹回顶部。
  // │ 判据：第一步渲染后取一次可见指纹（scopeFingerprint），第二步合并后再取一次 ——
  // │   相同 ⇒ 完全不重建 DOM（只刷侧栏目录树）；不同 ⇒ 重建，但记录并恢复 scrollTop
  // │   （懒加载布局稳定后再用 rAF 校正一次）。
  // │ 同源约束：toggleFavorite 末尾只做就地角标更新、不整体重建（见 favorites.js）。
  // └────────────────────────────────────────────────────────────────────────────
  state.layerLoaded = true;   // 数据已合并进内存：此后 arrangeLayer() 的「空」才是真的空
  const afterFp = scopeFingerprint();
  if (afterFp === firstFp) {
    // 可见内容没变（典型：停在某个目录里，第二步补的是其它目录/更深层的图，当前视图用不到）
    // ⇒ 不重建画廊 DOM：零重画、零闪烁、滚动位置不动；只刷新侧栏目录树（不碰画廊）
    try { renderDirTree(); } catch (_) { /* 侧栏刷新失败不影响浏览 */ }
  } else {
    // 可见内容确实变了（典型：停在「全部」或某层的聚合数变化）⇒ 该重建，但保住滚动位置
    const keepTop = dom.gallery.scrollTop;
    requestRebuild();
    dom.gallery.scrollTop = keepTop;
    requestAnimationFrame(() => { dom.gallery.scrollTop = keepTop; });   // 懒加载布局稳定后再校正一次
  }
}

/** 当前目录下 zip/7z/rar 扫描（无压缩包时返回空数组，不抛错） */
export function scanZipsInDir(absDir) {
  return window.API.apiGet(`/zip/scan?dir=${encodeURIComponent(absDir)}`)
    .then(j => (j && j.zips) || [])
    .catch(() => []);
}

/** 压缩包内单图地址 */
export function zipImgUrl(zipPath, fileName) {
  return `${window.API.apiUrl(`/api/zip/img?path=${encodeURIComponent(zipPath)}&file=${encodeURIComponent(fileName)}`)}`;
}

export { ZIP_EXT_RE };
