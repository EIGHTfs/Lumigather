// @ts-check
/* 品牌链：标签页标题、顶部栏文字、标签页图标。
 *
 * 优先级固定为「设置页的值 > 品牌默认值」，品牌只兜底、绝不覆盖用户设置；
 * 两边都空时**不写任何默认标题**（调用方保持页面原有标题），避免凭空造品牌。
 *
 * 图标有一条硬约束：<link rel="icon"> 只接受图片/URL，Emoji 写进 href 会坏图，
 * 所以 Emoji 只用于顶部栏文字图标（判断交给 util.isImageRef）。
 *
 * 依赖方向：brand → state / util / dom。
 */
import { state } from "./state.js";
import { escapeHTML, isImageRef, icon } from "./util.js";

/** 生效标题：设置页非空 → 用它；否则品牌链 title；两边都空返回空串 */
export function effectiveTitle() {
  return String(state.galleryTitle || "").trim() || String(state.brand.title || "").trim();
}

/** 顶部栏文字：设置页优先，其次品牌 displayTitle → 品牌 title */
export function applyBrandText() {
  const text = String(state.galleryTitle || "").trim()
    || String(state.brand.displayTitle || "").trim()
    || String(state.brand.title || "").trim();
  if (!text) return;
  const el = document.querySelector(".logo-text");
  if (el) el.textContent = text;
}

/** 标签页标题 + 图标 + 顶部栏 logo 图标 */
export function applyTabMeta() {
  const title = effectiveTitle();
  if (title) document.title = title;
  // 设置页的值非空且是图片/URL → 用它；否则用品牌图标（约定为图片文件名）
  const brandIcon = String(state.brand.icon || "").trim();
  let href = isImageRef(brandIcon) ? brandIcon : "./favicon.svg";
  // 顶部栏 logo 默认图标（内联 SVG，跟 index.html 里的初始值一致）
  let logoHtml = icon("diamond", { fill: true });
  let logoText = "";      // 用户在设置页填的字符/Emoji：按**文本**渲染（必须走 textContent 防注入）
  const fav = String(state.favicon || "").trim();
  if (fav) {
    if (isImageRef(fav)) {
      href = fav;
      logoHtml = "";    // 图片 URL，用 <img> 显示
    } else {
      logoHtml = "";    // Emoji/单字符：只做顶部栏图标，不写进 <link rel="icon">
      logoText = fav;
    }
  }
  // 浏览器标签页图标：只拿图片/URL 写 href，Emoji 一律不写（否则标签页坏图）
  if (isImageRef(href)) {
    /** @type {HTMLLinkElement | null} */
    let iconLink = document.querySelector('link[rel="icon"]');
    if (!iconLink) { iconLink = document.createElement("link"); iconLink.rel = "icon"; document.head.appendChild(iconLink); }
    iconLink.href = href;
  }
  // 顶部栏 logo 图标
  const logoIcon = document.getElementById("logoIcon");
  if (logoIcon) {
    if (logoText) {
      logoIcon.textContent = logoText;
    } else if (logoHtml) {
      logoIcon.innerHTML = logoHtml;   // 固定 SVG，不含用户输入
    } else if (fav) {
      logoIcon.textContent = "";
      logoIcon.innerHTML = `<img src="${escapeHTML(fav)}" alt="" style="width:1.2em;height:1.2em;vertical-align:middle"/>`;
    }
  }
}
