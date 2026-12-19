#!/usr/bin/env node
/**
 * scripts/check-android-api-contract.mjs —— 安卓端字段名 ↔ API 契约 一致性校验（零依赖）
 *
 * 为什么要有它：shared/api-contract.json 是字段名/类型/可空/语义的唯一事实源，但安卓端是**手写**
 * 解析（JSONObject + 常量 + 字面量），契约改了安卓不会自动跟。没有门禁时，字段名漂移只会在
 * 真机"某个字段读成空/0"时才暴露。这个脚本就是那条门禁的安卓侧：**安卓读的字段名必须在契约里**。
 *
 * 做什么：
 *   1. 读 shared/api-contract.json
 *   2. 解析 android/.../data/JsonMapping.kt（+ SearchModels.kt）：
 *        - 全部 `const val X = "字段名"`（`Field` 对象内与顶层 `DIR_FIELD_*` 都算）
 *        - 每个解析函数里对常量的引用与 `optString("…")` 之类的**字面量**
 *        - 顺着 `::parseXxx` / `::mapXxx` 引用递归合并嵌套解析函数
 *   3. 对每个"端点 → 解析根函数"的映射，比对「安卓字段名集合」vs「契约里该端点响应字段名集合」
 *   4. 有差异就退出码 1 并列出
 *
 * 判据（为什么 missing 不算失败）：
 *   - `extra`（安卓读了契约里没有的字段）⇒ **失败**。这正是漂移：服务端/契约改了名，安卓还读旧名。
 *   - `missing`（契约有、安卓没解析）⇒ 只报告。安卓只解析它用得到的字段是正常的（例如 /api/images
 *     的 unconfigured 安卓并不用）。把 missing 当失败会让门禁永远红。
 *   - 契约里没有的端点（如 /api/host、/api/search 不在 P0 契约范围）⇒ 报"未覆盖"，不算失败。
 *
 * 用法：
 *   node scripts/check-android-api-contract.mjs [--json] [--verbose]
 *   --json     输出 JSON（便于 CI 消费）
 *   --verbose  额外打印每个端点安卓侧与契约侧的完整字段集合
 *
 * 退出码：0 = 无 extra；1 = 有 extra；2 = 读取/解析失败。
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTRACT_PATH = path.join(REPO_ROOT, "shared", "api-contract.json");
const KOTLIN_DIR = path.join(REPO_ROOT, "android", "shared", "src", "commonMain", "kotlin", "data");
const JSON_MAPPING_PATH = path.join(KOTLIN_DIR, "JsonMapping.kt");
const SEARCH_MODELS_PATH = path.join(KOTLIN_DIR, "SearchModels.kt");

/**
 * 端点 → 解析根函数。根函数里的 `::parseXxx` / `::mapXxx` 引用会被递归跟随，所以这里只写入口。
 * 端点 key 与 shared/api-contract.json 的 `endpoints` 键格式一致（"METHOD /api/..."）。
 */
const ENDPOINT_PARSERS = {
  "GET /api/lumigather": ["parseSiteConfig"],
  "GET /api/images": ["parsePagedImages"],
  "GET /api/status": ["parseServerStatus"],
  "POST /api/login": ["parseLoginSession"],
  "GET /api/favorites": ["parseFavoriteEntry"],
  "POST /api/favorites": ["parseFavoriteMutation"],
  "DELETE /api/favorites": ["parseFavoritesField"],
  "GET /api/uploaded": ["parseUploadedEntry"],
  "GET /api/zip/scan": ["parseArchiveList"],
  "GET /api/dir": ["parseDirPage"],
  // 下面两个端点 P0 契约未覆盖，放在这里是为了让报告里能看到"安卓用了但契约没写"
  "GET /api/host": ["parseHostInfo"],
  "GET /api/search": ["parseSearchNdjson"],
};

/** 字面量字段名模式：`optString("xxx", …)` / `has("xxx")` 等。 */
const LITERAL_FIELD_PATTERN = /\bopt(?:String|Int|Long|Double|Boolean|JSONArray|JSONObject)\(\s*"([^"]+)"|\bhas\(\s*"([^"]+)"/g;

/**
 * 顶层函数声明（含 internal/private 修饰）。用来切出每个函数的体。
 * 注意要兼容扩展函数：`private fun JSONArray?.mapImageItems(): List<ImageItem>` —— 名字在最后一个点之后。
 * 不匹配它们会让前一个函数的体吞掉后面所有函数，字段集合就会串台。
 */
const FUNC_DECL_PATTERN = /^(?:internal |private |public )?fun\s+([\w.?]+)\s*\(/gm;

/** 常量声明：`const val NAME = "value"`（`Field` 对象内缩进与顶层都匹配）。 */
const CONST_DECL_PATTERN = /const val (\w+)\s*=\s*"([^"]+)"/g;

/** 函数体里的常量引用：`Field.XXX` 或裸的 `DIR_FIELD_XXX`。 */
const CONST_REF_PATTERN = /\bField\.(\w+)\b|\b(DIR_FIELD_\w+)\b/g;

/** 函数体里的解析函数引用：`::parseXxx` / `::mapXxx`。 */
const PARSER_REF_PATTERN = /::(\w+)/g;

function readText(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (error) {
    console.error(`[check-android-api-contract] 读取失败: ${filePath}\n  ${error.message}`);
    process.exit(2);
  }
}

/** 把 Kotlin 源文件切成「函数名 → 函数体」与「常量名 → 字符串值」。 */
function parseKotlinSource(source) {
  const constants = new Map();
  for (const match of source.matchAll(CONST_DECL_PATTERN)) {
    constants.set(match[1], match[2]);
  }

  const funcDecls = [...source.matchAll(FUNC_DECL_PATTERN)];
  const functions = new Map();
  for (let i = 0; i < funcDecls.length; i += 1) {
    const rawName = funcDecls[i][1];
    const name = rawName.split(".").pop();
    const start = funcDecls[i].index;
    const end = i + 1 < funcDecls.length ? funcDecls[i + 1].index : source.length;
    functions.set(name, source.slice(start, end));
  }

  return { constants, functions };
}

/**
 * 收集一个解析函数（含它引用的嵌套解析函数）用到的字段名。
 *
 * 递归跟随 `::parseXxx` / `::mapXxx`：例如 parsePagedImages 引用 ::parseImageItem，
 * 那 ImageItem 的字段也算 /api/images 的字段。
 */
function collectFieldsFromParser(rootNames, functions, constants, visited = new Set()) {
  const fields = new Set();
  const literalFields = new Set();
  const missingConstants = new Set();

  const visit = (name) => {
    if (visited.has(name)) return;
    visited.add(name);
    const body = functions.get(name);
    if (!body) return;

    for (const match of body.matchAll(CONST_REF_PATTERN)) {
      const constantName = match[1] ?? match[2];
      const value = constants.get(constantName);
      if (value === undefined) {
        missingConstants.add(constantName);
      } else {
        fields.add(value);
      }
    }

    for (const match of body.matchAll(LITERAL_FIELD_PATTERN)) {
      const literal = match[1] ?? match[2];
      fields.add(literal);
      literalFields.add(literal);
    }

    for (const match of body.matchAll(PARSER_REF_PATTERN)) {
      const refName = match[1];
      if (functions.has(refName)) visit(refName);
    }
  };

  rootNames.forEach(visit);
  return { fields, literalFields, missingConstants };
}

/** 契约里某个端点响应（200）涉及的字段名集合（递归展开 $ref / properties / items / oneOf）。 */
function collectContractFields(schema, defs, out = new Set(), seenRefs = new Set()) {
  if (!schema || typeof schema !== "object") return out;

  if (typeof schema.$ref === "string") {
    const defName = schema.$ref.replace("#/$defs/", "");
    if (seenRefs.has(defName)) return out;
    seenRefs.add(defName);
    collectContractFields(defs[defName], defs, out, seenRefs);
    return out;
  }

  if (schema.properties && typeof schema.properties === "object") {
    for (const [key, value] of Object.entries(schema.properties)) {
      out.add(key);
      collectContractFields(value, defs, out, seenRefs);
    }
  }

  if (schema.items) collectContractFields(schema.items, defs, out, seenRefs);

  // ndjson 响应：每行结构挂在 `lines` 上（不是 properties / items）。
  // 例如 GET /api/search：{ type: "ndjson", lines: { $ref: "#/$defs/SearchEntryLine" } }
  if (schema.lines) collectContractFields(schema.lines, defs, out, seenRefs);
  for (const key of ["oneOf", "anyOf", "allOf"]) {
    if (Array.isArray(schema[key])) {
      for (const branch of schema[key]) collectContractFields(branch, defs, out, seenRefs);
    }
  }

  return out;
}

function main() {
  const jsonMode = process.argv.includes("--json");
  const verbose = process.argv.includes("--verbose");

  const contract = JSON.parse(readText(CONTRACT_PATH));
  const defs = contract.$defs ?? {};
  const endpoints = contract.endpoints ?? {};

  const jsonMappingSource = readText(JSON_MAPPING_PATH);
  const searchModelsSource = readText(SEARCH_MODELS_PATH);

  const mapping = parseKotlinSource(jsonMappingSource);
  const search = parseKotlinSource(searchModelsSource);
  const functions = new Map([...mapping.functions, ...search.functions]);
  const constants = new Map([...mapping.constants, ...search.constants]);

  const results = [];
  let extraCount = 0;

  for (const [endpointKey, parserNames] of Object.entries(ENDPOINT_PARSERS)) {
    const { fields: androidFields, literalFields, missingConstants } = collectFieldsFromParser(
      parserNames,
      functions,
      constants,
    );

    const endpoint = endpoints[endpointKey];
    const coveredByContract = Boolean(endpoint);
    const contractFields = coveredByContract
      ? collectContractFields(endpoint.responses?.["200"], defs)
      : new Set();

    const extra = coveredByContract
      ? [...androidFields].filter((name) => !contractFields.has(name)).sort()
      : [];
    const missing = coveredByContract
      ? [...contractFields].filter((name) => !androidFields.has(name)).sort()
      : [];

    if (extra.length > 0) extraCount += extra.length;

    results.push({
      endpoint: endpointKey,
      parsers: parserNames,
      coveredByContract,
      androidFieldCount: androidFields.size,
      contractFieldCount: contractFields.size,
      extra,
      missing,
      literalFields: [...literalFields].sort(),
      missingConstants: [...missingConstants].sort(),
      androidFields: [...androidFields].sort(),
      contractFields: [...contractFields].sort(),
    });
  }

  if (jsonMode) {
    console.log(JSON.stringify({ extraCount, results }, null, 2));
  } else {
    console.log(`[check-android-api-contract] 契约: ${path.relative(REPO_ROOT, CONTRACT_PATH)}`);
    console.log(`[check-android-api-contract] 端点映射: ${Object.keys(ENDPOINT_PARSERS).length} 个`);
    console.log("");

    for (const result of results) {
      const status = !result.coveredByContract
        ? "未覆盖"
        : result.extra.length > 0
          ? "FAIL"
          : "OK";
      console.log(`${status.padEnd(6)} ${result.endpoint}  （安卓 ${result.androidFieldCount} 字段 / 契约 ${result.contractFieldCount} 字段）`);
      if (!result.coveredByContract) {
        console.log("         ↳ 契约里没有这个端点（P0 未覆盖，不算失败）");
      }
      if (result.extra.length > 0) {
        console.log(`         ✗ 安卓读了契约里没有的字段: ${result.extra.join(", ")}`);
      }
      if (result.missing.length > 0) {
        console.log(`         · 契约有、安卓没解析（正常）: ${result.missing.join(", ")}`);
      }
      if (result.literalFields.length > 0) {
        console.log(`         · 字面量绕过（未走常量）: ${result.literalFields.join(", ")}`);
      }
      if (result.missingConstants.length > 0) {
        console.log(`         ! 常量未解析到: ${result.missingConstants.join(", ")}`);
      }
      if (verbose) {
        console.log(`         安卓字段: ${result.androidFields.join(", ")}`);
        console.log(`         契约字段: ${result.contractFields.join(", ")}`);
      }
    }

    console.log("");
    if (extraCount > 0) {
      console.log(`[check-android-api-contract] 失败：${extraCount} 个字段名在契约里找不到`);
    } else {
      console.log("[check-android-api-contract] 通过：没有「安卓读的字段不在契约里」的差异");
    }
  }

  process.exit(extraCount > 0 ? 1 : 0);
}

main();
