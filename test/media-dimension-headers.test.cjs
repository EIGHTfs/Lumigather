// test/media-dimension-headers.test.cjs —— /api/media 的像素尺寸响应头回归测试
//
// 要锁住三件事（都踩过或极易漏）：
//   ① 图片请求带 X-Image-Width / X-Image-Height，值等于真实像素（用真实 PNG，不手写字节）
//   ② **304 也要带**：条件请求命中时 body 为空，头必须在流判定之前就设好；
//      这条同时守着 streamFile 的一个历史 bug —— 它的 304 分支原本只写 ETag/Last-Modified/
//      Cache-Control，会把调用方设的附加头全部丢掉（200 有、304 没有）
//   ③ 非图片文件不带头、且内容照常返回（尺寸是附加信息，绝不能让它 404 或断流）
//
// 纪律：零依赖、真实模块调用（不 mock 被测函数）、夹具用仓库里已有的真实图片。

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const stream = require("node:stream");

const { apiMedia } = require(path.join(__dirname, "..", "server", "routes", "browse.js"));

/** 假 res：捕获 writeHead 的头与 body（与 media-cache-headers.test.cjs 同一套做法） */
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

/** 调一次 apiMedia 并等它把响应写完 */
function request(filePath, reqHeaders) {
  return new Promise((resolve) => {
    const res = new FakeRes();
    res.on("finish", () => resolve(res));
    apiMedia({ file: encodeURIComponent(filePath) }, res, reqHeaders || {});
  });
}

const FIXTURES = path.join(__dirname, "fixtures", "images");
const REAL_PNG = path.join(FIXTURES, "sample-320x240.png");

test("图片请求：带 X-Image-Width / X-Image-Height，且值等于真实像素", async () => {
  const res = await request(REAL_PNG);

  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["X-Image-Width"], "320", `实际头：${JSON.stringify(res.headers)}`);
  assert.equal(res.headers["X-Image-Height"], "240");
  // 正文仍完整（加头不能影响流的输出）
  assert.equal(res.body.length, fs.statSync(REAL_PNG).size);
});

test("条件请求 304：尺寸头必须仍在（body 为空）", async () => {
  const first = await request(REAL_PNG);
  const etag = first.headers.ETag;
  assert.equal(first.headers["X-Image-Width"], "320", "前提：首次带尺寸");

  const notModified = await request(REAL_PNG, { "if-none-match": etag });

  assert.equal(notModified.statusCode, 304);
  assert.equal(notModified.body.length, 0, "304 不应有正文");
  assert.equal(
    notModified.headers["X-Image-Width"],
    "320",
    "304 丢了尺寸头 = 客户端在「内容没变」这条路径上取不到尺寸",
  );
  assert.equal(notModified.headers["X-Image-Height"], "240");
  assert.equal(notModified.headers.ETag, etag, "304 仍要回校验器");
});

test("非图片文件：不带尺寸头，内容照常返回", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-dim-"));
  const textFile = path.join(dir, "notes.txt");
  const content = "这不是图片，只是用来验证降级：不加头、但字节必须原样返回。";
  fs.writeFileSync(textFile, content, "utf8");

  try {
    const res = await request(textFile);

    assert.equal(res.statusCode, 200, "非图片不能因为量不出尺寸就 404");
    assert.equal(res.headers["X-Image-Width"], undefined, ".txt 不该有尺寸头");
    assert.equal(res.headers["X-Image-Height"], undefined);
    assert.equal(res.body.toString("utf8"), content, "内容必须原样返回");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("同一个文件连发两次命中缓存，尺寸仍然正确", async () => {
  // 缓存键含 mtime：这里只验证"命中缓存不会把值算错/丢掉"
  const first = await request(REAL_PNG);
  const second = await request(REAL_PNG);

  assert.equal(first.headers["X-Image-Width"], "320");
  assert.equal(second.headers["X-Image-Width"], "320");
  assert.equal(second.headers["X-Image-Height"], "240");
});
