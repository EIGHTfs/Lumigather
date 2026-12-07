// 浏览子状态机：分类列表、图片分页、切换分类、重试，以及"服务端现在通不通"这条状态线上的一切。
//
// 它是这次拆分里最大的一块，因为"看图"本来就是主流程。依赖依然只有状态通道 + 一个仓库 provider；
// 三处跨功能的动作通过回调交出去，而不是直接调用别的子状态机：
//   - [onServerNeedsSetup]：服务器是否设过密码（登录态归登录子状态机管）；
//   - [onServerReady]：能拉到分类 = 这台服务器可用了（设置态归设置子状态机管）；
//   - [onNeedsBootstrap]：连仓库都没有（地址未配置）时，整条启动链路该重跑（facade 管地址）。
//
// 到底判据沿用数据层的 PagedImages.isEnd：越界请求时后端会回 returned=0 但 total 仍是真实值，
// 自己拿 total 算很容易多请求一次空页。

package ui.screens.state

import com.eightfs.lumigather.data.ApiResult
import com.eightfs.lumigather.data.CategoryView
import com.eightfs.lumigather.data.DirMemoryStore
import com.eightfs.lumigather.data.DirPage
import com.eightfs.lumigather.data.DEFAULT_COUNT_CONCURRENCY
import com.eightfs.lumigather.data.DEFAULT_PAGE_SIZE
import com.eightfs.lumigather.data.LumigatherRepository
import com.eightfs.lumigather.data.PagedImages

class BrowseController(
    private val channel: StateChannel,
    private val repositoryProvider: () -> LumigatherRepository?,
    private val onNeedsBootstrap: suspend () -> Unit,
    private val onServerNeedsSetup: (needsSetup: Boolean) -> Unit,
    private val onServerReady: () -> Unit,
    // 目录位置记忆：读/写都只发生在这一层（UI 不需要任何回调）
    private val dirMemoryStoreProvider: (() -> DirMemoryStore)? = null,
    // 当前服务器的规范化 key：多服务器隔离用，由 facade 注入（它才有地址存储）
    private val serverKeyProvider: () -> String = { "" },
) {

    /**
     * 目录栈：只在本类内部存在，**不暴露给 UI**。
     *
     * 界面需要的信息只有两样：面包屑文本、能不能返回上级 —— 这两个由 [publishBreadcrumbs] 写进状态。
     * 把栈本身放进状态会让页面有能力"改栈"，那正是层级导航最容易出 bug 的地方（栈与显示不同步）。
     */
    private val pathStack: MutableList<String> = mutableListOf()

    /**
     * 页面级请求的序号。发起时自增并记住自己的值，响应回来先比对 —— 被后来的请求取代就**什么都不写**。
     *
     * 没有它会怎样：A 层的请求慢（比如旧目录在慢盘上），用户已经切到 B 层并先拿到 B 的数据，
     * 随后 A 的响应才回来，**无条件覆盖**成 A 的条目 —— 界面显示面包屑是 B、内容是 A。
     * 这就是"加载中途切分类/文件夹，出来的是之前加载的"。
     *
     * 并发假设（**不要想当然**）：所有读写都发生在发起请求的那个协程上下文里 ——
     * 入口是 Compose 的 `LaunchedEffect` 与用户事件回调（主线程），仓库层内部即便切到 IO，
     * `withContext` 返回后仍回到原来的 dispatcher，所以这里的自增与比对不会跨线程。
     * 因此用普通 `Int` 就够，不需要原子类型。
     * **若将来有人在 IO dispatcher 上直接调这些方法（或改成并行发起），必须换成原子计数器** ——
     * 那时自增本身就会丢更新。
     */
    private var pageGeneration: Int = 0

    /**
     * 记忆存储延迟解析：它要 Android Context，而状态机的构造时机可能早于上下文安装
     * （单测环境也根本没有 Context）。拿不到就当"这台机器没有记忆"，导航照常。
     */
    private val dirMemory: DirMemoryStore? by lazy {
        runCatching { dirMemoryStoreProvider?.invoke() }.getOrNull()
    }

    /**
     * 主链路：服务端状态 → 分类列表 → 第一个分类的第一页 → 后台补各分类张数。
     *
     * 张数统计放最后且不阻塞首屏：8 个分类各要扫一次盘（实测冷启动合计 25 秒），
     * 等它等于白屏 25 秒。
     */
    suspend fun refreshContent() {
        val activeRepository = repositoryProvider() ?: return
        channel.mutate { it.copy(isLoadingCategories = true, categoryError = null) }
        refreshServerStatus(activeRepository)

        when (val result = activeRepository.loadCategories()) {
            is ApiResult.Err -> channel.mutate {
                it.copy(isLoadingCategories = false, categoryError = result.error)
            }

            is ApiResult.Ok -> {
                val categories = result.value
                // 启动恢复：优先回到上次看的那个分类；没有记忆/记忆失效就用第一个
                val initialCategoryName = resolveInitialCategoryName(categories)
                channel.mutate {
                    it.copy(
                        isLoadingCategories = false,
                        categories = categories,
                        serverTitle = activeRepository.title,
                        // 筛选值是"分类"这一支；选谁由上面的恢复逻辑决定
                        filter = ContentFilter.Category(initialCategoryName.orEmpty()),
                    )
                }
                // 能拉到分类说明这台服务器可用：让设置态知道"现在有地址可退回了"
                onServerReady()
                if (initialCategoryName == null) return
                // 切到该分类会自动带出它上次停留的目录层（restorePathFromMemory）
                loadCategory(initialCategoryName)
                fillCategoryCounts(categories.map { it.name })
            }
        }
    }

    /**
     * 加载某个分类的第一页。
     *
     * 这里**不再设置筛选值**：筛选值只有一个写入口（facade 的 selectFilter），
     * 浏览子状态机只负责"把某个分类的图拉回来"。这样就不存在"改了分类却忘了改视图"的可能 ——
     * 那不是靠这里补一句 `filter = ...` 解决的，而是靠"不允许第二个地方写它"。
     */
    suspend fun loadCategory(categoryName: String) {
        // 切分类先清栈：否则会带着上一个分类的层级
        pathStack.clear()

        // 面包屑**立即**换成新分类的根，并在同一次写入里清空内容。
        //
        // 为什么切分类可以不等请求、而"进文件夹 / 返回上级"必须等：新分类的根路径是**确定**的，
        // 不依赖服务端返回；而且分类 chip 已经高亮了，路径还写着旧分类就是界面自相矛盾。
        // 相反，进/退目录的目标路径是"内容的一部分"，失败时不该显示一个不存在的路径
        // （见 loadCurrentDir 里"面包屑与内容一起写"的注释），那边继续等成功才变。
        //
        // **必须同时清 dirEntries**：只改面包屑会让界面变成「面包屑是新分类、列表还是旧分类」——
        // 那是另一种错配，比原来的更糟。
        channel.mutate {
            it.copy(
                breadcrumbs = listOf(categoryName),
                canGoUp = false,
                dirEntries = emptyList(),
                isLoadingPage = true,
            )
        }

        val restored = restorePathFromMemory(categoryName)
        loadCurrentDir(categoryName)
        if (!restored) return

        // 记忆的路径可能已被删/改名。回退上限 **1 级**：每级都要一次 /api/dir，
        // 深路径逐级退会明显拖慢切分类，而"删掉最内层目录"已是最常见的失效形态。
        if (!currentLayerHasContent() && pathStack.isNotEmpty()) {
            pathStack.removeAt(pathStack.lastIndex)
            loadCurrentDir(categoryName)
        }
        // 回退 1 级仍无内容 → 回分类根（并让下面的写入把 "" 记回去）
        if (!currentLayerHasContent() && pathStack.isNotEmpty()) {
            pathStack.clear()
            loadCurrentDir(categoryName)
        }
    }

    /**
     * 启动时该看哪个分类：优先上次看的那个，其次第一个。
     *
     * 匹配用**分类根的绝对路径**而不是分类名：分类可以改名，改名后记忆不该失效。
     * 记忆的分类不存在（被删 / 换了服务器 / 目录映射改过）→ 回退第一个，并把第一个的
     * rootPath 写回去纠正记忆 —— 否则每次启动都要重新判断一次"这条记忆是坏的"。
     */
    private fun resolveInitialCategoryName(categories: List<CategoryView>): String? {
        val fallback = categories.firstOrNull()?.name ?: return null
        val store = dirMemory ?: return fallback

        val rememberedRoot = runCatching { store.readActiveCategory(serverKeyProvider()) }.getOrNull()
        val matched = rememberedRoot?.let { root ->
            categories.firstOrNull { category -> category.rootPath == root }
        }
        if (matched != null) return matched.name

        // 有记忆但命中不了：把记忆纠正成第一个（没有记忆则是首次启动，不必写）
        if (rememberedRoot != null) {
            val fallbackRoot = categories.first().rootPath
            runCatching { store.writeActiveCategory(serverKeyProvider(), fallbackRoot) }
        }
        return fallback
    }

    /**
     * 用记忆里的路径预填目录栈；返回是否真的预填了。
     *
     * 返回 false 表示"这次是正常进分类"（没有记忆 / 记忆是根 / 读失败）——
     * 那种情况下不该做失效回退，否则空分类会被反复重试。
     */
    private fun restorePathFromMemory(categoryName: String): Boolean {
        val store = dirMemory ?: return false
        val rootPath = channel.state.categories.firstOrNull { it.name == categoryName }?.rootPath.orEmpty()
        if (rootPath.isEmpty()) return false
        val remembered = runCatching { store.readLastPath(serverKeyProvider(), rootPath) }.getOrDefault("")
        if (remembered.isBlank()) return false
        pathStack.clear()
        // 记忆值与 pathStack 用同一种写法（斜杠连接的段），不需要任何转换
        pathStack.addAll(remembered.split("/").filter { segment -> segment.isNotBlank() })
        return pathStack.isNotEmpty()
    }

    // 当前层有没有内容：有子目录/图片（dirEntries 已包含这两类）或扫到压缩包都算
    private fun currentLayerHasContent(): Boolean {
        val current = channel.state
        return current.dirEntries.isNotEmpty() || current.archives.isNotEmpty()
    }

    // 把"当前停在分类根下的哪一层"记下来。按用户导航次数调用，不需要节流。
    private fun persistPathToMemory(rootPath: String) {
        val store = dirMemory ?: return
        if (rootPath.isEmpty()) return
        // 存储只是增强：写失败（磁盘满/权限）不能让导航崩，下次不记得位置是可接受的降级
        runCatching {
            val key = serverKeyProvider()
            store.writeLastPath(key, rootPath, currentRelativePath())
            // 同一个快照里记下"当前在看哪个分类"：下次启动直接回到它，
            // 而它的目录层由上一行的 writeLastPath 提供，两处配合才完整
            store.writeActiveCategory(key, rootPath)
        }
    }

    /** 进入子文件夹（name 是目录名，层级由栈累积成相对路径）。 */
    suspend fun enterFolder(name: String) {
        val categoryName = channel.state.currentCategoryName ?: return
        pathStack.add(name)
        loadCurrentDir(categoryName)
    }

    /** 返回上级：栈空时什么都不做（根目录没有上级）。 */
    suspend fun goUp() {
        val categoryName = channel.state.currentCategoryName ?: return
        if (pathStack.isEmpty()) return
        pathStack.removeAt(pathStack.lastIndex)
        loadCurrentDir(categoryName)
    }

    /**
     * 跳回面包屑第 index 段（0 = 分类根）。
     *
     * 语义是"截断"而不是"再进一次"：从 A/B/C 点 A 段应得到 A，而不是把 A 压到 C 后面。
     */
    suspend fun jumpTo(index: Int) {
        val categoryName = channel.state.currentCategoryName ?: return
        val targetDepth = index.coerceAtLeast(0)
        while (pathStack.size > targetDepth) {
            pathStack.removeAt(pathStack.lastIndex)
        }
        loadCurrentDir(categoryName)
    }

    /** 当前层相对分类根的路径（""=根），给 facade 拼压缩包扫描的绝对路径用。 */
    fun currentRelativePath(): String = pathStack.joinToString("/")

    /** 触底加载下一页。 */
    suspend fun loadMore() {
        val current = channel.state
        val activeRepository = repositoryProvider() ?: return
        if (current.isLoadingMore || current.isLoadingPage || !current.hasMore) return
        val categoryName = current.currentCategoryName ?: return

        // 与 loadCurrentDir 共用同一个序号：分页响应回来时若用户已经换了层，
        // 这一页属于旧目录，追加进新列表就是"新目录里冒出旧目录的图"
        val myGeneration = ++pageGeneration
        channel.mutate { it.copy(isLoadingMore = true) }
        when (val result = activeRepository.loadPageForCategory(
            categoryName = categoryName,
            offset = current.loadedCount,
            limit = DEFAULT_PAGE_SIZE,
        )) {
            is ApiResult.Ok -> {
                if (myGeneration != pageGeneration) return
                applyPage(result.value, append = true)
            }

            is ApiResult.Err -> {
                if (myGeneration != pageGeneration) return
                channel.mutate { it.copy(isLoadingMore = false, pageError = result.error) }
            }
        }
    }

    // 重试：连仓库都没有就整条启动链路重来；分类都没拿到就重跑主链路；只是图片页失败就只重拉当前页。
    suspend fun retry() {
        if (repositoryProvider() == null) {
            onNeedsBootstrap()
            return
        }
        val current = channel.state
        val categoryName = current.currentCategoryName
        if (current.categories.isEmpty() || categoryName == null) {
            refreshContent()
            return
        }
        loadCurrentDir(categoryName)
    }

    /**
     * 清空"属于旧服务器"的浏览数据（换地址时由 facade 调用）。
     *
     * 不清的话，用户会以为新地址下也是这些图；而 isLoadingCategories=true 是为了让界面
     * 立刻回到"正在读取分类"的加载态，而不是闪一下旧数据的空壳。
     */
    fun resetContent() {
        pathStack.clear()
        channel.mutate {
            it.copy(
                categories = emptyList(),
                images = emptyList(),
                dirEntries = emptyList(),
                breadcrumbs = emptyList(),
                canGoUp = false,
                archiveImages = emptyList(),
                expandedEntryKey = null,
                filter = ContentFilter.Category(""),
                categoryError = null,
                pageError = null,
                isLoadingCategories = true,
                isLoadingPage = false,
                isLoadingMore = false,
                loadedCount = 0,
                totalCount = 0,
                hasMore = false,
                online = false,
                serverTitle = "",
                serverVersion = "",
            )
        }
    }

    // 底部状态栏与顶栏状态用的服务端信息。失败不弹错：离线时它只是把状态点变灰。
    private suspend fun refreshServerStatus(activeRepository: LumigatherRepository) {
        when (val result = activeRepository.loadStatus()) {
            is ApiResult.Ok -> {
                // needsSetup 由服务端判定（它才知道有没有 passwordHash）；归登录子状态机管，
                // 用它刷新标记是为了让"这台服务器没设密码"的提醒在重启后依然成立。
                onServerNeedsSetup(result.value.needsSetup)
                channel.mutate {
                    it.copy(online = result.value.ok, serverVersion = result.value.version)
                }
            }

            is ApiResult.Err -> channel.mutate { it.copy(online = false) }
        }
    }

    /**
     * 加载当前这一层（走 `/api/dir`，不是 `/api/images`）。
     *
     * 为什么换接口：/api/images 只回图片，拿不到"这一层有哪些子目录、各有多少张、是不是空"，
     * 而层级浏览全靠这三件事。/api/dir 一次给全，且不分页（服务端按层返回本层全部图片）。
     */
    private suspend fun loadCurrentDir(categoryName: String) {
        val activeRepository = repositoryProvider() ?: return
        // 发起时占一个序号；响应回来先比对，被后来的请求取代就什么都不写（见 pageGeneration 的注释）
        val myGeneration = ++pageGeneration
        val rootPath = channel.state.categories.firstOrNull { it.name == categoryName }?.rootPath.orEmpty()
        val relativePath = currentRelativePath()

        channel.mutate {
            it.copy(
                isLoadingPage = true,
                isLoadingMore = false,
                pageError = null,
                // 换层：上一层的条目与包内图都作废（包内图由归档子状态机随新目录重扫）
                dirEntries = emptyList(),
                archiveImages = emptyList(),
                hasMore = false,
            )
        }
        // 面包屑**不在这里更新**。提前改它、内容却还没到，界面就必然停在
        // 「路径已经是新目录、内容还是旧目录」这个错配态；万一旧响应又覆盖一次，就卡住不恢复。
        // 所以只在下面"响应被接受"的那次 mutate 里，与内容一起写 —— 两者永远同源。
        val crumbs = listOf(categoryName) + pathStack
        val canGoUp = pathStack.isNotEmpty()

        when (val result = activeRepository.loadDir(rootPath, relativePath)) {
            is ApiResult.Ok -> {
                // 被更新的请求取代：这次响应对应的目录已经不在屏幕上了。
                // 连 persistPathToMemory 也不能做 —— 那会把"上次浏览位置"记成用户已经离开的目录。
                if (myGeneration != pageGeneration) return
                val entries = mapDirToEntries(result.value)
                // 换层后若原来放大的那张已不在本层（或换了目录），必须清空：
                // 否则会留下一张"看不见的图"仍在放大集合里，界面表现为下次进目录莫名放大
                val expandedKey = channel.state.expandedEntryKey
                val stillPresent = expandedKey != null && entries.any { entry ->
                    entry is GridEntry.Picture && entry.item.url.key == expandedKey
                }
                channel.mutate {
                    it.copy(
                        dirEntries = entries,
                        // 面包屑与内容在同一次 mutate 里写：不留下"路径换了内容没换"的中间态
                        breadcrumbs = crumbs,
                        canGoUp = canGoUp,
                        expandedEntryKey = if (stillPresent) expandedKey else null,
                        isLoadingPage = false,
                        // dir 接口不分页：本层一次给全，所以不存在"还有更多"
                        hasMore = false,
                        loadedCount = result.value.images.size,
                        totalCount = result.value.images.size,
                    )
                }
                // 写入挂在"拿到 Ok 之后"：恢复失效回退时，这里记下的是**回退后的真实路径**；
                // 若写在 loadCategory 之后，就会把失效路径又写回去（下次还是错的那层）
                persistPathToMemory(rootPath)
            }

            is ApiResult.Err -> {
                // 旧请求的错误同样要丢：否则它会把新目录的加载状态改成"失败"，
                // 而屏幕上显示的内容其实是新目录
                if (myGeneration != pageGeneration) return
                // 失败时不改面包屑：界面上的路径仍与"当前内容"配套
                channel.mutate { it.copy(isLoadingPage = false, pageError = result.error) }
            }
        }
    }

    /**
     * 只重新拉分类列表（改完分类显示名/颜色后刷新左栏）。
     *
     * 与 [loadCategory] 的区别：不动目录栈、不动选中分类、不重拉图片 ——
     * 用户只是改了个名字，把整页内容重建一遍反而会让他丢失当前浏览位置。
     *
     * 张数会沿用旧值：`loadCategories()` 不带张数（它故意不取，8 个分类各一次扫盘要十几秒），
     * 而左栏一直显示"未知"会让用户以为分类空了。
     */
    suspend fun reloadCategoriesOnly() {
        val activeRepository = repositoryProvider() ?: return
        val previousCounts = channel.state.categories.associate { category ->
            category.name to (category.imageCount to category.countState)
        }
        when (val result = activeRepository.loadCategories()) {
            is ApiResult.Ok -> channel.mutate { state ->
                val merged = result.value.map { category ->
                    previousCounts[category.name]?.let { (imageCount, countState) ->
                        category.copy(imageCount = imageCount, countState = countState)
                    } ?: category
                }
                state.copy(categories = merged)
            }

            // 刷新失败保持旧值：用户刚保存成功，不该被一条刷新错误打断（数据其实已经写进服务端）
            is ApiResult.Err -> Unit
        }
    }

    // 面包屑 = 分类名 + 栈里每一层；能否上级 = 栈非空
    private fun applyPage(page: PagedImages, append: Boolean) {
        channel.mutate { current ->
            val merged = if (append) current.images + page.images else page.images
            current.copy(
                images = merged,
                isLoadingPage = false,
                isLoadingMore = false,
                pageError = null,
                loadedCount = merged.size,
                totalCount = page.total,
                hasMore = !page.isEnd,
            )
        }
    }

    /**
     * 后台补各分类张数。并发上限 3：单个请求要扫盘（实测最慢 3.4 秒），
     * 8 个全并发会把 NAS 的盘压住，3 个是"明显变快又不打爆"的折中。
     *
     * 回调时机：数据层在整批探测合并之后统一回调，所以界面表现为"张数整批到齐后刷新一次"。
     */
    private suspend fun fillCategoryCounts(categoryNames: List<String>) {
        val activeRepository = repositoryProvider() ?: return
        activeRepository.refreshCategoryCounts(
            categoryNames = categoryNames,
            maxConcurrent = DEFAULT_COUNT_CONCURRENCY,
        ) { updated ->
            channel.mutate { current ->
                current.copy(categories = current.categories.map { existing ->
                    if (existing.name == updated.name) updated else existing
                })
            }
        }
    }
}

/**
 * `/api/dir` 的一层 → 网格条目（三条渲染规则的唯一落点）。
 *
 * 规则（实测数据确认过）：
 * 1. `hasSub = true` → 文件夹卡片。**不看 count**：count = -1 表示"未知"（后端递归缓存没覆盖时
 *    单层扫描回落会这样给，实测 65 个目录全是 -1），把它当 0 会把有图目录直接吞掉
 * 2. `hasSub = false` 且有 leafImages → 不画卡片，图片直接摊进网格（叶子目录不该再点一次）
 * 3. `hasSub = false` 且没有图 → 不产出条目（真空目录不占位）
 *
 * images（本层直接含的图）排在子目录之后：先看到"还有哪些目录"，再看本层散图。
 */
internal fun mapDirToEntries(page: DirPage): List<GridEntry> {
    val entries = ArrayList<GridEntry>(page.subdirs.size + page.images.size)
    page.subdirs.forEach { subdir ->
        when {
            subdir.hasSub -> entries.add(
                GridEntry.Folder(
                    name = subdir.name,
                    path = subdir.relPath,
                    count = subdir.count,
                    mtime = subdir.mtime,
                    hasSub = subdir.hasSub,
                ),
            )

            subdir.leafImages.isNotEmpty() -> subdir.leafImages.forEach { image ->
                // 摊平出来的图记住它的归属目录：排序时图片要跟着所属目录的位置走
                entries.add(GridEntry.Picture(image, ownerDir = subdir.name))
            }
            // else：无子目录且无图 → 真空目录，不产出
        }
    }
    page.images.forEach { image -> entries.add(GridEntry.Picture(image)) }
    return entries
}
