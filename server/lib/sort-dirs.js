// ============================================================
// 目录排序（服务端唯一实现）
//   /api/dir 的 subdirs 与 /api/images?recursive=true 的 dirs 共用同一个比较器，
//   保证「同一个 sort 参数在任何接口上都给出同一种顺序」。
//
// 为什么放服务端：中文目录名要按拼音序（界面默认排序），而拼音序需要 ICU 的 collation。
//   Node 内置 Intl.Collator("zh-CN")（零依赖），与浏览器 localeCompare("zh-CN") 同源，
//   所以两端顺序逐项一致；安卓端将来直接吃 sort 参数即可，不必在 Kotlin 里实现拼音序
//   （Kotlin common 没有可用的中文 collation，这正是移植到后端的核心收益）。
//
// 比较器语义与网页端历史行为完全一致（不要重新设计）：
//   name  —— 名称拼音升序
//   count —— 张数降序，平局按名称升序
//   time  —— 修改时间降序，平局按名称升序
// count < 0 表示「张数未知」（单层扫描路径下界面显示"目录"），按 0 处理 ⇒ 自然排最后；
// mtime 缺失同样按 0 处理。
// ============================================================
"use strict";

const SORT_KEYS = ["name", "count", "time"];

// 模块级创建一次并复用：Collator 构造要解析 locale 数据，放在比较函数里每次都 new 会明显拖慢大目录排序。
const collator = new Intl.Collator("zh-CN");

/** 归一化 sort 参数：只接受 name|count|time，其余（含未传、大写、脏值）一律回落 name */
function normalizeSortKey(raw) {
  const key = String(raw == null ? "" : raw).trim().toLowerCase();
  return SORT_KEYS.includes(key) ? key : "name";
}

function countOf(dir) {
  const count = Number(dir && dir.count);
  return count > 0 ? count : 0;        // <0（未知）与 NaN 都当 0
}

function mtimeOf(dir) {
  const mtime = Number(dir && dir.mtime);
  return Number.isFinite(mtime) && mtime > 0 ? mtime : 0;   // 缺失/非法当 0
}

function nameOf(dir) {
  const name = dir && dir.name;
  return name == null ? "" : String(name);
}

function compareDirs(a, b, sortKey) {
  if (sortKey === "count") {
    const diff = countOf(b) - countOf(a);
    if (diff) return diff;
  } else if (sortKey === "time") {
    const diff = mtimeOf(b) - mtimeOf(a);
    if (diff) return diff;
  }
  return collator.compare(nameOf(a), nameOf(b));
}

/**
 * 按 sort 键排序目录数组（返回新数组，不改入参）。空数组/单元素原样返回。
 * @param {Array<{name:string, count?:number, mtime?:number}>} dirs
 * @param {string} rawSortKey query 里的原始值（可能未传或非法）
 */
function sortDirs(dirs, rawSortKey) {
  if (!Array.isArray(dirs) || dirs.length < 2) return dirs ? dirs.slice() : [];
  const sortKey = normalizeSortKey(rawSortKey);
  return dirs.slice().sort((a, b) => compareDirs(a, b, sortKey));
}

module.exports = { sortDirs, normalizeSortKey, SORT_KEYS };
