// ============================================================
// 环境变量读取：统一前缀 LUMIGATHER_*
//
// 只认一套名字：调用方写 env("DATA_DIR") 就只读 LUMIGATHER_DATA_DIR。
// 不加任何旧前缀回退 —— 两套名字并存会让「设置了却没生效」变成静默问题，
// 也让变量名散落在多处、改名时靠 grep 逐个找必然漏。
//
// .env 装载也放在本模块（它只管环境变量，不依赖配置内容）：
//   每行 KEY=VALUE，# 开头为注释；不覆盖已存在的真实环境变量（真实 env 优先级最高）。
//   任何一次读取都会先确保装载完成，因此「进程启动就 require 的模块」也能读到 .env，
//   不会出现「先读的人看不到 .env、跑过一轮请求后才生效」的顺序问题。
// ============================================================
"use strict";

const fs = require("fs");
const path = require("path");

const PREFIX = "LUMIGATHER_";

// 本文件位于 <项目根>/server/lib/env.js
const DOTENV = path.join(path.resolve(__dirname, "..", ".."), ".env");

/**
 * 装载项目根 .env（幂等，只读一次）。
 * 键名为 LUMIGATHER_*；不覆盖已在真实环境变量里的键。
 */
function loadDotEnvOnce() {
  if (loadDotEnvOnce.__done) return;
  loadDotEnvOnce.__done = true;
  try {
    if (!fs.existsSync(DOTENV)) return;
    for (const raw of fs.readFileSync(DOTENV, "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const i = line.indexOf("=");
      if (i <= 0) continue;
      const k = line.slice(0, i).trim();
      let v = line.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (!(k in process.env)) process.env[k] = v;
    }
  } catch (_) {
    /* .env 缺失或不可读：忽略，走默认值 */
  }
}

/**
 * 读一个环境变量。
 * @param {string} name 不带前缀的名字（如 "INDEX_CACHE_MB"）
 * @returns {string|undefined} 未设置时返回 undefined
 */
function env(name) {
  loadDotEnvOnce();
  return process.env[PREFIX + name];
}

/**
 * 读整数环境变量：缺失、空串、非数字一律返回 undefined，交给调用方兜底默认值。
 * @param {string} name 不带前缀的名字
 * @returns {number|undefined}
 */
function envInt(name) {
  const raw = env(name);
  if (raw === undefined || String(raw).trim() === "") return undefined;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? n : undefined;
}

module.exports = { env, envInt, loadDotEnvOnce, PREFIX, DOTENV };
