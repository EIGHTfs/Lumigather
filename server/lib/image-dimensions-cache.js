// 像素尺寸的内存缓存（键 = 绝对路径 + mtimeMs）。
//
// 为什么要有缓存：取图端点每次请求都去读文件头，一个目录翻页/重试就会重复读几十上百次。
// 为什么键里必须带 mtime：文件被替换（同名覆盖）后尺寸会变，只按路径缓存会一直返回旧值。
//
// 读不出来（非图片/损坏/无权限）也缓存成 null —— "这个文件没有尺寸"同样值得记住，
// 否则每次请求都会重试一遍读文件头。

const fs = require("fs");
const { readDimensions } = require("./image-dimensions");

// 上限：一个图库可能有几万张图，缓存不设上限会一直涨。
// 满了按插入顺序淘汰最旧的一批（Map 保证插入顺序），代价是偶尔要重读一次文件头。
const MAX_ENTRIES = 5000;
const EVICT_BATCH = 500;

/** key -> { width, height } | null */
const cache = new Map();

function statMtimeMs(filePath) {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch (_) {
    return null;   // 文件不存在/无权限：调用方得到 null，不缓存
  }
}

/**
 * 读尺寸（带缓存）。
 *
 * @param {string} filePath 绝对路径
 * @param {number} [knownMtimeMs] 调用方已经 stat 过就传进来，省一次 stat
 * @returns {{width:number,height:number}|null} 读不出来返回 null（不抛）
 */
function readDimensionsCached(filePath, knownMtimeMs) {
  const mtimeMs = knownMtimeMs != null ? knownMtimeMs : statMtimeMs(filePath);
  if (mtimeMs == null) return null;

  const key = filePath + "\u0000" + mtimeMs;
  if (cache.has(key)) return cache.get(key);

  let dimensions = null;
  try {
    const raw = readDimensions(filePath);
    // 只接受两个维度都为正的结果：0 或负数是解析失败，当"没有尺寸"
    if (raw && raw.width > 0 && raw.height > 0) {
      dimensions = { width: raw.width, height: raw.height };
    }
  } catch (_) {
    dimensions = null;
  }

  cache.set(key, dimensions);
  if (cache.size > MAX_ENTRIES) {
    let removed = 0;
    for (const oldestKey of cache.keys()) {
      cache.delete(oldestKey);
      if (++removed >= EVICT_BATCH) break;
    }
  }
  return dimensions;
}

/** 测试与运维用 */
function dimensionsCacheStats() {
  return { size: cache.size, maxEntries: MAX_ENTRIES };
}

function clearDimensionsCache() {
  cache.clear();
}

module.exports = { readDimensionsCached, dimensionsCacheStats, clearDimensionsCache };
