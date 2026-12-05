// ============================================================
// 拾光集 - 路由：认证
//
// 本文件不再手写端点，改为【直接复用框架通用件 framework/routes-auth.js】，
// 经 routes-adapter 把它的闭包式注册转成 createRoute 表式。
//
// 为什么这样做：表式路由（createRoute）无法直接消费闭包式注册的通用件，
// 经适配器转换后两端共用同一份实现 —— 复制逻辑必然漂移（长会话、改密这类多点逻辑，
// 改一处漏一处），共用一份才能保证两端行为一致。
//
// 端点（由通用件提供）：
//   POST /api/login            登录（未设密码直接放行）
//   POST /api/logout           登出
//   GET  /api/status           前端据此决定跳登录页还是进主界面
//   POST /api/change-password  改密（需鉴权；已设密码须验旧密码）
// ============================================================
"use strict";

const { sendJson, readBody, auth } = require("../infra/index.js");
const { tableFromRegister } = require("../framework/routes-adapter.js");
const routesAuth = require("../framework/routes-auth.js");

// 依赖在注册时注入（闭包捕获），handler 签名仍是 (req, res)
// cfg 由 app.js 在装配阶段通过 init 传入 —— 见下方 setDeps
let table = null;

/**
 * 装配：注入运行期依赖后生成路由表。
 * 通用件需要 cfg（配置读写），而 cfg 在 app.js 里创建，故此处延迟装配。
 * @param {{cfg: object}} deps
 */
function init(deps) {
  table = tableFromRegister(routesAuth, {
    sendJson,
    readBody,
    cfg: deps.cfg,
    auth,
    setSessionCookie: auth.setSessionCookie,
  });
  return table;
}

module.exports = { init, get table() { return table; } };
