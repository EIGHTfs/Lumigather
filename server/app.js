// ============================================================
// 拾光集 - 入口（装配层）
//
// 零依赖 HTTP 画廊服务。本文件只做「装配」，不写业务逻辑：
//   ① 建配置（框架 createConfig）+ 初始化鉴权（框架 auth）
//   ② 声明路由表（业务实现分布在 routes/*.js）
//   ③ createServer 启动（框架负责 HTTP/静态/登录门/MIME）
//
// 目录约定：
//   server/framework/  框架（组装生成，勿手改）
//   server/lib/        本项目工具与领域逻辑（util/config/scan/archive/gif）
//   server/routes/     本项目业务路由（browse/archive/lumigather/upload/favorites）
//   web/               前端静态页（页面/脚本/样式/语言包），由 publicDir 挂到站点根
//   tools/             ffmpeg + 7zz（外部二进制，不入库）
//
// 鉴权模型（保留原有语义，与框架默认不同）：
//   浏览开放、改设置需登录。框架的登录门默认「未登录全部重定向」，
//   故把浏览类 API 与登录页放进 publicRoutes 放行，写操作用 ctx.requireAuth 单独把守。
// ============================================================
"use strict";

const path = require("path");
const fs = require("fs");

const {
  createConfig,
  createServer,
  createRoute,
  createAutoUpdate,
  sendJson,
  readBody,
  appLog,
  auth: fwAuth,
} = require("./infra/index.js");



const { jsonRes } = require("./lib/util");
const { CONFIG } = require("./lib/config");
const authRoutes = require("./routes/auth");
const autoUpdateRoutes = require("./routes/auto-update");
// 自动更新实例：定义在 update/index.js（路由模块自行 require，不经 ctx）
const autoUpdate = require("./update");
const { readAutoUpdateConfig } = require("./update/auto-update-config.js");
const browse = require("./routes/browse");
const archive = require("./routes/archive");
// 站点配置路由（原 gallery.js，随项目更名改为 lumigather.js）
const lumigather = require("./routes/lumigather");
// 2026-10-12：IO 监测（读/写速率 + 按 label/调用点归因），见 lib/io-monitor.js
const ioMonitor = require("./lib/io-monitor");
const upload = require("./routes/upload");
const favorites = require("./routes/favorites");
// 搜索：只搬索引 + 交给 search-filter.js，搜索逻辑不在后端实现
const search = require("./routes/search");
// 主机信息：主机名 + 系统身份/版本/内网 IP（探测结果进程内缓存一次）
const host = require("./routes/host");
// 品牌配置：@brand:key 占位符的取值，四级兜底（环境变量 → 项目根 .env → 清单 brand 段 → 内置默认），恒有值
const { readBrand } = require("./config/brand");

// 静态文件根：项目根的 web/，与 server/ 平级（前端独立成目录，便于单独发布/替换）。
// 必须用绝对路径传入 —— 框架在 core/app.js 里以它做 path.join 前缀并做越界（startsWith）校验，
// 传相对路径会让静态与鉴权判定都基于进程 cwd（在 server/ 下启动时会整体错位）。
const PUBLIC = path.join(__dirname, "..", "web");
const SESSION_HOURS = 72;

// ============================================================
// ① 配置与鉴权
// ============================================================
appLog.install();

const config = createConfig({
  configFile: CONFIG,
  schema: require("./config.schema.json"),
});

// 会话持久化：重启后免登录
fwAuth.init({
  sessionFile: path.join(__dirname, "sessions.json"),
  cookieName: "session",
});

// 鉴权路由：复用框架通用件 routes-auth.js，经 adapter 转表式
// （需 cfg，故在此装配而非 require 时）
const authTable = authRoutes.init({ cfg: config });
const authPublicTable = authTable.public;
// 自动更新路由：同样复用框架通用件（转表式）
const autoUpdateTable = autoUpdateRoutes.init({ cfg: config });

// ─── CLI：--set-password "xx" ───
const _pwdIdx = process.argv.indexOf("--set-password");
if (_pwdIdx !== -1) {
  const pwd = process.argv[_pwdIdx + 1];
  if (!pwd || String(pwd).length < 4) {
    console.error('❌ 密码至少 4 位: node server/app.js --set-password "新密码"');
    process.exit(1);
  }
  config.setPassword(pwd);
  console.log("✓ 密码已设置（scrypt 哈希存入 config.json）");
  process.exit(0);
}

// 是否已设密码：未设则浏览全开放，写操作也放行（与旧行为一致）
function needsSetup() {
  const raw = config.readConfig();
  return !raw.passwordHash || !raw.passwordSalt;
}

// 写操作鉴权：未设密码视为开放；已设密码则校验框架会话
// （会话签发/校验统一走框架 auth；cookie 名 session）
function requireAuth(req, res) {
  if (needsSetup()) return true;
  const token = fwAuth.extractToken(req);
  if (token && fwAuth.isValidSession(token)) return true;
  jsonRes(res, 401, { error: "unauthorized", needsLogin: true });
  return false;
}

// 只判定登录态、不写响应。
// 与 requireAuth 的区别：requireAuth 失败时会直接写 401 响应，
// 不能用于「已登录则放宽、未登录则收紧」这类需要自行决定策略的场景（如目录浏览器向上浏览）。
function isAuthed(req) {
  if (needsSetup()) return true;
  const token = fwAuth.extractToken(req);
  return !!(token && fwAuth.isValidSession(token));
}

// 所有业务路由共用的上下文（供 routes/ 下的模块取用）
const ctx = { cfg: config, auth: fwAuth, sendJson, requireAuth, SESSION_HOURS };

// ============================================================
// ② 路由表
// ============================================================
const browseRoutes = createRoute({
  "GET /directories": (req, res, c) => browse.apiDirectories(c.query, res, { authed: isAuthed(req) }),
  "GET /images": (req, res, c) => browse.apiImages(c.query, res),
  "GET /dir": (req, res, c) => browse.apiDir(c.query, res),
  "GET /media": (req, res, c) => browse.apiMedia(c.query, res, req.headers),
  // 扫描进度：只读内存里的进度表与闸门状态，**不触发任何扫描**
  "GET /scan-progress": (req, res) => {
    const queueStats = require("./lib/scan-queue").scanQueueStats();
    jsonRes(res, 200, {
      active: queueStats.active,
      queued: queueStats.queued,
      concurrency: queueStats.concurrency,
      items: require("./lib/scan-progress").progressSnapshot(),
    });
  },
});

const archiveRoutes = createRoute({
  "GET /zip/scan": (req, res, c) => archive.apiZipScan(c.query, res),
  "GET /zip/img": (req, res, c) => archive.apiZipImg(c.query, res),
  "GET /gif": (req, res, c) => archive.apiGif(c.query, res),
  "GET /zip/gif": (req, res, c) => archive.apiZipGif(c.query, res),
});

const lumigatherRoutes = createRoute({
  "GET /io": (req, res, c) => lumigather.apiIo(req, res, ctx),
  // 站点配置：主名 /api/lumigather
  "GET /lumigather": (req, res) => lumigather.apiGetConfig(req, res, ctx),
  "POST /lumigather": (req, res) => lumigather.apiPostConfig(req, res, ctx),
  // 兼容别名 /api/gallery：外部脚本、监控与尚未重跑的旧部署仍在调，内部转调同一处理器。
  // 新代码只用 /api/lumigather；这条别名属过渡期兼容，不要在上面加新逻辑。
  "GET /gallery": (req, res) => lumigather.apiGetConfig(req, res, ctx),
  "POST /gallery": (req, res) => lumigather.apiPostConfig(req, res, ctx),
  // 索引缓存统计：本系专属端点（index-cache 这个 lib 只有本系才有），免鉴权由下方 publicRoutes 放行
  "GET /index-cache": (req, res) => lumigather.apiIndexCache(req, res, ctx),
});

// 上传路由不经 createRoute：它需要原始请求流做 multipart 解析，
// 而 createRoute 会预读 body（utf8 + JSON.parse + 10MB 上限），会破坏二进制上传。
// 故作为原生 handler 直接挂到 createServer.routes（见下方 routes 配置）。
const favRoutes = createRoute({
  "GET /favorites": (req, res) => favorites.apiGetFavorites(req, res, ctx),
  "POST /favorites": (req, res) => favorites.apiPostFavorite(req, res, ctx),
  "DELETE /favorites": (req, res) => favorites.apiDeleteFavorite(req, res, ctx),
});

// 搜索：返回 ndjson 文本（每行一个目录条目），响应头带命中/返回计数
const searchRoutes = createRoute({
  "GET /search": (req, res, c) => search.apiSearch(c.query, res),
});

// 主机信息：GET /api/host（探测失败也返回 200，字段降级为 Unknown/null）
const hostRoutes = createRoute({
  "GET /host": (req, res) => host.apiHost(req, res),
});

// ============================================================
// ③ 启动
// ============================================================
// schema 缺失时不静默降级：真跑到这一步说明组装没做，明确报错优于神秘 500
if (!fs.existsSync(path.join(__dirname, "config.schema.json"))) {
  console.error("❌ 未找到 server/config.schema.json —— 该文件随项目仓库提交，缺失说明部署不完整，请重新拉取完整仓库");
  process.exit(1);
}

// HTML 二次处理：品牌占位符替换 + 本地 js/css 引用追加 ?v=<内容哈希>（见 config/styles-factory.js）。
// 样式表由 web/index.html 自己按层叠顺序写好，服务端不维护「有哪些 CSS」的清单。
const { createHtmlTransform } = require("./config/styles-factory");

createServer({
  config,
  auth: fwAuth,
  publicDir: PUBLIC,
  transformHtml: createHtmlTransform({
    publicDir: PUBLIC,
    brand: readBrand(__dirname),
  }),
  routes: [
    // 鉴权路由（登录/登出/状态/改密）：表内写的是【全路径】/api/login，
    // 故 prefix 必须为空 —— createServer 会切掉 prefix 再进路由表匹配，
    // 用 "/api" 会把 /api/login 切成 /login 导致 404（gbmd 同此写法）。
    { prefix: "", handler: authPublicTable },
    { prefix: "", handler: authTable },
    { prefix: "/api", handler: browseRoutes },
    { prefix: "/api", handler: archiveRoutes },
    { prefix: "/api", handler: lumigatherRoutes },
    // 上传：原生 handler（保留原始流做 multipart，勿改用 createRoute）
    { prefix: "/api", handler: upload.uploadRouter },
    { prefix: "/api", handler: favRoutes },
    { prefix: "/api", handler: searchRoutes },
    { prefix: "/api", handler: hostRoutes },
    // 自动更新：表内写的是【全路径】/api/auto-update/xxx，故 prefix 为空
    { prefix: "", handler: autoUpdateTable },
  ],
  // 浏览开放：登录门只挡写操作，这些读路径与登录页放行
  publicRoutes: [
    // 鉴权端点：登录/登出/状态必须免鉴权，否则未登录无法登录（死循环）
    "/api/login",
    "/api/logout",
    "/api/status",
    // 索引缓存统计：只读计数（不含路径与条目内容），浏览开放语义下也应可读
    // 漏登记的表现：路由里写了 routePublic 仍返回 401——登录白名单是这一处的硬清单，两处都要加
    "/api/index-cache",
    // 浏览类：拾光集语义是「浏览开放、改设置需登录」
    "/api/directories",
    "/api/images",
    "/api/dir",
    "/api/media",
    // 扫描进度：只读计数与当前路径，不含条目内容；与 /api/index-cache 同性质
    "/api/scan-progress",
    "/api/uploaded",
    // 上传：无 targetDir 时游客可传（写入项目 uploads/），带 targetDir 才要求登录；
    // 该判定由 routes/upload.js 的 requireAuth 负责，故此处须先放行框架登录门。
    "/api/upload",
    "/api/favorites",
    // 搜索：只读索引条目，与浏览类同性质（浏览开放语义）
    "/api/search",
    // 主机信息：主机名/系统版本/IP 不敏感，与站点配置同性质（浏览开放）
    "/api/host",
    // 站点配置：主名 + 兼容别名（两条都要登记，漏一条会让对应路径 401）
    "/api/lumigather",
    "/api/gallery",
    "/api/zip/",
    "/api/gif",
  ],
  needsSetup,
  // 画廊没有登录页：登录走页面内的 🔒 弹窗（index.html 的 loginModal + POST /api/login），
  // 故不声明 loginPath —— 留空表示「本服务无独立登录页」，框架不会 302 到不存在的地址。
  loginPath: "",
  // 页面不设登录门：游客直接进画廊看图，也能上传到「游客」分类；
  // 设置 / 收藏 / 改密等写操作由各路由的 requireAuth 把关。
  guestPages: true,
  port: parseInt(process.env.PORT, 10) || 8081,
  onReady(port) {
    autoUpdate.start(readAutoUpdateConfig());
    // 2026-10-12：IO 探针（每 10s 采样 /proc/self/io，超 2MB/s 打日志并带最热调用点）
    ioMonitor.start({ intervalMs: 10000, logThresholdMBps: 2 });
    console.log(`🎮 Gallery running at http://localhost:${port}  (局域网: http://<本机IP>:${port})`);
  },
});
