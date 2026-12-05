// 样式工厂 + HTML 二次处理（服务端注入）
//
// 解决的问题：CSS 不再由运行时把片段拼成一份大文件，而是浏览器直接按注册表逐个 <link>。
// 这样样式顺序由 config/styles-manifest.js 这一个数组决定，服务端只做「按清单生成标签」，
// 不做任何 CSS 文本拼接（拼接一旦漏一个片段就是「样式全丢」，2026-09-28 踩过）。
//
// 注入必须是服务端行为而不是前端 JS 插入：前端插 <link> 会先渲染一帧无样式页面（FOUC）。
// 本模块通过框架的 transformHtml 钩子，在返回 HTML 文本前把 <!-- @styles --> 换成 <link> 列表，
// 所以浏览器解析到 head 时样式已经在（与原来的组装式注入时机一致）。
//
// 另外接管原来由 fragment-assembler 顺带做的两件事（拼装停用后必须有人做，否则会回退）：
//   1. @brand:key 占位符替换（标题/图标/logo 文案来自品牌链）
//   2. 本地 .js / .css 引用的 ?v=<内容哈希> —— 静态资源 Cache-Control 是 max-age=3600，
//      不带内容版本号时浏览器会缓存旧脚本/旧样式（改动后「怎么刷新都是旧页面」）
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

/** 样式占位符：index.html 的 <head> 里写这一行，注入后变成 9 个 <link> */
const STYLES_PLACEHOLDER = "<!-- @styles -->";

/** 服务端 URL 前缀：publicDir 由静态文件服务挂载在根，故 /styles/x.css → public/styles/x.css */
const STYLES_URL_PREFIX = "/styles/";

/** 哈希取前 8 位：够短能看清，够长不易撞（与原组装器的取法一致，避免缓存行为变化） */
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
 * 按注册表生成 <link> 列表（顺序 = 数组顺序 = 层叠顺序）。
 * 每个 href 带 ?v=<内容哈希>：改哪个文件就只让哪个文件的缓存失效。
 * @param {string} publicDir 静态根（server/public）
 * @param {string[]} manifest 注册表（相对 publicDir 的路径）
 * @returns {string} 每行一个 <link>
 */
function renderStyleLinks(publicDir, manifest) {
  return manifest.map(function (rel) {
    const hash = contentHash(path.join(publicDir, rel));
    const href = STYLES_URL_PREFIX + rel.replace(/^styles\//, "");
    return '  <link rel="stylesheet" href="' + href + (hash ? "?v=" + hash : "") + '" />';
  }).join("\n");
}

/**
 * 给本地 .js / .css 引用加 ?v=<内容哈希>（语义与原 fragment-assembler 的 versionizeScripts 一致）。
 * 只处理能解析到 publicDir 下真实文件的引用，外链/data:/blob: 原样保留。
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
 * @param {string} opts.publicDir 静态根
 * @param {string[]} opts.manifest 样式注册表
 * @param {object} [opts.brand] 品牌配置
 * @returns {(html: string, pathname: string) => string}
 */
function createHtmlTransform(opts) {
  const publicDir = opts.publicDir;
  const manifest = opts.manifest || [];
  const brand = opts.brand || null;

  return function transformHtml(html, pathname) {
    if (typeof html !== "string") return html;
    // 只处理 HTML（CSS / JS / 图片等静态资源原样返回；"/" 视作 index.html）
    if (pathname !== "/" && !/\.html$/i.test(pathname)) return html;
    let out = html;
    if (out.indexOf(STYLES_PLACEHOLDER) >= 0) {
      out = out.replace(STYLES_PLACEHOLDER, renderStyleLinks(publicDir, manifest));
    }
    out = applyBrand(out, brand);
    out = versionizeAssets(out, publicDir);
    return out;
  };
}

module.exports = {
  STYLES_PLACEHOLDER,
  STYLES_URL_PREFIX,
  renderStyleLinks,
  versionizeAssets,
  applyBrand,
  createHtmlTransform,
};
