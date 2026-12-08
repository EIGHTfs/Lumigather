// 搜索：触发查询 → 解析 ndjson → 存进 state（临时，不持久化）→ 切到「搜索」虚拟视图。
// 结果就是索引里的目录条目原结构，视图层复用目录卡片渲染，这里只负责搬运与分段。

import { state } from "./state.js";
import { renderNavBtns } from "./nav.js";
import { requestRebuild } from "./hooks.js";

/**
 * ndjson → 按仓库分组。
 * header 行（带 version/category、没有 k）标记「当前属于哪个仓库」，其后的数据行都归它。
 * 但 header 行只有**关键词命中它自身**时才会被组件保留（实测 q=gallery 时一条 header 都没有），
 * 所以 data 行在自己没有 header 段时，用 resolveCategory(dir) 按配置目录前缀反推 —— header 优先，反推兜底。
 * @param {string} text
 * @param {(dir: string) => string} [resolveCategory]
 * @returns {Array<{category: string, entries: Array<object>}>}
 */
export function parseSearchNdjson(text, resolveCategory) {
  const groups = [];
  const groupByCategory = new Map();
  let headerCategory = "";
  const raw = String(text == null ? "" : text);
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch (_) {
      continue;
    }
    if (!record || typeof record !== "object") continue;
    if (!record.k) {
      headerCategory = record.category || "";
      continue;
    }
    const derived = headerCategory || (resolveCategory ? resolveCategory(String(record.dir || "")) : "");
    let group = groupByCategory.get(derived);
    if (!group) {
      group = { category: derived, entries: [] };
      groupByCategory.set(derived, group);
      groups.push(group);
    }
    group.entries.push(record);
  }
  return groups;
}

/** 目录绝对路径 → 所属仓库名（配置里的最长前缀；取不到返回空串） */
function categoryOfDir(absDir) {
  const hit = state.directories
    .filter(d => absDir === d.path || absDir.startsWith(d.path + "/"))
    .sort((a, b) => b.path.length - a.path.length)[0];
  return hit ? hit.category : "";
}

/** 清空搜索结果；若正停在搜索视图则退回「全部」 */
export function clearSearchResult() {
  const hadResult = !!state.searchResult;
  const inSearchView = state.activeFilter === "search";
  state.searchResult = null;
  state.searchQuery = "";
  if (inSearchView) state.activeFilter = "all";
  if (hadResult || inSearchView) {
    renderNavBtns();
    requestRebuild();
  }
}

/**
 * 执行搜索。空关键词 = 清空结果（不请求，否则后端对空词会返回整份索引）。
 * 请求失败只保持现状，不伪造空结果 —— 让用户看到的仍然是上一次的真实结果。
 */
export async function runSearch(query) {
  const keyword = String(query == null ? "" : query).trim();
  if (!keyword) {
    clearSearchResult();
    return;
  }

  let response;
  try {
    response = await fetch(`/api/search?q=${encodeURIComponent(keyword)}`, { credentials: "same-origin" });
  } catch (_) {
    return;
  }
  if (!response.ok) return;

  let text = "";
  try {
    text = await response.text();
  } catch (_) {
    return;
  }

  const groups = parseSearchNdjson(text, categoryOfDir).filter((group) => group.entries.length > 0);
  state.searchQuery = keyword;
  state.searchResult = groups;
  state.activeFilter = "search";
  renderNavBtns();
  requestRebuild();
}

/** 搜索命中的目录总数（视图层显示用） */
export function searchEntryCount() {
  if (!Array.isArray(state.searchResult)) return 0;
  return state.searchResult.reduce((sum, group) => sum + group.entries.length, 0);
}
