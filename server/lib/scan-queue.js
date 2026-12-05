// 扫描的并发闸门：全局同时只允许 1 个扫描，其余 FIFO 排队。
//
// 为什么需要它：索引遍历改成 async 分片让出之后，**多个根会从"自然串行"变成并发** ——
// 客户端一次进多个分类、或前端同时拉多个根时，几份扫描一起抢磁盘 IO，事件循环被切碎到
// 连 /api/status 这种纯内存接口都要排队。压回"同时只扫 1 个"是收益最高的一步。
//
// 只做闸门，**不做"让路"**（有交互请求时调小 yield 阈值）：
// 那套做法实测会让扫描慢数倍，而 P95 只降一点 —— 真正能压住最大值的是非阻塞 IO（下一步），
// 不是更频繁地让出。所以这里不引入 inflight 计数与 isInteractiveBusy。

/** 同时允许几个扫描。1 = 完全串行（最保守，也最能保证交互接口的响应）。 */
const CONCURRENCY = 1;

/** 排队表：{ key, resolve, promise }，先进先出 */
const waiting = [];
/** 当前正在扫的数量 */
let activeCount = 0;

/** 诊断用：当前在扫几个、排队几个 */
function scanQueueStats() {
  return { active: activeCount, queued: waiting.length, concurrency: CONCURRENCY };
}

/**
 * 申请一个扫描槽位；满员时排队（FIFO），轮到时 resolve。
 *
 * @param {string} key 去重键（`idx:<分类>:<绝对根路径>`）。同一 key 只会排一次：
 *   同一个根被两个请求同时要时，让它们共用同一个排队位置，避免"自己排自己"。
 * @param {(position: number) => void} [onQueued] 刚被排入队列时回调（用于进度上报显示排队位置）
 * @returns {Promise<void>}
 */
function acquireScanSlot(key, onQueued) {
  // ① 空闲且没人排队：直接占位
  if (activeCount < CONCURRENCY && waiting.length === 0) {
    activeCount += 1;
    return Promise.resolve();
  }

  // ② 同 key 已在排队：复用同一个位置
  const duplicate = waiting.find((entry) => entry.key === key);
  if (duplicate) {
    if (onQueued) onQueued(waiting.indexOf(duplicate) + 1);
    return duplicate.promise;
  }

  // ③ 排队
  let resolveFn;
  const promise = new Promise((resolve) => { resolveFn = resolve; });
  waiting.push({ key, resolve: resolveFn, promise });
  if (onQueued) onQueued(waiting.length);
  return promise;
}

/**
 * 释放槽位并唤醒队首。
 *
 * **必须与 acquireScanSlot 成对，放在 finally 里**：扫描抛错不能把槽位永久占死，
 * 否则整个进程之后再也扫不了任何目录（表现为"所有分类一直转圈"）。
 */
function releaseScanSlot() {
  activeCount = Math.max(0, activeCount - 1);
  if (activeCount < CONCURRENCY) {
    const next = waiting.shift();
    if (next) {
      activeCount += 1;
      next.resolve();
    }
  }
}

/** 排队中的键（进度上报用；只读，不改队列） */
function queuedKeys() {
  return waiting.map((entry) => entry.key);
}

module.exports = {
  CONCURRENCY,
  acquireScanSlot,
  releaseScanSlot,
  scanQueueStats,
  queuedKeys,
};
