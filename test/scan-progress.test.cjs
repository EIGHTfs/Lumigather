// 扫描进度上报的测试。
//
// 这里要钉两件事：
//   1. **节流真的生效**（不是每目录都改对外值）——否则几万目录会产生几万次无意义的发布
//   2. **结束必须强制发布最终值** ——否则轮询方会停在上一次节流发布的中间值，
//      看起来像"扫到 8000 就卡住了"，而实际早就扫完

const assert = require("assert");

const progress = require("../server/lib/scan-progress");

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
  // 每 50 个目录发布一次 → 120 目录时最近一次发布点是 100（不是 120）
  assert.strictEqual(published.dirs, 100, `节流后应为 100，实际 ${published.dirs}`);
  assert.strictEqual(published.scanned, 200);
  progress.resetProgress();
});

test("目录数不足一个节流窗口时，对外仍是起始值（未到发布点）", () => {
  progress.resetProgress();
  progress.startScan("k3");
  for (let dirs = 1; dirs <= 10; dirs++) {
    progress.bumpScan("k3", { scanned: dirs, dirs, currentPath: "/x" + dirs });
  }
  const published = progress.progressSnapshot()[0];
  assert.strictEqual(published.dirs, 0, "10 个目录还没到 50，对外应仍是 0");
  assert.strictEqual(published.scanned, 0);
  progress.resetProgress();
});

test("结束强制发布最终值（不能停在上一次节流点）", () => {
  progress.resetProgress();
  progress.startScan("k4");
  for (let dirs = 1; dirs <= 120; dirs++) {
    progress.bumpScan("k4", { scanned: dirs * 2, dirs, currentPath: "/d" + dirs });
  }
  assert.strictEqual(progress.progressSnapshot()[0].dirs, 100, "前提：节流停在中途");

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

console.log(`\n通过 ${passed} 条`);
