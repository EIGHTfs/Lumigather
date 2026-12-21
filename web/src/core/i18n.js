// @ts-check
/* 国际化：语言字典装载、取词、index.html 静态文本填充。
 *
 * 语言码与字典存在 state 里（state.lang / state.i18n），因为语言影响多个模块的渲染文案。
 *
 * 依赖方向：i18n → state / dom / hooks。不 import 任何渲染模块 —— 语言切换后要刷新的界面
 * 通过 hooks.refreshLangDependentUi() 触发，实现由 main.js 注册（避免循环 import）。
 */
import { state } from "./state.js";
import { dom } from "./dom.js";
import { refreshLangDependentUi } from "./hooks.js";

/** 装载语言字典并刷新依赖语言的界面。
 *  字典取不到时退化为空字典：此时 t() 会原样返回 key（能看见缺哪条，而不是白屏）。 */
export async function loadLang(l) {
  state.lang = l;
  localStorage.setItem('galleryLang', state.lang);
  try {
    const res = await fetch(`./locales/${state.lang}.json?t=${Date.now()}`);
    state.i18n = await res.json();
  } catch (e) {
    console.warn('lang load failed:', e);
    state.i18n = {};
  }
  document.documentElement.lang = state.lang;
  applyI18nStatic();
  if (dom.langBtn) { dom.langBtn.textContent = state.lang === "en" ? "EN" : "中"; dom.langBtn.title = t("langSwitch"); }
  refreshLangDependentUi();
}

// 读取当前语言文本，支持 {n} 占位符
export function t(key, vars) {
  let s = state.i18n[key] != null ? state.i18n[key] : key;
  if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
  return s;
}

// 一次性填充 index.html 的 data-i18n 静态文本
export function applyI18nStatic() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = (/** @type {HTMLElement} */ (el)).dataset.i18n;
    if (state.i18n[key] != null) el.textContent = state.i18n[key];
  });
  document.querySelectorAll('[data-i18n-ph]').forEach(el => {
    const key = (/** @type {HTMLElement} */ (el)).dataset.i18nPh;
    if (state.i18n[key] != null) (/** @type {HTMLInputElement} */ (el)).placeholder = state.i18n[key];
  });
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    const key = (/** @type {HTMLElement} */ (el)).dataset.i18nTitle;
    if (state.i18n[key] != null) (/** @type {HTMLElement} */ (el)).title = state.i18n[key];
  });
}
