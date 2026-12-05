// 图片尺寸解析与索引版本升级的测试。
//
// 为什么用**真实图片文件**而不是手写字节数组：手写 fixture 很容易和实现犯同一个错
// （本项目踩过：ZIP 那次 fixture 和实现一起错，130 条全绿却线上全挂）。
// 这里的断言值来自 ImageMagick `identify` 的独立输出，与解析器毫无共享逻辑：
//   sample-100x80.gif  → 100x80  GIF
//   sample-200x150.jpg → 200x150 JPEG
//   sample-320x240.png → 320x240 PNG
//   sample-640x480.webp→ 640x480 WEBP
//   real-loading-logo.png → 422x282（从真实图库下载的图，非生成物）
//
// 跑法：node test/image-dimensions.test.cjs

const assert = require("assert");
const fs = require("fs");
const path = require("path");

// 索引缓存会让"改了 header 再读"读到旧内容，测试里关掉
process.env.LUMIGATHER_INDEX_CACHE = "0";

const dimensions = require("../server/lib/image-dimensions");
const store = require("../server/lib/index-store");

const FIXTURES = path.join(__dirname, "fixtures", "images");
const CASE_CATEGORY = "__image_dimensions_test__";
const CASE_KEY = "dim-case";

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (error) {
    console.error(`  FAIL ${name}`);
    throw error;
  }
}

function fixture(name) {
  return path.join(FIXTURES, name);
}

console.log("image-dimensions");

test("真实 GIF：100x80", () => {
  assert.deepStrictEqual(dimensions.readDimensions(fixture("sample-100x80.gif")), { width: 100, height: 80 });
});

test("真实 JPEG：200x150", () => {
  assert.deepStrictEqual(dimensions.readDimensions(fixture("sample-200x150.jpg")), { width: 200, height: 150 });
});

test("真实 PNG：320x240", () => {
  assert.deepStrictEqual(dimensions.readDimensions(fixture("sample-320x240.png")), { width: 320, height: 240 });
});

test("真实 WebP：640x480", () => {
  assert.deepStrictEqual(dimensions.readDimensions(fixture("sample-640x480.webp")), { width: 640, height: 480 });
});

test("真实图库照片 PNG：422x282", () => {
  assert.deepStrictEqual(dimensions.readDimensions(fixture("real-loading-logo.png")), { width: 422, height: 282 });
});

test("内置实现单独可用（不依赖第三方库）", () => {
  // 即使将来装了 image-size，内置实现也必须独立正确 —— 它是零依赖场景下的唯一实现
  assert.deepStrictEqual(
    dimensions.readDimensionsBuiltin(fixture("sample-640x480.webp")),
    { width: 640, height: 480 },
  );
});

test("无 image-size 包时 backendName 是 builtin", () => {
  assert.strictEqual(dimensions.backendName, "builtin");
});

test("损坏文件返回 null 且不抛", () => {
  const broken = path.join(FIXTURES, "broken.png");
  fs.writeFileSync(broken, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]));
  try {
    assert.strictEqual(dimensions.readDimensions(broken), null);
  } finally {
    fs.rmSync(broken, { force: true });
  }
});

test("非图片文件返回 null", () => {
  assert.strictEqual(dimensions.readDimensions(path.join(__dirname, "..", "package.json")), null);
});

test("不支持的扩展名不尝试解析", () => {
  assert.strictEqual(dimensions.readDimensions(path.join(__dirname, "fixtures", "images", "notes.txt")), null);
});

test("文件不存在返回 null", () => {
  assert.strictEqual(dimensions.readDimensions(fixture("no-such-file.png")), null);
});

console.log("index version");

test("老版本索引（version 1）被判失效", () => {
  const entry = {
    k: CASE_KEY,
    dir: path.join(FIXTURES, "case-dir"),
    dirMtime: 1,
    images: [{ name: "a.png", path: "/x/a.png", url: "/api/media?file=%2Fx%2Fa.png", size: "1 KB", modified: "2024-01-01T00:00:00.000Z" }],
  };

  // 先按当前版本写一份，确认能读到
  store.upsertDirEntryJsonl(CASE_CATEGORY, CASE_KEY, entry);
  assert.ok(store.readDirEntryJsonl(CASE_CATEGORY, CASE_KEY), "当前版本写入后应能读到");

  // 把 header 改成 version 1（模拟升级前留下的老索引）
  const file = store.jsonlPathFor(CASE_CATEGORY);
  const lines = fs.readFileSync(file, "utf8").split("\n");
  const header = JSON.parse(lines[0]);
  header.version = 1;
  lines[0] = JSON.stringify(header);
  fs.writeFileSync(file, lines.join("\n"));

  assert.strictEqual(
    store.readDirEntryJsonl(CASE_CATEGORY, CASE_KEY),
    null,
    "version 1 的索引必须判失效，否则客户端永远拿不到 width/height",
  );
});

test("当前版本写入的条目带 width/height 字段位（扫描后由上层填充）", () => {
  const entry = {
    k: CASE_KEY,
    dir: path.join(FIXTURES, "case-dir"),
    dirMtime: 2,
    images: [
      {
        name: "a.png",
        path: "/x/a.png",
        url: "/api/media?file=%2Fx%2Fa.png",
        size: "1 KB",
        modified: "2024-01-01T00:00:00.000Z",
        width: 320,
        height: 240,
      },
    ],
  };
  store.upsertDirEntryJsonl(CASE_CATEGORY, CASE_KEY, entry);

  const readBack = store.readDirEntryJsonl(CASE_CATEGORY, CASE_KEY);
  assert.ok(readBack, "应能读回");
  assert.strictEqual(readBack.images[0].width, 320);
  assert.strictEqual(readBack.images[0].height, 240);
});

// 清理测试分类目录，避免污染真实索引
try {
  fs.rmSync(store.categoryDir(CASE_CATEGORY), { recursive: true, force: true });
} catch (_) {
  /* 清理失败不影响断言结果 */
}

console.log(`\n通过 ${passed} 条`);
