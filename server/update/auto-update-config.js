// ============================================================
// 自动更新配置（独立 JSON 文件）
//
// 为什么不放站点 config.json：站点配置是业务运行必需项（密码/Cookie/下载路径…），
// 自动更新只是运维开关；且 POST /api/auto-update/config 每次只改这几个字段，
// 独立读写不会顺带覆盖站点配置其它字段。
//
// 文件位置：本文件同目录（server/update/auto-update-config.json）。
// 环境变量 AUTO_UPDATE_CONFIG_FILE 可覆盖为绝对路径（测试沙箱用）。
// ============================================================
// 用户数据导出清单（data-backup 扫这行注释收集）—— 自动更新配置要随备份带走：
// 换机/重装后导入可恢复 enabled/mode/interval/githubRepo/githubBranch（含 githubToken 若已填）。
//userdata-manifest.json file server/update/auto-update-config.json desc="自动更新配置"
"use strict";

const fs = require("fs");
const path = require("path");

// 默认值：githubBranch 故意不给默认值 —— 留空时 auto-update 会去探测仓库默认分支，
//   写死 main 会让默认分支不是 main 的仓库检查直接 422。
const DEFAULTS = { enabled: false, mode: "watch", interval: 300 };

function configFilePath() {
  const override = String(process.env.AUTO_UPDATE_CONFIG_FILE || "").trim();
  return override || path.join(__dirname, "auto-update-config.json");
}

function readAutoUpdateConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(configFilePath(), "utf8"));
    if (raw && typeof raw === "object") return Object.assign({}, DEFAULTS, raw);
  } catch (_) { /* 文件不存在/坏 → 默认值 */ }
  return Object.assign({}, DEFAULTS);
}

function writeAutoUpdateConfig(next) {
  const file = configFilePath();
  const obj = Object.assign({}, DEFAULTS, next || {});
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + "\n", "utf8");
  return obj;
}

module.exports = { DEFAULTS, configFilePath, readAutoUpdateConfig, writeAutoUpdateConfig };
