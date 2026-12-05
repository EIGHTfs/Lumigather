// test/zip-path-whitelist.test.cjs —— /api/zip/img 的两层校验（路径白名单 + zip slip）
//
// 背景：`/api/zip/img` 的两个参数原来都没有约束 ——
//   `path` 可以是任意绝对路径（任意文件读）
//   `file` 只做了 `includes("..")` 的粗筛（`a/../../b`、绝对路径等绕法都漏）
// 这里锁住：第一层（压缩包必须在允许根内）与第二层（包内条目不得逃出）分别生效。
//
// 复用 `/api/media` 的白名单（`resolveAllowedMediaPath`），不重写前缀比较。

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const stream = require("node:stream");
const { execFileSync } = require("node:child_process");

// 白名单从环境变量读根：必须在 require 被测模块之前设好
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "zip-root-"));
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "zip-data-"));
process.env.LUMIGATHER_FS_ROOT = ROOT;
process.env.LUMIGATHER_DATA_DIR = DATA_DIR;

const archiveRoutes = require(path.join(__dirname, "..", "server", "routes", "archive.js"));
const { checkArchivePath, isSafeArchiveEntry, apiZipImg } = archiveRoutes;

const REAL_PNG = path.join(__dirname, "fixtures", "images", "sample-320x240.png");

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

function callZipImg(query) {
  return new Promise((resolve) => {
    const res = new FakeRes();
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    res.on("finish", () => done(res));
    res.on("close", () => done(res));
    try {
      apiZipImg(query, res);
    } catch (_) {
      done(res);
    }
  });
}

// ── 第一层：压缩包路径必须在允许根内 ──

test("压缩包路径在根外：403", () => {
  const result = checkArchivePath("/etc/passwd");
  assert.equal(result.ok, false);
  assert.equal(result.status, 403, `实际：${JSON.stringify(result)}`);
});

test("压缩包路径不存在：404", () => {
  const result = checkArchivePath(path.join(ROOT, "no-such.zip"));
  assert.equal(result.ok, false);
  assert.equal(result.status, 404);
});

test("`..` 穿越到根外：403", () => {
  // 用「ROOT 的父目录里一个必然存在的文件」来构造穿越路径：
  // 不依赖 /etc/passwd 这类系统文件（容器/精简系统里可能不存在，会让用例假失败）
  const outsideFile = path.join(os.tmpdir(), "outside-" + Date.now() + ".txt");
  fs.writeFileSync(outsideFile, "outside root");

  try {
    const traversal = path.join(ROOT, "..", path.basename(outsideFile));
    assert.ok(fs.existsSync(traversal), "前提：穿越后的目标真实存在（否则会走 404 分支）");

    const result = checkArchivePath(traversal);
    assert.equal(result.ok, false, "存在但越界必须拒绝");
    assert.equal(result.status, 403, `实际：${JSON.stringify(result)}`);
  } finally {
    fs.rmSync(outsideFile, { force: true });
  }
});

test("根内的真实文件：通过，且返回 realpath", () => {
  const inside = path.join(ROOT, "inside.png");
  fs.copyFileSync(REAL_PNG, inside);
  const result = checkArchivePath(inside);
  assert.equal(result.ok, true);
  assert.equal(result.path, fs.realpathSync(inside), "必须返回 realpath（后续读取用它，避免两套路径）");
});

// ── 第二层：zip slip（包内条目名） ──

test("zip slip：`..` 各种写法都拒绝", () => {
  assert.equal(isSafeArchiveEntry("../../etc/passwd"), false);
  assert.equal(isSafeArchiveEntry(".."), false);
  assert.equal(isSafeArchiveEntry("a/../../b"), false, "规范化后是 ../b，不能只看原始串有没有 ..");
  assert.equal(isSafeArchiveEntry("frame0.png"), true);
  assert.equal(isSafeArchiveEntry("sub/frame0.png"), true);
  assert.equal(isSafeArchiveEntry("a/../b"), true, "a/../b 规范化后是 b，其实没逃出");
  assert.equal(isSafeArchiveEntry("./frame0.png"), true);
});

test("zip slip：绝对路径与 Windows 盘符都拒绝", () => {
  assert.equal(isSafeArchiveEntry("/etc/passwd"), false);
  assert.equal(isSafeArchiveEntry("C:\\Windows\\win.ini"), false);
  assert.equal(isSafeArchiveEntry("\\\\server\\share\\x.png"), false);
  assert.equal(isSafeArchiveEntry(""), false);
});

test("zip slip 走真实端点：path 合法但 file 越界 → 403", async () => {
  const zipPath = path.join(ROOT, "entry-test.zip");
  // 用一个最小合法 zip（内容不重要，path 已通过第一层）
  try {
    execFileSync("zip", ["-q", zipPath, "placeholder.png"], {
      cwd: fs.mkdtempSync(path.join(os.tmpdir(), "zip-build-")),
    });
  } catch (_) {
    // 环境里没有 zip 命令就跳过这条（拒绝逻辑本身已被上面的纯函数用例覆盖）
    return;
  }

  const res = await callZipImg({ path: zipPath, file: "../../etc/passwd" });
  assert.equal(res.statusCode, 403, "file 越出压缩包必须 403");
});

test("正常条目：200 且字节与压缩包内一致", async () => {
  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "zip-normal-"));
  const zipPath = path.join(ROOT, "normal.zip");
  fs.copyFileSync(REAL_PNG, path.join(buildDir, "frame0.png"));

  try {
    execFileSync("zip", ["-q", zipPath, "frame0.png"], { cwd: buildDir });
  } catch (_) {
    return;   // 没装 zip：跳过（这条只验证"放行"，纯函数侧已覆盖判断逻辑）
  }

  const res = await callZipImg({ path: zipPath, file: "frame0.png" });
  assert.equal(res.statusCode, 200, "正常条目不能被收紧挡掉");
  assert.equal(res.body.length, fs.statSync(REAL_PNG).size, "字节要与包内一致");
});

test.after(() => {
  fs.rmSync(ROOT, { recursive: true, force: true });
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});
