// JSON → 模型的映射层。只做"取值 + 兜默认值"，不含任何业务判断。
//
// 用 Kuikly core 自带的 JSONObject 而不是引入 kotlinx.serialization：core 的 Android 实现
// 底层就是 Kotlin LinkedHashMap + 自带 JSONTokener（不是 org.json），所以在普通 JVM 单测里
// 能直接跑（org.json 在 android.jar 里是抛 "not mocked" 的桩）。于是解析逻辑可离线覆盖，
// 也不必为一个 JSON 解析引入编译器插件。
//
// 每个字段都用 optXxx(name, default)：后端存在缺字段的降级响应，缺字段要变成"空值"，
// 而不是 JSONException。

package com.eightfs.lumigather.data

import com.tencent.kuikly.core.nvi.serialization.json.JSONArray
import com.tencent.kuikly.core.nvi.serialization.json.JSONObject

// 后端字段名集中定义：同一批字段名在多个解析函数里复用，写错一处就会静默变成默认值
// （比如把 returned 拼成 returns，永远是 0，分页会一直以为到底了），集中定义便于核对。
private object Field {
    const val TITLE = "title"
    const val FS_ROOT = "fsRoot"
    const val FS_ROOTS = "fsRoots"
    const val IMAGES_PER_ROW = "imagesPerRow"
    const val CATEGORIES = "categories"
    const val DIRECTORIES = "directories"

    const val NAME = "name"
    const val LABEL = "label"
    const val COLOR = "color"
    const val CATEGORY = "category"

    const val PATH = "path"
    const val ROOT = "root"
    const val ITEMS = "items"
    const val LIMIT = "limit"
    const val CLAMPED = "clamped"
    const val CAN_UP = "canUp"

    const val RECURSIVE = "recursive"
    const val COUNT = "count"
    const val TOTAL = "total"
    const val OFFSET = "offset"
    const val RETURNED = "returned"
    const val IMAGES = "images"
    const val URL = "url"
    const val SIZE = "size"
    const val MODIFIED = "modified"

    const val OK = "ok"
    const val NEEDS_SETUP = "needsSetup"
    const val NEEDS_AUTH = "needsAuth"
    const val AUTHED = "authed"
    const val PORT = "port"
    const val UPTIME_SEC = "uptimeSec"
    const val VERSION = "version"

    // 后端在部分失败路径上会回 {"error": "..."}，见 ApiClient 的 200 包装错误处理。
    const val ERROR = "error"

    // 登录响应：{ok, token, cookieName, noPassword?, message?}
    const val TOKEN = "token"
    const val COOKIE_NAME = "cookieName"
    const val NO_PASSWORD = "noPassword"
    const val MESSAGE = "message"

    // 收藏 / 游客上传：条目字段 + 写操作的响应包装（TITLE / NAME / SIZE / URL / ROOT 复用上面的定义）
    const val SRC = "src"
    const val CAT = "cat"
    const val DIR = "dir"
    const val ADDED_AT = "addedAt"
    const val ALREADY_EXISTS = "alreadyExists"
    const val FAVORITES = "favorites"
    const val ID = "id"

    // 压缩包扫描：{ok, zips:[{path,name,images,hasIni,speed}]}
    const val ZIPS = "zips"
    const val HAS_INI = "hasIni"
    const val SPEED = "speed"
    const val GIF_URL = "gifUrl"
    const val WIDTH = "width"
    const val HEIGHT = "height"
}

internal fun parseSiteConfig(json: JSONObject): SiteConfig = SiteConfig(
    title = json.optString(Field.TITLE, ""),
    fsRoot = json.optString(Field.FS_ROOT, ""),
    fsRoots = json.optJSONArray(Field.FS_ROOTS).toStringList(),
    imagesPerRow = json.optInt(Field.IMAGES_PER_ROW, DEFAULT_PAGE_SIZE),
    categories = json.optJSONArray(Field.CATEGORIES).mapObjects(::parseCategory),
    directories = json.optJSONArray(Field.DIRECTORIES).mapObjects(::parseDirectoryRef)
)

private fun parseCategory(json: JSONObject): Category = Category(
    name = json.optString(Field.NAME, ""),
    // label 缺省时回退成 name：UI 一律读 label，不必自己判空。
    label = json.optString(Field.LABEL, "").ifBlank { json.optString(Field.NAME, "") },
    color = json.optString(Field.COLOR, "")
)

private fun parseDirectoryRef(json: JSONObject): DirectoryRef = DirectoryRef(
    path = json.optString(Field.PATH, ""),
    category = json.optString(Field.CATEGORY, "")
)


internal fun parsePagedImages(json: JSONObject): PagedImages = PagedImages(
    path = json.optString(Field.PATH, ""),
    root = json.optString(Field.ROOT, ""),
    // 递归开关缺省按 true：本 App 一律按分类递归取图，默认值与调用方保持一致。
    recursive = json.optBoolean(Field.RECURSIVE, true),
    count = json.optInt(Field.COUNT, 0),
    total = json.optInt(Field.TOTAL, 0),
    offset = json.optInt(Field.OFFSET, 0),
    limit = json.optInt(Field.LIMIT, DEFAULT_PAGE_SIZE),
    returned = json.optInt(Field.RETURNED, 0),
    images = json.optJSONArray(Field.IMAGES).mapObjects(::parseImageItem)
)

private fun parseImageItem(json: JSONObject): ImageItem = ImageItem(
    name = json.optString(Field.NAME, ""),
    path = json.optString(Field.PATH, ""),
    relativeUrl = json.optString(Field.URL, ""),
    sizeText = json.optString(Field.SIZE, ""),
    modifiedIso = json.optString(Field.MODIFIED, ""),
    // 服务端对坏图/不支持格式给 null；这里把"缺失"与"≤0"都归一成 null，
    // 让下游只有一个判据（比例计算里再兜一次底）
    width = json.optInt(Field.WIDTH, 0).takeIf { it > 0 },
    height = json.optInt(Field.HEIGHT, 0).takeIf { it > 0 },
)

internal fun parseServerStatus(json: JSONObject): ServerStatus = ServerStatus(
    ok = json.optBoolean(Field.OK, false),
    needsSetup = json.optBoolean(Field.NEEDS_SETUP, false),
    needsAuth = json.optBoolean(Field.NEEDS_AUTH, false),
    authed = json.optBoolean(Field.AUTHED, false),
    port = json.optInt(Field.PORT, 0),
    uptimeSec = json.optLong(Field.UPTIME_SEC, 0L),
    version = json.optString(Field.VERSION, "")
)

// 顶层 {"error": "..."} 的抽取：失败路径也要能拿到服务端给的原因（如 ENOENT 原文）供日志。
internal fun extractServerError(json: JSONObject): String = json.optString(Field.ERROR, "")

/**
 * 收藏条目 → 模型。`src` 在解析处就规范化：比对与去重全靠它，保留原始写法会让
 * "http://host:port/api/media?..." 与 "/api/media?..." 被当成两张图。
 */
internal fun parseFavoriteEntry(json: JSONObject): FavoriteEntry = FavoriteEntry(
    src = json.optString(Field.SRC, ""),
    name = json.optString(Field.NAME, ""),
    title = json.optString(Field.TITLE, ""),
    cat = json.optString(Field.CAT, ""),
    dir = json.optString(Field.DIR, ""),
    size = json.optString(Field.SIZE, ""),
    root = json.optString(Field.ROOT, ""),
    addedAt = json.optLong(Field.ADDED_AT, 0L),
    // 服务端在列表响应里补齐的尺寸（收藏 json 里没有这两个字段）；
    // 缺失/≤0 一律归一成 null，与图片条目的判据保持一致
    width = json.optInt(Field.WIDTH, 0).takeIf { it > 0 },
    height = json.optInt(Field.HEIGHT, 0).takeIf { it > 0 },
)

/** 游客上传条目 → 模型。同样规范化 src（服务端下发的是 /uploads/xxx 相对地址）。 */
internal fun parseUploadedEntry(json: JSONObject): UploadedEntry = UploadedEntry(
    id = json.optString(Field.ID, ""),
    src = json.optString(Field.SRC, ""),
    width = json.optInt(Field.WIDTH, 0).takeIf { it > 0 },
    height = json.optInt(Field.HEIGHT, 0).takeIf { it > 0 },
    url = json.optString(Field.URL, ""),
    name = json.optString(Field.NAME, ""),
    title = json.optString(Field.TITLE, ""),
)

/**
 * 添加收藏的响应：`{ok, alreadyExists?, favorites:[...]}`。
 *
 * 两个分支都要读 favorites：服务端在"已存在"时同样回传完整列表，
 * 客户端直接用它替换本地列表，比再加一次 GET 省一个来回。
 */
internal fun parseFavoriteMutation(json: JSONObject): FavoriteMutation = FavoriteMutation(
    alreadyExists = json.optBoolean(Field.ALREADY_EXISTS, false),
    favorites = json.optJSONArray(Field.FAVORITES).mapFavoriteEntries(),
)

/**
 * 压缩包扫描结果（`{ok:true, zips:[...]}`）→ 模型列表。
 *
 * images 是对象数组（`{name,size}`，服务端 `server/lib/archive.js:203` 的 `{ name, size }`），
 * 名字是包内相对路径（可含子目录），拼 URL 时才编码 —— 在解析阶段编码会让名字与包内真实条目对不上。
 * speed 只有 hasIni 时服务端才给，缺字段必须是 null 而不是 0.0（0 会让界面显示"倍速 0"）。
 */
internal fun parseArchiveList(json: JSONObject): List<ArchiveEntry> {
    val array = json.optJSONArray(Field.ZIPS) ?: return emptyList()
    val result = ArrayList<ArchiveEntry>(array.length())
    for (index in 0 until array.length()) {
        val item = array.optJSONObject(index) ?: continue
        result.add(
            ArchiveEntry(
                path = item.optString(Field.PATH, ""),
                name = item.optString(Field.NAME, ""),
                // 服务端的 images 是**对象数组**（{name,size}，见 server/lib/archive.js:203），
                // 不是字符串数组：按 optString 解析会得到一串空串，拼出的 /api/zip/img?file=
                // 全空 → 服务端 400 → 包内图全部"无法加载"。这里必须按对象解析。
                images = item.optJSONArray(Field.IMAGES).mapObjects(::parseArchiveImage),
                hasIni = item.optBoolean(Field.HAS_INI, false),
                speed = if (item.has(Field.SPEED)) item.optDouble(Field.SPEED) else null,
                // 服务端"不能合成"给的是 JSON null；而 optString 走 JSON.toString(null)，
                // 很可能得到字面串 "null"。解析处就把它归一成 Kotlin null，
                // 否则下游会把 "null" 当地址拼进 URL（表现为一张永远加载失败的图）。
                gifUrl = item.optString(Field.GIF_URL, "").takeIf { url ->
                    url.isNotBlank() && !url.equals(JSON_NULL_LITERAL, ignoreCase = true)
                },
            ),
        )
    }
    return result
}

// 包内一张图：{ name, size }。name 原样保留（未编码的包内相对路径）；
// size 是**数字字节数**（图片列表里的 size 是字符串 "1.0 KB"，两者同名不同型，别混用）
internal fun parseArchiveImage(json: JSONObject): ArchiveImage = ArchiveImage(
    name = json.optString(Field.NAME, ""),
    sizeBytes = json.optLong(Field.SIZE, 0L),
)

// 写操作响应里的 favorites 数组。ApiClient 需要它但 Field 是文件私有的，
// 所以在这里给一个小出口，而不是把 Field 提升为 internal（那会让字段名常量四处可用）。
internal fun parseFavoritesField(json: JSONObject): List<FavoriteEntry> =
    json.optJSONArray(Field.FAVORITES).mapFavoriteEntries()

// 收藏数组（GET 的裸数组，或写操作响应里的 favorites 字段）
// 供 `/api/dir` 的 images / leafImages 复用同一份 ImageItem 解析（两处结构完全一致）
internal fun JSONArray?.mapImageItems(): List<ImageItem> = mapObjects(::parseImageItem)

internal fun JSONArray?.mapFavoriteEntries(): List<FavoriteEntry> = mapObjects(::parseFavoriteEntry)

// 游客上传数组（GET /api/uploaded 的裸数组）
internal fun JSONArray?.mapUploadedEntries(): List<UploadedEntry> = mapObjects(::parseUploadedEntry)

/**
 * 登录响应 → 会话模型。
 *
 * [remember] 取的是"这次请求带的参数"而不是响应字段：服务端不回显它，
 * 而客户端的有效期推算必须与这次请求一致（勾了就 30 天、没勾就 3 天）。
 */
internal fun parseLoginSession(json: JSONObject, remember: Boolean): LoginSession = LoginSession(
    token = json.optString(Field.TOKEN, ""),
    cookieName = json.optString(Field.COOKIE_NAME, ""),
    noPassword = json.optBoolean(Field.NO_PASSWORD, false),
    message = json.optString(Field.MESSAGE, ""),
    remember = remember,
)

// 数组缺失（null）时返回空列表：降级响应里整个数组都可能不存在。
private fun JSONArray?.toStringList(): List<String> {
    if (this == null) return emptyList()
    val result = ArrayList<String>(length())
    for (index in 0 until length()) {
        result.add(optString(index, "") ?: "")
    }
    return result
}

// 对象数组映射：跳过非对象元素（脏数据不该让整页解析失败）。
private fun <T> JSONArray?.mapObjects(transform: (JSONObject) -> T): List<T> {
    if (this == null) return emptyList()
    val result = ArrayList<T>(length())
    for (index in 0 until length()) {
        val element = optJSONObject(index) ?: continue
        result.add(transform(element))
    }
    return result
}

// /api/dir 的响应字段（与后端逐字一致；subdirs 里的 relPath 是相对分类根的路径）
private const val DIR_FIELD_SUBDIRS = "subdirs"
private const val DIR_FIELD_REL_PATH = "relPath"
private const val DIR_FIELD_HAS_SUB = "hasSub"
private const val DIR_FIELD_LEAF_IMAGES = "leafImages"
private const val DIR_FIELD_MTIME = "mtime"
private const val DIR_FIELD_SIG = "sig"

// JSON null 经 optString 后可能变成这个字面串：解析"可选地址"时必须把它当"没有"
private const val JSON_NULL_LITERAL = "null"

/**
 * `/api/dir` 响应 → 模型。
 *
 * count 的三种语义原样保留（>0 已知 / 0 确定无图 / <0 未知），**解析层不做任何过滤**：
 * 过滤属于展示决策，放在状态层一次判定，避免"这里当 0、那里当未知"的不一致。
 */
internal fun parseDirPage(json: JSONObject): DirPage = DirPage(
    root = json.optString(Field.ROOT, ""),
    path = json.optString(Field.PATH, ""),
    images = json.optJSONArray(Field.IMAGES).mapImageItems(),
    sig = json.optDouble(DIR_FIELD_SIG, 0.0),
    subdirs = json.optJSONArray(DIR_FIELD_SUBDIRS).let { array ->
        if (array == null) {
            emptyList()
        } else {
            (0 until array.length()).mapNotNull { index ->
                array.optJSONObject(index)?.let { subdir ->
                    DirSubdir(
                        name = subdir.optString(Field.NAME, ""),
                        relPath = subdir.optString(DIR_FIELD_REL_PATH, ""),
                        count = subdir.optInt(Field.COUNT, 0),
                        hasSub = subdir.optBoolean(DIR_FIELD_HAS_SUB, false),
                        mtime = subdir.optLong(DIR_FIELD_MTIME, 0L),
                        leafImages = subdir.optJSONArray(DIR_FIELD_LEAF_IMAGES).mapImageItems(),
                    )
                }
            }
        }
    },
)

/** 解析 /api/host。缺字段一律给空串，不让解析失败 —— 主机名只是锦上添花的信息。 */
internal fun parseHostInfo(json: JSONObject): HostInfo = HostInfo(
    hostname = json.optString("hostname", ""),
    platform = json.optString("platform", ""),
    version = json.optString("version", ""),
    ip = json.optString("ip", ""),
)
