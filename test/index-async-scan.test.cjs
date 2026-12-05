// 扫描异步化的**顺序与内容一致性**测试。
//
// 异步化最容易出的事不是"报错"，而是"顺序变了"：readdir 顺序 + 就地递归产出的图片数组，
// 前端直接按它分组/排卡片；一旦并发读目录让完成顺序错开，用户看到的就是"卡片顺序莫名其妙变了"。
// 所以这里的判据不是"能扫出来"，而是**与同步实现逐项深度相等**。

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.LUMIGATHER_INDEX_CACHE = "0";

const store = require("../server/lib/index-store");

const FIXTURES = path.join(__dirname, "fixtures", "images");

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (error) {
    console.error(`  FAIL ${name}`);
    throw error;
  }
}

/** 造一棵有多层、多种扩展名、含空目录的树 */
function makeTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "async-scan-"));
  const put = (relative, sourceFile) => {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(FIXTURES, sourceFile), target);
  };
  put("a-1.png", "sample-320x240.png");
  put("a-2.jpg", "sample-200x150.jpg");
  put("empty-dir/.keep", "sample-100x80.gif"); // 有文件但不是图片 → 该目录 items 里只有非图片，不产出
  put("sub/b-1.webp", "sample-640x480.webp");
  put("sub/b-2.gif", "sample-100x80.gif");
  put("sub/deep/c-1.png", "real-loading-logo.png");
  fs.writeFileSync(path.join(root, "notes.txt"), "not an image");
  return root;
}

(async () => {
  console.log("async scan parity");

  await test("单目录：同步与异步产出的 items/images 深度相等", async () => {
    const sync = store.scanDirShallow(FIXTURES);
    const asyncResult = await store.scanDirShallowAsync(FIXTURES);

    assert.deepStrictEqual(
      asyncResult.images.map((image) => image.name),
      sync.images.map((image) => image.name),
      "图片顺序必须一致",
    );
    assert.deepStrictEqual(asyncResult.images, sync.images, "图片内容必须逐字段一致（含 width/height）");
    assert.deepStrictEqual(asyncResult.items, sync.items, "items 也要一致（含子目录占位顺序）");
    assert.strictEqual(asyncResult.dirMtime, sync.dirMtime, "目录 mtime 一致");
  });

  await test("多层树：逐目录比对同步/异步结果", async () => {
    const root = makeTree();
    try {
      const dirs = [root, path.join(root, "sub"), path.join(root, "sub", "deep"), path.join(root, "empty-dir")];
      for (const dir of dirs) {
        const sync = store.scanDirShallow(dir);
        const asyncResult = await store.scanDirShallowAsync(dir);
        assert.deepStrictEqual(asyncResult.items, sync.items, `items 不一致：${dir}`);
        assert.deepStrictEqual(asyncResult.images, sync.images, `images 不一致：${dir}`);
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await test("不存在 / 无权限的目录：两边都返回空且不抛", async () => {
    const missing = path.join(os.tmpdir(), "definitely-not-here-" + Date.now());
    const sync = store.scanDirShallow(missing);
    const asyncResult = await store.scanDirShallowAsync(missing);
    assert.deepStrictEqual(asyncResult.items, []);
    assert.deepStrictEqual(asyncResult.images, []);
    assert.strictEqual(asyncResult.dirMtime, 0);
    assert.deepStrictEqual(asyncResult.items, sync.items);
  });

  await test("walkWithIndex 的图片顺序与递归参照实现一致", async () => {
    const root = makeTree();
    try {
      // 参照实现：完全同步的「readdir 顺序 + 就地递归」，与改动前的行为等价
      const expected = [];
      const walk = (dir) => {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
        for (const entry of entries) {
          if (entry.isDirectory()) { walk(path.join(dir, entry.name)); continue; }
          if (/\.(jpe?g|png|gif|webp)$/i.test(entry.name)) expected.push(entry.name);
        }
      };
      walk(root);

      const result = await store.walkWithIndex("__async_parity__", root, { persist: false });
      assert.deepStrictEqual(
        result.images.map((image) => image.name),
        expected,
        "walkWithIndex 的产出顺序必须与同步参照实现逐项一致",
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      try { fs.rmSync(store.categoryDir("__async_parity__"), { recursive: true, force: true }); } catch (_) { /* ignore */ }
    }
  });

  await test("异步读尺寸与同步读尺寸结果一致（4 种格式）", async () => {
    const dimensions = require("../server/lib/image-dimensions");
    const files = ["sample-100x80.gif", "sample-200x150.jpg", "sample-320x240.png", "sample-640x480.webp"];
    for (const file of files) {
      const full = path.join(FIXTURES, file);
      assert.deepStrictEqual(
        await dimensions.readDimensionsAsync(full),
        dimensions.readDimensions(full),
        `尺寸解析不一致：${file}`,
      );
    }
  });

  console.log(`\n通过 ${passed} 条`);
})();
