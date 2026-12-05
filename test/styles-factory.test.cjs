// 样式工厂（T43）自检：注册表顺序、<link> 注入、品牌替换、资源版本化
//
// 用法：node test/styles-factory.test.cjs（或 node --test test/*.test.cjs 全量跑）
//
// 为什么这些断言重要：改成 9 个 <link> 后，层叠顺序只由 config/styles-manifest.js 决定，
// 顺序错了不会报错、只会样式悄悄变样 —— 所以顺序必须有断言，且要有「反向验证」证明断言真的在拦。
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "server", "public");

const manifest = require(path.join(ROOT, "server", "config", "styles-manifest.js"));
const {
  STYLES_PLACEHOLDER,
  renderStyleLinks,
  createHtmlTransform,
} = require(path.join(ROOT, "server", "config", "styles-factory.js"));

// 层叠契约：base 的 Reset 必须先于 themes 的 :root，其余按原单文件行序
const EXPECTED_ORDER = [
  "styles/base.css",
  "styles/themes/dark.css",
  "styles/topbar.css",
  "styles/sidebar.css",
  "styles/gallery.css",
  "styles/lightbox.css",
  "styles/settings.css",
  "styles/upload.css",
  "styles/toast.css",
];

test("注册表共 9 项且顺序与层叠契约完全一致", function () {
  assert.strictEqual(manifest.length, 9);
  assert.deepStrictEqual(manifest, EXPECTED_ORDER);
});

test("注册表里每个样式文件都真实存在（防「清单有、文件没搬」）", function () {
  for (const rel of manifest) {
    assert.ok(fs.existsSync(path.join(PUBLIC, rel)), "缺少样式文件: " + rel);
  }
});

test("注入后得到 9 个 link，href 前缀与顺序都与注册表一致，且各带内容哈希", function () {
  const transform = createHtmlTransform({ publicDir: PUBLIC, manifest: manifest });
  const out = transform("<head>" + STYLES_PLACEHOLDER + "</head>", "/index.html");

  const hrefs = Array.from(out.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)).map(function (m) {
    return m[1];
  });
  assert.strictEqual(hrefs.length, 9, "应注入 9 条 <link>");
  assert.deepStrictEqual(
    hrefs.map(function (h) { return h.replace(/\?v=.*$/, ""); }),
    EXPECTED_ORDER.map(function (r) { return "/" + r; }),
  );
  for (const href of hrefs) {
    assert.match(href, /^\/styles\/.+\.css\?v=[0-9a-f]{8}$/, "href 应带 8 位内容哈希: " + href);
  }
  assert.ok(out.indexOf(STYLES_PLACEHOLDER) < 0, "占位符应被消费掉");
});

test("反向验证：调换注册表顺序会被上面那条断言拦下（证明测试真的在保护顺序）", function () {
  const swapped = manifest.slice();
  const first = swapped[0];
  swapped[0] = swapped[1];
  swapped[1] = first; // base 与 themes/dark 互换 —— 正是「Reset 与 :root 倒序」这种事故

  assert.throws(function () {
    assert.deepStrictEqual(swapped, EXPECTED_ORDER);
  }, "调换顺序后断言必须失败，否则这条测试形同虚设");

  // 同时证明渲染顺序跟着注册表走，而不是渲染函数里写死的
  const reversed = manifest.slice().reverse();
  const links = renderStyleLinks(PUBLIC, reversed);
  const hrefs = Array.from(links.matchAll(/href="([^"]+)"/g)).map(function (m) { return m[1]; });
  assert.strictEqual(hrefs[0].replace(/\?v=.*$/, ""), "/styles/toast.css");
});

test("品牌占位符三种写法都替换，未知 key 保留原样", function () {
  const transform = createHtmlTransform({
    publicDir: PUBLIC,
    manifest: manifest,
    brand: { title: "站点标题", icon: "favicon.png", displayTitle: "显示名" },
  });
  const out = transform(
    '<title><!-- @brand:title --></title><link rel="icon" href="@brand:icon@" />'
      + "<span><!-- @brand:displayTitle --></span><i><!-- @brand:missing --></i>",
    "/index.html",
  );
  assert.ok(out.indexOf("<title>站点标题</title>") >= 0, "HTML 注释形态应替换");
  assert.ok(out.indexOf('href="favicon.png"') >= 0, "属性内 @brand:key@ 形态应替换");
  assert.ok(out.indexOf("<span>显示名</span>") >= 0, "元素文本形态应替换");
  assert.ok(out.indexOf("<!-- @brand:missing -->") >= 0, "未知 key 应原样保留");
});

test("本地 js/css 引用补内容哈希，外链与 data URI 不动", function () {
  const transform = createHtmlTransform({ publicDir: PUBLIC, manifest: manifest });
  const out = transform(
    '<script src="./app.js"></script>'
      + '<link rel="stylesheet" href="https://cdn.example.com/x.css">'
      + '<img src="data:image/png;base64,AAAA">'
      + '<a href="./favicon.svg">',
    "/index.html",
  );
  assert.match(out, /src="\.\/app\.js\?v=[0-9a-f]{8}"/, "本地脚本应加版本号");
  assert.ok(out.indexOf("https://cdn.example.com/x.css") >= 0, "外链不应被改写");
  assert.ok(out.indexOf("data:image/png;base64,AAAA") >= 0, "data URI 不应被改写");
  assert.ok(out.indexOf('href="./favicon.svg"') >= 0, "非 js/css 引用不应被改写");
});

test("非 HTML 请求原样返回（不改写 CSS/JS 内容）", function () {
  const transform = createHtmlTransform({ publicDir: PUBLIC, manifest: manifest });
  const css = "body { color: red; } /* @brand:title */";
  assert.strictEqual(transform(css, "/styles/base.css"), css);
});

test("index.html 已去掉 style.css 引用、保留 @styles 占位、且无 @frag 残留", function () {
  const html = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
  assert.ok(html.indexOf("style.css") < 0, "index.html 不应再引用 style.css");
  assert.ok(html.indexOf(STYLES_PLACEHOLDER) >= 0, "index.html 必须保留 @styles 占位");
  assert.ok(html.indexOf("@frag") < 0, "index.html 不应再有 @frag 指令");
});
