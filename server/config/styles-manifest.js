// 样式注册表：加载哪些 CSS、按什么顺序，唯一真相。
//
// 顺序即层叠顺序，改错不会报错、只会让样式悄悄变样：
//   base 的 Reset 必须先于 themes/dark 的 :root 变量声明，否则变量被 Reset 覆盖失效；
//   其余组件之间无重复选择器，按页面结构自上而下排列即可。
//
// 路径相对静态根 web/；服务端按本数组生成 <link>（见 config/styles-factory.js）。
// 加/删样式只改这一个数组。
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
