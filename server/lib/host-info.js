// ============================================================
// 拾光集（Lumigather）- 主机信息
// 给客户端显示「主机名 / 系统身份 / 系统版本 / 内网 IP」。
//  - 系统身份与版本/IP 来自 sys-id（ESM 包，这里动态 import）
//  - 主机名用 Node 内置 os.hostname()：sys-id 不支持 hostname 能力
//  - 探测成本高（读文件 + 跑子进程取 IP），进程内只算一次；系统升级/换 IP 后重启即刷新
//  - 任何一步失败都降级为 Unknown / null，绝不把异常抛给调用方（主机信息不该让接口 500）
// ============================================================
"use strict";

const os = require("os");

const UNKNOWN_PLATFORM = "Unknown";
const UNKNOWN_HOSTNAME = "unknown";
const CAPABILITIES = ["version", "ip"];

/** 只接受非空字符串，其余（undefined/null/数字/空串）一律 null —— 客户端按 null 显示"未知" */
function textOrNull(value) {
  return typeof value === "string" && value.trim() ? value : null;
}

/** 默认探测：先同步识别系统身份，再取 version/ip 能力（能力调用返回 Promise） */
async function detectDefault() {
  const { detectPlatform } = await import("sys-id");
  const identity = detectPlatform();
  const platform = Object.keys(identity)[0] || UNKNOWN_PLATFORM;
  const fields = (await detectPlatform(CAPABILITIES))[platform] || {};
  return { platform, version: textOrNull(fields.version), ip: textOrNull(fields.ip) };
}

function hostnameDefault() {
  return os.hostname();
}

/**
 * 造一个带缓存的 getHostInfo。
 * @param {object} [deps] 仅测试注入：{ detect, hostname }
 * @returns {() => Promise<{hostname: string, platform: string, version: string|null, ip: string|null}>}
 */
function createHostInfo(deps = {}) {
  const detect = deps.detect || detectDefault;
  const hostname = deps.hostname || hostnameDefault;
  let detectedTask = null;

  // 探测只跑一次：失败也缓存（缓存失败结果同样避免每次请求都去撞同一堵墙）
  function detected() {
    if (!detectedTask) {
      detectedTask = Promise.resolve()
        .then(detect)
        .then((result) => ({
          platform: (result && result.platform) || UNKNOWN_PLATFORM,
          version: textOrNull(result && result.version),
          ip: textOrNull(result && result.ip),
        }))
        .catch(() => ({ platform: UNKNOWN_PLATFORM, version: null, ip: null }));
    }
    return detectedTask;
  }

  return function getHostInfo() {
    return detected().then((info) => {
      let name = UNKNOWN_HOSTNAME;
      try {
        name = hostname() || UNKNOWN_HOSTNAME;
      } catch (_) {
        // 极端环境 os.hostname() 也会抛：主机名降级，不影响其余字段
      }
      return { hostname: name, platform: info.platform, version: info.version, ip: info.ip };
    });
  };
}

// 进程内单例：路由用它，保证整个进程只探测一次
const getHostInfo = createHostInfo();

module.exports = { createHostInfo, getHostInfo, UNKNOWN_PLATFORM, UNKNOWN_HOSTNAME };
