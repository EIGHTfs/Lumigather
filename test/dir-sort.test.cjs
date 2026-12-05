// 目录排序比较器（server/lib/sort-dirs.js）的回归防线
//
// 为什么要单测：排序结果既影响网页端显示，也影响安卓端将来直接消费 /api/dir 的顺序。
// 一旦比较器搞错（比如用码点序代替拼音序、平局不稳定、未知张数没归一），
// 页面本身不会报错、只会「顺序怪」，靠肉眼很难发现 —— 只能靠锁死具体序列。
//
// 这里用「崩坏3 / 王者荣耀 / 原神 / 阿卡」四个名字，它们的码点序与拼音序完全不同：
//   码点序：原神 < 崩坏3 < 王者荣耀 < 阿卡
//   拼音序：阿卡(a) < 崩坏3(beng) < 王者荣耀(wang) < 原神(yuan)
// 所以断言拼音序就等于断言「不是码点序」。
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const path = require("path");

const { sortDirs, normalizeSortKey, SORT_KEYS } = require(path.join(__dirname, "..", "server", "lib", "sort-dirs.js"));

/** 只取 name 序列，便于断言 */
const names = (list) => list.map(d => d.name);

test("sort=name 用中文拼音序（不是码点序）", () => {
  const dirs = [
    { name: "原神", count: 1, mtime: 1000 },
    { name: "崩坏3", count: 3, mtime: 3000 },
    { name: "王者荣耀", count: 2, mtime: 2000 },
    { name: "阿卡", count: 1, mtime: 4000 },
    { name: "beta", count: 0, mtime: 0 },
  ];
  assert.deepStrictEqual(names(sortDirs(dirs, "name")),
    ["阿卡", "崩坏3", "王者荣耀", "原神", "beta"]);
  // 反证：码点序长这样，说明上面确实是拼音序
  assert.notDeepStrictEqual(names(sortDirs(dirs, "name")),
    names(dirs.slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))));
});

test("sort 缺省/非法值都回落 name", () => {
  const dirs = [{ name: "b" }, { name: "a" }];
  for (const raw of [undefined, null, "", "  ", "NAME", "Size", "wat", 123]) {
    assert.deepStrictEqual(names(sortDirs(dirs, raw)), ["a", "b"], `raw=${String(raw)}`);
  }
  assert.strictEqual(normalizeSortKey("TIME"), "time");
  assert.strictEqual(normalizeSortKey(" count "), "count");
  assert.deepStrictEqual(SORT_KEYS, ["name", "count", "time"]);
});

test("sort=count 张数降序，平局按拼音名升序", () => {
  const dirs = [
    { name: "阿卡", count: 1, mtime: 100 },
    { name: "崩坏3", count: 3, mtime: 300 },
    { name: "原神", count: 1, mtime: 900 },
    { name: "王者荣耀", count: 2, mtime: 200 },
    { name: "sub1", count: 2, mtime: 50 },
  ];
  assert.deepStrictEqual(names(sortDirs(dirs, "count")),
    ["崩坏3", "王者荣耀", "sub1", "阿卡", "原神"]);
});

test("sort=time 按修改时间降序，平局按拼音名升序", () => {
  const dirs = [
    { name: "崩坏3", count: 3, mtime: 1796090400000 },   // 12-01
    { name: "原神", count: 1, mtime: 1796436000000 },    // 12-05
    { name: "王者荣耀", count: 2, mtime: 1795140000000 }, // 11-20
    { name: "阿卡", count: 1, mtime: 1796263200000 },    // 12-03
    { name: "sub1", count: 2, mtime: 1795000000000 },    // 11-19（比王者荣耀更旧）→ 与 sub2 平局按名
    { name: "sub2", count: 2, mtime: 1795000000000 },
  ];
  assert.deepStrictEqual(names(sortDirs(dirs, "time")),
    ["原神", "阿卡", "崩坏3", "王者荣耀", "sub1", "sub2"]);
});

test("count<0（张数未知）当 0 ⇒ 排最后；缺 mtime 当 0 ⇒ 排最后", () => {
  const byCount = [
    { name: "zeta", count: -1 },              // 未知 → 0
    { name: "alpha", count: 1 },
    { name: "beta", count: 0 },
    { name: "gamma" },                        // 缺失 → 0
  ];
  assert.deepStrictEqual(names(sortDirs(byCount, "count")),
    ["alpha", "beta", "gamma", "zeta"]);      // 0 与 0 平局 → 按拼音名

  const byTime = [
    { name: "old", count: 1 },                // mtime 缺失 → 0
    { name: "new", count: 1, mtime: 500 },
    { name: "mid", count: 1, mtime: -5 },     // 非法 → 0
  ];
  assert.deepStrictEqual(names(sortDirs(byTime, "time")),
    ["new", "mid", "old"]);                   // 0 与 0 平局 → 按拼音名
});

test("不改入参数组；空/单元素原样返回", () => {
  const dirs = [{ name: "b", count: 1 }, { name: "a", count: 2 }];
  const before = dirs.map(d => d.name);
  const sorted = sortDirs(dirs, "name");
  assert.deepStrictEqual(dirs.map(d => d.name), before, "入参数组被就地改动了");
  assert.notStrictEqual(sorted, dirs, "应返回新数组");
  assert.deepStrictEqual(sortDirs([], "name"), []);
  assert.deepStrictEqual(names(sortDirs([{ name: "only" }], "count")), ["only"]);
  assert.deepStrictEqual(sortDirs(null, "name"), []);
});
