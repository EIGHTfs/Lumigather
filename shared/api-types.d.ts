/* eslint-disable */
// ============================================================
// ⚠️ 自动生成，勿手改：node scripts/gen-api-types.mjs
// 来源：shared/api-contract.json（契约是唯一事实源；改字段请改契约再重新生成）
// 本文件是 TS 声明（无运行时代码），供 // @ts-check 的 JS 通过 JSDoc import("../shared/api-types") 引用。
// ============================================================

// ─── 共享结构（$defs） ───

/** 图片条目（索引/接口共用）。url 由 path 派生：'/api/media?file=' + encodeURIComponent(path)。width/height 可空（读不到尺寸）。注意：/api/images 非递归分支的条目**没有** width/height 字段（可缺省级字段）。 */
export interface ImageItem {
  /** 文件名（不含目录） */
  name: string;
  /** 绝对路径 */
  path: string;
  /** 取图地址：/api/media?file=<encodeURIComponent(path)>（压缩包内图才是 /api/zip/img?…） */
  url: string;
  /** 人类可读大小（如 '1.2 MB'），不是字节数 */
  size: string;
  /** ISO 8601 修改时间 */
  modified: string;
  /** 像素宽；读不出尺寸时 null。非递归 /api/images 条目无此字段 */
  width?: number | null;
  /** 像素高；同 width */
  height?: number | null;
}

/** /api/images?recursive=true 的 dirs[] 节点（前端目录树/分组直接用它，不再从图片路径自行推导） */
export interface DirNode {
  /** 目录名（末段） */
  name: string;
  /** 相对本次请求 path 的路径（不含 root 前缀） */
  relPath: string;
  /** 该目录（含子树）的图片数；此接口里**永不为负** */
  count: number;
  /** 该子树里最新图片的 mtime（ms） */
  mtime: number;
  /** 是否还有更深层子目录 */
  hasSub: boolean;
}

/** /api/dir 的 subdirs[] 节点。count/mtime/hasSub 在『无递归缓存回落单层扫描』时是占位：count=-1、mtime=0、hasSub=true。 */
export interface SubdirNode {
  /** 目录名（末段） */
  name: string;
  /** 相对 root 的路径 */
  relPath: string;
  /** 所属根（与请求的 root 一致） */
  root: string;
  /** 目录 mtime 指纹（前端判断是否需要重拉） */
  sig: number;
  /** 含子树图片数；**-1 表示未知**（单层扫描不知道深层，不是 0）；0 才是确定没有图。把 -1 当 0 会把有图目录误判成空目录 */
  count: number;
  /** 子树最新图片 mtime（ms）；未知时 0 */
  mtime: number;
  /** 是否含更深层子目录；未知时 true（宁可按有处理，前端据此按需再拉） */
  hasSub: boolean;
  /** 仅当无更深层子目录（hasSub=false）时附带的该目录直图；hasSub=true 时可能缺省 */
  leafImages?: ImageItem[];
}

/** 收藏记录。src 必须经规范化（绝对 URL 裁成 pathname+search；补前导 /）后再存/查重/删除；查重与删除都是对 src 字符串精确匹配。width/height 双来源：写入时客户端可带，服务端读不到会按 src 反解本地文件读文件头补齐——只读、内存缓存、**不回写数据文件**（GET 无写副作用）。 */
export interface Favorite {
  /** 规范化后的取图地址（/api/media?file=… 或压缩包内图地址） */
  src: string;
  /** 文件名（客户端提交才有） */
  name?: string;
  title?: string;
  /** 收藏时所在分类名（写的是分类的 name，不是 label） */
  cat?: string;
  /** 所在目录名 */
  dir?: string;
  /** 人类可读大小 */
  size?: string;
  /** 所属根路径 */
  root?: string;
  /** 像素宽（老记录可缺；GET 时按 src 反解补齐） */
  width?: number | null;
  /** 像素高（同 width） */
  height?: number | null;
  /** 收藏时间（ms epoch） */
  addedAt: number;
}

/** 品牌默认值（标题/图标为空时的兜底链：环境变量 → 项目根 .env → 清单 brand 段 → 内置默认，恒有值） */
export interface Brand {
  title: string;
  logo: string;
  icon: string;
  displayTitle: string;
}

/** 分类定义（配置里的 categories[]） */
export interface Category {
  /** 分类唯一标识（收藏 cat 写它，不是 label） */
  name: string;
  /** 展示名（可与 name 不同） */
  label?: string;
  color?: string;
  [key: string]: unknown;
}

/** 图片目录配置（directories[]）；未落在此清单下的路径不扫描、不建索引 */
export interface Directory {
  /** 绝对路径 */
  path: string;
  /** 归属分类 name */
  category: string;
  [key: string]: unknown;
}

/** 站点配置公开形态：配置对象原样展开后补派生字段。凭据（passwordHash/passwordSalt、autoUpdate.githubToken）**按 key 递归剥离**，autoUpdate 只回 hasGithubToken 布尔。因会透传用户自定义键，故 additionalProperties:true；下面列出的键是确定的/已知的，做类型校验。 */
export interface PublicConfig {
  /** 站点标题（可能为空串，前端回退 brand） */
  title: string;
  categories: Category[];
  directories: Directory[];
  /** 旧排除字段（兼容）；现改用 excludedDirNames/excludeDirs 追加语义 */
  excludeDirs?: string[];
  /** 追加的系统目录名黑名单（内置 8 项 + .Trash- 前缀始终生效） */
  excludedDirNames?: string[];
  favicon?: string;
  /** 向后兼容：单根（取第一个根） */
  fsRoot: string;
  /** 多根：全部允许的根（由配置 directories/fsRoot/env 推出） */
  fsRoots: string[];
  /** 每行图片数（配置值或默认 20） */
  imagesPerRow: number;
  brand: Brand;
  [key: string]: unknown;
}

/** 搜索返回行里 items 的图片项（索引落盘瘦身后的 5 字段：url/name/path 由 dir + rel 派生，不落盘） */
export interface SearchIndexImage {
  /** 相对所属目录的相对文件名 */
  rel: string;
  /** 人类可读大小 */
  size: string;
  /** ISO 8601 修改时间 */
  modified: string;
  width: number | null;
  height: number | null;
}

/** 索引条目里的一项：文件项 {t:'f', img} 或子目录项 {t:'d', name} */
export interface SearchIndexItem {
  t: "f" | "d";
  img?: SearchIndexImage;
  /** 子目录名（t='d' 时） */
  name?: string;
}

/** 搜索响应的一行 = 索引里的目录条目原结构（不扁平化、不拆 items；只返回数据行，不返回索引 header 行） */
export interface SearchEntryLine {
  /** 目录键（由绝对路径派生的 slug） */
  k: string;
  /** 目录绝对路径 */
  dir: string;
  /** 目录 mtime（ms） */
  dirMtime: number;
  items: SearchIndexItem[];
}

/** 最近一次 GitHub 更新检查的结果（内存态；进程重启即 null） */
export interface AutoUpdateCheck {
  /** 检查时间（ms epoch） */
  time: number;
  /** skip | error | baseline | latest | available | applying | updated（具体见 update/auto-update.js；available = 检测到新版本待应用，applying = 正在下载/应用） */
  result: string;
  message: string;
  /** 仅 baseline/latest/available/applying/updated 时带 */
  latestSha?: string;
  /** 仅 baseline/latest/available/applying/updated 时带 */
  latestCommitDate?: string;
}

/** 自动更新运行状态（enabled/mode 由当前活跃的 watcher/定时器推导，不是直接读配置） */
export interface AutoUpdateStatus {
  enabled: boolean;
  /** none = 当前没有在跑的监控 */
  mode: "watch" | "git" | "github" | "none";
  restarting: boolean;
  /** true = 2 秒防抖窗口内（多次变更只重启一次） */
  hasDebounce: boolean;
  /** 上次应用到的 sha（读项目根 .auto-update-state.json；未应用过为空串） */
  lastSha: string;
  lastCommitDate: string;
  lastUpdatedAt: number;
  lastCheck: AutoUpdateCheck | null;
}

// ─── 端点 200 响应 ───

/** GET /api/status → 200 */
export type ApiGetStatusResponse = {
  ok: true;
  /** 尚未设置访问密码（true 时界面走首次设置） */
  needsSetup: boolean;
  /** 已设置访问密码 —— 只表示『密码已设置』，**不等于**已登录；登录态看 authed */
  needsAuth: boolean;
  /** 当前请求的会话已登录（按 session 判定）——判断登录态只看它 */
  authed: boolean;
  /** 实际监听端口：取本次请求的 socket.localPort（--port/PORT 覆盖时配置值会是旧值，不能当真相） */
  port: number;
  /** 进程已运行秒数 */
  uptimeSec: number;
  /** package.json 版本号；读不到时空串 */
  version: string;
};

/** POST /api/login → 200 */
export type ApiPostLoginResponse = {
  ok: true;
  /** 会话 token：同一值已写入 Set-Cookie；同时回传给脚本/多入口场景做 Bearer 兜底 */
  token: string;
  /** 会话 cookie 名 */
  cookieName: string;
  /** 未设置密码时直接放行（此时附带 message） */
  noPassword?: boolean;
  /** 仅 noPassword 分支的提示文案 */
  message?: string;
};

/** POST /api/logout → 200 */
export type ApiPostLogoutResponse = {
  ok: true;
};

/** POST /api/change-password → 200 */
export type ApiPostChangePasswordResponse = {
  ok: true;
};

/** GET /api/lumigather → 200 */
export type ApiGetLumigatherResponse = PublicConfig;

/** POST /api/lumigather → 200 */
export type ApiPostLumigatherResponse = PublicConfig & {
  ok: true;
};

/** GET /api/images → 200 */
export type ApiGetImagesResponse = {
  /** 实际扫描的绝对路径 */
  path: string;
  /** 解析后的根（缺目录/未配置变体可能没有） */
  root?: string;
  /** 本次是否递归（非递归分支无此字段） */
  recursive?: boolean;
  /** 命中图片**总数**（不受分页影响） */
  count: number;
  /** 同 count（后加字段，与 count 同值） */
  total?: number;
  /** 分页起点（未分页时 0） */
  offset?: number;
  /** 分页大小（未传时 0 = 不分页） */
  limit?: number;
  /** 本次响应 images 的条数（本页条数）——与 count（总数）不是一回事，别混用 */
  returned?: number;
  images: ImageItem[];
  /** 仅 recursive=true 时填充，否则空数组 */
  dirs?: DirNode[];
  /** 为 true 表示该路径不落在任何已配置目录下：仍是 200 正常返回空结果（不是错误），前端按空处理 */
  unconfigured?: boolean;
};

/** GET /api/directories → 200 */
export type ApiGetDirectoriesResponse = {
  /** 实际列出的目录 */
  root: string;
  /** 直接子目录名（已排除系统目录） */
  items: string[];
  /** 浏览天花板（路径字符串） */
  limit: string;
  /** true=请求越界被钳回到 limit */
  clamped: boolean;
  /** 是否还能向上一级（到文件系统根为 false） */
  canUp: boolean;
};

/** GET /api/dir → 200 */
export type ApiGetDirResponse = {
  root: string;
  /** 相对 root 的路径（原样回显） */
  path: string;
  subdirs: SubdirNode[];
  images: ImageItem[];
  /** 该目录的 mtime 指纹（前端判断是否需要重拉） */
  sig: number;
  /** 同 /api/images：未配置目录仍 200 返回空 */
  unconfigured?: boolean;
};

/** GET /api/uploaded → 200 */
export type ApiGetUploadedResponse = ({
  /** 存盘文件名（时间戳前缀） */
  id: string;
  /** 取图地址：/api/media?file=<encoded abs> */
  src: string;
  /** 同 src */
  url: string;
  /** 文件名 */
  name: string;
  /** 文件名去扩展名 */
  title: string;
  /** 固定 'guest'（游客） */
  cat: "guest";
  dirId: "Uploaded";
  dirName: "Uploaded";
  /** 人类可读大小 */
  size: string;
  width: number | null;
  height: number | null;
})[];

/** POST /api/upload → 200 */
export type ApiPostUploadResponse = {
  /** 存盘文件名（时间戳前缀 + 原名） */
  id: string;
  /** 取图地址 /api/media?file=<encoded abs path> */
  url: string;
  /** 原始文件名 */
  name: string;
  /** 人类可读大小 */
  size: string;
  /** 仅带 targetDir 分支才回显 */
  targetDir?: string;
};

/** GET /api/favorites → 200 */
export type ApiGetFavoritesResponse = Favorite[];

/** POST /api/favorites → 200 */
export type ApiPostFavoritesResponse = {
  ok: true;
  /** true=该 src 已收藏，本次未新增 */
  alreadyExists?: boolean;
  favorites: Favorite[];
};

/** DELETE /api/favorites → 200 */
export type ApiDeleteFavoritesResponse = {
  ok: true;
  favorites: Favorite[];
};

/** GET /api/zip/scan → 200 */
export type ApiGetZipScanResponse = {
  ok: true;
  zips: ({
    /** 压缩包绝对路径 */
    path: string;
    /** 压缩包文件名 */
    name: string;
    images: {
      /** 包内图片文件名 */
      name: string;
      /** 解压后字节数（uncompSize） */
      size: number;
    }[];
    /** 包内含 .ini（3DMigoto mod → 贴图倒置，需 180° 翻转） */
    hasIni: boolean;
    /** ini 的 $speed（换算 GIF 帧间隔）；无 ini / 无 $speed 时 null */
    speed: number | null;
    /** 服务端判定可合成动图时的现成地址（/api/zip/gif?path=…）；否则 null */
    gifUrl: string | null;
  })[];
};

/** GET /api/search → 200：ndjson 文本，逐行 JSON.parse 后为 SearchEntryLine[]（响应本身不是 JSON 数组） */
export type ApiGetSearchResponse = SearchEntryLine[];

/** GET /api/host → 200 */
export type ApiGetHostResponse = {
  /** os.hostname()；抛错时 "unknown" */
  hostname: string;
  /** 系统身份（如 Synology / Linux）；探测失败回落 "Unknown" */
  platform: string;
  /** 系统版本（如 DSM 7.4.1-…）；拿不到为 null */
  version: string | null;
  /** 内网 IP；拿不到为 null */
  ip: string | null;
};

/** GET /api/auto-update/status → 200 */
export type ApiGetAutoUpdateStatusResponse = {
  ok: true;
  /** config.autoUpdate 剥离 githubToken 后的副本，并补 hasGithubToken 布尔；用户可能在配置文件里手改任意键 ⇒ 开放对象 */
  config: {
    enabled?: boolean;
    /** watch | git | github */
    mode?: string;
    /** 检查间隔（秒） */
    interval?: number;
    /** 仅配置文件手改，前端不提交 */
    githubRepo?: string;
    /** 仅配置文件手改，前端不提交 */
    githubBranch?: string;
    /** 是否已配 githubToken（只回布尔，token 本身永不回传） */
    hasGithubToken: boolean;
    [key: string]: unknown;
  };
  status: AutoUpdateStatus;
};

/** POST /api/auto-update/config → 200 */
export type ApiPostAutoUpdateConfigResponse = {
  ok: true;
  autoUpdate: {
    enabled: boolean;
    mode: string;
    interval: number;
    /** 仅当原配置有才继承回显 */
    githubRepo?: string;
    /** 仅当原配置有才继承回显 */
    githubBranch?: string;
    /** 是否已配 githubToken（只回布尔，token 本身永不回传） */
    hasGithubToken: boolean;
  };
};

/** POST /api/auto-update/check → 200 */
export type ApiPostAutoUpdateCheckResponse = {
  ok: true;
  check: AutoUpdateCheck | null;
};

/** POST /api/auto-update/apply → 200 */
export type ApiPostAutoUpdateApplyResponse = {
  ok: true;
  check: AutoUpdateCheck | null;
};

/** POST /api/auto-update/restart → 200 */
export type ApiPostAutoUpdateRestartResponse = {
  ok: true;
  /** 「2 秒后重启」 */
  message: string;
};

/** GET /api/gallery → 200 */
export type ApiGetGalleryResponse = PublicConfig;

/** POST /api/gallery → 200 */
export type ApiPostGalleryResponse = PublicConfig & {
  ok: true;
};

/** GET /api/index-cache → 200 */
export type ApiGetIndexCacheResponse = {
  ok: boolean;
  /** 缓存是否启用（LUMIGATHER_INDEX_CACHE=0 时为 false） */
  enabled: boolean;
  hit: number;
  miss: number;
  stale: number;
  evict: number;
  invalidate: number;
  /** 当前缓存条目数 */
  entries: number;
  /** 当前缓存占用字节数 */
  bytes: number;
  /** 缓存上限字节数 */
  limitBytes: number;
  /** 命中率百分数，保留 1 位；分母 = hit + miss */
  hitRate: number;
};

// 以上：$defs 13 个 + 端点 200 响应 25 个
