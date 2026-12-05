// JSON 目录存储：读/写/迁移运行态 JSON 文件
//
// 数据根统一由 lib/paths.js 的 dataRoot() 解析（新名 → 旧名兼容 → 默认），本模块不再自己读环境变量：
// 配置（<数据根>/server/config.json）与 json 目录（<数据根>/json）必须落在同一个根下，
// 否则会出现「配置写一处、任务/清单 JSON 写另一处」的分裂。
"use strict";

const fs = require("fs");
const path = require("path");
const { dataRoot } = require("../lib/paths");

const DATA_ROOT = dataRoot();
const JSON_DIR = path.join(DATA_ROOT, "json");

function ensureJsonDir() {
  fs.mkdirSync(JSON_DIR, { recursive: true });
}

function jsonFile(name) {
  return path.join(JSON_DIR, name);
}

function readJson(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, "utf-8")); }
  catch (_) { return null; } // 文件不存在或损坏返回 null
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n");
}

/**
 * 迁移旧位置的 JSON 文件到 json/ 目录。
 * @param {string} name 文件名
 * @returns {string} 目标路径
 */
function migrateRuntimeJson(name) {
  ensureJsonDir();
  const dest = jsonFile(name);
  if (fs.existsSync(dest)) return dest;

  const legacyPaths = [
    // 历史落点（迁移来源）：<数据根>/server/、<数据根>/server/json/、<数据根>/
    path.join(DATA_ROOT, "server", name),
    path.join(DATA_ROOT, "server", "json", name),
    path.join(DATA_ROOT, name),
  ];

  for (const src of legacyPaths) {
    if (!src || src === dest || !fs.existsSync(src)) continue;
    try {
      fs.renameSync(src, dest);
      return dest;
    } catch (_) { /* 跨设备 rename 失败，尝试 copy */ }
    try {
      fs.copyFileSync(src, dest);
      fs.unlinkSync(src);
      return dest;
    } catch (_) { /* copy 也失败，跳过此路径 */ }
  }
  return dest;
}

module.exports = { DATA_ROOT, JSON_DIR, jsonFile, readJson, writeJson, ensureJsonDir, migrateRuntimeJson };
