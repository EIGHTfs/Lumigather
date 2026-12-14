// 页面状态与它的唯一修改者。
//
// 分工：这个文件只管"状态长什么样"和"数据怎么装进状态"，一行布局都不写；
// main/ 与 sidebar/ 与 settings/ 下的文件只管"状态怎么画"，一行业务判断都不写。
//
// 地址来源的变化（T8）：从前是宿主通过 pageData 传进来，现在改成"启动时从持久化读取"。
// 读取顺序是硬约定：**已保存的地址 > 没有就进设置态**，不存在任何硬编码兜底地址 ——
// 有兜底的话用户永远发现不了自己没配过，出了问题也只会怀疑"服务端坏了"。

package ui.screens.state

import androidx.compose.runtime.mutableStateOf
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.ApiError
import com.eightfs.lumigather.data.ArchiveEntry
import com.eightfs.lumigather.data.AppUpdateClient
import com.eightfs.lumigather.data.AppUpdatePlatform
import com.eightfs.lumigather.data.AuthTokenStore
import com.eightfs.lumigather.data.CategoryView
import com.eightfs.lumigather.data.CategoryCountStore
import com.eightfs.lumigather.data.CountState
import com.eightfs.lumigather.data.SidebarEntryId
import com.eightfs.lumigather.data.DirMemoryStore
import com.eightfs.lumigather.data.relativePath
import com.eightfs.lumigather.data.SearchHit
import com.eightfs.lumigather.data.ApiResult
import com.eightfs.lumigather.data.HostInfo
import com.eightfs.lumigather.data.DetailSubdir
import com.eightfs.lumigather.data.DetailSubdirs
import com.eightfs.lumigather.data.SubdirState
import com.eightfs.lumigather.data.folderSubdirCountText
import com.eightfs.lumigather.data.toggleCollapsedGroup
import com.eightfs.lumigather.data.SortField
import com.eightfs.lumigather.data.SortOrder
import com.eightfs.lumigather.data.SortSpec
import com.eightfs.lumigather.data.arrangeEntries
import com.eightfs.lumigather.data.ValidationIssue
import com.eightfs.lumigather.data.ImageItem
import com.eightfs.lumigather.data.LumigatherRepository
import com.eightfs.lumigather.data.MediaSrc
import com.eightfs.lumigather.data.createAppUpdatePlatform
import com.eightfs.lumigather.data.createCategoryCountStore
import com.eightfs.lumigather.data.createDirMemoryStore
import com.eightfs.lumigather.data.currentEpochMillis
import ui.screens.createDefaultHttpTransport
import ui.screens.download.ImageDownloader
import ui.screens.settings.ServerAddressRules
import ui.screens.settings.ServerAddressStore
import ui.components.TopBarContent
import ui.components.countSubtitle

/** 测试连接的四种结局。Testing 与 Idle 分开，是为了让按钮能在进行中禁用并可读地显示"连接中"。 */
sealed class ConnectionTestState {
    data object Idle : ConnectionTestState()
    data object Testing : ConnectionTestState()
    data class Success(val version: String) : ConnectionTestState()
    data class Failure(val message: String) : ConnectionTestState()
}

/**
 * 下载到相册的四种状态。
 *
 * 为什么成功也要带 message：三种"成功"对用户的意义不同 —— 新存了一份、相册里本来就有、
 * 刚被系统拦下来一次又重试成功。只显示一个对勾会让用户搞不清相册里到底有几份。
 */
sealed class DownloadUiState {
    data object Idle : DownloadUiState()
    data object Downloading : DownloadUiState()
    data class Done(val message: String) : DownloadUiState()
    data class Failed(val message: String) : DownloadUiState()
}

/**
 * 登录弹层的状态。
 *
 * [Failed] 带的是**后端原文**（例如「密码错误」）：用户要看到的是"为什么不行"，
 * 而不是我们翻译过一遍的笼统话术。拿不到后端文案时由状态层兜一句可操作的提示。
 */
sealed class LoginUiState {
    data object Idle : LoginUiState()
    data object Submitting : LoginUiState()
    data class Failed(val message: String) : LoginUiState()
}

/**
 * 改密码表单的局部状态。
 *
 * 单独一套而不是复用 [LoginUiState]：登录失败要冷却防穷举，改密不需要；
 * 而改密成功后表单要一直显示"已修改"直到用户关掉，登录是"成功即关弹层"。
 *
 * 失败文案一律是**服务端原文**（`密码至少 4 位` / `旧密码错误`）或网络层的可读原因 ——
 * 客户端不自己编规则文案，也不往全局 [HomeUiState.actionHint] 里写（那会被别的动作覆盖）。
 */
sealed class ChangePasswordUiState {
    data object Idle : ChangePasswordUiState()
    data object Submitting : ChangePasswordUiState()
    data object Done : ChangePasswordUiState()
    data class Failed(val message: String) : ChangePasswordUiState()
}

/**
 * 本地登录态。
 *
 * [expiresAtEpochMs] 是客户端按服务端 TTL 推算的到期时刻；为 0 表示未登录。
 * [noPassword] 记录"这台服务器还没设密码"，用来提示用户尽快设置（服务端会一直放行）。
 */
data class AuthUiState(
    val loggedIn: Boolean = false,
    val rememberDevice: Boolean = true,
    val expiresAtEpochMs: Long = 0L,
    val noPassword: Boolean = false,
)

/**
 * 当前"在看什么"：某个游戏分类 / 收藏 / 游客上传。
 *
 * 为什么是**一个值**而不是「视图类型 + 选中分类」两个字段：
 * 两个字段要靠人工保持同步，任何一条切换路径漏改一处，界面就会停在
 * 「视图是收藏、分类是刚点的那个」这种半状态（实测过的 bug：选中收藏后点分类切不过去）。
 * 单值模型下一个变量只能是一个值，互斥天然成立，不存在"记得同时改"这回事。
 *
 * 刻意不设 All 变体：本项目左栏没有"全部概览"入口，任何时候总有一个具体内容在看；
 * 再加一个 All 就又多出一个需要与"选中分类"对齐的第三态，等于把问题搬回去。
 */
sealed interface ContentFilter {
    data class Category(val name: String) : ContentFilter
    data object Favorites : ContentFilter
    data object Guest : ContentFilter
    /** 内容搜索视图（回车触发；与左侧栏的输入过滤是两件事）。 */
    data object Search : ContentFilter
}

/**
 * 网格里的一个条目：图 / 文件夹 / 压缩包。
 *
 * 为什么要这层抽象：网格内容的消费方（渲染、空态判断、点当前项判重）只关心"有多少条目"，
 * 不关心它是图还是目录还是包。抽成同质条目后，新增"文件夹"和"压缩包"只改产出侧（状态层）
 * 与渲染侧的一个 when，而不是在十几处判断"这一项是不是目录"。
 */
sealed interface GridEntry {
    /**
     * 一张图：本层直接含的图 / 叶子目录摊开的图 / **压缩包里的图**，UI 不需要区分来源。
     *
     * 压缩包不做成单独的条目类型：包内图与目录图在服务端都是"一张图片地址"
     * （`/api/zip/img?path=&file=`），客户端没有任何理由把它们分开渲染。
     */
    /**
     * 一张图片（本层直放，或从"无子目录的叶子目录"里摊平出来的）。
     *
     * @param ownerDir 该图片所属的子目录名（摊平图）；本层直放的图为 null。
     *   用它而不是从 `item.path` 推：path 的语义在各来源并不统一
     *   （目录直图是绝对路径、收藏图是「目录/文件名」、压缩包内图又是包内条目），
     *   靠字符串解析分组会在换一种来源时静默分错。
     */
    data class Picture(
        val item: ImageItem,
        val ownerDir: String? = null,
        // 叶子目录的修改时间：分组头显示与"按时间排序"都要用（0 表示未知）
        val ownerMtime: Long = 0L,
    ) : GridEntry

    /** 一个还有子目录的文件夹（count < 0 表示张数未知，界面显示「目录」）。 */
    data class Folder(
        val name: String,
        val path: String,
        val count: Int,
        // 修改时间（毫秒）。后端 subdirs 一直有这个字段，只是之前没往 UI 传 ——
        // 排序要按时间就必须带上它；带默认值让现有构造点（测试里那些）不用改。
        val mtime: Long = 0L,
        // 是否有子目录（后端 subdirs.hasSub）。注意它只表示**有无**，不含数量 ——
        // 后端没给子目录数量，面板文案也不能编一个。
        val hasSub: Boolean = false,
    ) : GridEntry
}

/**
 * 整屏的完整状态。任何时刻界面都是它的一个纯函数。
 *
 * 三个错误字段刻意分开（[categoryError] / [pageError] / 分类项里的 countState）：
 * 分类列表拉不到、某一页图片拉不到、某个分类的张数统计失败，是三件不同的坏事，
 * 用户该看到的提示与重试入口也不同，混成一个 error 就没法区别对待。
 */
data class HomeUiState(
    val serverTitle: String = "",
    val serverVersion: String = "",
    val online: Boolean = false,
    val categories: List<CategoryView> = emptyList(),
    // 唯一的内容筛选值。初始 Category("") = "分类还没加载出来"，由浏览子状态机在
    // 拉到分类后立刻换成第一个分类的名字
    val filter: ContentFilter = ContentFilter.Category(""),
    val images: List<ImageItem> = emptyList(),
    val isLoadingCategories: Boolean = true,
    // 首页第一页：只有它的转圈要占满内容区，翻页的转圈只出现在网格尾部
    val isLoadingPage: Boolean = false,
    val isLoadingMore: Boolean = false,
    val categoryError: ApiError? = null,
    val pageError: ApiError? = null,
    val loadedCount: Int = 0,
    val totalCount: Int = 0,
    val hasMore: Boolean = false,
    // ---- 文件夹层级浏览 ----
    // 当前这一层由 /api/dir 产出的条目（图 + 子目录）。**目录栈不在这里**：
    // 栈只在浏览子状态机内部，界面只拿到渲染所需的条目与面包屑文本
    val dirEntries: List<GridEntry> = emptyList(),
    // 面包屑：第一段恒为分类名，之后每段对应一层目录。点第 i 段 = 跳回第 i 层
    val breadcrumbs: List<String> = emptyList(),
    // 能否返回上级（根目录为 false）。/api/dir 不返回 canUp，由栈深度决定
    val canGoUp: Boolean = false,
    // 当前目录里所有压缩包的包内图片，已摊平成普通图片条目。
    // 不做"打开压缩包"这层概念：/api/zip/scan 只扫当前层，包内图直接进网格即可
    val archiveImages: List<ImageItem> = emptyList(),
    // 当前放大的那张图。key = 图片的绝对地址（不是文件名）：叶子目录摊平后同一层
    // 可能出现同名文件，绝对地址才唯一；收藏/游客视图也天然有它，一套 key 通吃
    val expandedEntryKey: String? = null,
    val leftSidebarOpen: Boolean = false,
    val rightSidebarOpen: Boolean = false,
    val selectedImage: ImageItem? = null,
    // 右侧栏显示的是文件夹时的条目。与 [selectedImage] 互斥（同一时刻只有一个是非空），
    // 侧栏据此判断该渲染图片面板还是文件夹面板。
    val selectedFolder: GridEntry.Folder? = null,
    // 文件夹详情里的子目录区。null = 没声明（无子目录/未加载）；由 openFolder 置 Loading 后异步填入。
    val selectedFolderSubdirs: DetailSubdirs? = null,
    val searchQuery: String = "",
    // 搜索命中的目录。null = 还没搜过（不显示「搜索」入口）；空列表 = 搜过但没结果（显示空态）。
    val searchResult: List<SearchHit>? = null,
    val isSearching: Boolean = false,
    val searchError: String? = null,
    // ---- 服务器地址设置 ----
    // 是否停在设置界面。未配置地址时它为 true，这是冷启动的第一屏。
    val settingsOpen: Boolean = false,
    // 设置界面的输入草稿。与"已保存地址"分开：用户可能改了又取消。
    // 地址栏是三段式编辑的：协议 / 主机 / 端口。三者是真源，
    // addressDraft 由它们拼出来（存储格式仍然是完整 URL，消费方不受影响）
    val addressScheme: String = ServerAddressRules.SCHEME_HTTP,
    val addressHost: String = "",
    val addressPort: String = ServerAddressRules.PORT_DEFAULT,
    // 已存地址里带的子路径：只用于识别"存了个连不上的地址"，用户一编辑就丢弃
    val addressPath: String = "",
    val addressDraft: String = "",
    // 输入校验/保存提示（中文，可直接上屏）
    val addressError: String? = null,
    // 测试连接的结论
    val testState: ConnectionTestState = ConnectionTestState.Idle,
    // 是否已有可用配置。决定设置界面要不要给"返回"入口 —— 没配过就没有可返回的地方。
    val hasSavedAddress: Boolean = false,
    // ---- 详情栏动作 ----
    // 下载到相册的进度/结果
    val downloadState: DownloadUiState = DownloadUiState.Idle,
    // 占位功能（收藏）的提示。与 downloadState 分开：收藏按设计就是不落地的，
    // 把它混进下载状态会让"下载失败"和"需要登录"共用一条通道，将来接入登录时更难拆。
    val actionHint: String? = null,
    // ---- 登录（登录底座）----
    val auth: AuthUiState = AuthUiState(),
    val loginSheetOpen: Boolean = false,
    val loginPassword: String = "",
    // 「记住此设备」默认勾选：与网页版登录弹窗一致，也是绝大多数用户想要的
    val loginRemember: Boolean = true,
    val loginState: LoginUiState = LoginUiState.Idle,
    // 失败后的冷却期（后端没有失败限流，前端用这个挡住连点）
    val loginBlocked: Boolean = false,
    // ---- 改密码（表单在设置页的账号区里打开）----
    val changePasswordOpen: Boolean = false,
    val changePasswordOld: String = "",
    val changePasswordNew: String = "",
    val changePasswordConfirm: String = "",
    val changePasswordState: ChangePasswordUiState = ChangePasswordUiState.Idle,
    // ---- 分类编辑（左栏长按）----
    val categoryEditOpen: Boolean = false,
    // 目标分类的 name：定位用，**永不改**（directories[].category 指向它）
    val categoryEditName: String = "",
    val categoryEditLabel: String = "",
    val categoryEditColor: String = "",
    val categoryEditState: CategoryEditUiState = CategoryEditUiState.Idle,
    // 网格排序（纯客户端）。默认名称升序，与网页端一致
    val sortSpec: SortSpec = SortSpec(SortField.Name, SortOrder.Asc),
    // 已折叠的分组（key = 分组所属目录名）。只在本次运行内有效、不落盘：
    // 折叠是临时浏览动作，重启后恢复全展开更符合直觉。
    val collapsedGroups: Set<String> = emptySet(),
    // 服务器自述（主机名等）。null = 还没拿到 —— 界面按"不显示主机名行"处理，
    // 不写 unknown 之类的占位。
    val hostInfo: HostInfo? = null,
    // 到服务器的往返毫秒。null = 没量到 —— 只显示"在线"，不报 0ms。
    val latencyMs: Long? = null,
    // ---- 收藏 / 游客数据（展示哪一套由 filter 决定，不另设开关）----
    val favoriteImages: List<ImageItem> = emptyList(),
    // 收藏条目的规范化 src 集合：判断"当前这张图收没收藏"用它（O(1)，且不依赖列表顺序）
    val favoriteSrcs: Set<String> = emptySet(),
    val guestImages: List<ImageItem> = emptyList(),
    // 收藏 / 游客的张数：列表还没拉回来时先显示上次缓存的值，拉回来后用列表长度覆盖
    val favoriteCount: Int = 0,
    val guestCount: Int = 0,
    val favoritesLoading: Boolean = false,
    val guestLoading: Boolean = false,
    // 正在添加/移除的那条 src（非空 = 操作中 → 按钮禁用，防连点）
    val favoriteActionSrc: String = "",
    // ---- 压缩包 / 序列帧：属于"当前目录内容"，不是独立视图 ----
    // 扫描的是哪个目录（= 当前分类的 rootPath）；换目录/换服务器都要清
    val archiveDir: String = "",
    val archives: List<ArchiveEntry> = emptyList(),
    val archivesLoading: Boolean = false,
    // 扫描失败的原因（独立字段，不占用那一行全局提示）：扫包是次要功能，
    // 它失败绝不能盖掉"登录已过期""下载失败"这类更重要、且与用户当前动作直接相关的提示
    val archiveScanError: String? = null,
    // ---- 应用更新（与服务器无关：走 GitHub Releases，未登录也能查）----
    // 失败/需授权都在这一个字段里，刻意不写 actionHint：检查更新是次要动作，
    // 它的失败不能盖掉「登录已过期」这类与用户当前操作直接相关的提示
    val update: UpdateUiState = UpdateUiState.Idle,
    // 当前安装的版本名（启动时读一次；取不到就是空串，界面显示"版本未知"）
    val localVersionName: String = "",
) {
    // 左侧栏的可见分类：搜索框有内容时按展示名过滤，空查询不过滤。
    val visibleCategories: List<CategoryView>
        get() {
            val keyword = searchQuery.trim()
            if (keyword.isEmpty()) return categories
            return categories.filter { it.label.contains(keyword, ignoreCase = true) }
        }

    /**
     * 左侧栏的全部条目：虚拟视图（收藏 / 游客 / 搜索）在前，真实分类在后。
     *
     * 两者统一成 [SidebarEntry]：同一套渲染、同一套缓存键（[SidebarEntryId]）。
     * 所以给条目加字段时，真实分类与虚拟视图会一起生效，不会再只改到分类那一路。
     */
    val sidebarEntries: List<SidebarEntry>
        get() = buildList {
            add(
                SidebarEntry(
                    id = SidebarEntryId.FAVORITES,
                    label = "收藏",
                    count = favoriteCount,
                    countState = CountState.READY,
                    selected = filter == ContentFilter.Favorites,
                    leading = SidebarLeading.Heart,
                    filter = ContentFilter.Favorites,
                ),
            )
            add(
                SidebarEntry(
                    id = SidebarEntryId.GUEST,
                    label = "游客",
                    count = guestCount,
                    countState = CountState.READY,
                    selected = filter == ContentFilter.Guest,
                    leading = SidebarLeading.Guest,
                    filter = ContentFilter.Guest,
                ),
            )
            // 只有搜过才出现：null（没搜过）与空列表（搜过没结果）语义不同
            searchResult?.let { result ->
                add(
                    SidebarEntry(
                        id = SidebarEntryId.SEARCH,
                        label = "搜索",
                        count = result.size,
                        countState = CountState.READY,
                        selected = filter == ContentFilter.Search,
                        leading = SidebarLeading.Search,
                        filter = ContentFilter.Search,
                    ),
                )
            }
            visibleCategories.forEach { category ->
                add(
                    SidebarEntry(
                        id = SidebarEntryId.category(category.name),
                        label = category.label.ifBlank { category.name },
                        count = category.imageCount,
                        countState = category.countState,
                        selected = filter == ContentFilter.Category(category.name),
                        leading = SidebarLeading.Swatch(category.color),
                        filter = ContentFilter.Category(category.name),
                        editable = true,
                    ),
                )
            }
        }

    /**
     * 当前选中的分类名（筛选值不是分类时给 null）。
     *
     * 这是"分类"这个概念在状态里的**唯一出口**：分页、顶栏标题、切分类的判重都从这里取名，
     * 不再有第二个字段可以与之不一致。
     */
    val currentCategoryName: String?
        get() = (filter as? ContentFilter.Category)?.name?.takeIf { it.isNotEmpty() }

    /**
     * 顶栏要显示的内容。
     *
     * **顶栏显示什么由这里决定，不由渲染层判断** —— 想显示站点就注册站点、想显示仓库名就注册仓库名。
     * `subtitle` 为 null 表示第二行整行不渲染（连间距都不留）。
     */
    val topBarContent: TopBarContent
        get() = when (filter) {
            is ContentFilter.Category -> {
                val category = selectedCategoryView
                TopBarContent(
                    title = category?.label?.ifBlank { category.name } ?: "",
                    // 数量未获取就不给副标题：顶栏只有两行，占位比空着更干扰
                    subtitle = category?.let { countSubtitle(it.imageCount, it.countState) },
                )
            }

            ContentFilter.Favorites -> TopBarContent(
                title = "收藏",
                subtitle = if (favoriteCount == 0) null else "$favoriteCount 张",
            )

            ContentFilter.Guest -> TopBarContent(
                title = "游客",
                subtitle = if (guestCount == 0) null else "$guestCount 张",
            )

            ContentFilter.Search -> TopBarContent(
                title = "搜索",
                subtitle = searchResult?.let { "${it.size} 个目录" },
            )
        }

    val selectedCategoryView: CategoryView?
        get() = currentCategoryName?.let { name -> categories.firstOrNull { it.name == name } }

    // 是否"按分类看内容"：分类加载态、分页哨兵这些只对分类视图有意义
    val isCategoryFilter: Boolean
        get() = filter is ContentFilter.Category

    // 底部状态栏文案。连上了还要区分"服务端自报 ok=false"（进程活着但状态异常）。
    val statusText: String
        get() = if (online) "在线" else "离线"

    // 顶栏副标题：随视图切换 —— 分类视图给"分类名 · 已加载/总数"，收藏/游客给"名称 · 条数"
    val contentSubtitle: String
        get() = when (filter) {
            is ContentFilter.Category -> {
                val categoryName = selectedCategoryView?.label.orEmpty()
                when {
                    categoryName.isEmpty() -> "正在读取分类"
                    totalCount <= 0 -> categoryName
                    else -> "$categoryName · ${loadedCount}/${totalCount}"
                }
            }

            ContentFilter.Favorites -> "收藏 · $favoriteCount"
            ContentFilter.Guest -> "游客 · $guestCount"
            ContentFilter.Search -> "搜索 · ${searchResult?.size ?: 0} 个目录"
        }

    // ---- 三视图的唯一出口：页面只读这几个派生值，不再自己判断 view ----

    /**
     * 网格内容：**唯一的网格数据出口**。
     *
     * 分类视图 = 本层条目（图/文件夹）+ 压缩包包内图；收藏/游客视图 = 一堆图片。
     * 三处都产出 [GridEntry.Picture]，所以渲染侧完全不知道内容来自哪里 ——
     * 这就是"新增内容来源不牵动 UI"的落点。
     *
     * 压缩包没有单独的条目类型：包内图直接当普通图片摊进网格（服务端 /api/zip/img 逐张给图），
     * 不做"打开压缩包"这层概念，也不在客户端判断"该不该合成动图"。
     */
    val gridEntries: List<GridEntry>
        get() = when (filter) {
            is ContentFilter.Category ->
                // 两段式：文件夹段（按 sortSpec 排）+ 图片段（跟着所属目录走）。
                // 压缩包内图没有归属目录 → 与"本层直放图"同类，排在段 2 末尾。
                arrangeEntries(
                    entries = dirEntries + archiveImages.map { image ->
                        // 包内图按所属压缩包聚成分组（category 在 ArchiveController 里填的是包名）
                        GridEntry.Picture(image, ownerDir = image.category.ifEmpty { null })
                    },
                    spec = sortSpec,
                )

            // 收藏是虚拟视图：按图片的实属分类聚合成分组（cat 即分类名）。
            // 组序跟随 sidebar 分类配置下标（未配置的排最后，同序按分类名），
            // 组内保持收藏数组原序 —— 与网页端一致，且收藏视图不提供排序控件。
            ContentFilter.Favorites -> {
                val categoryOrder = categories.withIndex().associate { (index, category) ->
                    category.name to index
                }
                favoriteImages
                    .sortedWith(
                        compareBy(
                            { categoryOrder[it.category] ?: Int.MAX_VALUE },
                            { it.category },
                        ),
                    )
                    .map { image ->
                        GridEntry.Picture(image, ownerDir = image.category.ifEmpty { null })
                    }
            }
            ContentFilter.Guest -> guestImages.map { image -> GridEntry.Picture(image) }
            // 搜索视图不走网格条目：它渲染的是"命中的目录"列表，由 SearchResultGrid 负责
            ContentFilter.Search -> emptyList()
        }

    val gridLoading: Boolean
        get() = when (filter) {
            is ContentFilter.Category -> isLoadingPage
            ContentFilter.Favorites -> favoritesLoading
            ContentFilter.Guest -> guestLoading
            ContentFilter.Search -> isSearching
        }

    // 空态文案：三套数据"为什么没有"的原因不同，用同一句会让人以为收藏坏了
    val gridEmptyTitle: String
        get() = when (filter) {
            is ContentFilter.Category -> "这个分类还没有图片"
            ContentFilter.Favorites -> "还没有收藏的图片"
            ContentFilter.Guest -> "还没有游客上传的图片"
            ContentFilter.Search -> "没有匹配的目录"
        }

    val gridEmptyHint: String
        get() = when (filter) {
            is ContentFilter.Category -> "试试左上角换一个分类"
            ContentFilter.Favorites -> "在图片详情里点「收藏」，就会出现在这里"
            ContentFilter.Guest -> "游客上传区目前是空的"
            ContentFilter.Search -> searchError ?: "换个关键词试试"
        }

    // 这张图当前是否处于放大态（UI 只读它，不自己比对 key）
    fun isExpanded(key: String): Boolean = expandedEntryKey == key

    // 当前详情图是否已收藏：按规范化 src 比对（原始写法可能是完整 URL，直接比会永远不相等）
    val isCurrentImageFavorite: Boolean
        get() {
            val image = selectedImage ?: return false
            return image.relativeUrl in favoriteSrcs
        }

    // ---- 压缩包 ----
    // 这里刻意不留任何"包级"的派生值：包内图已经在 state.archiveImages 里摊成普通图片，
    // 渲染侧不需要知道哪张图来自哪个包，也不需要"该不该合成动图"的判断（那是服务端的规则）。

    /**
     * 真·空目录判定：图片（含包内图）与文件夹都空才算空。
     *
     * 分类下只有压缩包时不能显示"这个分类还没有图片" —— 包内图会摊进网格，内容其实就在。
     */
    val isContentEmpty: Boolean
        get() = when (filter) {
            // 搜索视图不靠 gridEntries 判空：它渲染的是"命中的目录"列表（由 SearchResultGrid 负责），
            // gridEntries 对它恒为空。若不显式排除，任何排在 Search 分支之前的空态判断都会把它拦下。
            ContentFilter.Search -> false
            else -> gridEntries.isEmpty()
        }

    // 当前这张图是否正在增删（按钮禁用 + 文案改"处理中"）
    val isFavoriteMutating: Boolean
        get() {
            val image = selectedImage ?: return false
            return favoriteActionSrc.isNotEmpty() &&
                favoriteActionSrc == image.relativeUrl
        }

    // 登录按钮可不可点：冷却中、提交中都不行；密码为空也不行 —— 除非这台服务器压根没设密码
    // （那种情况下服务端会直接放行，逼用户乱填一个才奇怪）。三个条件缺一不可，
    // 少了"冷却"就挡不住连点穷举，少了"密码为空"会让用户点了没反应。
    val loginSubmittable: Boolean
        get() = !loginBlocked &&
            loginState !is LoginUiState.Submitting &&
            (loginPassword.isNotEmpty() || auth.noPassword)

    // ---- 改密码表单的派生 ----

    /**
     * 需不需要填旧密码：只在"服务端已经设过密码"时需要。
     *
     * 判据来自 `/api/status` 的 `needsSetup`（服务端 `needsSetup: !c.passwordHash` 是唯一知道
     * 有没有 passwordHash 的地方），客户端把它存在 [AuthUiState.noPassword] 里。
     * 首次设置密码时服务端不会校验 oldPassword，多一个输入框只会让人以为要填什么。
     */
    val changePasswordNeedsOld: Boolean
        get() = !auth.noPassword

    /**
     * 两次新密码是否不一致。
     *
     * 这是**纯输入校验**（比两个本地字符串），不是业务规则：密码长度下限、旧密码是否正确
     * 一律由服务端裁决，客户端不重复实现一套。
     */
    val changePasswordMismatch: Boolean
        get() = changePasswordConfirm.isNotEmpty() && changePasswordNew != changePasswordConfirm

    /** 能否提交：提交中不接受第二次；新密码非空且两次一致。长度不在这里判。 */
    val changePasswordSubmittable: Boolean
        get() = changePasswordState !is ChangePasswordUiState.Submitting &&
            changePasswordNew.isNotEmpty() &&
            changePasswordConfirm == changePasswordNew

    // 地址能不能保存：主机非空 + 端口在 1-65535。
    // 带路径的历史地址不单独判 —— 它由保存链路的 normalize 拒绝并给出提示文案。
    val addressSaveEnabled: Boolean
        get() = addressHost.isNotBlank() && ServerAddressRules.isPortValid(addressPort)

    // 协议是 https 时给一句环境说明；http 时为空（不常驻噪音）。
    // 只是说明，不影响能否保存 —— 是否真的启用了 TLS 只有服务端知道。
    val addressSchemeHint: String?
        get() = if (addressScheme == ServerAddressRules.SCHEME_HTTPS) {
            ServerAddressRules.HINT_HTTPS_DEFAULT_OFF
        } else {
            null
        }

    // 设置页「账号」块的一行摘要。有效期按勾选状态给"30 天/3 天"，不显示精确时间：
    // 那个时刻是客户端推算的，显示成精确时间反而会让人以为很准。
    val authSummary: String
        get() = when {
            !auth.loggedIn -> "未登录"
            auth.rememberDevice -> "已登录 · 30 天内有效"
            else -> "已登录 · 3 天内有效"
        }
}

/**
 * 状态持有者：所有网络调用与状态迁移都收在这里。
 *
 * 对外全是 suspend 方法：调用方（页面）在自己的协程作用域里调，页面销毁时作用域取消，
 * 请求跟着取消，不会出现"页面没了但回调还在改状态"。
 *
 * 为什么收 clientFactory 而不是现成的 repository：改地址后必须换掉整个 ApiClient（baseUrl 变了），
 * 由这里统一重建，页面不必关心"什么时候该换"。
 */
class HomeStateHolder(
    // 造 ApiClient 的工厂。第二个参数是 401 回调：凭证失效是全局事实，
    // 由 ApiClient 在统一位置回调一次，这里负责清 token + 提示重新登录。
    private val clientFactory: (String, () -> Unit) -> ApiClient,
    private val addressStore: ServerAddressStore,
    private val imageDownloader: ImageDownloader,
    private val authTokenStore: AuthTokenStore,
    // 时钟可注入：测试要稳定构造"已过期 token"这种场景，不能依赖真实时间流逝
    private val nowProvider: () -> Long = { currentEpochMillis() },
    // 更新相关的两个依赖默认走真实实现（GitHub + 系统 API）；单测注入假实现来验
    // "版本比较 / 哈希不匹配 / 签名不匹配 / 网络失败"这些现实中难以复现的分支
    private val appUpdateClientProvider: (() -> AppUpdateClient)? = null,
    private val appUpdatePlatformProvider: (() -> AppUpdatePlatform)? = null,
    // 目录位置记忆：默认走真实 SharedPreferences；单测注入内存实现
    private val dirMemoryStoreProvider: (() -> DirMemoryStore)? = null,
    // 分类张数缓存：同上，默认 SharedPreferences；单测注入内存实现
    private val categoryCountStoreProvider: (() -> CategoryCountStore)? = null,
    // 层校验结果的上报口：默认打印；测试注入计数/断言。校验本身不改变界面显示。
    private val onValidationIssues: (List<ValidationIssue>) -> Unit = { issues ->
        issues.forEach { issue ->
            println("[layer-validate] ${issue.severity} ${issue.validator}: ${issue.message}")
        }
    },
) : StateChannel {

    private val mutableState = mutableStateOf(HomeUiState())

    override val state: HomeUiState
        get() = mutableState.value

    // 唯一的写入口。集中一处写的好处：将来要加日志/埋点只改这里。
    override fun mutate(transform: (HomeUiState) -> HomeUiState) {
        mutableState.value = transform(mutableState.value)
    }

    // 侧栏子状态机：开合、选中图片、搜索词
    private val sidebar = SidebarController(this, onDetailOpened = ::handleDetailOpened)

    // 下载子状态机：进度、结果、去重、取消
    private val download = DownloadController(this, imageDownloader)

    // 设置子状态机：地址读写、连接测试、设置界面进出。
    // 两个回调是本类编排"换地址后的跨功能清理"与"重载内容"的接口。
    private val settings = SettingsController(
        channel = this,
        addressStore = addressStore,
        clientFactory = clientFactory,
        onUnauthorized = ::handleUnauthorized,
        onAddressCommitted = ::handleAddressCommitted,
        onReloadRequired = { reloadAfterAddressChange() },
        // 换服务器时清掉旧服务器的目录记忆（与浏览子状态机共用同一个 store）
    )

    // 登录子状态机：登录态、token 恢复、冷却、401 清理、退出登录。
    // 只给它"当前仓库"的 provider，不持有仓库本身（仓库会随换地址整体替换）。
    private val authController = AuthController(
        channel = this,
        authTokenStore = authTokenStore,
        nowProvider = nowProvider,
        repositoryProvider = { repository },
    )

    // 浏览子状态机：分类、分页、切换、重试、服务端状态线。
    // 放在最后构造：它引用的三个回调分别来自侧栏（收栏）、登录（未设密码标记）、设置（地址已可用）。
    private val browse = BrowseController(
        channel = this,
        repositoryProvider = { repository },
        onNeedsBootstrap = { bootstrap() },
        onServerNeedsSetup = authController::applyServerNeedsSetup,
        onServerReady = settings::markAddressSaved,
        // 目录位置记忆：读/写都只发生在浏览子状态机内部，UI 不需要任何回调
        dirMemoryStoreProvider = { dirMemoryStoreProvider?.invoke() ?: createDirMemoryStore() },
        // 张数缓存：同样默认走真实 SharedPreferences
        categoryCountStoreProvider = { categoryCountStoreProvider?.invoke() ?: createCategoryCountStore() },
        // 多服务器隔离的 key：规范化后的 baseUrl（换地址即换 key，旧记忆自然不命中）
        serverKeyProvider = {
            runCatching { ServerAddressRules.normalize(addressStore.read()).orEmpty() }.getOrDefault("")
        },
        // 层校验结果的上报口（默认打印；测试注入后断言）。校验不影响显示。
        onValidationIssues = onValidationIssues,
    )

    private val searchController = SearchController(
        channel = this,
        repositoryProvider = { repository },
    )

    // 压缩包子状态机：扫描压缩包、打开包内图片、合成序列帧 GIF（全部走服务端）
    private val archive = ArchiveController(
        channel = this,
        repositoryProvider = { repository },
    )

    // 更新子状态机：查 GitHub 最新发布 → 下载 → 校验 → 调起安装器。
    // 它不依赖登录态、也不依赖已保存的服务器地址（连接服务器页在未连上时就要能查更新）。
    private val updateController = UpdateController(
        channel = this,
        clientProvider = {
            appUpdateClientProvider?.invoke()
                ?: updateClient?.let { it }
                ?: AppUpdateClient(createDefaultHttpTransport()).also { updateClient = it }
        },
        platformProvider = { appUpdatePlatformProvider?.invoke() ?: createAppUpdatePlatform() },
    )
    private var updateClient: AppUpdateClient? = null

    init {
        // 版本号只需读一次：装完新包是新的进程，不存在"运行中版本变化"
        val installedVersionName = updateController.localVersionName()
        if (installedVersionName.isNotEmpty()) {
            mutate { it.copy(localVersionName = installedVersionName) }
        }
    }

    // 分类编辑子状态机：改显示名 + 颜色（不做新增/删除/目录映射）
    private val categoryEdit = CategoryEditController(
        channel = this,
        repositoryProvider = { repository },
        tokenProvider = { authTokenStore.read()?.token.orEmpty() },
        // 保存成功后重新拉分类列表，让左栏立即反映新值（张数沿用旧值）
        onSaved = { browse.reloadCategoriesOnly() },
    )

    // 收藏子状态机：收藏/游客列表、增删、是否已收藏、失败提示。
    // token 与"未登录就弹登录"都通过回调取得，自己不碰登录逻辑。
    private val favorite = FavoriteController(
        channel = this,
        repositoryProvider = { repository },
        tokenProvider = { authTokenStore.read()?.token.orEmpty() },
        onRequestLogin = authController::openLoginSheet,
        // 张数缓存：列表拉回来后写一次，下次启动首屏就能先显示
        categoryCountStoreProvider = { categoryCountStoreProvider?.invoke() ?: createCategoryCountStore() },
        serverKeyProvider = {
            runCatching { ServerAddressRules.normalize(addressStore.read()).orEmpty() }.getOrDefault("")
        },
    )

    // 当前生效的仓库；地址未配置时为 null（此时界面在设置态）。
    // 仓库归 facade 持有：换地址时要整体重建，各子状态机只通过 provider 拿"现在那个"。
    private var repository: LumigatherRepository? = null

    // 当前 repository 对应的地址：用来判断"地址是否真的变了"，没变就不重复重建。
    private var activeAddress: String = ""

    /**
     * 启动链路：读已保存地址 →（没有就进设置态）→ 状态 → 分类 → 第一个分类的第一页 → 后台补张数。
     */
    suspend fun bootstrap() {
        val savedAddress = addressStore.read()
        if (savedAddress.isBlank()) {
            enterSettingsMode(hasSavedAddress = false)
            return
        }
        // 先恢复登录态：它只依赖本地存储与当前时间，与服务器是否可达无关
        restoreAuthSession()
        attachRepository(savedAddress)
        // 首屏先显示上次的张数：收藏/游客的张数要等列表拉回来才有，不先填就是「0」
        applyCachedVirtualCounts()
        refreshContent()
    }

    /**
     * 用本地缓存把收藏 / 游客的张数先填上。
     *
     * 读不到就当没有 —— 缓存是增强不是真源，不影响后面真正拉列表。
     */
    private fun applyCachedVirtualCounts() {
        val store = runCatching {
            categoryCountStoreProvider?.invoke() ?: createCategoryCountStore()
        }.getOrNull() ?: return
        val serverKey = runCatching {
            ServerAddressRules.normalize(addressStore.read()).orEmpty()
        }.getOrDefault("")
        if (serverKey.isBlank()) return
        val cached = runCatching { store.readCounts(serverKey) }.getOrNull().orEmpty()
        if (cached.isEmpty()) return
        mutate {
            it.copy(
                favoriteCount = cached[SidebarEntryId.FAVORITES] ?: it.favoriteCount,
                guestCount = cached[SidebarEntryId.GUEST] ?: it.guestCount,
            )
        }
    }

    // 设置界面：地址读写、连接测试、进/出设置界面都委托给设置子状态机。
    // 进设置页要先把两侧栏收起来（设置是整屏替换），而开合状态归侧栏子状态机，所以由本类编排。
    fun openSettings() {
        sidebar.closeSidebars()
        settings.openSettings()
    }

    fun updateAddressDraft(address: String) {
        settings.updateAddressDraft(address)
    }

    // 地址栏三段：主机 / 端口各自更新，协议点一下切换（只动这一段）
    fun updateAddressHost(host: String) {
        settings.updateAddressHost(host)
    }

    fun updateAddressPort(port: String) {
        settings.updateAddressPort(port)
    }

    fun toggleAddressScheme() {
        settings.toggleAddressScheme()
    }

    suspend fun testAddress() {
        settings.testAddress()
    }

    // 保存地址并立即生效：真正的流程在设置子状态机里，跨功能清理由本类编排（见 handleAddressCommitted）
    suspend fun saveAddress() {
        settings.saveAddress()
    }

    /**
     * 地址已落盘后的跨功能清理（由设置子状态机同步回调进来）。
     *
     * 顺序即依赖：先清"属于旧服务器的凭证"，再清"属于旧服务器的数据"，最后换仓库 ——
     * 反过来的话，重建出来的仓库可能拿旧 token 去请求一次，白挨一个 401。
     * 三步之间没有挂起点，UI 看不到中间态。
     */
    private fun handleAddressCommitted(address: String) {
        // 换服务器必须清 token：旧 token 是上一台服务器签的，对新服务器一律无效，
        // 留着它的唯一后果是之后每次带凭证的请求都 401，而用户完全看不出原因。
        resetAuthForAddressChange()
        resetContentForAddressChange()
        // 收藏/游客列表也属于"旧服务器的数据"：不清的话图标、计数、可点性全是假的
        favorite.resetLists()
        // 压缩包路径、包内图片、已合成的 GIF 同理：留着每条都点不开
        archive.resetArchive()
        sidebar.resetSearch()
        // 筛选回"空分类"：新服务器上原来停在收藏页多半是空的，停在空页会让人以为收藏丢了；
        // 置成空分类后，接下来重拉分类时会被浏览子状态机换成第一个分类
        mutate { it.copy(filter = ContentFilter.Category("")) }
        attachRepository(address, forceRebuild = true)
    }

    // 清登录态（含弹层与密码草稿）。拆分登录子状态机后这里改成调它。
    // 清登录态（含弹层与密码草稿）—— 换服务器专用，所以连"上一台服务器的登录界面状态"一起清
    private fun resetAuthForAddressChange() {
        authController.clearSession(closeSheet = true)
    }

    // 清浏览数据与状态栏（旧服务器的一切）：数据归浏览，选中图片归侧栏
    private fun resetContentForAddressChange() {
        browse.resetContent()
        sidebar.clearSelectedImage()
    }

    /**
     * 唯一的内容切换入口：左栏的分类行与「收藏 / 游客」行都调它。
     *
     * 只接受一个筛选值，所以"切了一半"不可能发生 —— 这就是把 view + selectedCategory
     * 两个字段合并的真实收益，而不是"补一句记得同时改"。
     *
     * 重复点当前项时只收左栏、不重复拉数据（用户点它是想收起列表看结果）。
     */
    suspend fun selectFilter(target: ContentFilter) {
        // 判据：点的就是当前筛选，且这份数据已经有内容 → 只收左栏
        if (target == state.filter && state.gridEntries.isNotEmpty()) {
            sidebar.closeLeftSidebar()
            return
        }

        // 换筛选：两侧栏都收、清掉选中图与放大态（旧图不属于新内容），提示也一并清掉
        mutate {
            it.copy(
                filter = target,
                expandedEntryKey = null,
                leftSidebarOpen = false,
                rightSidebarOpen = false,
                selectedImage = null,
                actionHint = null,
            )
        }

        when (target) {
            is ContentFilter.Category -> loadCategoryContent(target.name)
            ContentFilter.Favorites -> favorite.loadFavorites()
            ContentFilter.Guest -> favorite.loadGuestUploads()
            // 搜索视图的内容由 searchResult 决定，切过去不需要再发请求
            ContentFilter.Search -> Unit
        }
    }

    /**
     * 加载某个分类的内容：图片列表与压缩包扫描**并行**发起。
     *
     * 为什么并行：扫包要走服务端 spawn 7zz 列目录，明显比图片列表慢；两者互不依赖，
     * 串行会让网格白等。谁先回来谁先渲染。
     */
    private suspend fun loadCategoryContent(categoryName: String) {
        val rootPath = state.categories.firstOrNull { it.name == categoryName }?.rootPath.orEmpty()
        coroutineScope {
            launch { browse.loadCategory(categoryName) }
            launch { archive.loadArchives(rootPath) }
        }
    }

    // 分页加载：到底判据与游标推进都在浏览子状态机里
    suspend fun loadMore() {
        browse.loadMore()
    }

    // 重试：没配置就回设置态；分类没拿到就重跑主链路；只是图片页失败就只重拉当前页
    suspend fun retry() {
        browse.retry()
    }

    // 侧栏开合与选中项：委托给侧栏子状态机
    fun openLeftSidebar() {
        sidebar.openLeftSidebar()
    }

    fun openRightSidebar() {
        sidebar.openRightSidebar()
    }

    fun openDetail(image: ImageItem) {
        sidebar.openDetail(image)
    }

    fun closeSidebars() {
        sidebar.closeSidebars()
    }

    fun updateSearchQuery(query: String) {
        sidebar.updateSearchQuery(query)
    }

    // 点开一张新图后：清掉上一张的下载结果与提示，否则用户会以为新图"已保存到相册"。
    // 由侧栏子状态机回调进来，具体怎么复位归下载子状态机决定。
    private fun handleDetailOpened() {
        download.resetForImageChange()
    }

    // 下载详情图：委托给下载子状态机（进度/结果/去重/取消都在它那里）
    suspend fun downloadSelectedImage() {
        download.downloadSelectedImage()
    }

    /**
     * 收藏 / 取消收藏当前详情图（真接口）。
     *
     * 未登录时由收藏子状态机回调登录弹层入口 —— 登录判断只有一份，不在这里重复写。
     */
    suspend fun toggleFavorite() {
        favorite.toggleFavorite()
    }

    /** 收藏/取消收藏网格里的某张图（卡片右下角心形按钮）。 */
    suspend fun toggleFavorite(image: ImageItem) {
        favorite.toggleFavorite(image)
    }

    // ---- 应用更新：全部转发给更新子状态机 ----

    /** 当前安装版本名（界面显示「当前版本 x.y.z」）。 */
    fun localVersionName(): String = updateController.localVersionName()

    /** 检查更新。检查中/下载中重复调用会被忽略。 */
    suspend fun checkUpdate() {
        updateController.check()
    }

    /** 下载并安装（仅在发现有新版本时有效）。 */
    suspend fun downloadAndInstallUpdate() {
        updateController.downloadAndInstall()
    }

    /** 取消下载：界面回到「可再次下载」，不报错。 */
    fun cancelUpdate() {
        updateController.cancel()
    }

    /** 丢弃更新区状态（换服务器/重置时用；下载中的任务由调用方取消）。 */
    fun resetUpdate() {
        updateController.reset()
    }

    /**
     * 点按一张图：在 1×1 与 3×3 之间切换（单选语义，同时只有一张放大）。
     *
     * 再点同一张就收起 —— 判断靠"key 相等"，不需要额外的开/关布尔字段：
     * 一个字段既能表达"没放大"（null），也能表达"放大的是哪张"，不会出现两者矛盾。
     */
    fun toggleEntryExpanded(key: String) {
        mutate { current ->
            current.copy(expandedEntryKey = if (current.expandedEntryKey == key) null else key)
        }
    }

    /** 清空放大态（切目录/切分类/切视图/换服务器都会用到）。 */
    private fun clearExpandedEntry() {
        if (state.expandedEntryKey != null) {
            mutate { it.copy(expandedEntryKey = null) }
        }
    }

    // ---- 文件夹层级导航 ----
    //
    // 目录栈在浏览子状态机内部，这里只按"目标层级"编排两件事：加载该层目录内容、
    // 并行扫该层的压缩包。两者互不依赖，串行会让用户多点一次等两个 RTT。

    /** 进子文件夹。 */
    suspend fun enterFolder(name: String) {
        val targetPath = (state.breadcrumbs.drop(1) + name).joinToString("/")
        loadLayerAndArchives(targetPath) { browse.enterFolder(name) }
    }

    /** 返回上级（根目录时无操作）。 */
    suspend fun goUp() {
        val parentSegments = state.breadcrumbs.drop(1).dropLast(1)
        val targetPath = parentSegments.joinToString("/")
        loadLayerAndArchives(targetPath) { browse.goUp() }
    }

    /**
     * 跳回面包屑第 index 段（0 = 分类根）。
     *
     * 段号与 pathStack 深度一一对应：面包屑 = [分类名] + 栈，所以 index 就是目标深度。
     */
    suspend fun jumpToCrumb(index: Int) {
        val segments = state.breadcrumbs.drop(1)
        val targetPath = segments.take(index.coerceIn(0, segments.size)).joinToString("/")
        loadLayerAndArchives(targetPath) { browse.jumpTo(index) }
    }

    private suspend fun loadLayerAndArchives(targetRelativePath: String, loadLayer: suspend () -> Unit) {
        // 换层必须先清放大态：新目录里那张图根本不存在，留着会"刚进目录就有一张莫名放大"
        clearExpandedEntry()
        val absoluteDir = absDirPath(targetRelativePath)
        coroutineScope {
            launch { loadLayer() }
            launch { archive.loadArchives(absoluteDir) }
        }
    }

    // 相对路径 → 绝对路径（分类根来自当前分类；根目录就是分类根本身）
    private fun absDirPath(relativePath: String): String {
        val root = state.selectedCategoryView?.rootPath.orEmpty()
        if (root.isEmpty()) return ""
        return if (relativePath.isEmpty()) root else "$root/$relativePath"
    }

    // ---- 压缩包 ----
    // 对外只暴露"扫一遍当前目录的包"，没有打开/折叠/合成这些概念：
    // 包内图由归档子状态机扫完直接摊成普通图片写进 archiveImages。

    // ---- 登录底座：全部委托给登录子状态机 ----

    fun openLoginSheet() {
        authController.openLoginSheet()
    }

    fun closeLoginSheet() {
        authController.closeLoginSheet()
    }

    fun updateLoginPassword(password: String) {
        authController.updateLoginPassword(password)
    }

    fun toggleLoginRemember(remember: Boolean) {
        authController.toggleLoginRemember(remember)
    }

    // 提交登录：校验/远端调用/失败冷却/成功落盘 token 都在登录子状态机里
    suspend fun submitLogin() {
        authController.submitLogin()
    }

    // 退出登录：先尽力通知服务端，再无条件清本地 —— 本地退不掉会把用户困在登录态
    suspend fun logout() {
        authController.logout()
    }

    // ---- 改密码：全部转发给登录子状态机（认证域的事） ----

    fun openChangePasswordSheet() {
        authController.openChangePasswordSheet()
    }

    fun closeChangePasswordSheet() {
        authController.closeChangePasswordSheet()
    }

    /**
     * 长按文件夹：打开右侧栏并切到文件夹面板，顺带加载它的直接子目录。
     *
     * 面板立刻出现（不等网络）；子目录区先进入加载态，回来再填。失败时保留可重试的错误行。
     */
    suspend fun openFolder(folder: GridEntry.Folder) {
        sidebar.openFolder(folder)
        if (!folder.hasSub) return
        loadFolderSubdirs(folder)
    }

    /** 重试：重新加载当前选中文件夹的子目录。 */
    suspend fun retryFolderSubdirs() {
        val folder = state.selectedFolder ?: return
        if (!folder.hasSub) return
        loadFolderSubdirs(folder)
    }

    /** 点子目录：跳到那一层并关掉详情面板（复用既有导航）。 */
    suspend fun openSubdir(subdirName: String) {
        val folder = state.selectedFolder ?: return
        val categoryName = state.currentCategoryName ?: return
        val targetPath = if (folder.path.isEmpty()) subdirName else "${folder.path}/$subdirName"
        sidebar.closeAndClearSelection()
        browse.openCategoryPath(categoryName, targetPath)
    }

    private suspend fun loadFolderSubdirs(folder: GridEntry.Folder) {
        mutate { it.copy(selectedFolderSubdirs = DetailSubdirs(emptyList(), SubdirState.Loading)) }

        val activeRepository = repository
        val categoryName = state.currentCategoryName.orEmpty()
        val rootPath = state.categories.firstOrNull { it.name == categoryName }?.rootPath.orEmpty()

        if (activeRepository == null) {
            markSubdirsFailed("未连接服务器")
            return
        }

        val result = activeRepository.loadDir(rootPath, folder.path)

        // 打开详情是长按（要先关面板才能长按下一个），但"长按 A → 加载中 → 关面板 → 长按 B"时
        // A 的响应可能晚于 B 到达 —— 回来时比对一次当前选中的还是不是它，不是就丢弃。
        if (!isStillSelectedFolder(folder)) return

        when (result) {
            is ApiResult.Ok -> {
                val page = result.value
                // 顺便写按层缓存：用户看完详情很可能就点进去，这次请求不白花
                browse.cacheLayer(categoryName, rootPath, folder.path, page)
                val items = page.subdirs.map { subdir ->
                    DetailSubdir(name = subdir.name, countText = folderSubdirCountText(subdir.count))
                }
                mutate { it.copy(selectedFolderSubdirs = DetailSubdirs(items, SubdirState.Loaded)) }
            }

            is ApiResult.Err -> markSubdirsFailed(result.error.userMessage)
        }
    }

    private fun isStillSelectedFolder(folder: GridEntry.Folder): Boolean {
        val current = state.selectedFolder ?: return false
        return current.name == folder.name && current.path == folder.path
    }

    private fun markSubdirsFailed(message: String) {
        mutate {
            it.copy(
                selectedFolderSubdirs = DetailSubdirs(emptyList(), SubdirState.Failed(message)),
            )
        }
    }

    /** 回车搜索：与输入框的分类名过滤互不影响。 */
    suspend fun submitSearch(keyword: String) {
        searchController.submit(keyword)
    }

    fun clearSearch() {
        searchController.clear()
    }

    /**
     * 点一条搜索命中：切到它所属分类，并直接落到那个目录。
     *
     * 不走按层缓存 —— 这条路径是"跳转"，缓存键由分类+相对路径决定，写进去没有意义。
     */
    suspend fun openSearchHit(hit: SearchHit) {
        if (hit.category.isEmpty()) return
        browse.openCategoryPath(hit.category, hit.relativePath(state.categories))
    }

    /**
     * 拉取服务器自述（主机名等）。
     *
     * 由界面在首屏渲染之后独立调用：这是信息性请求，不该挡住分类与图片加载。
     * 失败时**保留原值**（首次即保持 null），界面表现为"不显示主机名行"。
     */
    suspend fun refreshHostInfo() {
        val activeRepository = repository ?: return
        when (val result = activeRepository.loadHost()) {
            is ApiResult.Ok -> mutate { it.copy(hostInfo = result.value) }
            is ApiResult.Err -> Unit
        }
    }

    /** 折叠/展开一个分组（叶子目录）。 */
    fun toggleGroupCollapsed(groupKey: String) {
        mutate { it.copy(collapsedGroups = toggleCollapsedGroup(it.collapsedGroups, groupKey)) }
    }

    /** 点排序按钮：字段/方向都由 UI 算好传上来（SortBar 是纯消费者），这里只落状态。 */
    fun setSortSpec(spec: SortSpec) {
        // HomeStateHolder 本身实现了 StateChannel，所以直接 mutate（与子状态机里写 channel.mutate 不同）
        mutate { it.copy(sortSpec = spec) }
    }

    fun updateChangePasswordOld(value: String) {
        authController.updateChangePasswordOld(value)
    }

    fun updateChangePasswordNew(value: String) {
        authController.updateChangePasswordNew(value)
    }

    fun updateChangePasswordConfirm(value: String) {
        authController.updateChangePasswordConfirm(value)
    }

    suspend fun submitChangePassword() {
        authController.submitChangePassword()
    }

    // ---- 分类编辑（左栏长按）----

    /**
     * 打开某个分类的编辑表单。
     *
     * 未登录直接弹登录：`POST /api/lumigather` 需要鉴权，让用户填完再被 401 打回是浪费。
     * 这是"能不能改"的权限判断（服务端规则），不是客户端在编业务规则。
     */
    fun openCategoryEdit(categoryName: String) {
        if (!state.auth.loggedIn) {
            authController.openLoginSheet()
            return
        }
        val target = state.categories.firstOrNull { it.name == categoryName } ?: return
        categoryEdit.open(target)
    }

    fun closeCategoryEdit() {
        categoryEdit.close()
    }

    fun updateCategoryEditLabel(label: String) {
        categoryEdit.updateLabel(label)
    }

    fun selectCategoryEditColor(color: String) {
        categoryEdit.selectColor(color)
    }

    suspend fun saveCategoryEdit() {
        categoryEdit.save()
    }

    // 读本地会话：过期/格式异常一律当未登录（并清掉坏值）
    private fun restoreAuthSession() {
        authController.restoreSession()
    }

    // 401 回调（ApiClient 在非登录请求收到 401 时调一次）：清 token + 明确提示重新登录
    private fun handleUnauthorized() {
        authController.handleUnauthorized()
    }

    // 从设置界面退回主界面。没配过地址时不允许退：退出去也没有内容可看。
    fun closeSettings() {
        settings.closeSettings()
    }

    private fun enterSettingsMode(hasSavedAddress: Boolean) {
        settings.enterSettingsMode(hasSavedAddress)
    }

    // 地址变了才重建仓库：重复重建会白丢连接池与已缓存的分类。
    private fun attachRepository(address: String, forceRebuild: Boolean = false) {
        if (!forceRebuild && repository != null && activeAddress == address) return
        repository = LumigatherRepository(clientFactory(address, ::handleUnauthorized))
        activeAddress = address
    }

    // 地址落定之后的主链路：分类 → 第一页 → 后台补张数（全部在浏览子状态机里）
    private suspend fun refreshContent() {
        // 收藏/游客在分类落定后立刻拉（回调），与首屏页、张数探测并行 ——
        // 它们的分类归一变需要 state.categories，所以不能抢在分类之前
        browse.refreshContent(onCategoriesReady = {
            favorite.loadFavorites()
            favorite.loadGuestUploads()
        })
        // 初次加载要等浏览子状态机选出第一个分类才知道目录，所以这里是"分类落定后立刻扫"；
        // 用户切分类时走 selectFilter()，那条路径是真并行。
        archive.loadArchives(state.selectedCategoryView?.rootPath.orEmpty())
    }

    // 换服务器后要把"所有来自服务器的数据"重新拉一遍：分类图之外还有收藏与游客上传
    private suspend fun reloadAfterAddressChange() {
        // 收藏/游客的重新加载已包含在 refreshContent 的 onCategoriesReady 回调里
        refreshContent()
    }
}

// 失败后的冷却时长：后端没有失败限流/锁定，1.5 秒是"能挡住连点穷举、又不至于让人觉得卡死"的折中。
private const val FAILED_LOGIN_COOLDOWN_MS = 1_500L

// 小时 → 毫秒，用于把本地保存的到期时刻换算成"剩余几小时"来判断当时勾没勾记住
private const val MILLIS_PER_HOUR = 3_600_000L

/**
 * 把登录失败翻译成一句能上屏的中文。
 *
 * 优先用服务端原文（例："密码错误"）：用户需要知道是密码错、还是根本没连上服务器。
 * 服务端没给文案时（例如 500、网关错误）退回数据层已经写好的中文 userMessage。
 */
private fun describeLoginFailure(error: ApiError): String {
    if (error is ApiError.Http && error.serverMessage.isNotBlank()) return error.serverMessage
    return error.userMessage
}
