// @ts-check
// ============================================================
// 拾光集（Lumigather）- 主机信息路由
//   GET /api/host → { hostname, platform, version, ip }
// 供客户端状态栏显示主机身份；探测结果在 lib/host-info 里进程内缓存。
// 不返回连接延迟：往返延迟只能由客户端自己测，服务端测不出网络时延。
// ============================================================
"use strict";

const { jsonRes } = require("../lib/util");
const { getHostInfo } = require("../lib/host-info");

// GET /api/host（浏览开放：主机名/系统版本不是敏感信息）
async function apiHost(req, res) {
  const info = await getHostInfo();
  jsonRes(res, 200, info);
}

module.exports = { apiHost };
