// ============================================================
// 拾光集 - 压缩包 / 序列帧路由
//   GET /api/zip/scan  目录下压缩包及内图片列表
//   GET /api/zip/img   压缩包内单张图片
//   GET /api/gif       目录序列帧 → 合成 GIF
//   GET /api/zip/gif   压缩包内序列帧 → 合成 GIF
// ============================================================
"use strict";

const fs = require("fs");
const path = require("path");

const { jsonRes } = require("../lib/util");
const { ZIP_EXT_RE } = require("../lib/scan");
const { listArchiveImages, streamArchiveImage, hasIniEntry, readIniSpeed } = require("../lib/archive");
const { gifFromDir, gifFromZip, flipArchiveImage, detectFramesFromDir } = require("../lib/gif");
// 复用 /api/media 那套路径白名单（fsRoot + <数据根>/uploads，先 realpath 再判断）。
// 这里刻意不复制一份前缀比较逻辑：两套规则一旦漂移，就会出现"一个端点放行、另一个拒绝"。
const { resolveAllowedMediaPath } = require("./browse");

/** 纯文本拒绝响应（这些端点的成功响应是二进制流，拒绝时给文本最直观） */
function deny(res, statusCode, message) {
  res.writeHead(statusCode, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(message);
}

/**
 * 校验「压缩包 / 目录」路径是否在允许的根内。
 *
 * 复用的是 /api/media 的白名单（`resolveAllowedMediaPath` → realpath 后再判断），
 * 因此同样挡住 `..` 与 symlink 两种逃逸。
 *
 * @returns {{ok: true, path: string} | {ok: false, status: number, message: string}}
 *   通过时返回 **realpath 后的路径** —— 后续读取一律用它，避免"校验用字面路径、读取用真实路径"的错位
 */
function checkArchivePath(rawPath) {
  if (!rawPath) return { ok: false, status: 400, message: "missing path" };
  if (!fs.existsSync(rawPath)) return { ok: false, status: 404, message: "Not found" };
  const allowedPath = resolveAllowedMediaPath(rawPath);
  if (!allowedPath) return { ok: false, status: 403, message: "Forbidden" };
  return { ok: true, path: allowedPath };
}

/**
 * 包内条目名是否安全（**zip slip** 防护）。
 *
 * 与上面那层相互独立：`path` 合法但 `file=../../etc/passwd` 仍可能读到包外文件
 * （是否真的逃出去取决于解包实现，所以不能指望底层）。
 *
 * 判据：
 *   - 非空、不含 NUL
 *   - 不是绝对路径（`/x`、`C:\x`、`\\server\share`）
 *   - 按 `/` 规范化后不以 `..` 开头（`a/../../b` 会被规范化成 `../b` —— 必须按规范化结果判断，
 *     只看原始串里有没有 `..` 会漏掉这种绕法，也会误杀 `a/../b` 这种其实没逃出的写法）
 */
function isSafeArchiveEntry(entryName) {
  if (!entryName || entryName.includes("\u0000")) return false;
  if (entryName.startsWith("/") || entryName.startsWith("\\")) return false;
  if (/^[a-zA-Z]:[\\/]/.test(entryName)) return false;   // Windows 盘符
  const normalized = path.posix.normalize(entryName.replace(/\\/g, "/"));
  return normalized !== ".." && !normalized.startsWith("../");
}

// GET /api/zip/scan?dir=
function apiZipScan(query, res) {
  const checked = checkArchivePath(query.dir || "");
  if (!checked.ok) {
    return jsonRes(res, checked.status === 404 ? 400 : checked.status, { ok: false, error: "目录无效" });
  }
  const dir = checked.path;
  if (!fs.statSync(dir).isDirectory()) {
    return jsonRes(res, 400, { ok: false, error: "目录无效" });
  }
  const zips = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isFile() || !ZIP_EXT_RE.test(e.name)) continue;
    const zp = path.join(dir, e.name);
    // hasIni：包内含 .ini = 3DMigoto mod（贴图倒置存储，需 180° 翻转）；
    // speed ：动画 mod 的 $speed（有序列时用它换算 GIF 帧间隔）。
    // 两者与 images 同出一次列目录（getArchiveMeta 已缓存），rar/7z 不会重复 spawn 7zz。
    const hasIni = hasIniEntry(zp);
    // images 只取一次，下面三处都复用它（再调一次 listArchiveImages 会多开一次压缩包）
    const images = listArchiveImages(zp);
    // gifUrl：服务端能把这个包合成动图时，直接给出**现成地址**，客户端拿到就用 ——
    // 不传 dur_ms/fps，也不在客户端判断"这个包该不该合成"（帧长与判定都是服务端规则）。
    // 判据与 /api/zip/gif 内部完全同一份（detectFramesFromDir），输入只是上面这份文件名列表：
    // 纯字符串运算、不额外读盘，所以对扫描耗时没有可测影响（实测 108 个包改动前后同为 ~1.9s）。
    const gifUrl = detectFramesFromDir(images.map((i) => i.name))
      ? "/api/zip/gif?path=" + encodeURIComponent(zp)
      : null;
    zips.push({
      path: zp,
      name: e.name,
      images,
      hasIni,
      speed: hasIni ? readIniSpeed(zp) : null,
      gifUrl,
    });
  }
  jsonRes(res, 200, { ok: true, zips });
}

// GET /api/zip/img?path=&file=
function apiZipImg(query, res) {
  // 第一层：压缩包路径必须在允许的根内（复用 /api/media 的白名单）
  const checked = checkArchivePath(query.path || "");
  if (!checked.ok) return deny(res, checked.status, checked.message);
  const zp = checked.path;

  // 第二层：包内条目名不得逃出压缩包（zip slip）。
  // 与第一层独立 —— path 合法但 file=../../x 仍可能读到包外文件。
  const file = query.file || "";
  if (!isSafeArchiveEntry(file)) return deny(res, 403, "Forbidden");
  // 含 ini 的包：**只有当 ini 里真的声明了这张图**才 180° 翻转（单帧 GIF 承载，理由见 lib/gif.js）。
  // 口径由 server/lib/rule/flip-rule.js 单点决定（2026-10-15 拆分出来）。
  // 为什么不能「有 ini 就翻」：实测误伤 —— 希儿.zip 内唯一的 ini 是 Android/AUDIO/desktop.ini
  //   （音频元数据 [LocalizedFileNames]，不是 mod 贴图 ini），却被当成 mod 贴图把包内那张预览图翻转了；
  //   真 mod（Seele_Overbuff.zip）的 ini 是 [Resource_*] + `filename = xxx.buf` 这种写法。
  //   ⇒ 未在 ini 中声明的图片（预览图等）一律原样输出。
  const iniText = hasIniEntry(zp)
    ? require("../lib/archive")
        .listIniEntries(zp)
        .slice(0, 6)
        .map((n) => {
          try {
            return require("../lib/archive").readArchiveEntryText(zp, n);
          } catch (_) {
            return "";
          }
        })
        .join("\n")
    : "";
  if (require("../lib/rule/flip-rule").shouldFlip({ imageName: file, iniText })) {
    return flipArchiveImage(zp, file, res);
  }
  streamArchiveImage(res, zp, file);
}

// GET /api/gif?dir=&dur_ms=
function apiGif(query, res) {
  const checked = checkArchivePath(query.dir || "");
  if (!checked.ok) {
    return jsonRes(res, checked.status === 404 ? 400 : checked.status, { ok: false, error: "目录无效" });
  }
  const abs = checked.path;
  if (!fs.statSync(abs).isDirectory()) {
    return jsonRes(res, 400, { ok: false, error: "目录无效" });
  }
  const durMs = parseInt(query.dur_ms || "0", 10);
  gifFromDir(abs, durMs, res);
}

// GET /api/zip/gif?path=&dur_ms=&fps=
// dur_ms：包名带间隔（Pixiv 图包 @40ms/2s）→ 直接作为帧间隔；
// fps   ：游戏渲染帧率，仅在用 ini 的 $speed 换算帧间隔时使用（参数化，默认 60）
function apiZipGif(query, res) {
  const checked = checkArchivePath(query.path || "");
  if (!checked.ok) {
    return jsonRes(res, checked.status === 404 ? 400 : checked.status, { ok: false, error: "压缩包无效" });
  }
  const zp = checked.path;
  const durMs = parseInt(query.dur_ms || "0", 10);
  const fps = parseInt(query.fps || "60", 10);
  gifFromZip(zp, durMs, res, { fps });
}

module.exports = { apiZipScan, apiZipImg, apiGif, apiZipGif, checkArchivePath, isSafeArchiveEntry };
