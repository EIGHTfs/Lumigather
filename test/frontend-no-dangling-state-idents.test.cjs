// 「状态字段裸标识符」回归防线（模块拆分后最容易漏的一类错）
//
// 现象：拆分把 `let directories = []` 之类搬进 state 对象后，原裸名就悬空了；
//   只要走到那行就抛 `ReferenceError: xxx is not defined`，整个渲染函数中断 ——
//   典型表现是「计数已经画出来了、内容空白、面包屑不更新」。
// 实战：收藏视图 221 条 + 游客视图都因此整块空白，而 8 条时正常（8 条都有 cat，走不到那段）。
//
// 这类错为什么能逃过其它门禁：
//   - 构建只做语法/打包，不查未定义标识符（JS 是运行期解析）
//   - 单测跑在 node 里，根本不执行 render()
//   - 截图基线用的是「能走到那段代码」的数据才会红，数据一变就绿
//   - `[...directories]`（展开运算符）在肉眼扫读时极像属性访问，人工 grep 最容易漏
// 所以这里补一条静态扫描：state 的每个字段名，只要在某个模块里以**裸标识符**出现就报错。
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const SRC_DIR = path.join(__dirname, "..", "web", "src");

/** 把源码里的字符串、模板文本、注释替换成等长空白（保留 `${...}` 内的代码），
 *  这样后续扫描不会把字符串内容/注释里的词当成代码。
 *  不做完整词法分析，但覆盖本仓库的用法：'…' "…" `…${code}…` //… 和 /*…*\/。 */
function maskNonCode(src) {
  const out = src.split("");
  let i = 0;
  const n = src.length;
  const blank = (from, to) => { for (let k = from; k < to && k < n; k++) if (out[k] !== "\n") out[k] = " "; };
  while (i < n) {
    const c = src[i];
    const next = src[i + 1];
    if (c === "/" && next === "/") { const end = src.indexOf("\n", i); const to = end === -1 ? n : end; blank(i, to); i = to; continue; }
    if (c === "/" && next === "*") { const end = src.indexOf("*/", i + 2); const to = end === -1 ? n : end + 2; blank(i, to); i = to; continue; }
    if (c === "'" || c === '"') { let j = i + 1; while (j < n && src[j] !== c) { if (src[j] === "\\") j++; j++; } blank(i, j + 1); i = j + 1; continue; }
    if (c === "`") {
      let j = i + 1;
      while (j < n && src[j] !== "`") {
        if (src[j] === "\\") { j += 2; continue; }
        if (src[j] === "$" && src[j + 1] === "{") {              // 插值里是代码，保留
          let depth = 1; j += 2;
          while (j < n && depth > 0) { if (src[j] === "{") depth++; else if (src[j] === "}") depth--; j++; }
          continue;
        }
        j++;
      }
      // 只遮蔽模板文本（不含 ${} 部分）：逐段判断
      let k = i + 1, seg = i + 1;
      while (k < j) {
        if (src[k] === "\\") { k += 2; continue; }
        if (src[k] === "$" && src[k + 1] === "{") {
          blank(seg, k);
          let depth = 1; k += 2; const codeStart = k;
          while (k < j && depth > 0) { if (src[k] === "{") depth++; else if (src[k] === "}") depth--; k++; }
          seg = k;
          void codeStart;
          continue;
        }
        k++;
      }
      blank(seg, j);
      i = j + 1;
      continue;
    }
    i++;
  }
  return out.join("");
}

/** state.js 里导出的字段名 */
function stateFieldNames() {
  const src = fs.readFileSync(path.join(SRC_DIR, "core", "state.js"), "utf8");
  const body = src.slice(src.indexOf("export const state = {"), src.lastIndexOf("};"));
  return [...body.matchAll(/^\s*([A-Za-z_$][\w$]*)\s*:/gm)].map(m => m[1]);
}

/** 找出「以裸标识符形式使用 state 字段」的位置（返回 {file, line, field, text}） */
function scanDanglingStateIdents(fields, files) {
  const hits = [];
  for (const { file, text } of files) {
    const masked = maskNonCode(text);
    const lines = masked.split("\n");
    const raw = text.split("\n");
    lines.forEach((line, i) => {
      for (const field of fields) {
        // 排除：成员访问 a.field（单个点）、对象字面量的键 field:
        // 注意 `[...directories]` 的 `...` 不是成员访问 —— 用「前一个点是单点吗」判据
        const re = new RegExp(`(?<!(?<!\\.)\\.)(?<![\\w$])${field}\\b`, "g");
        let m;
        while ((m = re.exec(line))) {
          const after = line.slice(m.index + field.length);
          if (/^\s*:/.test(after)) continue;                    // 对象键 / 三元里的 : 前已排除，仅挡 `field:` 形式
          hits.push({ file, line: i + 1, field, text: raw[i].trim() });
        }
      }
    });
  }
  return hits;
}

function readModules() {
  // 递归收集（web/src 有 core/ui/data/sort 子目录）；排除判断按 basename，state.js 在 core/ 下
  const out = [];
  (function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.name.endsWith(".js") && ent.name !== "state.js") {
        out.push({ file: path.relative(SRC_DIR, p), text: fs.readFileSync(p, "utf8") });
      }
    }
  })(SRC_DIR);
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

test("扫描器自证：必须能抓到曾经的致命写法（裸 directories / 展开运算符里的 uploadedImages）", () => {
  const buggy = [
    "const favCat = (p) => {",
    "  const byPath = [...directories].sort((a, b) => b.path.length - a.path.length);",
    "};",
    "const guest = [...uploadedImages, ...userImages.filter(p => p.cat === 'guest')];",
    "const ok = [...state.directories];",                       // 正确写法：不该报
    "const key = { directories: 1 };",                          // 对象键：不该报
    "const str = \"directories\";",                              // 字符串：不该报
    "// 注释里的 directories 也不该报",
  ].join("\n");
  const hits = scanDanglingStateIdents(["directories", "uploadedImages", "userImages"], [{ file: "fixture.js", text: buggy }]);
  const got = hits.map(h => h.field).sort();
  assert.deepStrictEqual(got, ["directories", "uploadedImages", "userImages"],
    `扫描器应恰好报出 3 处裸标识符，实际：${JSON.stringify(hits)}`);
  assert.ok(hits.every(h => h.line === 2 || h.line === 4), `命中行号不对：${JSON.stringify(hits.map(h => h.line))}`);
});

test("web/src 各模块不得残留裸的 state 字段标识符", () => {
  const hits = scanDanglingStateIdents(stateFieldNames(), readModules());
  assert.deepStrictEqual(hits, [],
    "以下位置把 state 字段当裸标识符用了（运行时会 ReferenceError，整块界面空白）：\n"
    + hits.map(h => `  ${h.file}:${h.line} 「${h.field}」 ${h.text}`).join("\n"));
});
