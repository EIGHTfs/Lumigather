// HTML 二次处理（transformHtml 钩子）
//
// 职责只有两件，都必须在浏览器解析 head 之前完成：
//   1. @brand:key 占位符替换（标题/图标/logo 文案来自品牌链）
//   2. 本地 .js / .css 引用追加 ?v=<内容哈希>（静态资源缓存是 max-age，不带版本号时浏览器会继续用旧文件）
//
// 边界：本模块**不知道前端有哪些文件**。它按响应 HTML 里实际出现的 <script src> / <link href>
// 逐个版本化；样式表由 web/index.html 自己按层叠顺序写好，服务端不参与生成、不维护清单。
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

/** 哈希取前 8 位：够短能看清，够长不易撞 */
const HASH_LENGTH = 8;

/** 品牌占位符三种写法：HTML 注释 / CSS 注释 / 属性值内（无 > 防截断标签） */
const BRAND_PATTERN = /(?:<!--\s*@brand:([A-Za-z0-9_-]+?)\s*-->|\/\*\s*@brand:([A-Za-z0-9_-]+?)\s*\*\/|@brand:([A-Za-z0-9_-]+?)@)/g;

/** 本地资源引用：<script src=...> 与 <link ... href=...>，兼容已带 ?v= 的写法 */
const ASSET_PATTERN = /<(script\s+src|link\s+[^<]*href)=["']([^"']+?\.(?:js|css))(?:\?[^"']*)?["']/g;

/** 外链与内联资源不动 */
const EXTERNAL_PATTERN = /^(?:https?:)?\/\//;
const INLINE_PATTERN = /^(?:data|blob):/;

// 文件内容哈希缓存：key = 绝对路径，value = { stamp, hash }
// stamp 用 mtimeMs+size：内容变化必变，且只需 stat 不必每请求读盘
const hashCache = new Map();

/** 取文件的内容哈希（前 8 位）；文件不存在返回 null */
function contentHash(filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
  } catch (_) {
    return null;
  }
  const stamp = stat.mtimeMs + ":" + stat.size;
  const hit = hashCache.get(filePath);
  if (hit && hit.stamp === stamp) return hit.hash;

  let hash;
  try {
    hash = crypto.createHash("md5").update(fs.readFileSync(filePath)).digest("hex").slice(0, HASH_LENGTH);
  } catch (_) {
    return null;
  }
  hashCache.set(filePath, { stamp: stamp, hash: hash });
  return hash;
}

/**
 * 给本地 .js / .css 引用加 ?v=<内容哈希>：静态资源缓存是 max-age，不带内容版本号时
 * 浏览器会继续用旧文件。只处理能解析到 publicDir 下真实文件的引用，外链/data:/blob: 原样保留。
 */
function versionizeAssets(html, publicDir) {
  if (!publicDir || String(html).indexOf("<") < 0) return html;
  return html.replace(ASSET_PATTERN, function (whole, tag, src) {
    if (EXTERNAL_PATTERN.test(src) || INLINE_PATTERN.test(src)) return whole;
    const hash = contentHash(path.join(publicDir, src));
    if (!hash) return whole; // 本地文件不存在：保持原样，不制造 404
    return "<" + tag + '="' + src + "?v=" + hash + '"';
  });
}

/** 用品牌配置替换 @brand:key（key 缺失时保留原样，由调用方提示） */
function applyBrand(html, brand) {
  if (!brand) return html;
  BRAND_PATTERN.lastIndex = 0;
  if (!BRAND_PATTERN.test(html)) {
    BRAND_PATTERN.lastIndex = 0;
    return html;
  }
  BRAND_PATTERN.lastIndex = 0;
  const out = html.replace(BRAND_PATTERN, function (whole, htmlKey, cssKey, attrKey) {
    const key = htmlKey || cssKey || attrKey;
    const value = brand[key];
    return value === undefined ? whole : String(value);
  });
  BRAND_PATTERN.lastIndex = 0;
  return out;
}

/**
 * 创建 HTML 二次处理函数（挂给框架的 transformHtml）。
 * @param {object} opts
 * @param {string} opts.publicDir 静态根（<项目根>/web）
 * @param {object} [opts.brand] 品牌配置
 * @returns {(html: string, pathname: string) => string}
 */
function createHtmlTransform(opts) {
  const publicDir = opts.publicDir;
  const brand = opts.brand || null;

  return function transformHtml(html, pathname) {
    if (typeof html !== "string") return html;
    // 只处理 HTML（CSS / JS / 图片等静态资源原样返回；"/" 视作 index.html）
    if (pathname !== "/" && !/\.html$/i.test(pathname)) return html;
    let out = applyBrand(html, brand);
    out = versionizeAssets(out, publicDir);
    return out;
  };
}

module.exports = {
  versionizeAssets,
  applyBrand,
  createHtmlTransform,
};
