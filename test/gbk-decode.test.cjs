// test/gbk-decode.test.cjs —— GBK 解码适配层的三级回退与"明确降级"
//
// 背景：`archive.js` 原来两处直接 execFileSync("python3", ...)，而那两个 python 脚本
// **只做 GBK 解码**（bytes.fromhex(...).decode('gbk')）。某些群晖 Node 套件不支持
// TextDecoder("gbk")，所以当年用 python3 兜底 —— 但没有任何探测，缺 python3 时静默退回 utf8 乱码。
//
// 这里锁住：三层各自可用 / 全不可用时**返回 null 且 warn 一次**（不静默、不刷日志）。

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const gbk = require(path.join(__dirname, "..", "server", "lib", "gbk-decode.js"));

// GBK 字节：崩坏 = B1 C0 BB B5；原神 = D4 AD C9 F1
const GBK_BENGHUAI = Buffer.from([0xb1, 0xc0, 0xbb, 0xb5]);
const GBK_YUANSHEN = Buffer.from([0xd4, 0xad, 0xc9, 0xf1]);

function withBackend(name, fn) {
  const previous = process.env.LUMIGATHER_GBK_BACKEND;
  if (name === null) delete process.env.LUMIGATHER_GBK_BACKEND;
  else process.env.LUMIGATHER_GBK_BACKEND = name;
  gbk.resetForTest();
  try {
    return fn();
  } finally {
    if (previous === undefined) delete process.env.LUMIGATHER_GBK_BACKEND;
    else process.env.LUMIGATHER_GBK_BACKEND = previous;
    gbk.resetForTest();
  }
}

/** 捕获 console.warn，返回 { calls, restore } */
function captureWarnings() {
  const original = console.warn;
  const calls = [];
  console.warn = (...args) => calls.push(args.join(" "));
  return { calls, restore: () => { console.warn = original; } };
}

test("默认走内置 TextDecoder（有 ICU 的 Node）", () => {
  const previous = process.env.LUMIGATHER_GBK_BACKEND;
  delete process.env.LUMIGATHER_GBK_BACKEND;
  gbk.resetForTest();
  try {
    // 本机 Node 支持 gbk；若某环境不支持，这一层会自动落到后面的层，断言放宽为"不是 none"
    assert.notEqual(gbk.backendName(), "none", "至少应探测到一个可用实现");
    const decoded = gbk.decodeGbkBatch([{ i: 0, raw: GBK_BENGHUAI }]);
    assert.ok(decoded, "可用实现下不该返回 null");
    assert.equal(decoded.get(0), "崩坏");
  } finally {
    if (previous === undefined) delete process.env.LUMIGATHER_GBK_BACKEND;
    else process.env.LUMIGATHER_GBK_BACKEND = previous;
    gbk.resetForTest();
  }
});

test("强制 python3：结果与内置层一致（行为不变）", () => {
  const previous = process.env.LUMIGATHER_GBK_BACKEND;
  process.env.LUMIGATHER_GBK_BACKEND = "python3";
  gbk.resetForTest();
  try {
    if (gbk.backendName() !== "python3") return;   // 环境里没有 python3：跳过（探测已如实返回 none）
    const decoded = gbk.decodeGbkBatch([{ i: 0, raw: GBK_BENGHUAI }, { i: 1, raw: GBK_YUANSHEN }]);
    assert.ok(decoded);
    assert.equal(decoded.get(0), "崩坏");
    assert.equal(decoded.get(1), "原神");
    assert.equal(gbk.decodeGbkBuffer(GBK_YUANSHEN), "原神");
  } finally {
    if (previous === undefined) delete process.env.LUMIGATHER_GBK_BACKEND;
    else process.env.LUMIGATHER_GBK_BACKEND = previous;
    gbk.resetForTest();
  }
});

test("全不可用：返回 null（不是乱码）并 warn 一次", () => {
  withBackend("none", () => {
    const captured = captureWarnings();
    try {
      assert.equal(gbk.backendName(), "none");

      const batch = gbk.decodeGbkBatch([{ i: 0, raw: GBK_BENGHUAI }]);
      assert.equal(batch, null, "不可用时必须返回 null，让调用方明确降级 —— 不能返回 utf8 乱码假装成功");

      const single = gbk.decodeGbkBuffer(GBK_YUANSHEN);
      assert.equal(single, null);

      assert.equal(captured.calls.length, 1, `只该 warn 一次，实际 ${captured.calls.length} 次`);
      assert.match(captured.calls[0], /gbk-decode/);
    } finally {
      captured.restore();
    }
  });
});

test("不可用时多次调用也只 warn 一次（不刷日志）", () => {
  withBackend("none", () => {
    const captured = captureWarnings();
    try {
      for (let i = 0; i < 5; i++) {
        gbk.decodeGbkBuffer(GBK_BENGHUAI);
        gbk.decodeGbkBatch([{ i, raw: GBK_BENGHUAI }]);
      }
      assert.equal(captured.calls.length, 1, `5 次调用仍只 warn 1 次，实际 ${captured.calls.length}`);
    } finally {
      captured.restore();
    }
  });
});

test("空输入不触发解码、也不 warn", () => {
  withBackend("none", () => {
    const captured = captureWarnings();
    try {
      const empty = gbk.decodeGbkBatch([]);
      assert.ok(empty instanceof Map);
      assert.equal(empty.size, 0);
      assert.equal(gbk.decodeGbkBuffer(Buffer.alloc(0)), "");
      assert.equal(captured.calls.length, 0, "空输入不该报「没有可用实现」");
    } finally {
      captured.restore();
    }
  });
});

test("不认识的 LUMIGATHER_GBK_BACKEND 值被忽略（按自动探测走）", () => {
  withBackend("nonsense", () => {
    assert.notEqual(gbk.backendName(), "nonsense");
    assert.notEqual(gbk.backendName(), "none", "机器上有可用实现时应自动探测到");
  });
});
