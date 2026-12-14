// ============================================================
// 拾光集 - 浏览类路由（目录/图片/媒体）
//   GET /api/directories  顶层目录列表
//   GET /api/images       某目录图片（支持 recursive 递归 + 扫描缓存）
//   GET /api/dir          按需加载单层目录（优先命中递归缓存）
//   GET /api/media        按绝对路径输出图片
// ============================================================
"use strict";

const fs = require("fs");
const path = require("path");

const { jsonRes, streamFile, formatSize } = require("../lib/util");
const { readDimensions } = require("../lib/image-dimensions");
const { readDimensionsCached } = require("../lib/image-dimensions-cache");
const { queryRoot, resolveFsRoot, resolveFsRoots, isWithinAnyRoot, browseRoot, getExcludeDirs, isExcludedDirName, loadConfig } = require("../lib/config");

// 图片响应缓存时长（秒）——走配置 mediaCacheMaxAge（不硬编码）。
// 只在首次请求时读一次配置并缓存住，避免每张图片都读配置文件（保持零新增 IO）。
let MEDIA_MAX_AGE;
function mediaMaxAge() {
  if (MEDIA_MAX_AGE === undefined) {
    try {
      const v = loadConfig().mediaCacheMaxAge;
      MEDIA_MAX_AGE = typeof v === "number" && v >= 0 ? v : null; // null ⇒ 交给 streamFile 默认值
    } catch (_) {
      MEDIA_MAX_AGE = null;
    }
  }
  return MEDIA_MAX_AGE === null ? undefined : MEDIA_MAX_AGE;
}
const {
  IMG_EXT_RE,
  IMAGE_SCAN_CACHE,
  IMAGE_PROBE_INTERVAL,
  statMtime,
  scanCacheStillValid,
} = require("../lib/scan");

// GET /api/directories
// opts.authed=true（已登录：设置页「添加图片目录」的目录浏览器）→ 允许向上浏览到浏览天花板（browseRoot）；
// 未登录 → 维持原行为（限制在已配置目录的公共前缀内），不扩大未登录者的暴露面。
// 返回 { root, items, limit, clamped, canUp }：
//   clamped=请求越界被钳回（前端提示「已到最上层」）；canUp=还有上一级可去。
function apiDirectories(query, res, opts) {
  // 2026-10-14 黑名单模式：命中黑名单的请求**明确拒绝（403）**，不再静默退回默认根
  // ——旧行为会把默认根的内容列出来（跨卷时默认根曾退化为 /，等于把整个文件系统列给未登录者）。
  if (query && query.root && require("../lib/config").isBlockedPath(String(query.root))) {
    return jsonRes(res, 403, { error: "blocked-by-blacklist", root: "", items: [], limit: "", clamped: true });
  }
  const authed = !!(opts && opts.authed);
  const picked = authed
    ? browseRoot(query)
    : { root: queryRoot(query), limit: resolveFsRoot(), clamped: false };
  const root = picked.root;
  try {
    const exclude = getExcludeDirs();
    const items = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !exclude.has(d.name) && !isExcludedDirName(d.name))
      .map((d) => d.name)
      .sort();
    const parent = path.dirname(root);
    jsonRes(res, 200, {
      root,
      items,
      limit: picked.limit,
      clamped: picked.clamped,
      canUp: parent !== root,   // 到文件系统根时 parent===root，没有上一级
    });
  } catch (e) {
    jsonRes(res, 500, { error: e.message });
  }
}

// GET /api/images?root=&path=&recursive=false&noCache=
/**
 * 该路径是否落在某个**已配置**目录下（含配置目录自身）。
 *
 * 只服务配置过的目录是刻意设计：早期让未匹配路径落到 uncategorized 兜底桶，
 * 于是从图库根开始递归扫描一切 —— 实测该分片达 313MB / 13.3 万个目录 / 约百万文件条目，
 * 且超出内存缓存上限后每次请求都要全量重读那份 JSONL，同步 IO 把 Node 单线程事件循环堵死
 *（表现为端口在监听但所有请求超时）。用户没把某目录加进配置，就是不需要它。
 *
 * 判定口径：配置目录本身、以及它的子路径算「已配置」；父路径（如图库根）算未配置。
 */
function resolveConfiguredCategory(searchPath) {
  const dirsCfg = (loadConfig() || {}).directories || [];
  for (const d of dirsCfg) {
    const configuredPath = d && d.path ? path.resolve(String(d.path)) : null;
    if (configuredPath && (searchPath === configuredPath || searchPath.startsWith(configuredPath + path.sep))) {
      return { configured: true, category: d.category || "uncategorized" };
    }
  }
  return { configured: false, category: null };
}

/**
 * 从一批图片聚合出「子目录结构」：服务端给出目录事实，前端不再从图片路径推导。
 * 字段与 /api/dir 的 subdirs 保持同名同义：name / relPath（相对 root）/ count（含后代）/ mtime / hasSub。
 * @param {Array<{path:string, modified?:string}>} files 本次返回的图片
 * @param {string} rootPath 配置根绝对路径
 */
function buildDirTree(files, rootPath) {
  const prefix = rootPath.endsWith("/") ? rootPath : rootPath + "/";
  const map = new Map();
  const ensure = (rel) => {
    let e = map.get(rel);
    if (!e) {
      const segs = rel.split("/");
      e = { name: segs[segs.length - 1], relPath: rel, count: 0, mtime: 0, hasSub: false };
      map.set(rel, e);
    }
    return e;
  };
  for (const f of files) {
    const fullPath = String(f.path || "");
    if (!fullPath.startsWith(prefix)) continue;
    const rel = fullPath.slice(prefix.length);
    const slash = rel.lastIndexOf("/");
    if (slash <= 0) continue;                    // 直接位于根层的图片：不产生子目录
    const segs = rel.slice(0, slash).split("/");
    for (let i = 1; i <= segs.length; i++) {
      const entry = ensure(segs.slice(0, i).join("/"));
      entry.count++;
      const mtime = f.modified ? new Date(f.modified).getTime() : 0;
      if (mtime > entry.mtime) entry.mtime = mtime;
      if (i < segs.length) entry.hasSub = true;
    }
  }
  return Array.from(map.values());
}

async function apiImages(query, res) {
  // 2026-10-14 黑名单模式：命中黑名单的请求**在读盘前**直接 403（避免既越权又触发扫描）
  if (query && query.root && require("../lib/config").isBlockedPath(String(query.root))) {
    return jsonRes(res, 403, { error: "blocked-by-blacklist", path: "", count: 0, images: [] });
  }
  const root = queryRoot(query);
  const relativePath = query.path || "";
  const recursive = query.recursive === "true";
  const searchPath = path.join(root, relativePath);

  try {
    if (!fs.existsSync(searchPath)) {
      return jsonRes(res, 200, { path: searchPath, count: 0, images: [] });
    }

    // 只服务配置过的目录：不在 directories[] 任何路径下的请求一律返回空，不扫描、不建索引。
    //
    // 早期设计让未匹配路径落到 uncategorized 兜底桶，于是从图库根开始递归扫描一切 ——
    // 实测 uncategorized 索引达 313MB / 13.3 万个目录 / 约百万文件条目，且超出内存缓存上限后
    // 每次请求都要全量重读那份 JSONL，同步 IO 把 Node 单线程事件循环堵死（端口在听但全部超时）。
    // 用户没有把某个目录加进配置，就是不需要它，不该替用户扫。
    //
    // 判定口径：配置目录本身、以及它的子路径算「已配置」；父路径（如图库根）算未配置。
    // 前端「全部」视图是遍历各配置根、不请求根目录，因此不受本改动影响。
    const configured = resolveConfiguredCategory(searchPath);
    if (!configured.configured) {
      return jsonRes(res, 200, {
        path: searchPath,
        count: 0,
        images: [],
        unconfigured: true,
      });
    }
    const categoryForPath = configured.category;

    let files = [];

    if (recursive) {
      // 2026-10-14：取数改走**按需索引**（index-store.walkWithIndex）——
      //   · 每个目录先查索引：目录 mtime 未变 ⇒ 直接复用（不读盘）；变化过才单层重扫并回写该段
      //   · 产出与 server/lib/scan.js::recursiveScanAll **逐项同序**（已在「文件/子目录交错」夹具上逐项比对通过），
      //     故前端渲染结果不变（这是本改造的硬约束）
      //   · noCache 语义保留：跳过外层进程内缓存标记，重新走一次索引（索引内部仍按 mtime 判命中）
      const noCache = query.noCache === "true";
      const idx = require("../lib/index-store");
      // 所属分类已在上面统一解析（未配置的路径不会走到这里）
      // skip：本次不下钻的相对子树（前端两步加载用）——第一步已单独取过它，第二步整根请求跳过它，
      //   于是「两个请求合计 = 一次完整遍历」，总耗时≈原来的一次请求，而当前目录提前到手。
      const skipRel = query.skip ? String(query.skip) : "";
      const skipDirs = skipRel ? [path.join(searchPath, skipRel)] : [];
      const sc = await idx.walkWithIndex(categoryForPath, searchPath, {
        excludeDirs: Array.from(getExcludeDirs()),
        skipDirs,
      });
      files = sc.images;
      // 只有「完整遍历」才写进程内缓存。
      // 带 skip 的请求是两步加载的第二步：它按设计**不包含**被跳过的子树，
      // 若把这种残缺结果写进缓存，后续任何读缓存的请求（尤其是 /api/dir 从这里反推子目录）
      // 都会永远看不到那棵子树 —— 表现为「某个文件夹不显示，刷新无效，进出一次才恢复」，
      // 而且因为缓存是进程级共享的，一个客户端的分步加载会污染另一个客户端看到的数据。
      if (!skipDirs.length) {
        IMAGE_SCAN_CACHE.set(searchPath, {
          searchPath,
          images: files,
          // 用本次遍历确认过的真实目录 mtime：空 Map 会让 scanCacheStillValid 只查根目录，
          // 子目录的变化永远发现不了
          dirMtimes: sc.dirMtimes,
          ts: Date.now(),
          probedAt: Date.now(),
          viaIndex: true,
          noCache,
        });
      }
    } else {
      const entries = fs.readdirSync(searchPath, { withFileTypes: true });
      for (const d of entries) {
        if (/\.(jpg|jpeg|png|webp|gif)$/i.test(d.name)) {
          try {
            const fullPath = path.join(searchPath, d.name);
            const stat = fs.statSync(fullPath);
            files.push({
              name: d.name,
              path: fullPath,
              url: `/api/media?file=${encodeURIComponent(fullPath)}`,
              size: formatSize(stat.size),
              modified: stat.mtime.toISOString(),
            });
          } catch (e) {
            /* 扫描期文件变动，跳过 */
          }
        }
      }
    }

    // 可选分页：不传 limit（或非法 / ≤0）⇒ 全量返回，与引入分页前**完全一致**（向后兼容）。
    // count 保持「总数」语义不变；本页实际返回数量另给 returned。
    // 新增的 total/offset/limit/returned 都是附加字段，既有调用方忽略即可，不会破坏。
    const paginate = require("../lib/paginate");
    const paging = paginate.resolvePaging(query);
    const total = files.length;
    const pageImages = paginate.slicePage(files, paging);

    jsonRes(res, 200, {
      path: searchPath,
      root,
      recursive,
      count: total,
      total,
      offset: paging.offset,
      limit: paging.limit,
      returned: pageImages.length,
      images: pageImages,
      // 子目录结构（仅递归请求）：前端目录树/分组直接用它，不再本地从图片路径推导
      dirs: recursive ? buildDirTree(files, searchPath) : [],
    });
  } catch (e) {
    jsonRes(res, 500, { error: e.message, images: [] });
  }
}

// 从递归缓存里取「指定层」的直接图片与该层子目录（含深层时只取第一段）。
// 从 apiDir 抽出：纯数据筛选，便于单测与复用。
function collectFromCache(allImages, relativePath, prefix, root) {
  const subdirs = [];
  const images = [];
  const seen = new Set();
  const rootPrefix = root + "/";
  for (const im of allImages) {
    if (!im.path.startsWith(rootPrefix)) continue;
    const rel = im.path.slice(root.length + 1);
    const slash = rel.lastIndexOf("/");
    const dir = slash > 0 ? rel.slice(0, slash) : "";
    if (dir === relativePath) {
      images.push(im);
      continue;
    }
    if (relativePath) {
      if (!dir.startsWith(prefix)) continue;
      const rest = dir.slice(prefix.length);
      const seg = rest.includes("/") ? rest.slice(0, rest.indexOf("/")) : rest;
      if (seg && !seen.has(seg)) {
        seen.add(seg);
        const subRel = prefix + seg;
        subdirs.push({ name: seg, relPath: subRel, root, sig: statMtime(path.join(root, subRel)) });
      }
    } else if (dir) {
      const seg = dir.includes("/") ? dir.slice(0, dir.indexOf("/")) : dir;
      if (seg && !seen.has(seg)) {
        seen.add(seg);
        subdirs.push({ name: seg, relPath: seg, root, sig: statMtime(path.join(root, seg)) });
      }
    }
  }
  return { subdirs, images };
}

// 统计每个子目录的图片数 / mtime / 是否含子目录 / 叶子目录直图。
// 从 apiDir 的缓存分支抽出：这段是纯计算，与「取哪层目录」的流程无关。
function annotateSubdirStats(subdirs, allImages, root) {
  const rootPrefix = root + "/";
  for (const sd of subdirs) {
    let count = 0;
    let maxMtime = 0;
    let hasSub = false;
    const leafImgs = [];
    const sdPrefix = sd.relPath + "/";
    for (const im of allImages) {
      if (!im.path.startsWith(rootPrefix)) continue;
      const rel = im.path.slice(root.length + 1);
      const slash = rel.lastIndexOf("/");
      const dir = slash > 0 ? rel.slice(0, slash) : "";
      if (dir === sd.relPath || dir.startsWith(sdPrefix)) {
        count++;
        const mt = im.modified ? new Date(im.modified).getTime() : 0;
        if (mt > maxMtime) maxMtime = mt;
        if (dir === sd.relPath) leafImgs.push(im);
      }
      if (dir.startsWith(sdPrefix)) hasSub = true;
    }
    sd.count = count;
    sd.mtime = maxMtime;
    sd.hasSub = hasSub;
    if (!hasSub) sd.leafImages = leafImgs;
  }
}

// 单层扫描（无递归缓存时的回落路径）：只读该层，不回传深层。
// 子目录 count/mtime 置为「未知」(-1 / 0)，hasSub 假定为 true——前端据此按需再拉。
function scanOneLevel(searchPath, relativePath, root) {
  const subdirs = [];
  const images = [];
  const exclude = getExcludeDirs();
  let entries;
  try {
    entries = fs.readdirSync(searchPath, { withFileTypes: true });
  } catch (_) {
    entries = [];
  }
  for (const e of entries) {
    const full = path.join(searchPath, e.name);
    if (e.isDirectory() && (exclude.has(e.name) || isExcludedDirName(e.name))) continue; // 排除 @eaDir 等系统目录
    if (e.isDirectory()) {
      const rel = relativePath ? relativePath + "/" + e.name : e.name;
      subdirs.push({ name: e.name, relPath: rel, root, sig: statMtime(full) });
    } else if (IMG_EXT_RE.test(e.name)) {
      try {
        const st = fs.statSync(full);
        // 尺寸：额外一次 open + 读文件头（最多 128KB）。这是本函数相对旧实现新增的唯一 IO，
        // 读不出来（坏图/不支持的格式）就是 null，不影响该条目本身。
        const dimensions = readDimensions(full);
        images.push({
          name: e.name,
          path: full,
          url: `/api/media?file=${encodeURIComponent(full)}`,
          size: formatSize(st.size),
          modified: st.mtime.toISOString(),
          width: dimensions ? dimensions.width : null,
          height: dimensions ? dimensions.height : null,
        });
      } catch (_) {
        /* 单文件 stat 失败，跳过 */
      }
    }
  }
  for (const sd of subdirs) {
    sd.count = -1;
    sd.mtime = 0;
    sd.hasSub = true;
  }
  return { subdirs, images };
}

// GET /api/dir?root=&path= — 按需加载单层目录内容
// 思路：不再前端全量递归拉；访问哪个目录就返回哪层，从递归缓存秒取，无缓存则单层扫
async function apiDir(query, res) {
  const root = queryRoot(query);
  const relativePath = query.path || "";
  const searchPath = path.join(root, relativePath);

  try {
    if (!fs.existsSync(searchPath)) {
      return jsonRes(res, 200, { root, path: relativePath, subdirs: [], images: [], sig: 0 });
    }

    // 未配置的目录不浏览、不扫描（见 resolveConfiguredCategory 的说明）。
    // 返回空而不是 404：前端拿到空列表即可，不必区分「不存在」与「未配置」；
    // unconfigured 标记供排查用。
    if (!resolveConfiguredCategory(searchPath).configured) {
      return jsonRes(res, 200, {
        root,
        path: relativePath,
        subdirs: [],
        images: [],
        sig: 0,
        unconfigured: true,
      });
    }

    const dirMtime = statMtime(searchPath);
    const prefix = relativePath ? relativePath + "/" : "";

    // 优先从递归扫描缓存取（秒级，无需再扫）
    const cached = IMAGE_SCAN_CACHE.get(root);
    if (cached && scanCacheStillValid(cached)) {
      cached.probedAt = Date.now();
      const { subdirs, images } = collectFromCache(cached.images, relativePath, prefix, root);
      annotateSubdirStats(subdirs, cached.images, root);
      return jsonRes(res, 200, { root, path: relativePath, subdirs, images, sig: dirMtime });
    }

    // 无递归缓存：单层扫描
    const { subdirs, images } = scanOneLevel(searchPath, relativePath, root);
    jsonRes(res, 200, { root, path: relativePath, subdirs, images, sig: dirMtime });
  } catch (e) {
    jsonRes(res, 500, { error: e.message, subdirs: [], images: [] });
  }
}

/**
 * 允许通过 /api/media 读取的根目录。
 *
 * 覆盖两类来源：
 *   ① 所有配置的 fsRoot（目录浏览的图都在这里：索引/扫描/浏览接口拼的地址指向它）
 *   ② `<数据根>/uploads`（游客上传落盘的目录，upload.js 用的就是它）
 *
 * **两边都做 realpath** 再返回：挂在 NAS 上的这些根路径本身常常就是符号链接，
 * 只解析请求端、不解析根，会导致前缀比不中 → 正常图片全部 403（比原来的 bug 更糟）。
 */
function mediaRoots() {
  const candidates = [];
  try {
    candidates.push(...resolveFsRoots());
  } catch (_) {
    /* 配置读不出来就当没有任何根，下面会一律拒绝 */
  }
  try {
    candidates.push(path.join(require("../lib/paths").dataRoot(), "uploads"));
  } catch (_) {
    /* 数据根拿不到就跳过 uploads 这一条 */
  }

  return candidates
    .filter((root) => {
      try { return !!root && fs.existsSync(root); } catch (_) { return false; }
    })
    .map((root) => {
      // 根解析失败就退回字面路径 —— 至少不比"完全不解析"更严
      try { return fs.realpathSync(root); } catch (_) { return path.resolve(root); }
    });
}

/**
 * 把请求路径解析成真实路径，并判断是否落在白名单内。
 *
 * @returns {string|null} 允许时返回 **realpath 后的路径**（后续 stat/流式读取都用它）；越界返回 null
 *
 * 为什么先 realpath 再判断：只做字符串前缀比较挡不住两种逃逸 ——
 *   · `..`（可能在 resolve 后被绕过）
 *   · symlink 指向根外（字面路径在根内、真实文件在根外）
 */
function resolveAllowedMediaPath(requestedPath) {
  let realPath;
  try {
    realPath = fs.realpathSync(requestedPath);
  } catch (_) {
    return null;   // 不存在或坏链接：交给上层按 404 处理
  }
  const roots = mediaRoots();
  if (!roots.length) return null;   // 一个根都没配：一律拒绝（安全优先）
  return isWithinAnyRoot(realPath, roots) ? realPath : null;
}

// GET /api/media?file= — 按路径输出图片
function apiMedia(query, res, reqHeaders) {
  const filePath = query.file ? decodeURIComponent(query.file) : "";
  // 不存在 → 404（与旧行为一致）；存在但越界 → 403（语义是"拒绝"，不是"没有"）
  if (!filePath || !fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  // 路径白名单：原来只 existsSync 就返回，等于可读服务器任意文件。
  // 现在只允许 fsRoot 与 <数据根>/uploads 内的文件，先 realpath 再判断（挡 .. 与 symlink 两种逃逸）。
  const allowedPath = resolveAllowedMediaPath(filePath);
  if (!allowedPath) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }
  // 像素尺寸随图返回：客户端从任何来源（收藏 / 上传 / 压缩包）打开都能显示尺寸，
  // 不必依赖只有 /api/images 才有的索引字段。
  // 读不出来（非图片 / 损坏 / 无权限）就**不带头**，图片照常返回 —— 绝不能因此 404 或断流。
  const headers = {};
  try {
    let mtimeMs = null;
    try { mtimeMs = fs.statSync(allowedPath).mtimeMs; } catch (_) { mtimeMs = null; }
    const dimensions = readDimensionsCached(allowedPath, mtimeMs);
    if (dimensions) {
      headers["X-Image-Width"] = String(dimensions.width);
      headers["X-Image-Height"] = String(dimensions.height);
    }
  } catch (_) {
    /* 尺寸只是附加信息，任何异常都吞掉 */
  }

  // 2026-10-14：带上请求头以支持条件请求（If-None-Match / If-Modified-Since ⇒ 304 零字节）；
  // 缓存时长优先取配置 mediaCacheMaxAge（不硬编码），读不到则由 streamFile 兜底。
  // headers 同时在 200 与 304 两条路径上生效（streamFile 内部两处都合并 extraHeaders）。
  streamFile(res, allowedPath, { reqHeaders: reqHeaders || {}, maxAge: mediaMaxAge(), headers });
}

module.exports = { apiDirectories, apiImages, apiDir, apiMedia, resolveAllowedMediaPath, mediaRoots };
