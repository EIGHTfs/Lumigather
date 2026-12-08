// ============================================================
// 拾光集 - 搜索路由
// 只做四步：搬索引 → 交给 search-filter.js → 按 limit 截断 → 原样返回 JSONL。
// 搜索逻辑不在这里实现；搜哪个范围由 roots 表达，结果怎么用由调用方决定。
//   GET /api/search?q=<关键词>&roots=<仓库1>,<仓库2>&limit=<数量>
// 每行 = 索引里的目录条目 {k, dir, dirMtime, items}（不扁平化、不拆 items）。
// ============================================================
"use strict";

const fs = require("fs");

const SearchFilter = require("../search-filter.js");
const { jsonlPathFor } = require("../lib/index-store");
const { loadConfig } = require("../lib/config");

const NDJSON_TYPE = "application/x-ndjson; charset=utf-8";

/** roots 归一：兼容 `roots=a,b` 与 `roots=a&roots=b`（后者解析器会给数组）；去重保序 */
function parseRoots(raw) {
  const names = [];
  const take = (value) => String(value == null ? "" : value).split(",").forEach((part) => {
    const name = part.trim();
    if (name && !names.includes(name)) names.push(name);
  });
  if (Array.isArray(raw)) raw.forEach(take);
  else take(raw);
  return names;
}

/** 全部配置目录（去重后的仓库名从这里派生，保证与前端 resolveCategory 同一套前缀规则） */
function loadDirectories() {
  const cfg = loadConfig();
  return (cfg.directories || []).filter((d) => d && d.path && d.category);
}

/** 全部仓库名：来自配置的 directories（不硬编码分类名），按配置顺序去重 */
function allCategories() {
  return [...new Set(loadDirectories().map((d) => d.category))];
}

/**
 * 命中的目录条目 → 按「仓库|k」去重后的行（同一目录多行只留 dirMtime 最大的）。
 * 归属由**检索时的来源仓库**决定（每个仓库单独检索），不依赖 header 行 —— header 只在命中自身时出现。
 * @param {Array<{category: string, record: object}>} hits
 */
function dedupeHits(hits) {
  const kept = new Map();
  for (const hit of hits) {
    const key = `${hit.category}|${hit.record.k}`;
    const mtime = hit.record.dirMtime || 0;
    const prev = kept.get(key);
    if (!prev || mtime >= prev.mtime) kept.set(key, { mtime, line: JSON.stringify(hit.record) });
  }
  return [...kept.values()].map((hit) => hit.line);
}

function defaultReadIndexText(category) {
  return fs.readFileSync(jsonlPathFor(category), "utf8");
}

function sendNdjson(res, body, headers) {
  res.writeHead(200, Object.assign({ "Content-Type": NDJSON_TYPE, "Cache-Control": "no-store" }, headers));
  res.end(body);
}

/** limit 归一：0 / 缺失 / 非法 → 不限制（0 表示不处理数量） */
function parseLimit(raw) {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * @param {object} query 查询参数（已解析）
 * @param {object} res 原生响应对象
 * @param {object} [deps] 仅测试注入：{ categories, directories, readIndexText }
 */
function apiSearch(query, res, deps) {
  const readIndexText = (deps && deps.readIndexText) || defaultReadIndexText;
  const directories = (deps && deps.directories) || loadDirectories();
  const knownCategories = (deps && deps.categories) || [...new Set(directories.map((d) => d.category))];
  const keyword = String((query && query.q) || "").trim();
  const requestedRoots = parseRoots(query && query.roots);
  const limit = parseLimit(query && query.limit);

  // 空关键词：直接返回空并跳过读盘 —— 组件对空关键词是「不过滤」，会把整份索引原样吐出来。
  if (!keyword) {
    sendNdjson(res, "", { "X-Search-Matched": "0", "X-Search-Returned": "0" });
    return;
  }

  const unknownRoots = requestedRoots.filter((name) => !knownCategories.includes(name));
  const targets = requestedRoots.length
    ? knownCategories.filter((name) => requestedRoots.includes(name))
    : knownCategories;

  // 每个仓库单独检索：归属由来源仓库决定（不依赖 header），再按「仓库|k」去重，最后截断。
  const hits = [];
  for (const category of targets) {
    let text;
    try {
      text = readIndexText(category);
    } catch (_) {
      continue;   // 该仓库还没扫描过（无 index.jsonl）：跳过，不影响其它仓库
    }
    const found = SearchFilter.search(text, keyword) || "";
    for (const line of found.split("\n")) {
      if (!line.trim()) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch (_) {
        continue;
      }
      if (!record || typeof record !== "object" || !record.k) continue;   // header 行不回传
      hits.push({ category, record });
    }
  }

  const uniqueLines = dedupeHits(hits);
  const returnedLines = limit > 0 ? uniqueLines.slice(0, limit) : uniqueLines;

  const headers = {
    "X-Search-Matched": String(uniqueLines.length),
    "X-Search-Returned": String(returnedLines.length),
  };
  if (unknownRoots.length) headers["X-Search-Unknown-Roots"] = unknownRoots.join(",");
  sendNdjson(res, returnedLines.join("\n"), headers);
}

module.exports = { apiSearch, parseRoots, parseLimit };
