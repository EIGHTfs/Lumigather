// 按需索引存储（2026-10-14）
//
// 设计要点（与 docs/20261014-根目录设计重做-黑名单模式.MD 第十节一致）：
//   1. 一个分类一个索引文件：<项目根>/cache-index/<分类>/index.json
//   2. **只在目录被实际访问时**增量追加该目录条目 —— 不预先构建任何索引；
//      没有索引只意味着「初次访问那个目录慢一点」（那一次仅扫该目录一层）。
//   3. 目录 mtime 变新 ⇒ 该目录条目失效，下次访问只重建**那一段**并回写。
//   4. **永不整树扫描**：本模块只做单层 readdir + stat。
//   5. 前端零改动：本模块产出的图片对象形状与 server/lib/scan.js 完全一致
//      （name/path/url/size/modified），只是「来源」从整树扫描变成按目录缓存。
//
// 为什么这样设计：/volume10/Resource/(Pawchive)/Pawchive 实测 341,523 张图 + 21,383 压缩包，
// 一次整树扫描会打出 scan:stat 上 TB、读 7–70 MB/s 持续（曾两次拖慢 NAS）；按目录粒度后，
// 成本只与「被访问到的那个目录」的文件数相关。

const fs = require("fs");
const path = require("path");
const { readDimensions, readDimensionsAsync } = require("./image-dimensions");
const { acquireScanSlot, releaseScanSlot } = require("./scan-queue");
const { startScan, queuedScan, bumpScan, endScan } = require("./scan-progress");
const { isExcludedDirName } = require("./config");

// 索引版本。改动条目结构（增删字段）时必须 +1：
// 老索引里没有新字段，版本不变的话客户端会一直拿到"没有那个字段"的旧数据。
// 抽成常量是为了避免下次又在四处 `version: 1` 里漏改一处。
const INDEX_VERSION = 2;

// 压缩判据：JSONL 行数超过"唯一目录数 × 该倍数"才重写一次。
// 追加会产生同一目录的多行（每次 mtime 变就多一行），这个倍数控制允许的冗余。
const COMPACT_LINE_RATIO = 2;

// 追加写的攒批大小：每 N 个目录 flush 一次（见 walkWithIndex 里的取舍说明）
const FLUSH_EVERY = 24;

// 各 JSONL 的**行数**缓存：只在流式载入时顺带统计（那次本来就要逐行读），
// 供"文件膨胀到唯一目录数的 2 倍才压缩"的判据使用 —— 不为了数行再读一遍大文件。
// 任何写操作（追加/重写/单条更新）之后都要让它失效，否则判据会基于过期数字。
const LINE_COUNTS = new Map();

// 追加写之前确保文件有 header 行。**已有内容时绝不覆盖**：
// 追加只发生在文件末尾，header 永远是第一行；只有文件不存在/为空时才补写。
function ensureJsonlHeader(file, category) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let size = 0;
  try { size = fs.statSync(file).size; } catch (_) { size = 0; }
  if (size > 0) {
    // 已有内容：必须核对 header 版本。
    //
    // 读侧（loadAllJsonl / readDirEntryJsonlFromDisk）遇到不支持的 header 版本会**整份丢弃**。
    // 而追加只往文件末尾写 —— 若保留旧的 version:1 header，新追加的 version:2 行会永远读不到，
    // 表现为「扫描在写、接口返回空」，比不写更糟（白耗 IO 还看不出问题）。
    // 所以旧版本文件在这里直接删掉重建，而不是追加到它后面。
    const existingVersion = readFirstLineVersion(file);
    if (isSupportedVersion(existingVersion)) return false;   // 同版本：正常追加
    try {
      fs.unlinkSync(file);       // 旧版本/坏 header：整份作废
      size = 0;
    } catch (_) {
      return false;              // 删不掉就退回「只改内存」，不冒险往坏文件里追加
    }
  }
  const header = JSON.stringify({
    version: INDEX_VERSION,
    category: category || "uncategorized",
    updatedAt: new Date().toISOString(),
  });
  fs.writeFileSync(file, header + "\n");
  return true;
}

/** 只读文件第一行并解析出版本号；读不到/坏行返回 null */
function readFirstLineVersion(file) {
  let fd;
  try { fd = fs.openSync(file, "r"); } catch (_) { return null; }
  try {
    const buf = Buffer.alloc(4096);          // header 行远小于 4KB
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    if (n <= 0) return null;
    const line = buf.subarray(0, n).toString("utf8").split("\n")[0];
    return readHeaderVersion(line);
  } catch (_) {
    return null;
  } finally {
    try { fs.closeSync(fd); } catch (_) {}
  }
}

// header 行（JSONL 第一行）里的版本号；坏 header 返回 null（视为不可用）
function readHeaderVersion(line) {
  try {
    const header = JSON.parse(line);
    const version = header && header.version;
    return typeof version === "number" ? version : null;
  } catch (_) {
    return null;
  }
}

// 老版本索引一律作废（重建时自然会带上新字段）
function isSupportedVersion(version) {
  return typeof version === "number" && version >= INDEX_VERSION;
}
// StringDecoder：**必须**用它做流式解码，不能用 buf.toString("utf8", 0, n)。
// 原因（实测过的线上 bug）：1MB 缓冲边界若正好切在一个多字节 UTF-8 字符（例如「洛」= e6b49b 3 字节）中间，
//   buf.toString 会把两半分别解码 ⇒ 各得到一个替换字符 U+FFFD ⇒ 索引里的路径变成「[库\ufffd\ufffd]」，
//   于是前端 im.path.startsWith(配置根) 匹配失败、图片被挂到错误的根上（面包屑显示成绝对路径链）。
//   实例：鸣潮根 26275 张里有 1 张中招，与「每个 1MB 边界最多坏一个字符」的特征一致。
const { StringDecoder } = require("node:string_decoder");
// 索引读路径的内存缓存（按文件 mtime+size 失效、按字节上限 LRU）。
// 索引文件磁盘格式不变：缓存只消除「同一份文件被每个请求反复扫盘+解析」的重复工作。
const indexCache = require("./index-cache");
// 与 scan.js 共用同一个体积格式化函数 —— 保证索引产出与整树扫描产出**逐字节一致**（前端显示不得变化）
const { formatSize } = require("./util");

// 与 scan.js 保持一致的图片后缀判断（这里只用于单层列举）
const IMG_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;
// 索引根目录名（与 cache-gifs 同级；属派生数据，不入库、加入自动更新排除清单）
const CACHE_DIRNAME = "cache-index";

/** 项目根：本文件位于 <项目根>/server/lib/index-store.js */
function projectRoot() {
  return path.resolve(__dirname, "..", "..");
}

/** 索引根目录（不存在则在使用时按需创建）；数据根由 LUMIGATHER_DATA_DIR 指定 */
function indexRoot() {
  return path.join(require("./paths").dataRoot(), CACHE_DIRNAME);
}

/**
 * 键编码：可读化 + 冲突追加短哈希
 * - `/` 与文件系统不安全字符替换为 `__`，中文/空格保留（便于人工排查与备份）
 * - 超长（>120）时截断并追加 hash 后缀，保证同一父目录下不撞名
 */
function slugKey(name) {
  const raw = String(name || "").trim();
  const safe = raw
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "__")
    .replace(/\s+/g, " ")
    .replace(/^\.+$/, "_")
    .trim();
  const base = safe.length ? safe : "_";
  if (base.length <= 120) return base;
  return base.slice(0, 100) + "__" + shortHash(raw);
}

/** 稳定的短哈希（FNV-1a 32 位，零依赖；只要同名同串稳定即可，不用于安全场景） */
function shortHash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** 某分类的索引目录 */
function categoryDir(category) {
  return path.join(indexRoot(), slugKey(category || "uncategorized"));
}

/** 某分类的索引文件路径（保留旧版单文件路径，仅供迁移读取） */
function indexPathOf(category) {
  return path.join(categoryDir(category), "index.json");
}

/**
 * 分片键：按「配置根之下的**顶层子目录**」切分（root 自身归 _root）。
 * 为什么：单分类全量索引在大分类上会变成数百 MB 的单文件，每次访问都要解析+重写整份
 * （实测 cache-index 达 513 MB / 9 个文件）⇒ 必须把读写体积压到 MB 级。
 */
function shardKeyFor(root, dir) {
  const r = path.resolve(String(root));
  const d = path.resolve(String(dir));
  if (d === r) return "_root";
  if (!d.startsWith(r.endsWith(path.sep) ? r : r + path.sep)) return "_root";
  const rest = d.slice((r.endsWith(path.sep) ? r : r + path.sep).length);
  const first = rest.split(path.sep)[0];
  return slugKey(first || "_root");
}

/** 某分片的索引文件路径：cache-index/<分类>/<分片键>.json */
function shardPathFor(category, root, dir) {
  return path.join(categoryDir(category), shardKeyFor(root, dir) + ".json");
}

/**
 * ── JSONL 流式读写（按「文件可全量、读不全量」的格式）──
 * 文件：<分类>/index.jsonl —— 第 1 行 header，之后一行一条目录条目 {k,dir,dirMtime,items}
 * 读：逐行流式扫描，命中目标 key 立即返回（**不整份 JSON.parse、不整份入内存**，内存只留一行）
 * 写：逐行流式复制，替换/追加目标那一行 → 临时文件 → rename（内存同样只留一行）
 */
function jsonlPathFor(category) {
  return path.join(categoryDir(category), "index.jsonl");
}

/** 流式读取某一目录条目（命中即停；找不到返回 null）——不走缓存的原实现，缓存关闭时使用 */
function readDirEntryJsonlFromDisk(category, key) {
  const file = jsonlPathFor(category);
  let fd;
  try {
    fd = fs.openSync(file, "r");
  } catch (_) {
    return null;
  }
  try {
    const bufSize = 1 << 20;              // 1 MB 缓冲，只驻留当前行
    const buf = Buffer.alloc(bufSize);
    const dec = new StringDecoder("utf8");   // 跨块多字节字符安全解码（原因见文件头注释）
    let rest = "";
    let lineNo = 0;
    let headerVersion = null;
    let found = null;   // 最后一条匹配胜出：流式追加会让同一目录出现多行
    while (true) {
      const n = fs.readSync(fd, buf, 0, bufSize, null);
      if (n <= 0) break;
      rest += dec.write(buf.subarray(0, n));
      let idx;
      while ((idx = rest.indexOf("\n")) >= 0) {
        const line = rest.slice(0, idx);
        rest = rest.slice(idx + 1);
        lineNo++;
        if (lineNo === 1) {                           // header：先看版本
          headerVersion = readHeaderVersion(line);
          continue;
        }
        if (!line) continue;                          // 空行
        if (!isSupportedVersion(headerVersion)) return null; // 老/坏索引：当作没有条目，让上层重建
        if (line.indexOf('"' + key + '"') < 0) continue; // 便宜的预筛，避免对每行 JSON.parse
        try {
          const obj = JSON.parse(line);
          if (obj && obj.k === key) found = obj;
        } catch (_) {
          /* 坏行跳过：单行损坏不应影响其它条目 */
        }
      }
    }
    if (rest.trim()) {
      try {
        const obj = JSON.parse(rest);
        if (obj && obj.k === key) found = obj;
      } catch (_) { /* 同上 */ }
    }
    return hydrateDirEntry(found);
  } finally {
    try { fs.closeSync(fd); } catch (_) { /* ignore */ }
  }
}

/**
 * 读某一目录条目（找不到返回 null）。
 * 默认走整份缓存：递归遍历与单目录读取共用同一份 Map，避免同一文件被读两遍；
 * 单目录读取首次会全量载入，但之后命中缓存——原「扫到命中即停」在目标行靠后时反而更慢。
 * 关闭缓存（LUMIGATHER_INDEX_CACHE=0）时退回原实现，便于对照与排障。
 */
function readDirEntryJsonl(category, key) {
  if (!indexCache.isEnabled()) return readDirEntryJsonlFromDisk(category, key);
  return loadAllJsonl(category).get(key) || null;
}

/** 流式更新/追加某目录条目（逐行复制 + 替换那一行；内存只留一行） */
function upsertDirEntryJsonl(category, key, entry) {
  const file = jsonlPathFor(category);
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, "." + path.basename(file) + "." + process.pid + ".tmp");
  const header = JSON.stringify({ version: INDEX_VERSION, category: category || "uncategorized", updatedAt: new Date().toISOString() });
  const line = JSON.stringify(Object.assign({ k: key }, slimDirEntryForDisk(entry)));
  const out = fs.openSync(tmp, "w");
  let replaced = false;
  // inFd 必须声明在 try 之外：let 是块级作用域，若声明在 try 块内，finally 访问不到它
  // ⇒ 输入句柄永远关不掉 ⇒ 每次调用泄漏一个 fd，且目标文件仍被占用，
  // 在 CIFS/SMB 上 rename 覆盖会直接 EACCES（表现为改写索引必失败）。
  let inFd = null;
  try {
    try {
      inFd = fs.openSync(file, "r");
    } catch (_) {
      inFd = null;
    }
    fs.writeSync(out, header + "\n");
    if (inFd !== null) {
      const bufSize = 1 << 20;
      const buf = Buffer.alloc(bufSize);
      const dec = new StringDecoder("utf8");   // 跨块多字节字符安全解码（原因见文件头注释）
      let rest = "";
      let lineNo = 0;
      while (true) {
        const n = fs.readSync(inFd, buf, 0, bufSize, null);
        if (n <= 0) break;
        rest += dec.write(buf.subarray(0, n));
        let idx;
        while ((idx = rest.indexOf("\n")) >= 0) {
          const l = rest.slice(0, idx);
          rest = rest.slice(idx + 1);
          lineNo++;
          if (lineNo === 1 || !l) continue;              // header / 空行
          if (l.indexOf('"' + key + '"') >= 0) {
            let isTarget = false;
            try { isTarget = JSON.parse(l).k === key; } catch (_) { isTarget = false; }
            if (isTarget) {
              if (!replaced) { fs.writeSync(out, line + "\n"); replaced = true; }
              continue;                                   // 丢弃旧行
            }
          }
          fs.writeSync(out, l + "\n");
        }
      }
      if (rest.trim()) fs.writeSync(out, rest + "\n");
    }
    if (!replaced) fs.writeSync(out, line + "\n");
  } finally {
    // 输入与输出 fd 都必须关：漏关会每调用泄漏一个 fd（遍历大目录树最终 EMFILE），
    // 且目标文件未释放时，rename 覆盖在 CIFS/SMB 上会 EACCES。
    try { if (inFd !== null) fs.closeSync(inFd); } catch (_) { /* ignore */ }
    try { fs.closeSync(out); } catch (_) { /* ignore */ }
  }
  fs.renameSync(tmp, file);
  // 落盘后立刻失效缓存：指纹（mtime+size）虽能兜底，但同一毫秒内改写可能让指纹不变
  indexCache.invalidate(file);
  return true;
}

/**
 * 载入整份 JSONL（递归遍历用）。
 * 命中缓存时直接返回同一份 Map，不再扫盘；未命中才走下面的读盘实现并由缓存登记。
 */
function loadAllJsonl(category) {
  return indexCache.getMap(jsonlPathFor(category), () => loadAllJsonlFromDisk(category));
}

/** 流式载入整份 JSONL 为 Map（内存只保留条目本身，不做一次性 JSON.parse；用于递归遍历）——不走缓存的原实现 */
function loadAllJsonlFromDisk(category) {
  const file = jsonlPathFor(category);
  const map = new Map();
  // 行数在 finally 里要记账，所以必须声明在 try 之外（放进去会 ReferenceError）
  let lineNo = 0;
  let fd;
  try { fd = fs.openSync(file, "r"); } catch (_) { return map; }
  try {
    const bufSize = 1 << 20;
    const buf = Buffer.alloc(bufSize);
    const dec = new StringDecoder("utf8");   // 跨块多字节字符安全解码（原因见文件头注释）
    let rest = "";
    let headerVersion = null;
    const take = (line) => {
      lineNo++;
      if (lineNo === 1) {
        headerVersion = readHeaderVersion(line);
        return;
      }
      if (!line) return;
      // 老/坏索引整份丢弃：里面没有 width/height，留着会让上层一直读到无尺寸的旧条目
      if (!isSupportedVersion(headerVersion)) return;
      try {
        const obj = JSON.parse(line);
        if (obj && obj.k) map.set(obj.k, hydrateDirEntry(obj));
      } catch (_) { /* 坏行跳过 */ }
    };
    while (true) {
      const n = fs.readSync(fd, buf, 0, bufSize, null);
      if (n <= 0) break;
      rest += dec.write(buf.subarray(0, n));
      let idx;
      while ((idx = rest.indexOf("\n")) >= 0) {
        take(rest.slice(0, idx));
        rest = rest.slice(idx + 1);
      }
    }
    if (rest.trim()) take(rest);
  } finally {
    try { fs.closeSync(fd); } catch (_) { /* ignore */ }
    // 顺带记下行数（含 header）：压缩判据要用，但不值得为它再读一遍文件
    LINE_COUNTS.set(file, lineNo);
  }
  return map;
}

/**
 * 一次性写出整份 JSONL（遍历结束后调用一次）：
 * 目的：消除「每改一个目录就 open→写→rename 一次」的巨额文件操作 ——
 *   实测该模式在一次遍历中会产生 1600+ 个「已删除临时文件」句柄（fd 打满 ⇒ EMFILE ⇒ 服务不可用），
 *   且 O(n²) 重写。改为遍历期间只在内存里改，收尾一次性写盘（一次 open/close/rename）。
 */
function writeAllJsonl(category, map) {
  const file = jsonlPathFor(category);
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, "." + path.basename(file) + "." + process.pid + ".tmp");
  const header = JSON.stringify({ version: INDEX_VERSION, category: category || "uncategorized", updatedAt: new Date().toISOString() });
  const out = fs.openSync(tmp, "w");
  try {
    fs.writeSync(out, header + "\n");
    for (const entry of map.values()) {
      fs.writeSync(out, JSON.stringify(slimDirEntryForDisk(entry)) + "\n");
    }
  } finally {
    try { fs.closeSync(out); } catch (_) { /* ignore */ }
  }
  fs.renameSync(tmp, file);
  // 落盘后立刻失效缓存（理由同 upsertDirEntryJsonl：指纹在极端情况下可能不变）
  indexCache.invalidate(file);
  LINE_COUNTS.set(file, map.size + 1);   // 重写后一定不膨胀：条目数 + header
  return map.size;
}

/**
 * 读分片（带旧版一次性迁移）：
 * 旧版是「一个分类一个 index.json」；若分片不存在而旧文件在，则从旧文件中**只取该分片前缀下的条目**
 * 写入分片，并删除旧文件（其余分片按需重建 —— 代价可控，避免一直背着一个数百 MB 的大文件）。
 */
function readShard(category, root, dir) {
  const shard = shardPathFor(category, root, dir);
  let store = readJsonSafe(shard, null);
  // 版本不够的分片直接当不存在：老分片里的条目没有 width/height
  if (store && store.dirs && isSupportedVersion(store.version)) {
    return { store: hydrateShardStore(store), file: shard, legacy: false };
  }

  const legacyFile = indexPathOf(category);
  const legacy = readJsonSafe(legacyFile, null);
  if (legacy && legacy.dirs) {
    const r = path.resolve(String(root));
    const prefix = r.endsWith(path.sep) ? r : r + path.sep;
    const dirs = {};
    for (const [k, v] of Object.entries(legacy.dirs)) {
      const p = v && v.dir ? path.resolve(v.dir) : "";
      if (p && (p === r || p.startsWith(prefix))) dirs[k] = v;
    }
    store = { version: INDEX_VERSION, category: category || "uncategorized", dirs, migratedFrom: "index.json" };
    try {
      writeJsonAtomic(shard, store);
      fs.rmSync(legacyFile, { force: true });   // 迁移后删旧大文件（释放数百 MB）
    } catch (_) {
      /* 迁移失败不影响本次读取（下次再试） */
    }
    return { store: hydrateShardStore(store), file: shard, legacy: true };
  }

  return { store: { version: INDEX_VERSION, category: category || "uncategorized", dirs: {} }, file: shard, legacy: false };
}

/** 目录在索引里的键：用目录相对项目根的路径做可读化编码 */
function dirKey(dir) {
  return slugKey(path.resolve(String(dir)));
}

/** 读 JSON（容错）：文件缺失/损坏一律退回 fallback，绝不让索引问题影响浏览 */
function readJsonSafe(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (_) {
    return fallback;
  }
}

/**
 * 原子写：先写同目录临时文件再 rename —— 避免断电/中断留下半截 JSON
 * （索引是可重建的派生数据，但半截文件会让读取端反复失败）
 */
function writeJsonAtomic(file, obj) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, "." + path.basename(file) + "." + process.pid + ".tmp");
  fs.writeFileSync(tmp, JSON.stringify(obj), "utf8");
  fs.renameSync(tmp, file);
}

/** 取目录自身 mtime 毫秒；失败返回 0（视为「未知」⇒ 下次访问会重建） */
function dirMtimeMs(dir) {
  try {
    return fs.statSync(dir).mtimeMs;
  } catch (_) {
    return 0;
  }
}

/**
 * 单层扫描：只列举 dir 自身的条目（不递归、不进子目录）
 * 关键：返回的 `items` **保留 readdir 顺序**，且把「文件」与「子目录」按原顺序交错记录 ——
 * 既有实现（server/lib/scan.js::recursiveScanAll）是「readdir 顺序 + 就地递归」，
 * 子目录里的图会插在该目录后续文件之前；要保证前端显示零变化，必须能原样重放这个顺序。
 * items: [{ t:'f', img:{name,path,url,size,modified} } | { t:'d', name }]
 */
/**
 * 图片条目的字段构建（同步/异步两条扫描路径共用）。
 *
 * 抽出来是为了防漂移：字段一旦在某条路径上多/少一个，客户端会看到"有些图有尺寸有些不有"，
 * 而这种差异很难在日志里看出来。
 */
function buildImageItem(name, full, sizeBytes, mtime, dimensions) {
  return {
    rel: path.basename(String(full)),
    size: formatSize(sizeBytes),
    modified: mtime.toISOString(),
    width: dimensions ? dimensions.width : null,
    height: dimensions ? dimensions.height : null,
  };
}

/**
 * 落盘图片条目 → 补全完整字段（读侧唯一入口，供三个读取出口统一调用）。
 * 新格式只有 rel + 尺寸：name 取 rel 末段、path = dir/rel、url 由 path 派生；
 * 旧格式（带 path/url/name）原样放行，不重复推导覆盖。
 */
function hydrateImageItem(img, dir) {
  if (!img || typeof img !== "object") return img;
  if (img.path && img.url && img.name) return img;
  const rel = img.rel != null ? String(img.rel) : String(img.name || "");
  const full = dir ? path.join(String(dir), rel) : rel;
  return {
    name: path.basename(rel) || String(img.name || ""),
    path: full,
    url: `/api/media?file=${encodeURIComponent(full)}`,
    size: img.size,
    modified: img.modified,
    width: img.width,
    height: img.height,
  };
}

/** 目录条目 → 补全其中所有图片（items 里的目录项原样保留）。
 *  `images` 不落盘（它与 items 里的图片完全重复），读时在这里按 items 重建 —— 缓存快路径照常可用。 */
function hydrateDirEntry(entry) {
  if (!entry || !Array.isArray(entry.items)) return entry;
  entry.items = entry.items.map((it) => (it && it.t === "f" && it.img
    ? Object.assign({}, it, { img: hydrateImageItem(it.img, entry.dir) })
    : it));
  if (!Array.isArray(entry.images)) {
    entry.images = entry.items
      .filter((it) => it && it.t === "f" && it.img)
      .map((it) => it.img);
  }
  return entry;
}

/** 分片/整份 store 里的所有目录条目 → 统一补全（读侧第二处入口，与 JSONL 侧共用 hydrateDirEntry） */
function hydrateShardStore(store) {
  if (store && store.dirs) {
    for (const k of Object.keys(store.dirs)) hydrateDirEntry(store.dirs[k]);
  }
  return store;
}

/**
 * 目录条目 → 落盘形态：图片只留 rel + 显示/布局必需的字段。
 * `images` 数组不落盘：它与 items 里的图片是同一批（每条目可省一半体积），读时由 hydrateDirEntry 重建。
 * 写侧统一走这里，即便入参是补全过的完整对象也能还原成瘦身形态（防"读完再写回去"把文件重新撑大）。
 */
function slimDirEntryForDisk(entry) {
  if (!entry || !Array.isArray(entry.items)) return entry;
  const items = entry.items.map((it) => {
    if (!it || it.t !== "f" || !it.img) return it;
    const img = it.img;
    const rel = img.rel != null ? String(img.rel) : path.basename(String(img.path || img.name || ""));
    return Object.assign({}, it, {
      img: { rel, size: img.size, modified: img.modified, width: img.width, height: img.height },
    });
  });
  const out = Object.assign({}, entry, { items });
  delete out.images;
  return out;
}

/** 扫描结果 → 内存里的目录条目（items 补全成完整字段，落盘时再由 slimDirEntryForDisk 瘦回去） */
function buildDirEntry(dir, key, scanned, withKey) {
  const entry = {
    dir,
    dirMtime: scanned.dirMtime,
    items: scanned.items,
    images: scanned.images,
  };
  if (withKey) entry.k = key;
  return hydrateDirEntry(entry);
}

/** dirMtimeMs 的异步版：扫描路径专用（同步版留给 getDirEntry 这类单目录读取）。 */
async function dirMtimeMsAsync(dir) {
  try {
    return (await fs.promises.stat(dir)).mtimeMs;
  } catch (_) {
    return 0;
  }
}

/**
 * scanDirShallow 的异步版：只把 IO 换成 fs.promises，**遍历顺序与产出顺序与同步版逐项一致**。
 *
 * 关键约束：条目循环是**串行 await**，不用 Promise.all —— 并发读目录会让
 * readdir 顺序与完成顺序错开，产出的图片顺序就变了（前端分组/卡片顺序属显示变化，不能动）。
 */
async function scanDirShallowAsync(dir) {
  const d = path.resolve(String(dir));
  const items = [];
  const images = [];
  let entries = [];
  try {
    entries = await fs.promises.readdir(d, { withFileTypes: true });
  } catch (_) {
    return { items, images, dirMtime: 0 };
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (isExcludedDirName(entry.name)) continue;   // 系统目录（@eaDir 等）不进索引
      items.push({ t: "d", name: entry.name });
      continue;
    }
    if (!entry.isFile() || !IMG_EXT_RE.test(entry.name)) continue;
    const full = path.join(d, entry.name);
    try {
      const st = await fs.promises.stat(full);
      const dimensions = await readDimensionsAsync(full);
      const img = buildImageItem(entry.name, full, st.size, st.mtime, dimensions);
      items.push({ t: "f", img });
      images.push(hydrateImageItem(img, d));
    } catch (_) {
      /* 扫描期文件被删/无权限：跳过该文件 */
    }
  }
  return { items, images, dirMtime: await dirMtimeMsAsync(d) };
}

function scanDirShallow(dir) {
  const d = path.resolve(String(dir));
  const items = [];
  const images = [];
  let entries = [];
  try {
    entries = fs.readdirSync(d, { withFileTypes: true });
  } catch (_) {
    return { items, images, dirMtime: 0 };
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (isExcludedDirName(entry.name)) continue;   // 系统目录（@eaDir 等）不进索引
      items.push({ t: "d", name: entry.name }); // 子目录：只记名字，递归时再展开（顺序位保留）
      continue;
    }
    if (!entry.isFile() || !IMG_EXT_RE.test(entry.name)) continue;
    const full = path.join(d, entry.name);
    try {
      const st = fs.statSync(full);
      // 多读一次文件头拿像素尺寸（几十 KB 的 read，不整文件读）。
      // 读不出来就是 null —— 一张坏图不能让整层扫描失败。
      const dimensions = readDimensions(full);
      const img = buildImageItem(entry.name, full, st.size, st.mtime, dimensions);
      items.push({ t: "f", img });
      images.push(hydrateImageItem(img, d));
    } catch (_) {
      /* 扫描期文件被删/无权限：跳过该文件 */
    }
  }
  // 刻意不排序：排序会改变前端分组/卡片顺序（属显示变化）
  return { items, images, dirMtime: dirMtimeMs(d) };
}

/**
 * 取某目录的索引条目（**这就是「按需」的入口**）：
 *   - 命中（同一目录、mtime 未变）⇒ 直接返回缓存条目，零磁盘遍历
 *   - 未命中/已过期 ⇒ 只扫该目录一层，写回该分类索引文件，然后返回
 * 返回 { dir, dirMtime, images, hit:boolean }
 * opts.category 缺省时用 uncategorized；opts.persist=false 时只扫描不落盘（测试用）
 */
function getDirEntry(category, dir, opts) {
  const options = opts || {};
  const abs = path.resolve(String(dir));
  const key = dirKey(abs);
  const mtime = dirMtimeMs(abs);
  // 只取该目录那一条：JSONL 流式读，命中即停（不整份解析、内存只留一行）
  const cached = options.persist === false ? null : readDirEntryJsonl(category, key);
  if (cached && mtime && cached.dirMtime === mtime) {
    return { dir: abs, dirMtime: mtime, items: cached.items || [], images: cached.images || [], hit: true };
  }

  // 未命中/过期：只扫这一个目录（单层）
  const scanned = scanDirShallow(abs);
  const entry = buildDirEntry(abs, key, scanned, false);
  if (options.persist !== false) {
    try {
      upsertDirEntryJsonl(category, key, entry);   // 逐行替换/追加那一行（内存只留一行）
    } catch (_) {
      /* 落盘失败不影响本次浏览（下次访问重建即可） */
    }
  }
  return { dir: abs, dirMtime: entry.dirMtime, items: entry.items, images: entry.images, hit: false };
}

/**
 * 按需递归枚举（**显示零变化的关键**）：
 * 与 server/lib/scan.js::recursiveScanAll 同为「readdir 顺序 + 就地递归」，因此产出的图片数组
 * 与既有实现**逐项同序**；区别只在数据来源 —— 每个目录先查索引（mtime 未变则直接复用，不读盘），
 * 变化过的目录才做一次单层扫描并回写该段。
 * 返回 { images, dirsSeen, hits, scans }（hits/scans 用于日志与自检）
 */
async function walkWithIndex(category, root, opts) {
  const options = opts || {};
  // 并发闸门：全局同时只允许 1 个扫描，其余 FIFO 排队。
  // 放在函数最外层（比流式追加那层 try/finally 更外），保证"排队期间什么都没干"。
  const scanSlotKey = `idx:${category}:${path.resolve(String(root))}`;
  await acquireScanSlot(scanSlotKey, (position) => queuedScan(scanSlotKey, position));
  startScan(scanSlotKey);
  try {
  // 流式载入本分类条目（内存只保留条目本身）；不再整份解析 + 整份重写单文件
  const entries = options.persist === false ? new Map() : loadAllJsonl(category);
  // 流式追加：遍历一开始就以 append 模式打开一次，之后每扫完一个目录立刻写一行。
  // 这样"扫到一半被杀"时已扫的目录仍在文件里，下次访问直接命中 —— JSONL 的意义就在这。
  const jsonlFile = jsonlPathFor(category);
  let appendFd = null;
  let appendedCount = 0;
  let appendFailures = 0;
  // 攒批再写：fs.writeSync 是同步 syscall，每目录一次会让同步调用数暴涨，
  // 而同步调用本身就是"扫描期间服务卡"的一部分。攒 FLUSH_EVERY 个再写一次：
  // 中断最多丢这一批（相对几万个目录可以忽略），同步调用降到 1/FLUSH_EVERY。
  // 24 是拍的：再大丢得更多、再小收益不明显；有实测依据可以调，但别调成 1。
  const pendingLines = [];
  if (options.persist !== false) {
    try {
      ensureJsonlHeader(jsonlFile, category);
      appendFd = fs.openSync(jsonlFile, "a");
    } catch (_) {
      appendFd = null;   // 打不开就退回"只改内存"，扫描照常
    }
  }
  const exclude = new Set((options.excludeDirs || []).map((s) => String(s)));
  // skipDirs：本次遍历**不下钻**的子树（绝对路径）。
  // 用途：前端「当前目录优先」时第一步已单独取过该子树，第二步请求整根时把它跳过 ⇒
  //   两个请求合计仍是一次完整遍历（总时间≈原来一次请求），但最需要的那部分提前 0.3s 到手。
  const skipDirs = new Set((options.skipDirs || []).map((p) => path.resolve(String(p))));
  const images = [];
  // 本次遍历确认过的每个目录的 mtime：写进 IMAGE_SCAN_CACHE 供 scanCacheStillValid 判断新鲜度。
  // 之前这个 Map 一直是空的，于是「缓存是否有效」只查了根目录 —— 子目录变了也发现不了
  const dirMtimes = new Map();
  let dirsSeen = 0;
  // 已产出图片数的累计器：供进度上报用（外层 images 是在 entryOf 返回后才 push，
  // 在 entryOf 里读 images.length 会永远读到上一轮的旧值）
  let imagesSoFar = 0;
  let hits = 0;
  let scans = 0;

  function flushPending() {
    if (appendFd === null || pendingLines.length === 0) return;
    try {
      fs.writeSync(appendFd, pendingLines.join(""));
      appendedCount += pendingLines.length;
    } catch (_) {
      // 写失败不中断扫描：内存里仍有，本轮返回照常；只记数便于事后发现磁盘问题
      appendFailures += pendingLines.length;
    }
    pendingLines.length = 0;
  }

  // 单个目录的"查缓存 / 扫一层"都在这里收口。
  // 下一步把 readdirSync/statSync 换成 fs.promises 时，只需要改这里（entryOf 变成 async、
  // 调用点加 await），遍历结构与追加逻辑都不用动。
  async function entryOf(dir) {
    const abs = path.resolve(dir);
    const key = dirKey(abs);
    const mtime = await dirMtimeMsAsync(abs);
    dirMtimes.set(abs, mtime);
    const cached = entries.get(key);
    if (cached && mtime && cached.dirMtime === mtime) {
      hits++;
      return cached;
    }
    const scanned = await scanDirShallowAsync(abs);
    const entry = buildDirEntry(abs, key, scanned, true);
    if (options.persist !== false) {
      entries.set(key, entry);
      // 边扫边落盘：立即追加一行（不是只改内存）。
      // 写失败**不中断扫描**：内存里仍有这条，本轮返回照常；只记数，便于事后发现磁盘问题。
      if (appendFd !== null) {
        pendingLines.push(JSON.stringify(slimDirEntryForDisk(entry)) + "\n");
        if (pendingLines.length >= FLUSH_EVERY) flushPending();
      }
    }
    scans++;
    // 进度：每完成一个目录报一次（节流在 scan-progress 里做，这里只提供事实）。
    //
    // 两个数量都取「此刻已确认」的值，不能用外层变量：
    //   · dirs 用 dirsSeen —— 调用点已先 ++，代表"已处理的目录数"；
    //   · scanned 用累计已产出的图片数 —— 外层 images 数组要等 entryOf 返回后才 push，
    //     在 entryOf 里读它是**上一轮**的旧值（第一轮恒为 0），进度会一直停在 0。
    //     故这里用 imagesSoFar 累计器：扫到一个目录就把该目录的图片数加进去。
    imagesSoFar += Array.isArray(scanned.images) ? scanned.images.length : 0;
    bumpScan(scanSlotKey, { scanned: imagesSoFar, dirs: dirsSeen, currentPath: abs });
    return entry;
  }

  // 显式帧栈 + 定期让出事件循环：既保持「readdir 顺序 + 就地递归」的产出顺序（与 recursiveScanAll 逐项同序），
  //   又不会长时间占死事件循环（此前纯同步递归会把服务器堵到首页 HTML 都发不出去）。
  const YIELD_EVERY = 64;                     // 每处理 64 个目录让出一次（与 scan.js 的既有做法一致）
  const stack = [{ dir: path.resolve(String(root)), items: null, idx: 0 }];
  try {
  while (stack.length) {
    const frame = stack[stack.length - 1];
    if (frame.items === null || !Array.isArray(frame.items)) {
      dirsSeen++;
      const entry = await entryOf(frame.dir);
      frame.items = Array.isArray(entry.items) ? entry.items : [];
      frame.idx = 0;
      if (dirsSeen % YIELD_EVERY === 0) await new Promise((r) => setImmediate(r));
    } else if (frame.idx >= frame.items.length) {
      stack.pop();
      continue;
    }
    const it = frame.items[frame.idx++];
    if (!it) continue;                          // 防御：条目数组里可能有空洞/坏行
    if (it.t === "d") {
      if (exclude.has(it.name) || isExcludedDirName(it.name)) continue;   // 跳过 @eaDir 等系统目录
      const childDir = path.join(frame.dir, it.name);
      if (skipDirs.has(childDir)) continue;     // 已由第一步单独取过的子树：不下钻（不重复遍历、不重复产出）
      stack.push({ dir: childDir, items: null, idx: 0 });
    } else if (it.t === "f" && it.img) {
      images.push(it.img);
    }
  }

  } finally {
    // 无论正常结束还是中途抛错：先把攒着的这批写掉，再关句柄
    flushPending();
    if (appendFd !== null) {
      try { fs.closeSync(appendFd); } catch (_) { /* ignore */ }
      appendFd = null;
    }
  }

  if (appendFailures > 0) {
    console.warn(`[index-store] 追加写失败 ${appendFailures} 次（分类 ${category}）：磁盘问题，扫描未受影响`);
  }

  // 压缩：**只在遍历结束后**判断，中途压缩等于回到"全量重写"的老问题。
  // 判据：文件行数超过唯一目录数的 2 倍（说明同一目录被追加了多次）。
  if (scans > 0 && options.persist !== false) {
    try {
      const linesBefore = LINE_COUNTS.get(jsonlFile) || 0;
      const totalLines = linesBefore + appendedCount;
      if (totalLines > entries.size * COMPACT_LINE_RATIO) {
        writeAllJsonl(category, entries);   // 内部会重设 LINE_COUNTS 并失效缓存
      } else {
        // 没压缩：行数已因追加而变化，让缓存数字失效（下次载入时重算）
        LINE_COUNTS.delete(jsonlFile);
      }
    } catch (_) {
      /* 落盘失败不影响本次返回（下次访问重建即可） */
    }
  }

  return { images, dirsSeen, hits, scans, dirMtimes };
  } finally {
    // 先收进度（强制发布最终值），再释放槽位
    endScan(scanSlotKey);
    // 抛错也要释放：否则槽位永久占死，之后所有分类都扫不动
    releaseScanSlot();
  }
}

/** 手动重建（保留但不自动跑）：按目录 / 按分类 / 全量；批量导入后一次性补全用 */
function rebuild(target) {
  const t = target || {};
  if (t.dir) return [getDirEntry(t.category, t.dir)];
  if (t.category) {
    const store = readJsonSafe(indexPathOf(t.category), null);
    const dirs = store && store.dirs ? Object.keys(store.dirs).map((k) => store.dirs[k].dir) : [];
    return dirs.map((d) => getDirEntry(t.category, d));
  }
  const out = [];
  let cats = [];
  try {
    cats = fs.readdirSync(indexRoot(), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch (_) {
    cats = [];
  }
  for (const c of cats) out.push(...rebuild({ category: c }));
  return out;
}

module.exports = {
  CACHE_DIRNAME,
  indexRoot,
  slugKey,
  shortHash,
  categoryDir,
  indexPathOf,
  dirKey,
  readJsonSafe,
  writeJsonAtomic,
  dirMtimeMs,
  scanDirShallow,
  dirMtimeMsAsync,
  scanDirShallowAsync,
  getDirEntry,
  walkWithIndex,
  // 流式读写与路径（供回归测试与运维脚本使用；跨块多字节解码的正确性由它们保证）
  jsonlPathFor,
  readDirEntryJsonl,
  upsertDirEntryJsonl,
  loadAllJsonl,
  rebuild,
  // 索引落盘瘦身（供单测直接验三种输入：新格式 / 老格式 / 混存）
  buildImageItem,
  hydrateImageItem,
  hydrateDirEntry,
  slimDirEntryForDisk,
  IMG_EXT_RE,
};
