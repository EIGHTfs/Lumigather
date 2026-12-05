// 目录排序比较器（server/lib/sort-dirs.js）的回归防线
//
// ⚠️ 为什么这里要「先探测再断言」：断言的中文顺序来自 `Intl.Collator("zh-CN")`，
// 而中文 collation 取决于运行环境的 ICU 构建/数据。同一台机器上，普通进程里正常、
// `node --test` 起的子进程里偶发退化成码点序 ⇒ 断言时绿时红（实测 6/6 与 4/2 两种结果）。
// 那是**环境能力**问题，不是排序逻辑问题，不该让门禁变成随机红。
// 所以：先探测 collation 是否按拼音工作，退化就 skip（并打印诊断），不冒充红灯；
// 下面这些断言因此只在 collation 可用的环境里生效，逻辑本身另用「不自带 locale 的 ASCII 排序」兜住。
//
// 顺带提醒：本文件里的期望序列是**拼音序**（阿 a < 崩 beng < 王 wang < 原 yuan），
// 码点序恰好相反（原 < 崩 < 王 < 阿），所以一旦有人把比较器换成码点序，这里会红。
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const path = require("path");

const { sortDirs, normalizeSortKey, SORT_KEYS } =
  require(path.join(__dirname, "..", "server", "lib", "sort-dirs.js"));

/** 只取 name 序列，便于断言 */
const names = (list) => list.map(d => d.name);

/** 拼音探针：用四个字确认 collator 真的在做中文排序（码点序下这四条不会同时成立） */
function collationUsable() {
  const collator = new Intl.Collator("zh-CN");
  const cmp = collator.compare.bind(collator);
  return cmp("阿卡", "崩坏3") < 0
      && cmp("崩坏3", "王者荣耀") < 0
      && cmp("王者荣耀", "原神") < 0;
}

const COLLATION_OK = collationUsable();

/** 中文序断言前的守卫：环境不支持就 skip（打印诊断，便于排查），返回 true 表示已跳过 */
function skipIfNoCollation(t) {
  if (COLLATION_OK) return false;
  const collator = new Intl.Collator("zh-CN");
  const sorted = ["阿卡", "崩坏3", "王者荣耀", "原神"].sort((a, b) => collator.compare(a, b));
  console.log("[skip] 当前运行环境的 Intl.Collator('zh-CN') 未按拼音序工作，跳过中文序断言。"
    + `\n  icu=${process.versions.icu} locale=${collator.resolvedOptions().locale}`
    + ` supported=${JSON.stringify(Intl.Collator.supportedLocalesOf(["zh-CN"]))}`
    + `\n  期望：阿卡 < 崩坏3 < 王者荣耀 < 原神\n  实际：${sorted.join(" < ")}`);
  t.skip("运行环境 ICU collation 不可用（诊断已打印）");
  return true;
}

const SAMPLE = [
  { name: "原神", count: 1, mtime: 1796436000000 },      // 12-05
  { name: "崩坏3", count: 3, mtime: 1796090400000 },     // 12-01
  { name: "王者荣耀", count: 2, mtime: 1795140000000 },  // 11-20
  { name: "阿卡", count: 1, mtime: 1796263200000 },      // 12-03
  { name: "sub1", count: 2, mtime: 1795000000000 },      // 11-19（与 sub2 平局）
  { name: "sub2", count: 2, mtime: 1795000000000 },
  { name: "beta", count: 0, mtime: 0 },
];

test("sort=name 用中文拼音序（不是码点序）", (t) => {
  // 自证（不依赖 ICU，先跑）：这组样本的码点序与拼音序**相反**，
  // 所以下面那条断言一旦变绿就证明拿到的不是码点序；若样本选错了（两序相同），这条会先红。
  const codepointOrder = SAMPLE.map(d => d.name).slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  assert.deepStrictEqual(codepointOrder,
    ["beta", "sub1", "sub2", "原神", "崩坏3", "王者荣耀", "阿卡"],
    "样本的码点序不是预期形态 ⇒ 这组用例验证不了「是不是拼音序」");
  assert.notDeepStrictEqual(codepointOrder, ["阿卡", "崩坏3", "王者荣耀", "原神", "beta", "sub1", "sub2"],
    "样本的码点序与拼音序相同 —— 换成语料");

  if (skipIfNoCollation(t)) return;
  // 拼音序：阿(a) < 崩(beng) < 王(wang) < 原(yuan)，且中文整体排在拉丁字母之前
  assert.deepStrictEqual(names(sortDirs(SAMPLE, "name")),
    ["阿卡", "崩坏3", "王者荣耀", "原神", "beta", "sub1", "sub2"]);
});

test("sort=count 张数降序，平局按拼音名升序", (t) => {
  if (skipIfNoCollation(t)) return;
  // 3 崩坏3 → 2 王者荣耀/sub1/sub2（拼音：王 w 在 sub 之前）→ 1 阿卡/原神（阿 a < 原 yuan）→ 0 beta
  assert.deepStrictEqual(names(sortDirs(SAMPLE, "count")),
    ["崩坏3", "王者荣耀", "sub1", "sub2", "阿卡", "原神", "beta"]);
});

test("sort=time 按修改时间降序，平局按拼音名升序", (t) => {
  if (skipIfNoCollation(t)) return;
  assert.deepStrictEqual(names(sortDirs(SAMPLE, "time")),
    ["原神", "阿卡", "崩坏3", "王者荣耀", "sub1", "sub2", "beta"]);
});

test("sort 缺省/非法值都回落 name", () => {
  // 纯 ASCII 名称：无论 collation 是否可用，顺序都确定（这条不依赖 ICU）
  const dirs = [{ name: "b" }, { name: "a" }];
  for (const raw of [undefined, null, "", "  ", "NAME", "Size", "wat", 123]) {
    assert.deepStrictEqual(names(sortDirs(dirs, raw)), ["a", "b"], `raw=${String(raw)}`);
  }
  assert.strictEqual(normalizeSortKey("TIME"), "time");
  assert.strictEqual(normalizeSortKey(" count "), "count");
  assert.deepStrictEqual(SORT_KEYS, ["name", "count", "time"]);
});

test("count<0（张数未知）当 0 ⇒ 排最后；缺 mtime 当 0 ⇒ 排最后", () => {
  // 全 ASCII：平局分支（名称升序）不依赖中文 collation
  const byCount = [
    { name: "zeta", count: -1 },              // 未知 → 0
    { name: "alpha", count: 1 },
    { name: "beta", count: 0 },
    { name: "gamma" },                        // 缺失 → 0
  ];
  assert.deepStrictEqual(names(sortDirs(byCount, "count")),
    ["alpha", "beta", "gamma", "zeta"]);      // 0 与 0 平局 → 按名称

  const byTime = [
    { name: "old", count: 1 },                // mtime 缺失 → 0
    { name: "new", count: 1, mtime: 500 },
    { name: "mid", count: 1, mtime: -5 },     // 非法 → 0
  ];
  assert.deepStrictEqual(names(sortDirs(byTime, "time")),
    ["new", "mid", "old"]);                   // 0 与 0 平局 → 按名称
});

test("不改入参数组；空/单元素原样返回", () => {
  const dirs = [{ name: "b", count: 1 }, { name: "a", count: 2 }];
  const before = names(dirs);
  const sorted = sortDirs(dirs, "name");
  assert.deepStrictEqual(names(dirs), before, "入参数组被就地改动了");
  assert.notStrictEqual(sorted, dirs, "应返回新数组");
  assert.deepStrictEqual(sortDirs([], "name"), []);
  assert.deepStrictEqual(names(sortDirs([{ name: "only" }], "count")), ["only"]);
  assert.deepStrictEqual(sortDirs(null, "name"), []);
});
