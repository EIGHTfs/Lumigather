# Lumigather API 契约（自动生成，勿手改）

> 本文件由 `node scripts/gen-api-doc.mjs` 从 `shared/api-contract.json` 生成；改字段请改契约并重新生成，不要在这里手改。
> 契约 formatVersion：1 ｜ 端点数：29

## 端点总览

| 端点 | 鉴权 | 状态码 | 说明（首句） |
|---|---|---|---|
| `GET /api/status` | public | 200 | 登录态与进程信息（前端据此决定跳登录页还是进主界面；启停脚本/监控也用它判活） |
| `POST /api/login` | public | 200 / 401 | 登录 |
| `POST /api/logout` | public | 200 | 登出：销毁会话并下发清空 cookie 的 Set-Cookie |
| `POST /api/change-password` | login | 200 / 400 / 403 | 设置/修改访问密码 |
| `GET /api/lumigather` | public | 200 | 读取站点配置（公开形态：凭据已按 key 递归剥离，autoUpdate 只回 hasGithubToken 布尔）+ brand |
| `POST /api/lumigather` | login | 200 / 401 | 保存站点配置（需登录） |
| `GET /api/images` | public | 200 / 403 / 500 | 某目录的图片列表（recursive=true 时递归并带 dirs 目录树；默认走按需索引，目录 mtime 未变直接复用） |
| `GET /api/directories` | public | 200 / 403 | 目录浏览器：列某根下的直接子目录（设置页『添加图片目录』用） |
| `GET /api/dir` | public | 200 / 500 | 按需加载单层目录（安卓端主用；有递归缓存时秒取，否则单层扫） |
| `GET /api/uploaded` | public | 200 / 500 | 列出项目本地 uploads/ 的图片（游客上传的图） |
| `POST /api/upload` | mixed | 200 / 400 / 401 / 500 | 上传图片（multipart） |
| `GET /api/favorites` | public | 200 | 收藏列表（游客可看） |
| `POST /api/favorites` | login | 200 / 400 / 401 | 添加收藏（需登录） |
| `DELETE /api/favorites` | login | 200 / 400 / 401 | 移除收藏（需登录） |
| `GET /api/zip/scan` | public | 200 / 400 / 403 | 列某目录下的压缩包（zip/7z/rar）及其内图片列表 |
| `GET /api/search` | public | 200 | 搜索 |
| `GET /api/media` | public | 200 / 304 / 403 / 404 | 取图 / 取允许范围内的文件（二进制流；只描述入参 + Content-Type，不覆盖内部） |
| `GET /api/zip/img` | public | 200 / 400 / 403 / 404 | 取压缩包内单张图片（二进制流；只描述入参 + Content-Type） |
| `GET /api/zip/gif` | public | 200 / 400 / 403 / 500 | 压缩包内序列帧合成 GIF（二进制流；只描述入参 + Content-Type） |
| `GET /api/gif` | public | 200 / 400 / 403 / 500 | 目录序列帧合成 GIF（二进制流；只描述入参 + Content-Type） |
| `GET /api/host` | public | 200 | 主机信息：主机名 + 系统身份 / 版本 / 内网 IP（供客户端状态栏显示） |
| `GET /api/auto-update/status` | login | 200 | 自动更新配置 + 运行状态（需登录，故不在 publicRoutes） |
| `POST /api/auto-update/config` | login | 200 | 改自动更新启停 / 模式 / 间隔（需登录） |
| `POST /api/auto-update/check` | login | 200 / 400 | 手动触发一次 GitHub 模式「只检测」（需登录，且只在 enabled=true 且 mode=github 时允许 → 否则 400「仅 github 模式支持手动检查」） |
| `POST /api/auto-update/apply` | login | 200 / 400 | 应用「已检测到的新版本」（检测/更新两步的第二步；需登录，且只在 enabled=true 且 mode=github 时允许 → 否则 400） |
| `POST /api/auto-update/restart` | login | 200 | 手动触发重启（需登录） |
| `GET /api/gallery` | public | 200 | 兼容别名（与 GET /api/lumigather 内部转调同一处理器、响应逐字段相同） |
| `POST /api/gallery` | login | 200 / 401 | 兼容别名（与 POST /api/lumigather 内部转调同一处理器、响应逐字段相同） |
| `GET /api/index-cache` | public | 200 | 索引缓存统计（免鉴权：只含计数与上限，不含任何路径或条目内容） |

## GET /api/status

- 鉴权：`public`
- 说明：登录态与进程信息（前端据此决定跳登录页还是进主界面；启停脚本/监控也用它判活）。**登录态必须看 authed**（服务端按 session 判定）；needsAuth 只是『密码已设置』，设过密码就恒 true——用 !needsAuth 判登录会把已登录用户判成未登录（收藏提示『请先登录』的事故根因）。

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `needsSetup` | boolean | 是 | 尚未设置访问密码（true 时界面走首次设置） |
| `needsAuth` | boolean | 是 | 已设置访问密码 —— 只表示『密码已设置』，**不等于**已登录；登录态看 authed |
| `authed` | boolean | 是 | 当前请求的会话已登录（按 session 判定）——判断登录态只看它 |
| `port` | number | 是 | 实际监听端口：取本次请求的 socket.localPort（--port/PORT 覆盖时配置值会是旧值，不能当真相） |
| `uptimeSec` | number | 是 | 进程已运行秒数 |
| `version` | string | 是 | package.json 版本号；读不到时空串 |

---

## POST /api/login

- 鉴权：`public`
- 说明：登录。成功回 token 并下发 HttpOnly cookie（cookie 按 host 隔离不看端口：多入口场景前端可自存 token 用 Bearer 兜底）。未设密码时直接放行（noPassword:true）。

**请求体**

| 请求体字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `password` | string | 是 | 访问密码 |
| `remember` | boolean | 否 | 勾选『记住此设备』→ 用 sessionRememberHours（默认 720h/30 天）；否则 sessionHours（默认 72h/3 天） |

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `token` | string | 是 | 会话 token：同一值已写入 Set-Cookie；同时回传给脚本/多入口场景做 Bearer 兜底 |
| `cookieName` | string | 是 | 会话 cookie 名 |
| `noPassword` | boolean | 否 | 未设置密码时直接放行（此时附带 message） |
| `message` | string | 否 | 仅 noPassword 分支的提示文案 |

### 401

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 「密码错误」 |

---

## POST /api/logout

- 鉴权：`public`
- 说明：登出：销毁会话并下发清空 cookie 的 Set-Cookie。前端还必须清掉本地保存的 token —— 否则 Bearer 兜底会把刚登出的会话『自动登录』回来。

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |

---

## POST /api/change-password

- 鉴权：`login`
- 说明：设置/修改访问密码。已设过密码时必须带正确的 oldPassword（否则 403）；新密码至少 4 位。

**请求体**

| 请求体字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `password` | string | 是 | 新密码（长度至少 4） |
| `oldPassword` | string | 否 | 旧密码：已设过密码时必填 |

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |

### 400

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 「密码至少 4 位」 |

### 403

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 「旧密码错误」 |

---

## GET /api/lumigather

- 鉴权：`public`
- 说明：读取站点配置（公开形态：凭据已按 key 递归剥离，autoUpdate 只回 hasGithubToken 布尔）+ brand。兼容别名 GET /api/gallery 走同一处理器。

**响应**

### 200

- 类型：`object`
- 结构：→ `PublicConfig`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `title` | string | 是 | 站点标题（可能为空串，前端回退 brand） |
| `categories` | array<→ Category> | 是 |  |
| `directories` | array<→ Directory> | 是 |  |
| `excludeDirs` | array<string> | 否 | 旧排除字段（兼容）；现改用 excludedDirNames/excludeDirs 追加语义 |
| `excludedDirNames` | array<string> | 否 | 追加的系统目录名黑名单（内置 8 项 + .Trash- 前缀始终生效） |
| `favicon` | string | 否 |  |
| `fsRoot` | string | 是 | 向后兼容：单根（取第一个根） |
| `fsRoots` | array<string> | 是 | 多根：全部允许的根（由配置 directories/fsRoot/env 推出） |
| `imagesPerRow` | number | 是 | 每行图片数（配置值或默认 20） |
| `brand` | → Brand | 是 |  |

> 该对象为**开放对象**（`additionalProperties: true`）：以上是已声明的已知字段，运行时可能带用户自定义键。

---

## POST /api/lumigather

- 鉴权：`login`
- 说明：保存站点配置（需登录）。**只认 6 个字段白名单**：title / favicon / categories / directories / excludeDirs / fsRoot —— 其它字段（含 excludedDirNames 等）在此被忽略。响应回写入后的公开配置。

**请求体**

| 请求体字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `title` | string | 否 |  |
| `favicon` | string | 否 |  |
| `categories` | array<→ Category> | 否 |  |
| `directories` | array<→ Directory> | 否 |  |
| `excludeDirs` | array<string> | 否 |  |
| `fsRoot` | string | 否 |  |

> 请求体允许额外字段（契约 `additionalProperties: true`），以上为已知字段。

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `title` | string | 是 | 站点标题（可能为空串，前端回退 brand） |
| `categories` | array<→ Category> | 是 |  |
| `directories` | array<→ Directory> | 是 |  |
| `excludeDirs` | array<string> | 否 | 旧排除字段（兼容）；现改用 excludedDirNames/excludeDirs 追加语义 |
| `excludedDirNames` | array<string> | 否 | 追加的系统目录名黑名单（内置 8 项 + .Trash- 前缀始终生效） |
| `favicon` | string | 否 |  |
| `fsRoot` | string | 是 | 向后兼容：单根（取第一个根） |
| `fsRoots` | array<string> | 是 | 多根：全部允许的根（由配置 directories/fsRoot/env 推出） |
| `imagesPerRow` | number | 是 | 每行图片数（配置值或默认 20） |
| `brand` | → Brand | 是 |  |
| `ok` | boolean | 是 |  |

> 该对象为**开放对象**（`additionalProperties: true`）：以上是已声明的已知字段，运行时可能带用户自定义键。

### 401

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 | unauthorized（ctx.requireAuth 写出的未登录响应） |
| `needsLogin` | boolean | 是 |  |

---

## GET /api/images

- 鉴权：`public`
- 说明：某目录的图片列表（recursive=true 时递归并带 dirs 目录树；默认走按需索引，目录 mtime 未变直接复用）。**分页语义**：count 是命中总数、returned 是本页实际条数（分页后）；不传 limit（或非法/≤0）⇒ 全量返回（与引入分页前一致）。200 有多个变体（缺目录 / 未配置目录），共有 path/count/images 三个必需键。 客户端两步装载：第一步只取当前层立即出图，第二步 recursive 全量补齐（带 skip）。

**查询参数**

| 查询参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `root` | string | 否 | 根路径（不传=默认根；超出允许范围的会被钳回默认根） |
| `path` | string | 否 | 相对 root 的子路径（默认 ''） |
| `recursive` | string | 否 | 字符串 'true' 才递归（'1' 不算）；递归时带 dirs |
| `skip` | string | 否 | 前端两步装载第二步用：跳过已加载子树的结果必须与第一步求并集（不能整份替换），否则第一层已加载的图会消失 |
| `noCache` | string | 否 | 字符串 'true' 跳过外层进程内缓存标记 |
| `limit` | string | 否 | 可选分页大小（字符串数字）；缺省/非法/≤0=不分页 |
| `offset` | string | 否 | 可选分页起点 |

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string | 是 | 实际扫描的绝对路径 |
| `root` | string | 否 | 解析后的根（缺目录/未配置变体可能没有） |
| `recursive` | boolean | 否 | 本次是否递归（非递归分支无此字段） |
| `count` | number | 是 | 命中图片**总数**（不受分页影响） |
| `total` | number | 否 | 同 count（后加字段，与 count 同值） |
| `offset` | number | 否 | 分页起点（未分页时 0） |
| `limit` | number | 否 | 分页大小（未传时 0 = 不分页） |
| `returned` | number | 否 | 本次响应 images 的条数（本页条数）——与 count（总数）不是一回事，别混用 |
| `images` | array<→ ImageItem> | 是 |  |
| `dirs` | array<→ DirNode> | 否 | 仅 recursive=true 时填充，否则空数组 |
| `unconfigured` | boolean | 否 | 为 true 表示该路径不落在任何已配置目录下：仍是 200 正常返回空结果（不是错误），前端按空处理 |

### 403

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 | 命中系统路径黑名单（读盘前就拒） |
| `path` | string | 是 |  |
| `count` | number | 是 |  |
| `images` | array<→ ImageItem> | 是 |  |

### 500

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 |  |
| `images` | array<→ ImageItem> | 是 |  |

---

## GET /api/directories

- 鉴权：`public`
- 说明：目录浏览器：列某根下的直接子目录（设置页『添加图片目录』用）。已登录可向上浏览到浏览天花板（browseRoot）；未登录限制在已配置目录的公共前缀内。返回 clamped=true 表示请求越界被钳回（前端提示『已到最上层』）；canUp=还有上一级。命中黑名单直接 403（不静默退回默认根）。

**查询参数**

| 查询参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `root` | string | 否 | 要列出的目录（越界会被钳回） |

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `root` | string | 是 | 实际列出的目录 |
| `items` | array<string> | 是 | 直接子目录名（已排除系统目录） |
| `limit` | string | 是 | 浏览天花板（路径字符串） |
| `clamped` | boolean | 是 | true=请求越界被钳回到 limit |
| `canUp` | boolean | 是 | 是否还能向上一级（到文件系统根为 false） |

### 403

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 |  |
| `root` | string | 是 |  |
| `items` | array<string> | 是 |  |
| `limit` | string | 是 |  |
| `clamped` | boolean | 是 |  |

---

## GET /api/dir

- 鉴权：`public`
- 说明：按需加载单层目录（安卓端主用；有递归缓存时秒取，否则单层扫）。未配置目录返回 200 空结果 + unconfigured:true（不是 404）。subdirs 与 images 一样从递归 images 反推（只列有图的目录，与网页端 /api/images?recursive=true 的 dirs 同口径）；无递归缓存时会先触发一次按需索引遍历并写入进程缓存，因此冷/热两条路径都返回真实 count/mtime/hasSub（不再有 count=-1 的占位值）。

**查询参数**

| 查询参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `root` | string | 否 |  |
| `path` | string | 否 | 相对 root 的路径（默认 ''） |

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `root` | string | 是 |  |
| `path` | string | 是 | 相对 root 的路径（原样回显） |
| `subdirs` | array<→ SubdirNode> | 是 |  |
| `images` | array<→ ImageItem> | 是 |  |
| `sig` | number | 是 | 该目录的 mtime 指纹（前端判断是否需要重拉） |
| `unconfigured` | boolean | 否 | 同 /api/images：未配置目录仍 200 返回空 |

### 500

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 |  |
| `subdirs` | array<→ SubdirNode> | 是 |  |
| `images` | array<→ ImageItem> | 是 |  |

---

## GET /api/uploaded

- 鉴权：`public`
- 说明：列出项目本地 uploads/ 的图片（游客上传的图）。数组按文件名排序；src/url 每次重新生成（都是 /api/media?file=…），不存旧地址。width/height 可空。

**响应**

### 200

- 类型：`array`

数组元素：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 存盘文件名（时间戳前缀） |
| `src` | string | 是 | 取图地址：/api/media?file=<encoded abs> |
| `url` | string | 是 | 同 src |
| `name` | string | 是 | 文件名 |
| `title` | string | 是 | 文件名去扩展名 |
| `cat` | string | 是 | 固定 'guest'（游客） |
| `dirId` | string | 是 |  |
| `dirName` | string | 是 |  |
| `size` | string | 是 | 人类可读大小 |
| `width` | number?（可 null） | 是 |  |
| `height` | number?（可 null） | 是 |  |

### 500

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 |  |

---

## POST /api/upload

- 鉴权：`mixed`
- 说明：上传图片（multipart）。**targetDir 语义**：带 targetDir ⇒ 必须登录、目录必须真实存在，写入该真实目录；不带 targetDir ⇒ 游客可传，写入数据根 uploads/。白名单之外还要过路径校验。

**查询参数**

| 查询参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `targetDir` | string | 否 | 目标绝对目录（带它=登录上传到真实目录；不带=游客写 uploads/） |

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 存盘文件名（时间戳前缀 + 原名） |
| `url` | string | 是 | 取图地址 /api/media?file=<encoded abs path> |
| `name` | string | 是 | 原始文件名 |
| `size` | string | 是 | 人类可读大小 |
| `targetDir` | string | 否 | 仅带 targetDir 分支才回显 |

### 400

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 | 「目录无效」或「No file」 |

### 401

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 | unauthorized |
| `needsLogin` | boolean | 是 |  |

### 500

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 |  |

---

## GET /api/favorites

- 鉴权：`public`
- 说明：收藏列表（游客可看）。读时按 src 反解本地文件补 width/height（只读、内存缓存、不回写）。

**响应**

### 200

- 类型：`array`

数组元素：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `src` | string | 是 | 规范化后的取图地址（/api/media?file=… 或压缩包内图地址） |
| `name` | string | 否 | 文件名（客户端提交才有） |
| `title` | string | 否 |  |
| `cat` | string | 否 | 收藏时所在分类名（写的是分类的 name，不是 label） |
| `dir` | string | 否 | 所在目录名 |
| `size` | string | 否 | 人类可读大小 |
| `root` | string | 否 | 所属根路径 |
| `width` | number?（可 null） | 否 | 像素宽（老记录可缺；GET 时按 src 反解补齐） |
| `height` | number?（可 null） | 否 | 像素高（同 width） |
| `addedAt` | number | 是 | 收藏时间（ms epoch） |

---

## POST /api/favorites

- 鉴权：`login`
- 说明：添加收藏（需登录）。src 先规范化（绝对 URL → pathname+search；补前导 /）再查重/存储。已存在时 200 + alreadyExists:true（不重复写）。尺寸：客户端带 width/height 就用它，没带则按 src 读本地文件头兜底，仍读不到就不写这两个字段。

**请求体**

| 请求体字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `src` | string | 是 | 取图地址（可带完整 URL，服务端会规范化） |
| `name` | string | 否 |  |
| `title` | string | 否 |  |
| `cat` | string | 否 | 分类 name（不是 label） |
| `dir` | string | 否 |  |
| `size` | string | 否 |  |
| `root` | string | 否 |  |
| `width` | number | 否 |  |
| `height` | number | 否 |  |

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `alreadyExists` | boolean | 否 | true=该 src 已收藏，本次未新增 |
| `favorites` | array<→ Favorite> | 是 |  |

### 400

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 | 「src required」 |

### 401

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 | unauthorized |
| `needsLogin` | boolean | 是 |  |

---

## DELETE /api/favorites

- 鉴权：`login`
- 说明：移除收藏（需登录）。body 里的 src 同样先规范化（否则用绝对地址来删会『删不掉』——存的是相对形态）；按 src 精确匹配过滤。

**请求体**

| 请求体字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `src` | string | 是 |  |

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `favorites` | array<→ Favorite> | 是 |  |

### 400

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 | 「src required」 |

### 401

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 | unauthorized |
| `needsLogin` | boolean | 是 |  |

---

## GET /api/zip/scan

- 鉴权：`public`
- 说明：列某目录下的压缩包（zip/7z/rar）及其内图片列表。hasIni=包内含 .ini（3DMigoto mod：贴图倒置需 180° 翻转）；speed=ini 的 $speed（动画帧间隔换算用）；gifUrl=服务端判定该包可合成动图时给出的现成地址（帧长/翻转/是否合成的判据全在服务端，客户端拿到就用、不自己判帧）。白名单之外的路径被拒（403）。 客户端对同目录并发只打一条请求（在途去重），无 TTL 缓存——外部文件变动靠手动刷新感知。

**查询参数**

| 查询参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `dir` | string | 是 | 要扫描的绝对目录路径（必须在允许的根内） |

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `zips` | array<object> | 是 |  |

### 400

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 「目录无效」 |

### 403

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 路径不在白名单内（Forbidden） |

---

## GET /api/search

- 鉴权：`public`
- 说明：搜索。服务端只做「搬索引 → 交给 search-filter → 按仓库\|k 去重 → limit 截断 → 原样返回 ndjson」，不实现搜索逻辑。**响应是 ndjson 文本不是 JSON**：一行一个目录条目（见 lines）；**不返回索引 header 行** —— header 本来只在关键词命中它自身时才出现在组件输出里，且 T92 起按仓库分别检索（归属由来源仓库决定，不靠 header），header 一律丢弃。按仓库\|k 去重保留 dirMtime 最大的一行；limit 作用在去重之后。q 为空/全空白 → 直接 200 空 body（不读任何索引：组件对空词是不过滤，会把整份索引吐出来）。字段语义见各 response header。

**查询参数**

| 查询参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `q` | string | 否 | 关键词；去空白后为空 → 200 空 body，不读索引 |
| `roots` | string | 否 | 仓库名（配置里分类 name）：逗号分隔或重复参数；空/缺省 = 配置里的全部仓库；不存在的名字忽略并在 X-Search-Unknown-Roots 回显 |
| `limit` | string | 否 | 截断行数（作用在去重之后）；0 / 缺省 / 非法 = 不限制 |

**响应**

### 200

- 类型：`ndjson`
- Content-Type：`application/x-ndjson; charset=utf-8`
- 说明：每行一个目录条目（见 lines）。无命中或 q 为空时 body 为空（仍 200、仍带 Content-Type 与计数头）。

每行一个 JSON：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `k` | string | 是 | 目录键（由绝对路径派生的 slug） |
| `dir` | string | 是 | 目录绝对路径 |
| `dirMtime` | number | 是 | 目录 mtime（ms） |
| `items` | array<→ SearchIndexItem> | 是 |  |

| 响应头 | 必有 | 说明 |
|---|---|---|
| `X-Search-Matched` | 是 | 去重后的命中行数（不是去重前原始行数） |
| `X-Search-Returned` | 是 | 本次实际返回行数（limit 截断后） |
| `X-Search-Unknown-Roots` | 否 | roots 里不存在的仓库名（逗号分隔）；仅当有未知仓库时出现 |

---

## GET /api/media

- 鉴权：`public`
- 说明：取图 / 取允许范围内的文件（二进制流；只描述入参 + Content-Type，不覆盖内部）。白名单：fsRoots 内 + <数据根>/uploads（先 realpath 再判断，挡 .. 与 symlink 逃逸）。支持条件请求：If-None-Match 优先、其次 If-Modified-Since → 304 无 body（仍带 ETag/Last-Modified/Cache-Control 与 X-Image-*）。读得到尺寸时附 X-Image-Width / X-Image-Height（读不出就不带这几个头，绝不因此 404/断流）。404 用 writeHead(404)（无 Content-Type），403 是 text/plain 的 Forbidden。

**查询参数**

| 查询参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `file` | string | 是 | 绝对文件路径（通常已 URL 编码） |

**响应**

### 200

- 类型：`binary`
- Content-Type：`image/*` 或 `application/octet-stream`
- 说明：按扩展名查 MIME（图片为 image/*；非图片回落 application/octet-stream）。带 ETag / Last-Modified / Cache-Control / Content-Length；可带 X-Image-Width / X-Image-Height。

### 304

- 类型：`empty`
- 说明：条件请求命中：无 body；仍带 ETag / Last-Modified / Cache-Control（以及 X-Image-* 等附加头）

### 403

- 类型：`text`
- Content-Type：`text/plain; charset=utf-8`
- 说明：路径不在白名单（越界 / 软链逃逸）→ body "Forbidden"

### 404

- 类型：`text`
- 说明：文件不存在 → writeHead(404) 无 Content-Type，body "Not found"

---

## GET /api/zip/img

- 鉴权：`public`
- 说明：取压缩包内单张图片（二进制流；只描述入参 + Content-Type）。两层独立校验：① 压缩包路径在允许根内（复用 /api/media 的白名单，先 realpath）；② 包内条目名不得逃出包（zip slip：非空、无 NUL、非绝对路径、规范化后不以 .. 开头）。含 ini 且 ini 真声明了这张图（filename = …）→ 贴图倒置，服务端 180° 翻转后以**单帧 GIF** 承载（Content-Type image/gif，同属 image/*）；未声明的图原样输出。失败走纯文本拒绝（deny：Content-Type text/plain; charset=utf-8）。

**查询参数**

| 查询参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string | 是 | 压缩包绝对路径（须在允许根内） |
| `file` | string | 是 | 包内条目名（zip slip 校验） |

**响应**

### 200

- 类型：`binary`
- Content-Type：`image/*`
- 说明：包内图片字节：按条目扩展名给 Content-Type（image/png 等，翻转分支为 image/gif）；带 Content-Length / ETag / Last-Modified / Cache-Control

### 400

- 类型：`text`
- Content-Type：`text/plain; charset=utf-8`
- 说明：缺 path（"missing path"）

### 403

- 类型：`text`
- Content-Type：`text/plain; charset=utf-8`
- 说明：压缩包越界（"Forbidden"）或包内条目名 zip slip（"Forbidden"）

### 404

- 类型：`text`
- 说明：两种 404：压缩包不存在走 deny（Content-Type text/plain，body "Not found"）；包内找不到该条目走 writeHead(404) 无 Content-Type（body "not found"）

---

## GET /api/zip/gif

- 鉴权：`public`
- 说明：压缩包内序列帧合成 GIF（二进制流；只描述入参 + Content-Type）。序列帧判定在唯一实现 server/lib/rule/gif-rule.js（前缀+定宽数字、≥3 帧、连续递增）；结果按内容指纹缓存到 <数据根>/cache-gifs/<hash>.gif（命中直接复用）。含 ini 时帧间隔按 $speed 换算（fps 参数化，默认 60）；翻转判定同 /api/zip/img（flip-rule 单点决定）。失败（含非序列帧 / 合成失败）是 JSON {ok:false,error}。

**查询参数**

| 查询参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string | 是 | 压缩包绝对路径（须在允许根内） |
| `dur_ms` | string | 否 | 帧间隔（ms）；0/缺省 = 按 $speed 换算或 2 秒均分 |
| `fps` | string | 否 | 按 $speed 换算帧间隔时用的渲染帧率（默认 60） |

**响应**

### 200

- 类型：`binary`
- Content-Type：`image/gif`
- 说明：合成好的 GIF（走 streamFile：带 ETag / Last-Modified / Cache-Control / Content-Length）

### 400

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 「压缩包无效」或「压缩包内非序列帧」 |

### 403

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 「压缩包无效」（路径不在允许根内） |

### 500

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 「zip GIF 合成失败: …」（如 ffmpeg 不可用） |

---

## GET /api/gif

- 鉴权：`public`
- 说明：目录序列帧合成 GIF（二进制流；只描述入参 + Content-Type）。序列帧判定与 /api/zip/gif 同一实现（gif-rule）；结果缓存到 <数据根>/cache-gifs/<hash>.gif；目录级帧间隔缺省 2 秒均分（dur_ms 传正数则用它）。失败是 JSON {ok:false,error}。

**查询参数**

| 查询参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `dir` | string | 是 | 目录绝对路径（须在允许根内） |
| `dur_ms` | string | 否 | 帧间隔（ms）；0/缺省 = 2 秒均分 |

**响应**

### 200

- 类型：`binary`
- Content-Type：`image/gif`
- 说明：合成好的 GIF（streamFile：带 ETag / Last-Modified / Cache-Control / Content-Length）

### 400

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 「目录无效」或「非序列帧目录」 |
| `frames` | number | 否 | 仅「非序列帧目录」时带，恒 0 |

### 403

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 「目录无效」（路径不在允许根内） |

### 500

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 「GIF 合成失败」（如 ffmpeg 不可用） |

---

## GET /api/host

- 鉴权：`public`
- 说明：主机信息：主机名 + 系统身份 / 版本 / 内网 IP（供客户端状态栏显示）。两个来源：hostname 用 Node 内置 os.hostname()（依赖 sys-id 无 hostname 能力）；platform/version/ip 来自 sys-id（version/ip 是能力调用，拿不到就是 null）。探测结果进程内只算一次（缓存 Promise：并发请求共享同一次探测；失败也缓存），不按请求现探测。**降级语义**：探测抛错 / 返回脏值仍 200 —— platform 回落 "Unknown"、version 与 ip 为 null，hostname 照常（os.hostname 抛错则 hostname 为 "unknown"）。不返回连接延迟：往返时延只能客户端自测，服务端测不出。

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `hostname` | string | 是 | os.hostname()；抛错时 "unknown" |
| `platform` | string | 是 | 系统身份（如 Synology / Linux）；探测失败回落 "Unknown" |
| `version` | string?（可 null） | 是 | 系统版本（如 DSM 7.4.1-…）；拿不到为 null |
| `ip` | string?（可 null） | 是 | 内网 IP；拿不到为 null |

---

## GET /api/auto-update/status

- 鉴权：`login`
- 说明：自动更新配置 + 运行状态（需登录，故不在 publicRoutes）。config 是 config.autoUpdate 的对外视图：**剥离 githubToken**（明文 PAT 永不回传），只以 hasGithubToken 布尔告知是否已配 token（与 POST /api/auto-update/config 的 autoUpdate、以及 /api/lumigather 的 autoUpdate 同口径）；用户手改的 githubRepo/githubBranch 等键会透传，故 additionalProperties:true。status 是内存/状态文件推导出的运行态（见 $defs/AutoUpdateStatus）。

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `config` | object | 是 | config.autoUpdate 剥离 githubToken 后的副本，并补 hasGithubToken 布尔；用户可能在配置文件里手改任意键 ⇒ 开放对象 |
| `status` | → AutoUpdateStatus | 是 |  |

---

## POST /api/auto-update/config

- 鉴权：`login`
- 说明：改自动更新启停 / 模式 / 间隔（需登录）。githubRepo / githubBranch / githubToken 三个字段**不接受 body 覆盖**，只从现配置继承（前端不提交）。写配置后会 stop() 再 start() 重挂监控。响应里的 autoUpdate 与 GET /api/auto-update/status 的 config **同一对外视图**：剥离 githubToken（明文 PAT 永不回传），只回 hasGithubToken 布尔；githubRepo / githubBranch 从配置继承回显。配置存储里的 token 不受影响（仍写入 config.json 供 github 模式使用）。

**请求体**

| 请求体字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `enabled` | boolean | 否 | 缺省保持现值 |
| `mode` | string | 否 | watch \| git \| github；缺省保持现值（首次为 watch） |
| `interval` | string | 否 | 检查间隔（秒，字符串数字）；缺省保持现值（首次 3600） |

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `autoUpdate` | object | 是 |  |

---

## POST /api/auto-update/check

- 鉴权：`login`
- 说明：手动触发一次 GitHub 模式「只检测」（需登录，且只在 enabled=true 且 mode=github 时允许 → 否则 400「仅 github 模式支持手动检查」）。等 GitHub 查询返回即返回 {ok:true, check}：发现新版本只记 result=available（含 latestSha/latestCommitDate，不下载不应用）；应用走 POST /api/auto-update/apply（手动），定时检测则由调度器自动接 apply。

**请求体**

请求体：无字段（空对象）

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `check` | → AutoUpdateCheck（可 null） | 是 |  |

### 400

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 「仅 github 模式支持手动检查」 |

---

## POST /api/auto-update/apply

- 鉴权：`login`
- 说明：应用「已检测到的新版本」（检测/更新两步的第二步；需登录，且只在 enabled=true 且 mode=github 时允许 → 否则 400）。前置：刚 /check 过且 lastCheck.result === "available"（否则 400「没有已检测到的新版本（请先检查）」）。等下载/应用完成后返回 {ok:true, check}；check.result === "updated" 时 2 秒后自动重启。

**请求体**

请求体：无字段（空对象）

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `check` | → AutoUpdateCheck（可 null） | 是 |  |

### 400

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `error` | string | 是 | 「仅 github 模式支持手动更新」/「没有已检测到的新版本（请先检查）」 |

---

## POST /api/auto-update/restart

- 鉴权：`login`
- 说明：手动触发重启（需登录）。防抖 2 秒后执行重启：先跑 onRestart 回调（保存任务状态），再由项目启停脚本（./start.sh restart）拉起新进程并退出本进程。接口本身立即回 {ok:true, message:"2 秒后重启"}，不等重启完成。

**请求体**

请求体：无字段（空对象）

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `message` | string | 是 | 「2 秒后重启」 |

---

## GET /api/gallery

- 鉴权：`public`
- 说明：兼容别名（与 GET /api/lumigather 内部转调同一处理器、响应逐字段相同）。外部脚本 / 监控 / 未更新的旧部署仍在调，属过渡期兼容，新代码只用 /api/lumigather。

**响应**

### 200

- 类型：`object`
- 结构：→ `PublicConfig`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `title` | string | 是 | 站点标题（可能为空串，前端回退 brand） |
| `categories` | array<→ Category> | 是 |  |
| `directories` | array<→ Directory> | 是 |  |
| `excludeDirs` | array<string> | 否 | 旧排除字段（兼容）；现改用 excludedDirNames/excludeDirs 追加语义 |
| `excludedDirNames` | array<string> | 否 | 追加的系统目录名黑名单（内置 8 项 + .Trash- 前缀始终生效） |
| `favicon` | string | 否 |  |
| `fsRoot` | string | 是 | 向后兼容：单根（取第一个根） |
| `fsRoots` | array<string> | 是 | 多根：全部允许的根（由配置 directories/fsRoot/env 推出） |
| `imagesPerRow` | number | 是 | 每行图片数（配置值或默认 20） |
| `brand` | → Brand | 是 |  |

> 该对象为**开放对象**（`additionalProperties: true`）：以上是已声明的已知字段，运行时可能带用户自定义键。

---

## POST /api/gallery

- 鉴权：`login`
- 说明：兼容别名（与 POST /api/lumigather 内部转调同一处理器、响应逐字段相同）。外部脚本 / 监控 / 未更新的旧部署仍在调，属过渡期兼容，新代码只用 /api/lumigather。

**请求体**

| 请求体字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `title` | string | 否 |  |
| `favicon` | string | 否 |  |
| `categories` | array<→ Category> | 否 |  |
| `directories` | array<→ Directory> | 否 |  |
| `excludeDirs` | array<string> | 否 |  |
| `fsRoot` | string | 否 |  |

> 请求体允许额外字段（契约 `additionalProperties: true`），以上为已知字段。

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `title` | string | 是 | 站点标题（可能为空串，前端回退 brand） |
| `categories` | array<→ Category> | 是 |  |
| `directories` | array<→ Directory> | 是 |  |
| `excludeDirs` | array<string> | 否 | 旧排除字段（兼容）；现改用 excludedDirNames/excludeDirs 追加语义 |
| `excludedDirNames` | array<string> | 否 | 追加的系统目录名黑名单（内置 8 项 + .Trash- 前缀始终生效） |
| `favicon` | string | 否 |  |
| `fsRoot` | string | 是 | 向后兼容：单根（取第一个根） |
| `fsRoots` | array<string> | 是 | 多根：全部允许的根（由配置 directories/fsRoot/env 推出） |
| `imagesPerRow` | number | 是 | 每行图片数（配置值或默认 20） |
| `brand` | → Brand | 是 |  |
| `ok` | boolean | 是 |  |

> 该对象为**开放对象**（`additionalProperties: true`）：以上是已声明的已知字段，运行时可能带用户自定义键。

### 401

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `error` | string | 是 | unauthorized（ctx.requireAuth 写出的未登录响应） |
| `needsLogin` | boolean | 是 |  |

---

## GET /api/index-cache

- 鉴权：`public`
- 说明：索引缓存统计（免鉴权：只含计数与上限，不含任何路径或条目内容）。用途：让调用方（含自动化巡检）直接读出「缓存是否真在生效」，不必用耗时间接推断。enabled=false 表示已用 LUMIGATHER_INDEX_CACHE=0 关闭，此时 hit/miss 不增长属正常现象。hitRate 是百分数（保留 1 位），分母 = hit + miss（stale 已计入 miss）。

**响应**

### 200

- 类型：`object`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ok` | boolean | 是 |  |
| `enabled` | boolean | 是 | 缓存是否启用（LUMIGATHER_INDEX_CACHE=0 时为 false） |
| `hit` | number | 是 |  |
| `miss` | number | 是 |  |
| `stale` | number | 是 |  |
| `evict` | number | 是 |  |
| `invalidate` | number | 是 |  |
| `entries` | number | 是 | 当前缓存条目数 |
| `bytes` | number | 是 | 当前缓存占用字节数 |
| `limitBytes` | number | 是 | 缓存上限字节数 |
| `hitRate` | number | 是 | 命中率百分数，保留 1 位；分母 = hit + miss |

---

## 共享结构（$defs）

### ImageItem

图片条目（索引/接口共用）。url 由 path 派生：'/api/media?file=' + encodeURIComponent(path)。width/height 可空（读不到尺寸）。注意：/api/images 非递归分支的条目**没有** width/height 字段（可缺省级字段）。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 是 | 文件名（不含目录） |
| `path` | string | 是 | 绝对路径 |
| `url` | string | 是 | 取图地址：/api/media?file=<encodeURIComponent(path)>（压缩包内图才是 /api/zip/img?…） |
| `size` | string | 是 | 人类可读大小（如 '1.2 MB'），不是字节数 |
| `modified` | string | 是 | ISO 8601 修改时间 |
| `width` | number?（可 null） | 否 | 像素宽；读不出尺寸时 null。非递归 /api/images 条目无此字段 |
| `height` | number?（可 null） | 否 | 像素高；同 width |

### DirNode

/api/images?recursive=true 的 dirs[] 节点（前端目录树/分组直接用它，不再从图片路径自行推导）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 是 | 目录名（末段） |
| `relPath` | string | 是 | 相对本次请求 path 的路径（不含 root 前缀） |
| `count` | number | 是 | 该目录（含子树）的图片数；此接口里**永不为负** |
| `mtime` | number | 是 | 该子树里最新图片的 mtime（ms） |
| `hasSub` | boolean | 是 | 是否还有更深层子目录 |

### SubdirNode

/api/dir 的 subdirs[] 节点。count/mtime/hasSub 在『无递归缓存回落单层扫描』时是占位：count=-1、mtime=0、hasSub=true。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 是 | 目录名（末段） |
| `relPath` | string | 是 | 相对 root 的路径 |
| `root` | string | 是 | 所属根（与请求的 root 一致） |
| `sig` | number | 是 | 目录 mtime 指纹（前端判断是否需要重拉） |
| `count` | number | 是 | 含子树图片数；**-1 表示未知**（单层扫描不知道深层，不是 0）；0 才是确定没有图。把 -1 当 0 会把有图目录误判成空目录 |
| `mtime` | number | 是 | 子树最新图片 mtime（ms）；未知时 0 |
| `hasSub` | boolean | 是 | 是否含更深层子目录；未知时 true（宁可按有处理，前端据此按需再拉） |
| `leafImages` | array<→ ImageItem> | 否 | 仅当无更深层子目录（hasSub=false）时附带的该目录直图；hasSub=true 时可能缺省 |

### Favorite

收藏记录。src 必须经规范化（绝对 URL 裁成 pathname+search；补前导 /）后再存/查重/删除；查重与删除都是对 src 字符串精确匹配。width/height 双来源：写入时客户端可带，服务端读不到会按 src 反解本地文件读文件头补齐——只读、内存缓存、**不回写数据文件**（GET 无写副作用）。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `src` | string | 是 | 规范化后的取图地址（/api/media?file=… 或压缩包内图地址） |
| `name` | string | 否 | 文件名（客户端提交才有） |
| `title` | string | 否 |  |
| `cat` | string | 否 | 收藏时所在分类名（写的是分类的 name，不是 label） |
| `dir` | string | 否 | 所在目录名 |
| `size` | string | 否 | 人类可读大小 |
| `root` | string | 否 | 所属根路径 |
| `width` | number?（可 null） | 否 | 像素宽（老记录可缺；GET 时按 src 反解补齐） |
| `height` | number?（可 null） | 否 | 像素高（同 width） |
| `addedAt` | number | 是 | 收藏时间（ms epoch） |

### Brand

品牌默认值（标题/图标为空时的兜底链：环境变量 → 项目根 .env → 清单 brand 段 → 内置默认，恒有值）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `title` | string | 是 |  |
| `logo` | string | 是 |  |
| `icon` | string | 是 |  |
| `displayTitle` | string | 是 |  |

### Category

分类定义（配置里的 categories[]）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 是 | 分类唯一标识（收藏 cat 写它，不是 label） |
| `label` | string | 否 | 展示名（可与 name 不同） |
| `color` | string | 否 |  |

### Directory

图片目录配置（directories[]）；未落在此清单下的路径不扫描、不建索引

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string | 是 | 绝对路径 |
| `category` | string | 是 | 归属分类 name |

### PublicConfig

站点配置公开形态：配置对象原样展开后补派生字段。凭据（passwordHash/passwordSalt、autoUpdate.githubToken）**按 key 递归剥离**，autoUpdate 只回 hasGithubToken 布尔。因会透传用户自定义键，故 additionalProperties:true；下面列出的键是确定的/已知的，做类型校验。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `title` | string | 是 | 站点标题（可能为空串，前端回退 brand） |
| `categories` | array<→ Category> | 是 |  |
| `directories` | array<→ Directory> | 是 |  |
| `excludeDirs` | array<string> | 否 | 旧排除字段（兼容）；现改用 excludedDirNames/excludeDirs 追加语义 |
| `excludedDirNames` | array<string> | 否 | 追加的系统目录名黑名单（内置 8 项 + .Trash- 前缀始终生效） |
| `favicon` | string | 否 |  |
| `fsRoot` | string | 是 | 向后兼容：单根（取第一个根） |
| `fsRoots` | array<string> | 是 | 多根：全部允许的根（由配置 directories/fsRoot/env 推出） |
| `imagesPerRow` | number | 是 | 每行图片数（配置值或默认 20） |
| `brand` | → Brand | 是 |  |

### SearchIndexImage

搜索返回行里 items 的图片项（索引落盘瘦身后的 5 字段：url/name/path 由 dir + rel 派生，不落盘）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `rel` | string | 是 | 相对所属目录的相对文件名 |
| `size` | string | 是 | 人类可读大小 |
| `modified` | string | 是 | ISO 8601 修改时间 |
| `width` | number?（可 null） | 是 |  |
| `height` | number?（可 null） | 是 |  |

### SearchIndexItem

索引条目里的一项：文件项 {t:'f', img} 或子目录项 {t:'d', name}

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `t` | string | 是 |  |
| `img` | → SearchIndexImage | 否 |  |
| `name` | string | 否 | 子目录名（t='d' 时） |

### SearchEntryLine

搜索响应的一行 = 索引里的目录条目原结构（不扁平化、不拆 items；只返回数据行，不返回索引 header 行）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `k` | string | 是 | 目录键（由绝对路径派生的 slug） |
| `dir` | string | 是 | 目录绝对路径 |
| `dirMtime` | number | 是 | 目录 mtime（ms） |
| `items` | array<→ SearchIndexItem> | 是 |  |

### AutoUpdateCheck

最近一次 GitHub 更新检查的结果（内存态；进程重启即 null）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `time` | number | 是 | 检查时间（ms epoch） |
| `result` | string | 是 | skip \| error \| baseline \| latest \| available \| applying \| updated（具体见 update/auto-update.js；available = 检测到新版本待应用，applying = 正在下载/应用） |
| `message` | string | 是 |  |
| `latestSha` | string | 否 | 仅 baseline/latest/available/applying/updated 时带 |
| `latestCommitDate` | string | 否 | 仅 baseline/latest/available/applying/updated 时带 |

### AutoUpdateStatus

自动更新运行状态（enabled/mode 由当前活跃的 watcher/定时器推导，不是直接读配置）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `enabled` | boolean | 是 |  |
| `mode` | string | 是 | none = 当前没有在跑的监控 |
| `restarting` | boolean | 是 |  |
| `hasDebounce` | boolean | 是 | true = 2 秒防抖窗口内（多次变更只重启一次） |
| `lastSha` | string | 是 | 上次应用到的 sha（读项目根 .auto-update-state.json；未应用过为空串） |
| `lastCommitDate` | string | 是 |  |
| `lastUpdatedAt` | number | 是 |  |
| `lastCheck` | → AutoUpdateCheck（可 null） | 是 |  |

