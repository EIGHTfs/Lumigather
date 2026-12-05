// 图片像素尺寸读取 —— 可切换实现的适配层。
//
// 业务代码只调 readDimensions()，不直接 require 任何第三方包。换实现只改这个文件。
//
// 为什么做成适配层而不是直接装库：本项目当前是零依赖（package.json 里没有 dependencies）。
// 内置实现已经覆盖这个项目会遇到的格式（png/jpeg/gif/webp），所以默认不需要装任何东西；
// 将来遇到内置实现不支持的格式（avif/heic 等），`npm i image-size` 就会自动切换过来，
// 业务代码一行都不用动。
//
// 只读文件头（几十 KB），不整文件读：7 万张图 × 整文件读会把首扫拖成分钟级。
// 任何失败都返回 null，不抛异常 —— 一张坏图不能让整个目录扫描失败。

const fs = require("fs");

// 单次最多读这么多字节找头部信息。JPEG 的 SOF 段通常在前几 KB，
// 128KB 对「带大 EXIF/ICC 的图」也够用；超出仍找不到就返回 null（不猜）。
const HEADER_READ_BYTES = 128 * 1024;

// 只有这些扩展名才尝试读尺寸；bmp 暂不支持（返回 null），但保留在名单里以免将来漏改
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp"]);

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GIF_SIGNATURES = ["GIF87a", "GIF89a"];
const RIFF_SIGNATURE = "RIFF";
const WEBP_SIGNATURE = "WEBP";

// JPEG 的 SOF 标记：0xFFC0..0xFFCF，但这三个不是 SOF（分别是 DHT/JPG/DAC）
const JPEG_SOF_RANGE_START = 0xc0;
const JPEG_SOF_RANGE_END = 0xcf;
const JPEG_NON_SOF_MARKERS = new Set([0xc4, 0xc8, 0xcc]);

// ---- 适配层：优先用 image-size（若已安装），否则用内置实现 ----

/**
 * 尝试解析第三方 image-size 包；装了就返回一个 readDimensions 形态的函数，否则 null。
 *
 * 兼容两代 API：
 *   v1: module.exports = function(buffer) -> {width, height, type}
 *   v2: module.exports = { imageSize(buffer) }
 * 库读的是 Buffer（这里自己读文件），避免不同版本的路径/异步签名差异。
 */
function resolveLibraryBackend() {
  let module;
  try {
    module = require("image-size");
  } catch (_) {
    return null; // 没装：这是正常情况，不是错误
  }
  const readFromBuffer =
    typeof module === "function"
      ? module
      : module && typeof module.imageSize === "function"
        ? module.imageSize
        : module && typeof module.default === "function"
          ? module.default
          : null;
  if (!readFromBuffer) return null;
  return (filePath) => {
    const result = readFromBuffer(fs.readFileSync(filePath));
    if (!result || !result.width || !result.height) return null;
    return { width: Number(result.width), height: Number(result.height) };
  };
}

const libraryBackend = resolveLibraryBackend();

/** 当前实际使用的实现：便于日志与自检（"image-size" / "builtin"）。 */
const backendName = libraryBackend ? "image-size" : "builtin";

/**
 * 读图片像素尺寸；读不出来返回 null。
 *
 * @param {string} filePath 绝对路径
 * @returns {{width:number,height:number}|null}
 */
function readDimensions(filePath) {
  const extension = extensionOf(filePath);
  if (!IMAGE_EXTENSIONS.has(extension)) return null;

  if (libraryBackend) {
    try {
      return libraryBackend(filePath);
    } catch (_) {
      // 库也认不出的格式：退回内置实现试一次（内置只认四种，认不出就 null）
      return readDimensionsBuiltin(filePath);
    }
  }
  return readDimensionsBuiltin(filePath);
}

/** 内置实现：按格式读头。任何异常都吞掉返回 null。 */
function readDimensionsBuiltin(filePath) {
  let handle = null;
  try {
    handle = fs.openSync(filePath, "r");
    const buffer = Buffer.allocUnsafe(HEADER_READ_BYTES);
    const bytesRead = fs.readSync(handle, buffer, 0, HEADER_READ_BYTES, 0);
    const header = buffer.subarray(0, bytesRead);

    if (looksLikePng(header)) return readPng(header);
    if (looksLikeGif(header)) return readGif(header);
    if (looksLikeJpeg(header)) return readJpeg(header);
    if (looksLikeWebp(header)) return readWebp(header);
    return null;
  } catch (_) {
    return null; // 无权限/文件消失/读失败：当"没有尺寸"
  } finally {
    if (handle !== null) {
      try {
        fs.closeSync(handle);
      } catch (_) {
        /* 关不掉也不影响结果 */
      }
    }
  }
}

function extensionOf(filePath) {
  const dot = filePath.lastIndexOf(".");
  return dot < 0 ? "" : filePath.slice(dot).toLowerCase();
}

// ---- PNG ----
// 8 字节签名 + 4 字节长度 + "IHDR" + 宽(4) + 高(4)，都是大端 uint32
function looksLikePng(header) {
  return header.length >= 24 && header.subarray(0, 8).equals(PNG_SIGNATURE);
}

function readPng(header) {
  if (header.toString("latin1", 12, 16) !== "IHDR") return null;
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

// ---- GIF ----
// 6 字节签名 + 逻辑屏幕宽(2, 小端) + 高(2, 小端)
function looksLikeGif(header) {
  if (header.length < 10) return false;
  const signature = header.toString("latin1", 0, 6);
  return GIF_SIGNATURES.includes(signature);
}

function readGif(header) {
  return { width: header.readUInt16LE(6), height: header.readUInt16LE(8) };
}

// ---- JPEG ----
// 从 0xFFD8 之后扫段标记，找 SOFn；段内：精度(1) + 高(2, 大端) + 宽(2, 大端)
function looksLikeJpeg(header) {
  return header.length >= 4 && header[0] === 0xff && header[1] === 0xd8;
}

function readJpeg(header) {
  let offset = 2; // 跳过 SOI
  while (offset + 9 < header.length) {
    if (header[offset] !== 0xff) {
      offset += 1; // 段间可能有填充字节，逐字节找下一个标记
      continue;
    }
    const marker = header[offset + 1];
    // 0xFF 后面跟 0xFF 是填充，跳过
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    // 无长度的独立标记：SOI/EOI/RSTn/TEM
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const segmentLength = header.readUInt16BE(offset + 2);
    if (segmentLength < 2) return null; // 段长度非法，别再往下猜
    const isSof = marker >= JPEG_SOF_RANGE_START && marker <= JPEG_SOF_RANGE_END && !JPEG_NON_SOF_MARKERS.has(marker);
    if (isSof) {
      if (offset + 9 > header.length) return null;
      return {
        height: header.readUInt16BE(offset + 5),
        width: header.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + segmentLength;
  }
  return null;
}

// ---- WebP ----
// RIFF(4) + 文件长度(4) + "WEBP"(4) + 子块类型(4) + ...
function looksLikeWebp(header) {
  return (
    header.length >= 16 &&
    header.toString("latin1", 0, 4) === RIFF_SIGNATURE &&
    header.toString("latin1", 8, 12) === WEBP_SIGNATURE
  );
}

function readWebp(header) {
  const chunkType = header.toString("latin1", 12, 16);
  if (chunkType === "VP8 ") return readWebpLossy(header);
  if (chunkType === "VP8L") return readWebpLossless(header);
  if (chunkType === "VP8X") return readWebpExtended(header);
  return null;
}

// 有损：子块头 8 字节 + 帧头 3 字节(起始码 9d 01 2a) 之后，宽高各 14 位（小端）
function readWebpLossy(header) {
  if (header.length < 30) return null;
  if (header[23] !== 0x9d || header[24] !== 0x01 || header[25] !== 0x2a) return null;
  return {
    width: header.readUInt16LE(26) & 0x3fff,
    height: header.readUInt16LE(28) & 0x3fff,
  };
}

// 无损：子块头 8 字节 + 签名 0x2f，然后 14 位宽-1、14 位高-1（按位读）
function readWebpLossless(header) {
  if (header.length < 25) return null;
  if (header[20] !== 0x2f) return null;
  const bits = header.readUInt32LE(21);
  return {
    width: (bits & 0x3fff) + 1,
    height: ((bits >>> 14) & 0x3fff) + 1,
  };
}

// 扩展：子块头 8 字节 + 标志(4) + 画布宽(3, 小端, 存的是宽-1) + 高(3, 小端, 存的是高-1)
function readWebpExtended(header) {
  if (header.length < 30) return null;
  const width = header.readUIntLE(24, 3) + 1;
  const height = header.readUIntLE(27, 3) + 1;
  return { width, height };
}

/**
 * readDimensions 的**异步版本**（扫描路径专用）。
 *
 * 同步版每次 open/read 都是阻塞 syscall；一个大目录上千张图时，这些同步调用会把事件循环
 * 切得连 /api/status 都要排队。异步版只把"读"换成 fs.promises，**解析逻辑完全复用**同步版的
 * 那几个 readPng/readGif/readJpeg/readWebp —— 两条路径不会各自漂移。
 *
 * 装了第三方库时仍走同步库（它只接受 Buffer），这一点在零依赖场景下无影响。
 */
async function readDimensionsAsync(filePath) {
  const extension = extensionOf(filePath);
  if (!IMAGE_EXTENSIONS.has(extension)) return null;

  if (libraryBackend) {
    try {
      return libraryBackend(filePath);
    } catch (_) {
      return readDimensionsBuiltinAsync(filePath);
    }
  }
  return readDimensionsBuiltinAsync(filePath);
}

async function readDimensionsBuiltinAsync(filePath) {
  let handle = null;
  try {
    handle = await fs.promises.open(filePath, "r");
    const buffer = Buffer.allocUnsafe(HEADER_READ_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEADER_READ_BYTES, 0);
    const header = buffer.subarray(0, bytesRead);

    // 解析分支与同步版逐字相同（同一组函数），只是取字节的方式不同
    if (looksLikePng(header)) return readPng(header);
    if (looksLikeGif(header)) return readGif(header);
    if (looksLikeJpeg(header)) return readJpeg(header);
    if (looksLikeWebp(header)) return readWebp(header);
    return null;
  } catch (_) {
    return null;
  } finally {
    if (handle !== null) {
      try { await handle.close(); } catch (_) { /* 关不掉也不影响结果 */ }
    }
  }
}

module.exports = {
  readDimensions,
  readDimensionsAsync,
  backendName,
  // 单测要单独验证内置实现（即使装了库也测它），所以也导出内部入口
  readDimensionsBuiltin,
};
