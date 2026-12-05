// GBK 解码适配层（三级回退 + 明确的不可用状态）。
//
// 为什么需要这个模块：原来 `archive.js` 里两处直接 `execFileSync("python3", ...)`，
// 而那两个 python 脚本**只做一件事** —— `bytes.fromhex(...).decode('gbk')`（失败回退 utf8），
// 没有任何 python 特有逻辑。也就是说 python3 只是当年拿来当"GBK 解码器"用的。
//
// 三级优先级（能上到更靠前就用更靠前）：
//   ① textdecoder —— Node 内置 ICU 的 `TextDecoder("gbk")`。这是**自研/内置层**，零依赖、
//      零进程开销，是绝大多数 Node 构建的实际情况（实测本机解 "崩坏" 正确）。
//      不做手写 GBK 映射表：那要两万个码位（200KB+ 表），而 ICU 已经是内置实现，收益远不及成本。
//   ② iconv-lite —— 可选依赖：装了就用（某些裁剪过的 Node 没有完整 ICU）。
//   ③ python3    —— 二进制兜底：前两者都没有时才探测。
//
// **都不行时**：`backendName()` 返回 "none"，解码函数返回 null，并在日志里 warn **一次**。
// 调用方据此明确降级（例如退回 utf8，会乱码但不会崩）——绝不能假装成功、也不能每次都刷 warn。

const { execFileSync } = require("child_process");

/** "textdecoder" | "iconv-lite" | "python3" | "none" */
let cachedBackend = null;
let warnedOnce = false;

/** 测试/排障用：强制指定后端（不设则按优先级自动探测） */
function forcedBackend() {
  const forced = process.env.LUMIGATHER_GBK_BACKEND;
  if (!forced) return null;
  if (forced === "none" || forced === "textdecoder" || forced === "iconv-lite" || forced === "python3") return forced;
  return null;   // 不认识的值：忽略，按自动探测走
}

function probeTextDecoder() {
  try {
    new TextDecoder("gbk");
    return true;
  } catch (_) {
    return false;
  }
}

function probeIconv() {
  try {
    require("iconv-lite");
    return true;
  } catch (_) {
    return false;
  }
}

function probePython3() {
  try {
    execFileSync("python3", ["-c", "print(1)"], { timeout: 5000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return true;
  } catch (_) {
    return false;
  }
}

function detectBackend() {
  const forced = forcedBackend();
  if (forced) return forced;
  if (probeTextDecoder()) return "textdecoder";
  if (probeIconv()) return "iconv-lite";
  if (probePython3()) return "python3";
  return "none";
}

/** 当前实际使用的实现（懒探测，只算一次） */
function backendName() {
  if (cachedBackend === null) cachedBackend = detectBackend();
  return cachedBackend;
}

// 不可用只提示一次：这里被每条 7z 输出行调用，刷日志比没日志更糟
function warnUnavailableOnce() {
  if (warnedOnce) return;
  warnedOnce = true;
  console.warn(
    "[gbk-decode] 没有可用的 GBK 解码实现（TextDecoder('gbk') 不可用、iconv-lite 未安装、python3 也探测不到）→ " +
      "压缩包内的中文文件名将退化为 UTF-8 解释，可能出现乱码。",
  );
}

// python3 批量脚本（与原实现逐字一致，保证行为不变）
const PY_BATCH_SCRIPT =
  "import sys,json\n" +
  "d=json.load(sys.stdin)\n" +
  "o={}\n" +
  "for it in d:\n" +
  "    b=bytes.fromhex(it['h'])\n" +
  "    try: s=b.decode('gbk')\n" +
  "    except Exception: s=b.decode('utf-8', errors='replace')\n" +
  "    o[str(it['i'])]=s\n" +
  "print(json.dumps(o, ensure_ascii=False))";

const PY_SINGLE_SCRIPT =
  "import sys\n" +
  "b=bytes.fromhex(sys.argv[1])\n" +
  "try: print(b.decode('gbk'))\n" +
  "except Exception: print(b.decode('utf-8', errors='replace'))";

/**
 * 批量解码。
 * @param {Array<{i:number, raw:Buffer}>} items
 * @returns {Map<number,string>|null} 不可用时 null（调用方自行降级）
 */
function decodeGbkBatch(items) {
  if (!items || !items.length) return new Map();
  const backend = backendName();

  if (backend === "textdecoder") {
    const out = new Map();
    const decoder = new TextDecoder("gbk");
    for (const item of items) out.set(item.i, decoder.decode(item.raw));
    return out;
  }

  if (backend === "iconv-lite") {
    const iconv = require("iconv-lite");
    const out = new Map();
    for (const item of items) out.set(item.i, iconv.decode(item.raw, "gbk"));
    return out;
  }

  if (backend === "python3") {
    try {
      const payload = items.map((item) => ({ i: item.i, h: item.raw.toString("hex") }));
      const result = execFileSync("python3", ["-c", PY_BATCH_SCRIPT], {
        input: JSON.stringify(payload),
        encoding: "utf8",
        timeout: 15000,
      });
      const decoded = JSON.parse(result.trim());
      const out = new Map();
      for (const [key, value] of Object.entries(decoded)) out.set(parseInt(key, 10), value);
      return out;
    } catch (_) {
      // python3 探测通过但这次执行失败（被杀/超时）：降级，但仍要走"明确不可用"路径
      warnUnavailableOnce();
      return null;
    }
  }

  warnUnavailableOnce();
  return null;
}

/**
 * 单块解码。
 * @param {Buffer} buf
 * @returns {string|null} 不可用时 null
 */
function decodeGbkBuffer(buf) {
  if (!buf || !buf.length) return "";
  const backend = backendName();

  if (backend === "textdecoder") return new TextDecoder("gbk").decode(buf);
  if (backend === "iconv-lite") return require("iconv-lite").decode(buf, "gbk");
  if (backend === "python3") {
    try {
      return execFileSync("python3", ["-c", PY_SINGLE_SCRIPT, buf.toString("hex")], {
        encoding: "utf8",
        timeout: 15000,
      }).replace(/\n$/, "");
    } catch (_) {
      warnUnavailableOnce();
      return null;
    }
  }

  warnUnavailableOnce();
  return null;
}

// 测试钩子：重置探测缓存 / 强制后端
function resetForTest() {
  cachedBackend = null;
  warnedOnce = false;
}
function setBackendForTest(name) {
  cachedBackend = name;
}

module.exports = {
  decodeGbkBatch,
  decodeGbkBuffer,
  backendName,
  resetForTest,
  setBackendForTest,
};
