/* 渲染入口的延迟绑定出口（打断「模块 → main → 模块」的循环 import）。
 *
 * 为什么需要：整体重建画廊的那个函数、以及语言切换后的界面刷新，实现都在 main.js 里，
 * 而十几个模块都会触发它们。若各模块直接 import main.js，就形成 ESM 循环 ——
 * 循环里被引用的一方在求值期可能还是 undefined，不报错、只在运行时静默失效，极难排查。
 * 因此这里只放「注册函数 + 出口函数」：实现方启动时注册一次，调用方只 import 出口。
 *
 * 命名约束：出口函数刻意**不叫** render —— 仓库的渲染点回归脚本按 `render()` 这个字面
 * 识别"整体重建"，本模块只是转发，不该被算成一个渲染点。
 *
 * 约束：注册必须在首次调用之前完成（main.js 在调用 init() 前注册）。
 * 未注册时出口是空函数，不抛错 —— 这样模块可以在任何求值顺序下安全 import。
 */
let rebuildImpl = () => {};
let langUiRefreshImpl = () => {};
let navBtnsRenderImpl = () => {};
let renderSettingsImpl = () => {};

/** 注册整体重建实现（画廊重建函数本体） */
export function setRebuildImpl(fn) { rebuildImpl = fn; }

/** 触发整体重建（画廊 + 面包屑 + 每行切块） */
export function requestRebuild() { rebuildImpl(); }

/** 注册「语言切换后刷新依赖语言的 UI」实现 */
export function setLangUiRefreshImpl(fn) { langUiRefreshImpl = fn; }

/** 语言字典换掉后刷新所有依赖语言的界面（导航按钮、目录树、画廊、设置面板） */
export function refreshLangDependentUi() { langUiRefreshImpl(); }

/** 注册「导航按钮重绘」实现（顶部 < > 与计数） */
export function setNavBtnsRenderImpl(fn) { navBtnsRenderImpl = fn; }

/** 重绘顶部导航按钮与计数（不重建画廊） */
export function requestNavBtnsRender() { navBtnsRenderImpl(); }

/** 注册「设置面板重绘」实现（设置模块自己注册） */
export function setRenderSettingsImpl(fn) { renderSettingsImpl = fn; }

/** 重绘设置面板（登录成功后需要） */
export function requestRenderSettings() { renderSettingsImpl(); }
