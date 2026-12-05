// ============================================================
// 拾光集 - 收藏路由
// 收藏功能：预设不可删改的收藏分类，收藏的图片在其中平铺。
//   权限上读开放、写需登录（游客可看，登录用户可点收藏）。
//   GET    /api/favorites  列表（游客可看）
//   POST   /api/favorites  添加（需登录）
//   DELETE /api/favorites  移除（需登录）
// ============================================================
"use strict";

const fs = require("fs");
const path = require("path");

const { jsonRes, readJsonBody } = require("../lib/util");
const { readDimensions } = require("../lib/image-dimensions");

const FAV_FILE = path.join(__dirname, "..", "favorites.json");

function loadFavorites() {
  try {
    const raw = JSON.parse(fs.readFileSync(FAV_FILE, "utf8"));
    return Array.isArray(raw) ? raw : [];
  } catch (_) {
    return [];
  }
}

function saveFavorites(arr) {
  fs.writeFileSync(FAV_FILE, JSON.stringify(arr, null, 2), "utf8");
}

// ── 收藏记录的「尺寸」（宽×高像素）──
// 两个来源，缺一不可：
//   ① 写入侧：客户端收藏时带上 width/height（来自 /api/images 的 width/height）；
//   ② 补齐侧：老记录没有这两个字段 —— 读列表时按 src 指向的本地文件补一次。
//      只读文件头（readDimensions 最多读 128KB），结果进**内存**缓存，不回写数据文件：
//      GET 不该产生写副作用（并发下会和 POST/DELETE 抢写 favorites.json）。
// zip 内图（/api/zip/img?path=&file=）要解包才有尺寸，这类直接留空，不在此处做昂贵操作。
const dimensionCache = new Map();   // 绝对路径 -> {width,height} | null

/** 从收藏 src 反解出本地绝对路径（不是本地文件则返回 null） */
function localPathFromSrc(src) {
  if (typeof src !== "string" || !src) return null;
  if (/\/api\/zip\/img/i.test(src)) return null;      // 压缩包内图：不解包拿不到尺寸
  const matched = /[?&]file=([^&]+)/.exec(src);
  if (!matched) return null;
  try {
    const file = decodeURIComponent(matched[1]);
    return file.startsWith("/") ? file : null;
  } catch (_) {
    return null;
  }
}

/** 某张收藏图的尺寸（带缓存；读不到返回 null，不抛错） */
function dimensionsFor(src) {
  const file = localPathFromSrc(src);
  if (!file) return null;
  if (dimensionCache.has(file)) return dimensionCache.get(file);
  let dims = null;
  try {
    const d = readDimensions(file);
    if (d && d.width > 0 && d.height > 0) dims = { width: d.width, height: d.height };
  } catch (_) { dims = null; }
  dimensionCache.set(file, dims);
  return dims;
}

/** 给缺少 width/height 的记录补尺寸（已有则原样返回，不改数据文件） */
function withDimensions(list) {
  return list.map((fav) => {
    if (Number(fav.width) > 0 && Number(fav.height) > 0) return fav;
    const dims = dimensionsFor(fav.src);
    return dims ? { ...fav, width: dims.width, height: dims.height } : fav;
  });
}

// GET /api/favorites
function apiGetFavorites(req, res) {
  jsonRes(res, 200, withDimensions(loadFavorites()));
}

// 媒体地址规范化：剥掉 scheme / host / port，只保留 pathname + search。
//
// 为什么必须在写入侧做：收藏的查重与删除都按 src 字符串**精确匹配**。
// 一旦同一文件存在两种写法（`http://host:8081/api/media?file=...` 与 `/api/media?file=...`），
// 就会被判成两张图 —— 表现为「明明收藏过却显示未收藏」，再点一次又多一条。
//
// 放在服务端的理由：客户端各写一份必然漂移（本项目曾经就是客户端在做归一化）。
// 服务端在这里统一一次，所有客户端都不用管。
// 不依赖 req.headers.host（反代下不可靠），直接用正则剥前缀。
function normalizeMediaSrc(src) {
  if (typeof src !== "string") return "";
  const trimmed = src.trim();
  if (!trimmed) return "";
  const stripped = trimmed.replace(/^[a-zA-Z][\w+.-]*:\/\/[^/]+/, "");
  return stripped.startsWith("/") ? stripped : "/" + stripped;
}

// POST /api/favorites — 添加收藏（需登录）
async function apiPostFavorite(req, res, ctx) {
  if (!ctx.requireAuth(req, res)) return;
  const body = await readJsonBody(req);
  const { name, title, cat, dir, size, root, width, height } = body;
  const src = normalizeMediaSrc(body.src);
  if (!src) return jsonRes(res, 400, { error: "src required" });
  const favs = loadFavorites();
  if (favs.find((f) => f.src === src)) {
    return jsonRes(res, 200, { ok: true, alreadyExists: true, favorites: withDimensions(favs) });
  }
  // 尺寸（宽×高）：客户端带上来就用它；没带就当场从本地文件读一次头
  // （老客户端/安卓端可能还不传 width/height，服务端兜底后新收藏也带尺寸，
  //  否则详情页的「尺寸」会一直显示 —）
  const dims = (Number(width) > 0 && Number(height) > 0)
    ? { width: Math.round(Number(width)), height: Math.round(Number(height)) }
    : dimensionsFor(src);
  favs.push({ src, name, title, cat, dir, size, root, ...(dims || {}), addedAt: Date.now() });
  saveFavorites(favs);
  jsonRes(res, 200, { ok: true, favorites: withDimensions(favs) });
}

// DELETE /api/favorites — 移除收藏（需登录）
async function apiDeleteFavorite(req, res, ctx) {
  if (!ctx.requireAuth(req, res)) return;
  const body = await readJsonBody(req);
  // 删除同样要规范化：否则客户端用绝对地址来删就会「删不掉」（存的是相对形态）。
  const src = normalizeMediaSrc(body?.src);
  if (!src) return jsonRes(res, 400, { error: "src required" });
  let favs = loadFavorites();
  favs = favs.filter((f) => f.src !== src);
  saveFavorites(favs);
  jsonRes(res, 200, { ok: true, favorites: favs });
}

module.exports = {
  apiGetFavorites,
  apiPostFavorite,
  apiDeleteFavorite,
  loadFavorites,
  saveFavorites,
  // 导出纯函数供单测：src 反解本机路径、单张尺寸（带缓存）、整表补尺寸
  localPathFromSrc,
  dimensionsFor,
  withDimensions,
};
