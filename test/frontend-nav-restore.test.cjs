// 「记住上次访问目录」的回归防线（源码契约 + 逻辑复现）
//
// 背景：首次 render() 发生在 loadAPIImages() 之前，那时 arrrangeLayer() 必然返回空；
// 若把「还没加载」当成「记忆路径已失效」，每刷新一次就会自动上退一级、并把退化后的
// 路径写回 localStorage —— 用户看到的现象是「刷新一次掉一层目录」。
//
// 这类缺陷只有真实渲染才暴露（单元测试跑不到浏览器时序），所以这里用两层廉价防线：
//   ① 源码契约：兜底块必须带 layerLoaded 前置条件，且该标志必须在数据合并后置真
//   ② 逻辑复现：用最小状态机模拟「加载前判空 vs 加载后判空」，锁住正确语义
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const SRC_DIR = path.join(__dirname, "..", "web", "src");

/** 契约跨多个源模块（兜底判断在 main.js、装载置真在 data.js、初始声明在 state.js），
 *  因此把 web/src 下所有模块拼起来做源码契约校验 —— 只读单个文件会随着搬家失效。 */
function readAllSources() {
  // 递归收集（web/src 有 core/ui/data/sort 子目录）：只扫顶层会静默漏检子目录模块
  const files = [];
  (function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.name.endsWith(".js")) files.push(p);
    }
  })(SRC_DIR);
  files.sort();
  return files.map(f => fs.readFileSync(f, "utf8")).join("\n");
}

test("恢复记忆路径的兜底必须等本层数据加载完成（源码契约）", function () {
  const source = readAllSources();

  // ① 兜底判断必须带 layerLoaded 前置条件
  const guardPattern = /if\s*\(\s*state\.navRestoredFromMemory\s*&&\s*state\.currentPath\s*&&\s*state\.layerLoaded\s*\)/;
  assert.ok(guardPattern.test(source), "兜底块缺少 layerLoaded 前置条件：会把「尚未加载」当成「路径失效」");

  // ② 不能存在不带前置条件的写法（漏掉这一条就等于没修）
  const unguardedPattern = /if\s*\(\s*state\.navRestoredFromMemory\s*&&\s*state\.currentPath\s*\)/;
  assert.ok(!unguardedPattern.test(source), "仍存在不带 layerLoaded 的兜底判断");

  // ③ 标志必须在数据合并之后置真（在数据装载模块内出现）
  assert.ok(/state\.layerLoaded\s*=\s*true/.test(source), "layerLoaded 从未被置真，兜底将永不生效");
  // 初始值声明在共享状态对象里（跨模块共享同一份状态，见 web/src/state.js）
  assert.ok(/layerLoaded:\s*false/.test(source), "layerLoaded 缺少初始声明");
});

test("空层语义：加载前不算失效、加载后真空才允许上退一级", function () {
  // 用与实现同构的最小状态机复现判定逻辑，锁住「加载前不判空」这条语义
  function decideRestore(layerLoaded, currentPath, subDirCount, imageCount) {
    if (!(currentPath && layerLoaded)) return { action: "keep" };
    if (subDirCount > 0 || imageCount > 0) return { action: "keep" };
    return { action: "climb", to: currentPath.split("/").slice(0, -1).join("/") };
  }

  // 加载前：数据一定为空，但必须保持路径不动（修复前这里是 climb，正是掉级的根因）
  assert.deepStrictEqual(decideRestore(false, "a/b/c", 0, 0), { action: "keep" });

  // 加载后且该目录确有内容：保持
  assert.deepStrictEqual(decideRestore(true, "a/b/c", 0, 2), { action: "keep" });
  assert.deepStrictEqual(decideRestore(true, "a/b/c", 1, 0), { action: "keep" });

  // 加载后确认是空目录（记忆路径已失效）：上退一级，语义保留
  assert.deepStrictEqual(decideRestore(true, "a/b/c", 0, 0), { action: "climb", to: "a/b" });

  // 根层不处理（currentPath 为空时无论加载与否都不动）
  assert.deepStrictEqual(decideRestore(true, "", 0, 0), { action: "keep" });
});
