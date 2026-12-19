// @ts-check
/* 纯函数工具：不读状态、不碰 DOM、不发请求。
 *
 * 约束：本模块不 import 任何其他模块（依赖图的最底层），这样任何模块都可以安全引用它，
 * 不会因为引入 util 而引入新的循环依赖。
 */

/** 内联 SVG 图标（sprite 定义在 index.html）。
 *  约束：颜色与尺寸都由 CSS 控制（`.icon` + `--icon-size`），这里**不写任何色值与 px**，
 *  这样深浅主题切换时图标自动跟随文字颜色。rotate 用于同一枚 caret 旋转复用；
 *  fill=true 表示实心图标（方向三角 / 实心心 / logo 菱形）。
 *  注意：sprite 的 path 在 shadow 树里，样式只能靠 `.icon` 上的可继承属性穿透，
 *  所以"实心"必须做成 svg 上的 `.icon--fill` 类，不能给 path 加类。 */
export function icon(name, { size = "", rotate = "", fill = false } = {}) {
  const cls = ["icon", size ? `icon--${size}` : "", rotate ? `icon--${rotate}` : "", fill ? "icon--fill" : ""]
    .filter(Boolean).join(" ");
  return `<svg class="${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
}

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

/** 判断一个值是否「图片引用」：<link rel="icon"> 只吃图片/URL。
 *  Emoji 塞进 href 会坏图，所以 Emoji 一律判 false，由调用方只用于顶部栏文字图标。 */
export function isImageRef(value) {
  const v = String(value || "").trim();
  if (!v) return false;
  if (/^(?:https?:|data:|\/|\.\/|\.\.\/)/i.test(v)) return true;
  return /\.(?:png|jpe?g|gif|webp|svg|ico|avif|bmp)(?:[?#]|$)/i.test(v);
}
