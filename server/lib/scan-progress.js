// 扫描进度：内存里的实时进度表 + 节流发布。
//
// 为什么要节流：一个大根有几万个目录，每个目录都更新一次对象是没必要的分配；
// 但**不能只按目录数节流** —— 遇到一棵"空目录树"可能几十秒没有新增图片，
// 那样轮询方会以为卡死。所以心跳是独立的一条：即使进度没变，每 2 秒也发布一次。
//
// 三个触发条件（先到先发）：每 N 个目录 / 心跳到期 / 扫描开始与结束（必须发）。
//
// 这个模块只碰内存：`progressSnapshot()` 不做任何 IO，端点直接返回它 ——
// 否则"查进度"本身就会变成一次扫描，把要观测的问题变成问题的一部分。

const PROGRESS_EVERY_DIRS = 50;
const PROGRESS_HEARTBEAT_MS = 2000;
/** 扫描结束后保留多久（让迟到的轮询能看到 done，而不是突然消失） */
const DONE_RETAIN_MS = 5000;

/** key -> { key, phase, scanned, dirs, currentPath, startedAt, publishedDirs, publishedAt, finishedAt, position } */
const table = new Map();

function now() {
  return Date.now();
}

/** 开始扫描：立刻发布一帧（scanned=0），让轮询方马上知道"有人在扫"。 */
function startScan(key) {
  const at = now();
  table.set(key, {
    key,
    phase: "scan",
    scanned: 0,
    dirs: 0,
    currentPath: "",
    startedAt: at,
    publishedDirs: 0,
    publishedAt: at,
    finishedAt: 0,
    position: 0,
    latestScanned: 0,
    latestDirs: 0,
    latestPath: "",
  });
}

/** 排队中：让"还没开始扫"的请求也能被看到（否则用户只看到转圈）。 */
function queuedScan(key, position) {
  if (table.has(key)) return;
  table.set(key, {
    key,
    phase: "queued",
    scanned: 0,
    dirs: 0,
    currentPath: "",
    startedAt: now(),
    publishedDirs: 0,
    publishedAt: now(),
    finishedAt: 0,
    position: position || 0,
  });
}

/**
 * 报一次进度。是否真的更新"已发布"字段由节流决定（先到先发）。
 *
 * @param {string} key
 * @param {{scanned:number, dirs:number, currentPath:string}} progress
 */
function bumpScan(key, progress) {
  const entry = table.get(key);
  if (!entry) return;

  // 内部先记最新事实（不对外）
  entry.latestScanned = progress.scanned;
  entry.latestDirs = progress.dirs;
  if (progress.currentPath) entry.latestPath = progress.currentPath;

    // 发布条件（先到先发）：
    //   ① **首个目录必须立刻发布** —— 否则小规模扫描（几十个目录、几百毫秒扫完）永远等不到
    //      "每 50 个目录"或"2 秒心跳"，进度自始至终停在 0，表现成「进度功能没生效」。
    //   ② 每 N 个目录发布一次（降低推送频率）
    //   ③ 心跳到期发布（长扫描里目录涨得慢时也要有动静）
    //   "开始/结束"两帧由 startScan/endScan 强制发布，不经过这里。
    const isFirstPublish = entry.publishedDirs === 0 && entry.latestDirs > 0;
    const byDirs = entry.latestDirs - entry.publishedDirs >= PROGRESS_EVERY_DIRS;
    const byHeartbeat = now() - entry.publishedAt >= PROGRESS_HEARTBEAT_MS;
    if (!isFirstPublish && !byDirs && !byHeartbeat) return;

  entry.scanned = entry.latestScanned;
  entry.dirs = entry.latestDirs;
  if (entry.latestPath) entry.currentPath = entry.latestPath;
  entry.publishedDirs = entry.latestDirs;
  entry.publishedAt = now();
}

/** 扫描结束：强制发布最终值，并在 DONE_RETAIN_MS 后移除。 */
function endScan(key) {
  const entry = table.get(key);
  if (!entry) return;
  entry.phase = "done";
  entry.finishedAt = now();
  // 强制发布最终值：否则轮询方会停在上一次节流发布的中间值
  entry.scanned = entry.latestScanned;
  entry.dirs = entry.latestDirs;
  if (entry.latestPath) entry.currentPath = entry.latestPath;
  entry.publishedDirs = entry.dirs;
  entry.publishedAt = entry.finishedAt;

  const timer = setTimeout(() => {
    const current = table.get(key);
    // 只有仍是"这次扫描"的 done 记录才删（期间可能有新的扫描复用同一 key）
    if (current && current.finishedAt === entry.finishedAt) table.delete(key);
  }, DONE_RETAIN_MS);
  // 不让这个定时器拖住进程退出（测试/命令行场景）
  if (typeof timer.unref === "function") timer.unref();
}

/**
 * 当前进度快照（只读内存，不做任何 IO）。
 *
 * @returns {Array<object>} 每项 { key, phase, scanned, dirs, currentPath, elapsedMs, position }
 */
function progressSnapshot() {
  const at = now();
  return Array.from(table.values()).map((entry) => ({
    key: entry.key,
    phase: entry.phase,
    scanned: entry.scanned,
    dirs: entry.dirs,
    currentPath: entry.currentPath,
    elapsedMs: Math.max(0, (entry.finishedAt || at) - entry.startedAt),
    position: entry.position,
  }));
}

/** 清空（测试用；生产不调用） */
function resetProgress() {
  table.clear();
}

module.exports = {
  PROGRESS_EVERY_DIRS,
  PROGRESS_HEARTBEAT_MS,
  DONE_RETAIN_MS,
  startScan,
  queuedScan,
  bumpScan,
  endScan,
  progressSnapshot,
  resetProgress,
};
