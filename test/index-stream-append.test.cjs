// 索引流式追加写的测试。
//
// 要证明的核心只有一件事：**扫描期间就在落盘**，而不是扫完才写。
// 所以这里不看"最终结果对不对"（那个老实现也对），而看：
//   - 只扫了一部分时，文件里是否已经有那部分条目（= 中断后没白扫）
//   - 同一目录多次扫描是否产生多行，且读回来的是**最后一条**
//   - 膨胀到 2 倍是否被压缩回"唯一目录数 + header"
//
// 跑法：node test/index-stream-append.test.cjs

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

// 缓存会让"改完再读"读到旧内容，测试里关掉
process.env.LUMIGATHER_INDEX_CACHE = "0";

const store = require("../server/lib/index-store");

const CATEGORY = "__index_stream_append_test__";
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

// 造一棵目录树：root/{a,b,c}/{1.png}
function makeTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "index-append-"));
  for (const name of ["a", "b", "c"]) {
    const dir = path.join(root, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}-1.png`), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  }
  return root;
}

function jsonlFile() {
  return store.jsonlPathFor(CATEGORY);
}

function countLines(file) {
  if (!fs.existsSync(file)) return 0;
  const text = fs.readFileSync(file, "utf8");
  return text.split("\n").filter((line) => line.length > 0).length;
}

function readKeys(file) {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => {
      try {
        return JSON.parse(line).k;
      } catch (_) {
        return null; // header 行 / 半截行
      }
    })
    .filter(Boolean);
}

function cleanup() {
  try {
    fs.rmSync(store.categoryDir(CATEGORY), { recursive: true, force: true });
  } catch (_) {
    /* ignore */
  }
}

cleanup();
console.log("index stream append");

(async () => {

await test("首次扫描：文件不存在时先写 header，且扫完条目已落盘", async () => {
  const root = makeTree();
  try {
    assert.strictEqual(fs.existsSync(jsonlFile()), false, "前提：还没有索引文件");

    await store.walkWithIndex(CATEGORY, root, { persist: true });

    assert.ok(fs.existsSync(jsonlFile()), "扫描后索引文件应存在");
    const firstLine = fs.readFileSync(jsonlFile(), "utf8").split("\n")[0];
    const header = JSON.parse(firstLine);
    assert.strictEqual(header.version, 2, "header 必须是当前版本");
    assert.strictEqual(header.category, CATEGORY);

    const keys = readKeys(jsonlFile());
    assert.ok(keys.length >= 4, `root + a/b/c 至少 4 个目录条目，实际 ${keys.length}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await test("只扫一半（skipDirs 跳过 b、c）时，文件里已经有扫过的那部分", async () => {
  cleanup();
  const root = makeTree();
  try {
    // skipDirs 让遍历不下钻 b、c —— 等价于"扫到一半中断"后文件里应有的状态
    await store.walkWithIndex(CATEGORY, root, {
      persist: true,
      skipDirs: [path.join(root, "b"), path.join(root, "c")],
    });

    const keys = readKeys(jsonlFile());
    const aKey = store.dirKey(path.join(root, "a"));
    const bKey = store.dirKey(path.join(root, "b"));
    assert.ok(keys.includes(aKey), "扫过的 a 必须已经在文件里（这就是「中断不白扫」）");
    assert.ok(!keys.includes(bKey), "没扫的 b 不该出现");

    // 接着扫全量：b、c 被追加进来，a 仍在
    await store.walkWithIndex(CATEGORY, root, { persist: true });
    const keysAfter = readKeys(jsonlFile());
    assert.ok(keysAfter.includes(aKey), "续扫后 a 仍在");
    assert.ok(keysAfter.includes(bKey), "续扫后 b 已补上");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await test("同一目录多次追加 → 读回的是最后一条", async () => {
  cleanup();
  const root = makeTree();
  try {
    await store.walkWithIndex(CATEGORY, root, { persist: true });

    // 改 a 目录的 mtime，让它下次必须重扫 → 追加一行新条目
    const aDir = path.join(root, "a");
    const bumped = new Date(Date.now() - 60_000); // 用一个明确不同的 mtime
    fs.utimesSync(aDir, bumped, bumped);
    fs.writeFileSync(path.join(aDir, "a-2.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    await store.walkWithIndex(CATEGORY, root, { persist: true });

    const aKey = store.dirKey(aDir);
    const entry = store.readDirEntryJsonl(CATEGORY, aKey);
    assert.ok(entry, "应能读回 a 的条目");
    const names = (entry.images || []).map((image) => image.name);
    assert.ok(names.includes("a-2.png"), `读回的应是最后一条（含新增的 a-2.png），实际：${names}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await test("膨胀到唯一目录数 2 倍以上时被压缩（行数回落）", async () => {
  cleanup();
  const root = makeTree();
  try {
    // 反复改 mtime 触发多次追加，把行数推上去。
    // 判据不能只看「最终行数小」—— 那可能是压根没膨胀。要看**行数曾经回落**，
    // 那才是「压缩真的发生」的证据。
    const history = [];
    for (let round = 0; round < 6; round++) {
      const aDir = path.join(root, "a");
      const stamp = new Date(Date.now() - (100 - round) * 60_000);
      fs.utimesSync(aDir, stamp, stamp);
      await store.walkWithIndex(CATEGORY, root, { persist: true });
      history.push(countLines(jsonlFile()));
    }

    const uniqueDirs = new Set(readKeys(jsonlFile())).size;
    assert.ok(uniqueDirs >= 4, `至少 4 个唯一目录，实际 ${uniqueDirs}`);

    const dropped = history.some((lines, index) => index > 0 && lines < history[index - 1]);
    assert.ok(dropped, `行数序列应出现过回落（压缩证据），实际：${history.join(" → ")}`);
    assert.ok(
      Math.max(...history) > uniqueDirs * 2 - 1,
      `应曾膨胀到阈值附近（唯一数x2=${uniqueDirs * 2}），实际峰值 ${Math.max(...history)}`,
    );
    assert.ok(
      history[history.length - 1] <= uniqueDirs + 2,
      `压缩后再追加最多 1 行，实际末行数 ${history[history.length - 1]}（唯一数 ${uniqueDirs}）`,
    );
    assert.strictEqual(
      JSON.parse(fs.readFileSync(jsonlFile(), "utf8").split("\n")[0]).version,
      2,
      "压缩后 header 仍在且版本正确",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await test("persist=false 时完全不碰磁盘", async () => {
  cleanup();
  const root = makeTree();
  try {
    await store.walkWithIndex(CATEGORY, root, { persist: false });
    assert.strictEqual(fs.existsSync(jsonlFile()), false, "不落盘模式不该创建索引文件");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

cleanup();
console.log(`\n通过 ${passed} 条`);
})();
