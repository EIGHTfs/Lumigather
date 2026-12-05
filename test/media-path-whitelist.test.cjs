// test/media-path-whitelist.test.cjs —— /api/media 的路径白名单与上传图地址回归测试
//
// 背景：`apiMedia` 原来只 `fs.existsSync` 就返回文件，等于**任意文件读取**
// （不带 cookie 也能读 /etc/passwd）。这里锁住四类行为：
//   ① 根内文件 200（正常图片不能因为加白名单而挂掉 —— 这是最大的风险）
//   ② 根外文件 403（拒绝，不是"没有"）
//   ③ `..` 穿越 403
//   ④ 指向根外的 symlink 403（字面路径在根内、真实文件在根外）
//
// 另外锁住上传图的地址形态：/api/uploaded 给的 src 必须是 /api/media?file=，
// 不能再是 /uploads/xxx（服务端没有那个静态路由，老 bug 会 404）。

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const stream = require("node:stream");

// 白名单从环境变量读根：必须在 require 被测模块**之前**设好
const FIXTURE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "media-root-"));
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "media-data-"));
process.env.LUMIGATHER_FS_ROOT = FIXTURE_ROOT;
process.env.LUMIGATHER_DATA_DIR = DATA_DIR;
fs.mkdirSync(path.join(DATA_DIR, "uploads"), { recursive: true });

const { apiMedia } = require(path.join(__dirname, "..", "server", "routes", "browse.js"));

class FakeRes extends stream.Writable {
  constructor() {
    super();
    this.statusCode = null;
    this.headers = null;
    this.body = Buffer.alloc(0);
  }

  writeHead(code, h) {
    this.statusCode = code;
    this.headers = h || {};
    return this;
  }

  _write(chunk, enc, cb) {
    this.body = Buffer.concat([this.body, Buffer.from(chunk)]);
    cb();
  }
}

function request(filePath) {
  return new Promise((resolve) => {
    const res = new FakeRes();
    res.on("finish", () => resolve(res));
    apiMedia({ file: encodeURIComponent(filePath) }, res, {});
  });
}

// 造一张真实 PNG 到指定目录（用仓库里已有的真实图，不手写字节）
const REAL_PNG = path.join(__dirname, "fixtures", "images", "sample-320x240.png");
const INSIDE = path.join(FIXTURE_ROOT, "inside.png");
fs.copyFileSync(REAL_PNG, INSIDE);

test("根内文件：200 且尺寸头正确（白名单不能误伤正常图片）", async () => {
  const res = await request(INSIDE);

  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["X-Image-Width"], "320", `实际头：${JSON.stringify(res.headers)}`);
  assert.equal(res.headers["X-Image-Height"], "240");
});

test("根外文件：403（拒绝语义，不是 404）", async () => {
  const outside = path.join(os.tmpdir(), "outside-" + Date.now() + ".txt");
  fs.writeFileSync(outside, "should never be served");
  try {
    const res = await request(outside);
    assert.equal(res.statusCode, 403, "根外文件必须 403");
    // 403 的正文是拒绝文案，**不能**是文件内容 —— 这才是"没有泄露"的判据
    assert.equal(res.body.toString("utf8"), "Forbidden");
  } finally {
    fs.rmSync(outside, { force: true });
  }
});

test("`..` 穿越：403", async () => {
  const traversal = path.join(FIXTURE_ROOT, "..", "..", "etc", "hostname");
  const res = await request(traversal);
  // 穿越目标是否存在都算越界：存在 → 403；不存在 → 404（但绝不能 200）
  assert.ok(res.statusCode === 403 || res.statusCode === 404, `实际 ${res.statusCode}`);
  assert.notEqual(res.statusCode, 200);
});

test("指向根外的 symlink：403", async () => {
  const outside = path.join(os.tmpdir(), "symlink-target-" + Date.now() + ".txt");
  fs.writeFileSync(outside, "target outside root");
  const link = path.join(FIXTURE_ROOT, "evil-link.png");
  try {
    fs.symlinkSync(outside, link);
    const res = await request(link);
    assert.equal(res.statusCode, 403, "字面在根内、真实文件在根外 → 必须 403");
  } finally {
    fs.rmSync(link, { force: true });
    fs.rmSync(outside, { force: true });
  }
});

test("不存在的路径：仍是 404", async () => {
  const res = await request(path.join(FIXTURE_ROOT, "no-such-file.png"));
  assert.equal(res.statusCode, 404);
});

test("上传图地址形态：src 走 /api/media，不再出现 /uploads/", () => {
  // 直接查 upload.js 的列表实现产出的字段形态（走真实模块，不 mock）
  const uploadModule = require(path.join(__dirname, "..", "server", "routes", "upload.js"));
  const res = new FakeRes();
  uploadModule.apiUploaded({}, res);
  // apiUploaded 是同步 jsonRes：body 里就是 JSON
  const text = res.body.toString("utf8");
  assert.ok(!text.includes('"/uploads/'), `列表里不该再有 /uploads/ 地址：${text.slice(0, 200)}`);
  if (text.trim().length > 2) {
    const items = JSON.parse(text);
    if (items.length) {
      assert.ok(items[0].src.startsWith("/api/media?file="), `src 形态不对：${items[0].src}`);
      assert.ok("width" in items[0] && "height" in items[0], "上传条目要带尺寸字段");
    }
  }
});

test.after(() => {
  fs.rmSync(FIXTURE_ROOT, { recursive: true, force: true });
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});
