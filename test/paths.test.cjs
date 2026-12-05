// ============================================================
// paths 单测：运行时数据根解析
//
// 重点：不设任何环境变量时必须等于项目根 —— 这保证仓库态部署行为零变化，
// 否则老部署的数据目录会突然改位置，缓存与上传内容都会"消失"。
// ============================================================
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const MOD = path.join(__dirname, "..", "server", "lib", "paths.js");

/** 清掉模块缓存后重新加载，让它在当前环境变量下重新求值 */
function fresh() {
  delete require.cache[require.resolve(MOD)];
  return require(MOD);
}

/** 临时设置环境变量并在回调结束后还原 */
function withEnv(pairs, fn) {
  const saved = {};
  for (const k of Object.keys(pairs)) {
    saved[k] = process.env[k];
    if (pairs[k] === undefined) delete process.env[k];
    else process.env[k] = pairs[k];
  }
  try {
    fn();
  } finally {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test("未设环境变量时数据根 = 项目根", () => {
  withEnv({ LUMIGATHER_DATA_DIR: undefined, GALLERY_DATA_DIR: undefined, DATA_DIR: undefined }, () => {
    const p = fresh();
    assert.strictEqual(p.dataRoot(), p.PROJECT_ROOT, "仓库态必须落在项目根");
  });
});

test("只认 LUMIGATHER_DATA_DIR：DATA_DIR 被忽略", () => {
  withEnv({ LUMIGATHER_DATA_DIR: "/tmp/probe-lumigather", DATA_DIR: "/tmp/probe-generic" }, () => {
    assert.strictEqual(fresh().dataRoot(), "/tmp/probe-lumigather");
  });
});

test("只设 DATA_DIR 时被忽略，落项目根", () => {
  withEnv({ LUMIGATHER_DATA_DIR: undefined, GALLERY_DATA_DIR: undefined, DATA_DIR: "/tmp/probe-generic" }, () => {
    const p = fresh();
    assert.strictEqual(p.dataRoot(), p.PROJECT_ROOT, "通用名 DATA_DIR 不再参与解析");
  });
});

test("空字符串与纯空白视为未设置", () => {
  withEnv({ LUMIGATHER_DATA_DIR: "", GALLERY_DATA_DIR: undefined, DATA_DIR: undefined }, () => {
    const p = fresh();
    assert.strictEqual(p.dataRoot(), p.PROJECT_ROOT, "空值不应把数据根变成当前工作目录");
  });
  withEnv({ LUMIGATHER_DATA_DIR: "   ", GALLERY_DATA_DIR: undefined, DATA_DIR: undefined }, () => {
    const p = fresh();
    assert.strictEqual(p.dataRoot(), p.PROJECT_ROOT, "空白同理");
  });
});

test("相对路径会被解析成绝对路径", () => {
  withEnv({ LUMIGATHER_DATA_DIR: "relative-probe", GALLERY_DATA_DIR: undefined, DATA_DIR: undefined }, () => {
    assert.ok(path.isAbsolute(fresh().dataRoot()), "dataRoot 必须返回绝对路径");
  });
});

test("旧前缀 GALLERY_DATA_DIR 被忽略", () => {
  // 只认 LUMIGATHER_ 前缀；旧前缀即使设置了也不能影响数据根，否则「改了却没生效」会变静默问题。
  withEnv({ LUMIGATHER_DATA_DIR: undefined, GALLERY_DATA_DIR: "/tmp/probe-legacy", DATA_DIR: undefined }, () => {
    const p = fresh();
    assert.strictEqual(p.dataRoot(), p.PROJECT_ROOT, "旧前缀必须被忽略");
  });
  withEnv(
    { LUMIGATHER_DATA_DIR: "/tmp/probe-new", GALLERY_DATA_DIR: "/tmp/probe-legacy", DATA_DIR: undefined },
    () => {
      assert.strictEqual(fresh().dataRoot(), "/tmp/probe-new", "两套同时存在时只取新前缀");
    },
  );
});
