/* 纯函数工具：不读状态、不碰 DOM、不发请求。
 *
 * 约束：本模块不 import 任何其他模块（依赖图的最底层），这样任何模块都可以安全引用它，
 * 不会因为引入 util 而引入新的循环依赖。
 */

/** HTML 转义：所有拼进 innerHTML 的外部文本都必须过这里 */
export function escapeHTML(str) {
  return String(str ?? "").replace(/[&<>"']/g, m => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}

/** 时间戳 → 短日期 2024-01-05 13:07 */
export function fmtTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 字节 → 可读大小 */
export function fmtSize(bytes) {
  if (bytes == null) return "";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

/** 文本 → 可作为 id 的短串（保留中文；空结果用时间戳兜底，保证非空） */
export function slugify(text) {
  return text.toLowerCase().trim()
    .replace(/[^\w\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "") || "cat-" + Date.now().toString(36);
}

/** 判断一个值是否「图片引用」：<link rel="icon"> 只吃图片/URL。
 *  Emoji 塞进 href 会坏图，所以 Emoji 一律判 false，由调用方只用于顶部栏文字图标。 */
export function isImageRef(value) {
  const v = String(value || "").trim();
  if (!v) return false;
  if (/^(?:https?:|data:|\/|\.\/|\.\.\/)/i.test(v)) return true;
  return /\.(?:png|jpe?g|gif|webp|svg|ico|avif|bmp)(?:[?#]|$)/i.test(v);
}
