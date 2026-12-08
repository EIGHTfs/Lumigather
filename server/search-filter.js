// 搜索过滤器：给定「数据 + 关键词」，返回「同结构的匹配数据」。
//
// 职责边界（刻意做窄）：
//   输入 —— 已经是调用方筛好范围的数据（JSON 文本 / JSONL 文本 / 已解析的数组或对象）
//   处理 —— 在这份数据里找包含关键词的项
//   输出 —— 与输入同形态（JSON 文本进、JSON 文本出；数组进、数组出；JSONL 进、JSONL 出）
//
// 不负责：搜索范围（该搜哪些数据由调用方先筛）、匹配哪些字段（全字段找）、
//         结果排序分组、渲染、网络请求。它不知道也不关心业务语义。

(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SearchFilter = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // 可搜文本的缓存：同一个对象重复搜索时不必重新序列化。
  // 用 WeakMap 而不是往对象上挂字段 —— 不污染调用方的数据，对象被回收时缓存自动释放。
  // 前提是调用方传入的数据是只读的（搜索场景天然如此）；若对象内容被改，需重新传入新对象。
  var haystackCache = typeof WeakMap === "function" ? new WeakMap() : null;

  // 记录转成可搜文本：JSON 序列化后小写，覆盖所有字段（含嵌套）
  function toHaystack(record) {
    if (record === null || record === undefined) return "";
    if (typeof record === "string") return record.toLowerCase();
    if (haystackCache) {
      var cached = haystackCache.get(record);
      if (cached !== undefined) return cached;
    }
    var text;
    try {
      text = JSON.stringify(record).toLowerCase();
    } catch (_) {
      text = String(record).toLowerCase();
    }
    if (haystackCache) haystackCache.set(record, text);
    return text;
  }

  function normalizeKeyword(keyword) {
    if (keyword === null || keyword === undefined) return "";
    return String(keyword).trim().toLowerCase();
  }

  function filterArray(records, keyword) {
    var kw = normalizeKeyword(keyword);
    // 空关键词不做过滤：返回全部，避免"清空输入后列表变空"的意外
    if (!kw) return records.slice();
    var out = [];
    for (var i = 0; i < records.length; i++) {
      if (toHaystack(records[i]).indexOf(kw) >= 0) out.push(records[i]);
    }
    return out;
  }

  // JSONL：逐行判断，命中的行**原样保留文本**（不重新序列化，避免格式与精度变化）
  function filterJsonlText(text, keyword) {
    var kw = normalizeKeyword(keyword);
    if (!kw) return text;
    var lines = text.split("\n");
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line.trim()) continue;
      var parsed;
      try {
        parsed = JSON.parse(line);
      } catch (_) {
        // 非 JSON 行（注释等）按纯文本判断，命中则保留
        if (line.toLowerCase().indexOf(kw) >= 0) out.push(line);
        continue;
      }
      if (toHaystack(parsed).indexOf(kw) >= 0) out.push(line);
    }
    return out.join("\n");
  }

  /**
   * 主入口。
   * @param {string|Array|object} data 已筛好范围的数据（JSON 文本 / JSONL 文本 / 数组 / 对象）
   * @param {string} keyword 关键词（大小写不敏感，首尾空白忽略；空则不过滤）
   * @returns {string|Array} 与输入同形态
   */
  function search(data, keyword) {
    if (data === null || data === undefined) return data;

    // 已解析的数组：过滤后返回数组
    if (Array.isArray(data)) return filterArray(data, keyword);

    // 已解析的单个对象：当作只含一项的集合，返回数组
    if (typeof data === "object") return filterArray([data], keyword);

    if (typeof data !== "string") {
      throw new Error("search-filter: 不支持的数据类型 " + typeof data);
    }
    if (!data.trim()) return data;

    var kw = normalizeKeyword(keyword);
    if (!kw) return data;

    // 先试整体 JSON —— 成功说明是单份 JSON（数组或对象）
    // 失败说明是 JSONL（每行一个 JSON，整体不是合法 JSON）
    var parsedWhole;
    var isWholeJson = true;
    try {
      parsedWhole = JSON.parse(data);
    } catch (_) {
      isWholeJson = false;
    }

    if (isWholeJson) {
      if (Array.isArray(parsedWhole)) return JSON.stringify(filterArray(parsedWhole, kw));
      return toHaystack(parsedWhole).indexOf(kw) >= 0 ? data : "[]";
    }

    return filterJsonlText(data, keyword);
  }

  /** 返回匹配项数量，便于调用方在不解析结果时展示计数 */
  function count(data, keyword) {
    var result = search(data, keyword);
    if (Array.isArray(result)) return result.length;
    if (typeof result !== "string" || !result.trim()) return 0;
    try {
      var parsed = JSON.parse(result);
      return Array.isArray(parsed) ? parsed.length : 1;
    } catch (_) {
      // JSONL：按非空行计数
      return result.split("\n").filter(function (l) { return l.trim(); }).length;
    }
  }

  return { search: search, count: count };
});
