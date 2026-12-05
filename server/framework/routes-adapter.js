// ============================================================
// 路由适配器（框架层 · 通用）：闭包式 register(api) ↔ 表式 createRoute
//
// 用途：把闭包式路由件适配成表式路由。
//   闭包式写法是 `module.exports = function register(api) { api.route("GET","/api/x",fn) }`；
//   本适配器在调用 register 时用收集函数接住 route / routePublic 的注册，拼成表，
//   createRoute 可直接消费；公开路由挂在返回值 .public 上（与 module.exports.public 约定一致）。
//
// 为什么需要这层：框架的通用路由件（routes-auth.js、routes-auto-update.js）按闭包式注册，
//   走表式的项目不能直接消费；经本适配器转换一次，各项目共用同一份通用件，不复制逻辑。
//
// 用法（表式项目）：
//   const { tableFromRegister } = require("../framework/routes-adapter.js");
//   const authRoutes = require("../framework/routes-auth.js");
//   module.exports = tableFromRegister(authRoutes, { cfg, auth, sendJson, readBody, setSessionCookie });
// ============================================================
"use strict";

const { createRoute } = require("./route-factory");

/**
 * 把一个闭包式 register(api) 路由件转成表式。
 *
 * @param {Function} register  形如 (api) => void 的注册函数
 * @param {object}   deps      注入给 register 的依赖（cfg/auth/sendJson/readBody/autoUpdate/...）
 * @param {object}   [opts]
 * @param {string}   [opts.prefix]  给所有路径加前缀（默认不加）
 * @returns {Function} createRoute 表（公开路由挂在返回值的 .public 上）
 */
function tableFromRegister(register, deps, opts) {
  if (typeof register !== "function") {
    throw new Error("[routes-adapter] register 必须是函数");
  }
  const options = opts || {};
  const prefix = options.prefix || "";

  // key 形如 "GET /api/login"，多个方法用同一 key 时后者覆盖（与 createRoute 同语义）
  const authedTable = {};
  const publicTable = {};

  const collect = (bucket) => (method, path, handler) => {
    const m = String(method).toUpperCase();
    const p = prefix + path;
    // "*" 表示任意方法：createRoute 支持 "* /path" 形式
    bucket[m + " " + p] = handler;
    return handler;
  };

  const api = Object.assign({}, deps, {
    route: collect(authedTable),
    routePublic: collect(publicTable),
  });

  register(api);

  const table = createRoute(authedTable);
  // 公开路由：与 gbmd 的 module.exports.public 约定对齐
  table.public = createRoute(publicTable);
  // 也挂个空表兜底，避免调用方在无公开路由时对 undefined 取用
  return table;
}

module.exports = { tableFromRegister };
