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
 * 依赖方向：data → state / dom / toast / i18n / dirtree / hooks。
 *   指纹判定不调 gallery.arrangeLayer()（那会每轮多跑两遍完整流程），改为本模块自算轻量摘要；
 *   gallery 因此不 import data，无环。
 */
import { state } from "./state.js";
import { dom } from "./dom.js";
import { showNotification } from "./toast.js";
import { t } from "./i18n.js";
import { renderDirTree } from "./dirtree.js";
import { requestRebuild } from "./hooks.js";

const ZIP_EXT_RE = /\.(zip|7z|rar)$/i;
let loadRunId = 0;

export async function loadUploaded() {
  try {
    const list = await window.API.apiGet('/uploaded');
    state.uploadedImages = Array.isArray(list) ? list : [];
  } catch (_) { state.uploadedImages = []; }
}

/** 上一次装载的映射结果索引：`path → 已映射对象`。下次装载时**未变化的图片直接复用同一个对象**，
 *  不再为每张图 new 一个（部署端 16 万张时实测 mapRawImages 单轮 ≈181ms，几乎全是对象分配 + spread 开销）。
 *  只在「配置根没变」时复用：`dirId/cat/rootPath` 都是从 state.directories 推出来的，目录配置一变就必须重算。 */
let mappedByPath = new Map();
let mappedDirectoriesSig = "";

/** 每个目录的直接图片数组（只存引用，不拷贝对象）：视图层按目录取数用，
 *  避免「为了算指纹/取当前层图片」而扫全量图片池。 */
let imagesByDir = new Map();

function directoriesSignature() {
  return state.directories.map(d => `${d.path}|${d.category}`).join("\u0001");
}

/** 从 state.apiImages 重建两份派生索引（O(n) 但只建 Map/数组条目，不分配图片对象） */
function rebuildImageIndexes() {
  mappedByPath = new Map();
  imagesByDir = new Map();
  for (const im of state.apiImages) {
    mappedByPath.set(im.path, im);
    const dir = im.rootPath ? (im.parentDir || "") : "";
    const bucket = imagesByDir.get(dir);
    if (bucket) bucket.push(im);
    else imagesByDir.set(dir, [im]);
  }
  mappedDirectoriesSig = directoriesSignature();
}

/** 取某目录的直接图片（返回内部数组，调用方不要就地改） */
export function directImagesInDir(dir) {
  return imagesByDir.get(dir) || [];
}

/** 把「路径 → 原始图片」映射成前端图片对象。
 *  prevIndex 缺省时用上一次装载的索引：命中（path/size/modified 都没变）就复用旧对象，
 *  其余照旧构造 —— 输出顺序、字段完全不变。 */
export function mapRawImages(rawMap) {
  const dirsSig = directoriesSignature();
  const reusable = dirsSig === mappedDirectoriesSig ? mappedByPath : null;
  const deepest = [...state.directories].sort((a, b) => b.path.length - a.path.length);
  const out = [];
  for (const [key, im] of rawMap) {
    const prev = reusable ? reusable.get(key) : null;
    if (prev && prev.path === im.path && prev.size === im.size && prev.modified === im.modified) {
      out.push(prev);       // 没变化：复用同一对象，零分配
      continue;
    }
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
    out.push({
      ...im,
      src:  window.API.apiUrl(im.url),
      rootPath,        // 所属配置根目录
      relPath,         // 相对根目录的完整相对路径（含文件名）
      parentDir,       // 相对根目录的父目录路径（"" 表示直接在根目录）
      cat:    d.category,
      dirId:  d.path,
      dirName: d.path.split("/").pop() || "Root",
      title: im.name.replace(/\.(jpg|jpeg|png|webp|gif)$/i, ""),
    });
  }
  return out;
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
  rebuildImageIndexes();   // 同步派生索引：下轮装载复用未变对象 + 视图层按目录取数（都不扫全量）
}

export async function loadAPIImages(onlyRoot, noCache) {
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

  /** 当前视图「可见内容」的轻量摘要。
   *  取代原先「为了比指纹而调两次 arrangeLayer()」的做法（那是每轮装载跑两遍完整流程：
   *  遍历整棵树 + 扫描全量图片池 + 建卡片对象 + 排序，163k 规模下是纯重复劳动）。
   *  这里只算两件事，且都不建卡片对象：
   *   ① 当前层的**直接子目录** `relPath:count`（count 用的是目录树里的聚合张数，
   *      与 arrangeLayer 里分组/叶卡最终取到的数字一致）；
   *   ② 当前层的**直接图片** `relPath`（用 applyImages 维护的 imagesByDir 索引，只取一个目录的桶，
   *      顺序仍是 apiImages 原序；分类/根/搜索过滤条件与 arrangeLayer 完全一致）。
   *  排序不参与摘要内容（两串都按字典序归一），但排序字段/方向单独计入末尾 ——
   *  这样「换排序」仍然会判定为「变了」，与旧指纹的判定等价。 */
  function scopeFingerprint() {
    try {
      const baseRel = state.currentPath || "";
      const prefix = baseRel ? baseRel + "/" : "";
      const searchLower = state.searchQuery ? state.searchQuery.toLowerCase() : "";
      const dirKeys = [];
      for (const [root, tree] of state.dirTreeByRoot) {
        if (state.activeDir && root !== state.activeDir) continue;
        for (const e of tree.values()) {
          if (baseRel && !e.relPath.startsWith(prefix)) continue;
          const rest = baseRel ? e.relPath.slice(prefix.length) : e.relPath;
          if (!rest || rest.includes("/")) continue;      // 只要当前层的直接子目录
          dirKeys.push(`${e.relPath}:${e.count || 0}`);
        }
      }
      dirKeys.sort();
      const imgKeys = [];
      for (const p of directImagesInDir(baseRel)) {
        const root = p.rootPath || p.dirId || "Uploaded";
        if (state.activeFilter !== "all" && p.cat !== state.activeFilter) continue;
        if (p.rootPath && state.activeDir && root !== state.activeDir) continue;
        if (searchLower && !(p.title || p.name || "").toLowerCase().includes(searchLower)) continue;
        imgKeys.push(p.relPath || p.path);
      }
      const order = state.sortOrder || state.sortBy || "";
      return `${dirKeys.join(",")}|${imgKeys.join(",")}|${state.activeFilter}|${state.activeDir}|${baseRel}|${state.sortBy}|${order}`;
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

/** 同一目录的压缩包扫描**在途时复用同一个 Promise**：一次渲染里可能被调用多次，
 *  不去重就会打多条完全相同的 /zip/scan。注意这不是结果缓存 —— 请求一结束就从表里删掉，
 *  下次渲染照常重新扫（外部文件变动仍靠手动刷新感知，不引入 TTL）。 */
const zipScansInFlight = new Map();

/** 当前目录下 zip/7z/rar 扫描（无压缩包时返回空数组，不抛错） */
export function scanZipsInDir(absDir) {
  const inFlight = zipScansInFlight.get(absDir);
  if (inFlight) return inFlight;
  const task = window.API.apiGet(`/zip/scan?dir=${encodeURIComponent(absDir)}`)
    .then(j => (j && j.zips) || [])
    .catch(() => [])
    .then(zips => {
      zipScansInFlight.delete(absDir);   // 落地即释放，只做"同时只有一个在飞"
      return zips;
    });
  zipScansInFlight.set(absDir, task);
  return task;
}

/** 压缩包内单图地址 */
export function zipImgUrl(zipPath, fileName) {
  return `${window.API.apiUrl(`/api/zip/img?path=${encodeURIComponent(zipPath)}&file=${encodeURIComponent(fileName)}`)}`;
}

export { ZIP_EXT_RE };
