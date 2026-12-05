// 样式注册表：唯一真相 —— 「加载哪些 CSS、按什么顺序」。
//
// 顺序即层叠顺序，改顺序会悄悄改变样式（不会报错）：
//   base 的 Reset 必须先于 themes/dark 的 :root 变量声明，否则变量被后面的 Reset 覆盖失效；
//   其余各组件顺序 = 原单文件 style.css 的行序，组件之间无重复选择器（拆分时已验证）。
//
// 这份清单取代了废弃的运行时拼装：以前 public/style.css 只是 9 行 /* @frag:... */ 骨架，
// 由 fragment-assembler 把片段文本拼成一份大 CSS；现在浏览器直接各自请求这些文件，
// 顺序由这里决定，服务端只按本数组生成 <link>（见 config/styles-factory.js）。
//
// 加/删样式时只改这一个数组；改顺序前先确认上面那条「Reset 先于 :root」。
"use strict";

module.exports = [
  "styles/base.css",
  "styles/themes/dark.css",
  "styles/topbar.css",
  "styles/sidebar.css",
  "styles/gallery.css",
  "styles/lightbox.css",
  "styles/settings.css",
  "styles/upload.css",
  "styles/toast.css",
];
