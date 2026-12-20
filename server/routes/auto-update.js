// ============================================================
// 拾光集 - 路由：自动更新（/api/auto-update）
//
// 逻辑统一放在 server/update/routes-auto-update.js（闭包式 register(api)），
// 经 framework/routes-adapter 转成 createRoute 表式；三项目共用同一份。
// 配置读 server/update/auto-update-config.json（独立文件，不放 config.json）。
//
// 端点（由通用件提供）：
//   GET  /api/auto-update/status   配置 + 运行状态（含 lastUpdatedAt，供前端显示更新时间）
//   POST /api/auto-update/config   改启停/模式/间隔（github 仓库与 Token 仅限改独立配置文件）
//   POST /api/auto-update/check    手动触发一次 github 检查
//   POST /api/auto-update/restart  手动重启
// ============================================================
"use strict";

const { sendJson, readBody } = require("../infra/index.js");
const { tableFromRegister } = require("../framework/routes-adapter.js");
const routesAutoUpdate = require("../update/routes-auto-update.js");
const autoUpdate = require("../update");

let table = null;

/**
 * 装配：生成路由表（保留 init(deps) 签名，调用方无需改动）。
 */
function init(deps) {
  table = tableFromRegister(routesAutoUpdate, { sendJson, readBody, autoUpdate });
  return table;
}

module.exports = { init, get table() { return table; } };
