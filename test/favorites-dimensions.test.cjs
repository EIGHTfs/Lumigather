// 收藏记录的「尺寸」（宽×高）回归防线
//
// 现象：安卓端图片详情页有「尺寸 960×954」这一栏，但**从收藏打开时显示 —**。
// 根因：收藏记录历来只存 src/name/title/cat/dir/size/root/addedAt，没有 width/height；
//   /api/images 才带宽高，所以「库里看有尺寸、收藏里没有」。
// 修法：写入侧客户端带上 width/height；服务端 POST 没收到就自己读一次文件头兜底；
//   GET 列表时对老记录按 src 反解本地文件补尺寸（只读文件头 + 内存缓存，不回写数据文件）。
//
// 这里锁住三件容易被改坏的事：src → 本地路径的反解、读不到时返回 null（不能抛）、
// 已有宽高的记录不被覆盖。
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const path = require("path");

const { localPathFromSrc, dimensionsFor, withDimensions } = require(path.join(__dirname, "..", "server", "routes", "favorites.js"));

const MEDIA = (p) => `/api/media?file=${encodeURIComponent(p)}`;

test("src → 本地路径：只认 /api/media 的 file 参数，压缩包内图源码直接放弃", () => {
  assert.strictEqual(localPathFromSrc(MEDIA("/a/b/c.png")), "/a/b/c.png");
  assert.strictEqual(localPathFromSrc(MEDIA("/带 空格/中文.png")), "/带 空格/中文.png");
  // 压缩包内图：需要解包才有尺寸，不做昂贵操作
  assert.strictEqual(
    localPathFromSrc("/api/zip/img?path=%2Fa%2Fx.zip&file=inside.png"), null);
  assert.strictEqual(localPathFromSrc(""), null);
  assert.strictEqual(localPathFromSrc(null), null);
  assert.strictEqual(localPathFromSrc("/api/media"), null);
  assert.strictEqual(localPathFromSrc("/api/media?file=relative/no-slash.png"), null);
});

test("读不到文件/坏文件时返回 null，绝不抛错（列表不能因为一条坏收藏整块 500）", () => {
  assert.strictEqual(dimensionsFor(MEDIA("/definitely/not/here-xyz.png")), null);
  assert.strictEqual(dimensionsFor("/api/zip/img?path=a.zip&file=b.png"), null);
  assert.strictEqual(dimensionsFor(undefined), null);
});

test("withDimensions：已有的宽高原样保留，缺的补，补不到的保持原状", () => {
  const list = [
    { src: MEDIA("/x.png"), width: 100, height: 200, name: "has" },
    { src: "/api/zip/img?path=a.zip&file=b.png", name: "zip" },
    { src: MEDIA("/definitely/not/here-xyz.png"), name: "missing-file" },
  ];
  const out = withDimensions(list);
  assert.deepStrictEqual(out[0], list[0]);                       // 不被覆盖
  assert.strictEqual(out[1].width, undefined);                   // 补不到就不加字段
  assert.strictEqual(out[2].width, undefined);
  assert.strictEqual(out.length, 3);
});
