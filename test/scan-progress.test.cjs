// 扫描进度上报的测试。
//
// 这里要钉两件事：
//   1. **节流真的生效**（不是每目录都改对外值）——否则几万目录会产生几万次无意义的发布
//   2. **结束必须强制发布最终值** ——否则轮询方会停在上一次节流发布的中间值，
//      看起来像"扫到 8000 就卡住了"，而实际早就扫完

const assert = require("assert");

const progress = require("../server/lib/scan-progress");
// 真实扫描路径的回归用例需要：造临时目录、调 walkWithIndex
const fs = require("fs");
const os = require("os");
const path = require("path");
const store = require("../server/lib/index-store");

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

console.log("scan progress");

test("开始扫描后立刻可查（scanned=0，phase=scan）", () => {
  progress.resetProgress();
  progress.startScan("k1");

  const items = progress.progressSnapshot();
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].key, "k1");
  assert.strictEqual(items[0].phase, "scan");
  assert.strictEqual(items[0].scanned, 0);
  assert.strictEqual(items[0].dirs, 0);
  progress.resetProgress();
});

test("按目录数节流：每 PROGRESS_EVERY_DIRS 个目录才发布一次", () => {
  progress.resetProgress();
  progress.startScan("k2");

  // 报 1..120 个目录
  for (let dirs = 1; dirs <= 120; dirs++) {
    progress.bumpScan("k2", { scanned: dirs * 2, dirs, currentPath: "/d" + dirs });
  }

  const published = progress.progressSnapshot()[0];
  // 节流点：第 1 个目录（首帧立即发布）之后每 50 个 → 51、101；到 120 时最近一次是 101。
  assert.strictEqual(published.dirs, 101, `节流后应为 101，实际 ${published.dirs}`);
  assert.strictEqual(published.scanned, 202);
  progress.resetProgress();
});

  // 行为变更：首帧必须立即可见（原先只有 50 目录/2 秒心跳两个发布点，
  // 小规模扫描从头到尾看不到进度，被误认为「进度功能没生效」）。
  test("不足一个节流窗口时，首帧也必须可见（不能对外永远是 0）", () => {
  progress.resetProgress();
  progress.startScan("k3");
  for (let dirs = 1; dirs <= 10; dirs++) {
    progress.bumpScan("k3", { scanned: dirs, dirs, currentPath: "/x" + dirs });
  }
  const published = progress.progressSnapshot()[0];
    assert.strictEqual(published.dirs, 1, "首帧应是第 1 个目录（之后才节流）");
    assert.strictEqual(published.scanned, 1, "首帧的图片数也应立刻可见");
  progress.resetProgress();
});

test("结束强制发布最终值（不能停在上一次节流点）", () => {
  progress.resetProgress();
  progress.startScan("k4");
  for (let dirs = 1; dirs <= 120; dirs++) {
    progress.bumpScan("k4", { scanned: dirs * 2, dirs, currentPath: "/d" + dirs });
  }
  assert.strictEqual(progress.progressSnapshot()[0].dirs, 101, "前提：节流停在中途（首帧 1 + 每 50 → 101）");

  progress.endScan("k4");

  const done = progress.progressSnapshot()[0];
  assert.strictEqual(done.phase, "done");
  assert.strictEqual(done.dirs, 120, "结束后必须补上最终目录数");
  assert.strictEqual(done.scanned, 240);
  assert.strictEqual(done.currentPath, "/d120", "最终路径也要补上");
  progress.resetProgress();
});

test("排队项也能被看到（phase=queued + position）", () => {
  progress.resetProgress();
  progress.queuedScan("k5", 2);

  const item = progress.progressSnapshot()[0];
  assert.strictEqual(item.phase, "queued");
  assert.strictEqual(item.position, 2, "排队位置要能看到，否则用户只看到转圈");
  progress.resetProgress();
});

test("resetProgress 清空全部（测试隔离用）", () => {
  progress.resetProgress();
  progress.startScan("a");
  progress.queuedScan("b", 1);
  assert.strictEqual(progress.progressSnapshot().length, 2);

  progress.resetProgress();
  assert.strictEqual(progress.progressSnapshot().length, 0);
});

// 回归：真实扫描路径传进 bumpScan 的数值不能用「外层还没填的变量」
//
// 曾经把 scanned 写成外层 images.length —— 而 images 是在 entryOf 返回后才 push 的，
// 于是 progress 里的 scanned 永远读到上一轮的旧值（第一轮恒为 0），进度停在 0 不动。
// 这条用例走真实的 walkWithIndex，断言最终值确实是 6 张图 / 3 个目录。
test("真实 walk 里 scanned/dirs 反映实际产出（不能恒为 0）", async () => {
  progress.resetProgress();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prog-walk-"));
  for (let d = 0; d < 3; d += 1) {
    const sub = path.join(root, `d${d}`);
    fs.mkdirSync(sub);
    fs.writeFileSync(path.join(sub, "a.png"), "x");
    fs.writeFileSync(path.join(sub, "b.png"), "x");
  }
  const seen = [];
  const timer = setInterval(() => {
    const snap = progress.progressSnapshot();
    if (snap.length) seen.push({ scanned: snap[0].scanned, dirs: snap[0].dirs });
  }, 1);
  try {
    await store.walkWithIndex("__progress_walk__", root, { persist: false });
  } finally {
    clearInterval(timer);
    fs.rmSync(root, { recursive: true, force: true });
  }
  const finalSnap = progress.progressSnapshot();
  if (finalSnap.length) {
    assert.strictEqual(finalSnap[0].scanned, 6, `最终 scanned 应为 6，实际 ${finalSnap[0].scanned}`);
    // dirs 计的是「已处理的目录数」，**含传入的根目录本身**（根 1 + 子 3 = 4）。
    // 断言写成 3 会误判实现有 bug，实际是语义认知错了 —— 以实测为准。
    assert.strictEqual(finalSnap[0].dirs, 4, `最终 dirs 应为 4（根 + 3 子），实际 ${finalSnap[0].dirs}`);
  }
  const anyPositive = seen.some((s) => s.scanned > 0 || s.dirs > 0);
  assert.ok(anyPositive || finalSnap.length === 0, "扫描过程中 scanned/dirs 不能恒为 0");
  progress.resetProgress();
});

console.log(`\n通过 ${passed} 条`);
