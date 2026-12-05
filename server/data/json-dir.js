// JSON 目录存储：读/写/迁移运行态 JSON 文件
//
// 数据根统一由 lib/paths.js 的 dataRoot() 解析（LUMIGATHER_DATA_DIR → 项目根），本模块不再自己读环境变量：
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

module.exports = { DATA_ROOT, JSON_DIR, jsonFile, readJson, writeJson, ensureJsonDir };
