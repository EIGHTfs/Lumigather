// 扫描并发闸门的测试。
//
// 闸门本身很小，但它错了的后果很重：
//   - 不排队 ⇒ 多个根同时抢 IO，交互接口被拖到超时（这正是要修的病）
//   - 不释放 ⇒ 槽位永久占死，之后**所有**分类都扫不动（表现为一直转圈）
// 所以这里不只测"正常路径"，也测"抛错后必须释放"。

const assert = require("assert");

const queue = require("../server/lib/scan-queue");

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

console.log("scan queue");

(async () => {

await test("空闲时直接占位", async () => {
  const before = queue.scanQueueStats();
  assert.strictEqual(before.active, 0, "前提：没有扫描在跑");

  queue.acquireScanSlot("k1");
  const during = queue.scanQueueStats();
  assert.strictEqual(during.active, 1);
  assert.strictEqual(during.queued, 0);
  assert.strictEqual(during.concurrency, 1, "并发上限必须是 1");

  queue.releaseScanSlot();
  assert.strictEqual(queue.scanQueueStats().active, 0);
});

await test("同时发起 3 个：1 个 active、2 个 queued", async () => {
  const first = queue.acquireScanSlot("a");
  const second = queue.acquireScanSlot("b");
  const third = queue.acquireScanSlot("c");

  const stats = queue.scanQueueStats();
  assert.strictEqual(stats.active, 1, "只允许 1 个在跑");
  assert.strictEqual(stats.queued, 2, "其余两个排队");
  assert.deepStrictEqual(queue.queuedKeys(), ["b", "c"], "FIFO 顺序");

  // 收尾：按 FIFO 逐个放掉
  queue.releaseScanSlot();
  queue.releaseScanSlot();
  queue.releaseScanSlot();
  assert.strictEqual(queue.scanQueueStats().active, 0);
  assert.strictEqual(queue.scanQueueStats().queued, 0);
  void first;
  void second;
  void third;
});

await test("同 key 不重复排队（复用同一个位置）", async () => {
  queue.acquireScanSlot("x");
  const positionA = [];
  const positionB = [];
  queue.acquireScanSlot("same", (position) => positionA.push(position));
  queue.acquireScanSlot("same", (position) => positionB.push(position));

  assert.deepStrictEqual(positionA, [1]);
  assert.deepStrictEqual(positionB, [1], "第二次应复用第一个位置，而不是排到第 2 位");
  assert.strictEqual(queue.scanQueueStats().queued, 1, "队列里只该有一个 same");

  queue.releaseScanSlot();
  queue.releaseScanSlot();
  assert.strictEqual(queue.scanQueueStats().active, 0);
  assert.strictEqual(queue.scanQueueStats().queued, 0);
});

await test("release 后队首被唤醒", async () => {
  queue.acquireScanSlot("holder");
  let wokeUp = null;
  const waitingPromise = queue.acquireScanSlot("next").then(() => {
    wokeUp = "next";
  });

  assert.strictEqual(wokeUp, null, "还没释放，不该被唤醒");
  queue.releaseScanSlot();
  assert.strictEqual(queue.scanQueueStats().active, 1, "队首应接替成为 active");
  assert.strictEqual(queue.scanQueueStats().queued, 0);

  return waitingPromise.then(() => {
    assert.strictEqual(wokeUp, "next");
    queue.releaseScanSlot();
  });
});

await test("抛错路径也必须释放（否则槽位永久占死）", async () => {
  // 模拟 walkWithIndex 的用法：acquire → try → finally release
  async function scanThatThrows() {
    await queue.acquireScanSlot("boom");
    try {
      throw new Error("扫描中途失败");
    } finally {
      queue.releaseScanSlot();
    }
  }

  await assert.rejects(() => scanThatThrows(), /扫描中途失败/);
  const stats = queue.scanQueueStats();
  assert.strictEqual(stats.active, 0, "抛错后 active 必须归零，否则之后所有扫描都排队等死");
  assert.strictEqual(stats.queued, 0);

  // 再申请一次应立刻拿到（证明没被占死）
  await queue.acquireScanSlot("after-boom");
  assert.strictEqual(queue.scanQueueStats().active, 1);
  queue.releaseScanSlot();
});

console.log(`\n通过 ${passed} 条`);
})();
