// 样式契约自检：样式表由前端自己按层叠顺序写好，服务端只做「本地资源 ?v=<内容哈希>」与品牌替换。
//
// 为什么这些断言重要：层叠顺序一旦写错不会报错、只会样式悄悄变样；而 ?v= 不生效会让
// 浏览器继续用旧 CSS（改了看不到变化）。两件事都必须有机器判据。
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const WEB = path.join(ROOT, "web");

const { createHtmlTransform } = require(path.join(ROOT, "server", "config", "styles-factory.js"));

// 层叠契约：base 的 Reset 必须先于 themes 的 :root，其余按页面结构自上而下；
// buttons.css 必须**最后**（它只做按钮规格归一，要能覆盖前面各组件自己的按钮写法）。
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
  "styles/buttons.css",
];

test("index.html 的样式 link 顺序与层叠契约完全一致", function () {
  const html = fs.readFileSync(path.join(WEB, "index.html"), "utf8");
  const hrefs = Array.from(html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g))
    .map(function (m) { return m[1]; });
  // 条数由契约表自身推导，避免"新增一张样式表就要改三处数字"的漂移
  assert.strictEqual(hrefs.length, EXPECTED_ORDER.length,
    "index.html 的样式 link 条数应与契约表一致（" + EXPECTED_ORDER.length + " 条）");
  assert.deepStrictEqual(hrefs, EXPECTED_ORDER.map(function (rel) { return "/" + rel; }));
});

test("契约里的样式文件真实存在（防清单有、文件没搬）", function () {
  for (const rel of EXPECTED_ORDER) {
    assert.ok(fs.existsSync(path.join(WEB, rel)), "缺少样式文件: " + rel);
  }
});

test("服务端按 href 给每条样式 link 追加内容哈希", function () {
  const html = fs.readFileSync(path.join(WEB, "index.html"), "utf8");
  const out = createHtmlTransform({ publicDir: WEB })(html, "/index.html");
  const hrefs = Array.from(out.matchAll(/<link rel="stylesheet" href="([^"]+)"/g))
    .map(function (m) { return m[1]; });
  assert.strictEqual(hrefs.length, EXPECTED_ORDER.length);
  for (const href of hrefs) {
    assert.match(href, /^\/styles\/.+\.css\?v=[0-9a-f]{8}$/, "href 应带 8 位内容哈希: " + href);
  }
});

test("反向验证：调换层叠顺序会被上面那条断言拦下", function () {
  const swapped = EXPECTED_ORDER.slice();
  const first = swapped[0];
  swapped[0] = swapped[1];
  swapped[1] = first; // base 与 themes/dark 互换 —— 正是「Reset 与 :root 倒序」这种事故
  assert.throws(function () {
    assert.deepStrictEqual(swapped, EXPECTED_ORDER);
  }, "调换顺序后断言必须失败，否则这条测试形同虚设");
});

test("品牌占位符三种写法都替换，未知 key 保留原样", function () {
  const transform = createHtmlTransform({
    publicDir: WEB,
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
  const transform = createHtmlTransform({ publicDir: WEB });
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
  const transform = createHtmlTransform({ publicDir: WEB });
  const css = "body { color: red; } /* @brand:title */";
  assert.strictEqual(transform(css, "/styles/base.css"), css);
});

test("index.html 不再有 @styles 占位与 style.css 引用（服务端不再注入样式）", function () {
  const html = fs.readFileSync(path.join(WEB, "index.html"), "utf8");
  assert.ok(html.indexOf("@styles") < 0, "index.html 不应再有 @styles 占位");
  assert.ok(html.indexOf("style.css") < 0, "index.html 不应再引用合并式 style.css");
  assert.ok(html.indexOf("@frag") < 0, "index.html 不应再有 @frag 指令");
});
