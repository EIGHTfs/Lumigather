/* 前端共享可变状态（唯一实例）。
 *
 * 为什么是「一个对象」而不是一堆 `export let`：模块之间共享的是**同一份可变状态**。
 * `export let` 在导入方是只读绑定，某个模块想改只能在自己模块内重新赋值 —— 那会断开
 * 与其他模块的共享（别处仍读到旧值）。所以统一导出**一个** state 对象，
 * 各模块读写 `state.xxx`，永远指向同一个引用。
 *
 * 字段归属：只放「被两个以上模块读写」的状态；单个模块自用的局部状态
 * （灯箱动画锁、拖拽起点、保存定时器等）留在各自模块内部，避免共享面无限扩大。
 *
 * 依赖方向：本模块不 import 任何模块（依赖图最底层）。
 */

/** 受支持的语言码；localStorage 里的值只接受这两个，其余一律回落 zh-CN */
const SUPPORTED_LANGS = ["zh-CN", "en"];
const storedLang = localStorage.getItem("galleryLang");

export const state = {
  /* ── 语言 ── */
  lang: SUPPORTED_LANGS.includes(storedLang) ? storedLang : "zh-CN",
  i18n: {},                      // 当前语言字典（loadLang 填入）

  /* ── 品牌与标题（设置页 > 品牌链；品牌只做兜底） ── */
  galleryTitle: "",              // 设置页的标题（/api/lumigather → data.title）；空 = 没设过，回退品牌链
  favicon: "",                   // 由设置页决定：emoji 或图片 URL
  brand: {},                     // 品牌默认值（/api/lumigather → data.brand）：只兜底，绝不覆盖设置页的值
};
