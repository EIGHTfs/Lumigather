// ============================================================
// 运行时数据根目录解析
//
// 三个运行期数据目录（cache-gifs / cache-index / uploads）此前各自硬编码在项目根。
// 以 npm 包方式安装时，升级会连带覆盖掉缓存与用户上传内容，因此必须能落到包目录之外。
//
// 取值优先级（高 → 低）：
//   1. LUMIGATHER_DATA_DIR  部署方显式指定（新名，语义 = 数据根）
//   2. GALLERY_DATA_DIR     旧名兼容（由 lib/env.js 统一回退）
//   3. DATA_DIR             通用约定
//   4. GBMD_DATA_DIR        历史专名兼容（老部署/老测试仍可能设置）
//   5. <项目根>             仓库态默认 —— 不设任何变量时行为与引入本模块前完全一致
//
// 唯一解析入口：所有需要「数据根」的地方都必须调 dataRoot()，禁止各自再写
// `process.env.XXX || ...` —— 变量名散落多处时，新增/改名只能靠 grep 逐个找，必然漏。
//
// 只读环境变量：不创建目录、不校验存在性，由各使用处按需 mkdir。
// ============================================================
"use strict";

const path = require("path");
// 环境变量统一读口：新名优先、旧名回退（见 lib/env.js）
const { env } = require("./env");

/** 代码所在的项目根（server/lib/ 上两级） */
const PROJECT_ROOT = path.resolve(__dirname, "..", "..");

/**
 * 运行时数据根目录
 * @returns {string} 绝对路径
 */
function dataRoot() {
  const dir = env("DATA_DIR") || process.env.DATA_DIR || process.env.GBMD_DATA_DIR;
  if (dir && String(dir).trim()) return path.resolve(String(dir).trim());
  return PROJECT_ROOT;
}

module.exports = { PROJECT_ROOT, dataRoot };
