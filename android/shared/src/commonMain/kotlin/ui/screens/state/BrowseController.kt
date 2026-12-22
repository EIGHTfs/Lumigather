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
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import com.eightfs.lumigather.data.CachedLayer
import com.eightfs.lumigather.data.CategoryCountStore
import com.eightfs.lumigather.data.SidebarEntryId
import com.eightfs.lumigather.data.CategoryView
import com.eightfs.lumigather.data.CountState
import com.eightfs.lumigather.data.DirMemoryStore
import com.eightfs.lumigather.data.DirPage
import com.eightfs.lumigather.data.DEFAULT_COUNT_CONCURRENCY
import com.eightfs.lumigather.data.DEFAULT_PAGE_SIZE
import com.eightfs.lumigather.data.LayerCache
import com.eightfs.lumigather.data.ValidationIssue
import com.eightfs.lumigather.data.ValidationSeverity
import com.eightfs.lumigather.data.LayerValidators
import com.eightfs.lumigather.data.LayerSnapshot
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
    // 分类张数缓存：启动先用上次的值，后台再刷新（省掉一轮 8 次扫盘，实测合计 3 秒多）
    private val categoryCountStoreProvider: (() -> CategoryCountStore)? = null,
    // 当前服务器的规范化 key：多服务器隔离用，由 facade 注入（它才有地址存储）
    private val serverKeyProvider: () -> String = { "" },
    // 按层缓存：命中则零请求秒切；可注入以便测试计数请求次数
    private val layerCache: LayerCache = LayerCache(),
    // 压缩包扫描：与目录读取同属一次层加载（同一个绝对目录、同一代次并行取回）。
    // 由 facade 注入归档子状态机的纯扫描函数 —— 这里只负责编排与统一提交，归档侧不碰状态。
    private val scanArchiveLayer: suspend (absoluteDir: String) -> ArchiveLayerResult = { dir ->
        ArchiveLayerResult(dir, emptyList(), emptyList(), null)
    },
    // 校验结果的上报口：默认打印；测试可注入断言。校验不阻塞渲染，所以没有返回值也没回调进界面。
    private val onValidationIssues: (List<ValidationIssue>) -> Unit = { issues ->
        issues.forEach { issue ->
            println("[layer-validate] ${issue.severity} ${issue.validator}: ${issue.message}")
        }
    },
) {

    /**
     * 目录栈：只在本类内部存在，**不暴露给 UI**。
     *
     * 界面需要的信息只有两样：面包屑文本、能不能返回上级 —— 这两个由 [publishBreadcrumbs] 写进状态。
     * 把栈本身放进状态会让页面有能力"改栈"，那正是层级导航最容易出 bug 的地方（栈与显示不同步）。
     */
    private val pathStack: MutableList<String> = mutableListOf()

    /**
     * 记忆存储延迟解析：它要 Android Context，而状态机的构造时机可能早于上下文安装
     * （单测环境也根本没有 Context）。拿不到就当"这台机器没有记忆"，导航照常。
     */
    private val dirMemory: DirMemoryStore? by lazy {
        runCatching { dirMemoryStoreProvider?.invoke() }.getOrNull()
    }

    // 张数缓存：拿不到就当作没有缓存，不能因为它让分类加载失败
    private val categoryCountStore: CategoryCountStore? by lazy {
        runCatching { categoryCountStoreProvider?.invoke() }.getOrNull()
    }

    /**
     * 主链路：服务端状态 → 分类列表 → 第一个分类的第一页 → 后台补各分类张数。
     *
     * 张数统计放最后且不阻塞首屏：8 个分类各要扫一次盘（实测冷启动合计 25 秒），
     * 等它等于白屏 25 秒。
     */
    suspend fun refreshContent(onCategoriesReady: (suspend () -> Unit)? = null) {
        val activeRepository = repositoryProvider() ?: return
        channel.mutate { it.copy(isLoadingCategories = true, categoryError = null) }
        refreshServerStatus(activeRepository)

        when (val result = activeRepository.loadCategories()) {
            is ApiResult.Err -> channel.mutate {
                it.copy(isLoadingCategories = false, categoryError = result.error)
            }

            is ApiResult.Ok -> {
                val categories = result.value
                // 先用上次缓存的张数把数字填上：不用等这一轮 8 次扫盘（实测合计 3 秒多）。
                // 缓存可能已经旧了 —— 后台的 fillCategoryCounts 马上会再刷一遍并覆盖
                val categoriesWithCounts = applyCachedCounts(categories)
                // 启动恢复：优先回到上次看的那个分类；没有记忆/记忆失效就用第一个
                val initialCategoryName = resolveInitialCategoryName(categoriesWithCounts)
                channel.mutate {
                    it.copy(
                        isLoadingCategories = false,
                        categories = categoriesWithCounts,
                        serverTitle = activeRepository.title,
                        // 筛选值是"分类"这一支；选谁由上面的恢复逻辑决定
                        filter = ContentFilter.Category(initialCategoryName.orEmpty()),
                    )
                }
                // 能拉到分类说明这台服务器可用：让设置态知道"现在有地址可退回了"
                onServerReady()
                // 分类已落进 state：此后互不依赖的三件事并行 ——
                // 外部回调（收藏/游客加载）、首屏页、8 个分类的张数探测
                coroutineScope {
                    if (onCategoriesReady != null) launch { onCategoriesReady() }
                    if (initialCategoryName != null) {
                        // 切到该分类会自动带出它上次停留的目录层（restorePathFromMemory）
                        launch { loadCategory(initialCategoryName) }
                        launch { fillCategoryCounts(categories.map { it.name }) }
                    }
                }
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
    /**
     * 把"详情页顺带取到的某一层"写进按层缓存。
     *
     * 用户看完文件夹详情很可能就直接点进某个子目录 —— 这次 `loadDir` 的响应正是那一层的内容，
     * 写进缓存后点进去是零请求秒开。面包屑按该层自身深度生成（不是当前浏览层的栈）。
     */
    fun cacheLayer(categoryName: String, rootPath: String, relativePath: String, page: DirPage) {
        val entries = mapDirToEntries(page)
        val depth = relativePath.split('/').filter { it.isNotEmpty() }
        layerCache.put(
            layerCache.key(rootPath, relativePath),
            CachedLayer(
                entries = entries,
                breadcrumbs = listOf(categoryName) + depth,
                canGoUp = depth.isNotEmpty(),
                loadedCount = page.images.size,
                totalCount = page.images.size,
                hasMore = false,
            ),
        )
    }

    /**
     * 直接打开"分类 + 相对路径"这一层（搜索命中跳转用）。
     *
     * 与 [loadCategory] 的区别：它把相对路径拆成层级压栈，所以面包屑与"返回上级"都能正常工作。
     */
    suspend fun openCategoryPath(categoryName: String, relativePath: String) {
        pathStack.clear()
        relativePath.split('/').filter { it.isNotEmpty() }.forEach { pathStack.add(it) }
        channel.mutate { it.copy(filter = ContentFilter.Category(categoryName)) }
        loadCurrentDir(categoryName)
    }

    suspend fun loadCategory(categoryName: String) {
        // 切分类先清栈：否则会带着上一个分类的层级
        pathStack.clear()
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

        channel.mutate { it.copy(isLoadingMore = true) }
        when (val result = activeRepository.loadPageForCategory(
            categoryName = categoryName,
            offset = current.loadedCount,
            limit = DEFAULT_PAGE_SIZE,
        )) {
            is ApiResult.Ok -> applyPage(result.value, append = true)
            is ApiResult.Err -> channel.mutate { it.copy(isLoadingMore = false, pageError = result.error) }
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
        // 手动重试/下拉刷新：当前层内容可能已变（文件被删/新增），先清掉这一层再取
        val rootPath = current.categories.firstOrNull { it.name == categoryName }?.rootPath.orEmpty()
        layerCache.invalidate(layerCache.key(rootPath, currentRelativePath()))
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
        // 换服务器：缓存全部作废（旧服务器的层级在新服务器上没有任何意义）
        layerCache.clear()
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
    // 用带计时的版本量往返毫秒 —— 延迟只能是客户端测，服务端不知道自己那边有多远。
    private suspend fun refreshServerStatus(activeRepository: LumigatherRepository) {
        when (val result = activeRepository.loadStatusTimed()) {
            is ApiResult.Ok -> {
                val status = result.value.status
                // needsSetup 由服务端判定（它才知道有没有 passwordHash）；归登录子状态机管，
                // 用它刷新标记是为了让"这台服务器没设密码"的提醒在重启后依然成立。
                onServerNeedsSetup(status.needsSetup)
                channel.mutate {
                    it.copy(
                        online = status.ok,
                        serverVersion = status.version,
                        // 只有量到了才写；量不到保持 null，界面就不显示延迟而不是报一个假数字
                        latencyMs = result.value.latencyMs.takeIf { it >= 0 },
                    )
                }
            }

            is ApiResult.Err -> channel.mutate { it.copy(online = false, latencyMs = null) }
        }
    }

    /**
     * 层加载代数：每次开始加载一层就 +1。
     *
     * 目录内容与压缩包扫描是并发取回的：两者回来时都要比对代数，
     * 不是当前这次加载的一律丢弃 —— 否则慢响应晚到会把用户已经切走后的新层内容盖回去，
     * 表现为"内容忽多忽少、有时只有一半"。
     */
    private var layerGeneration: Long = 0

    /**
     * 加载当前这一层：目录内容（`/api/dir`）与压缩包内容（`/api/zip/scan`）一起取、一起提交。
     *
     * 这是"当前层内容"的唯一加载入口：启动恢复、切分类、进/退目录、面包屑跳转、搜索跳转、刷新
     * 全部走这里。绝对路径在这里算一次，同时喂给两个请求；结果先挂代数再提交，保证两半
     * 永远属于同一个目录、同一代加载，不会出现"目录是这一层、压缩包是上一层"或一半缺失。
     *
     * 为什么目录不用 `/api/images`：它只回图片，拿不到"这一层有哪些子目录、各有多少张、是不是空"，
     * 而层级浏览全靠这三件事。`/api/dir` 一次给全，且不分页（服务端按层返回本层全部图片）。
     */
    private suspend fun loadCurrentDir(categoryName: String) {
        val activeRepository = repositoryProvider() ?: return
        val rootPath = channel.state.categories.firstOrNull { it.name == categoryName }?.rootPath.orEmpty()
        val relativePath = currentRelativePath()
        // 当前层的绝对目录：目录接口按 (rootPath, relativePath) 取，压缩包扫描按同一个绝对目录扫
        val absoluteDir = if (relativePath.isEmpty()) rootPath else "$rootPath/$relativePath"
        val cacheKey = layerCache.key(rootPath, relativePath)
        val generation = ++layerGeneration

        // 命中：零请求恢复整层，面包屑与内容一次写入（不留"路径新、内容旧"的中间态）。
        // 压缩包不缓存（包会被其它设备增删），仍按同一绝对目录重扫 —— 只认这一代的结果。
        val cached = layerCache.get(cacheKey)
        if (cached != null) {
            channel.mutate {
                it.copy(
                    dirEntries = cached.entries,
                    breadcrumbs = cached.breadcrumbs,
                    canGoUp = cached.canGoUp,
                    isLoadingPage = false,
                    isLoadingMore = false,
                    pageError = null,
                    hasMore = cached.hasMore,
                    loadedCount = cached.loadedCount,
                    totalCount = cached.totalCount,
                    archiveDir = absoluteDir,
                    archives = emptyList(),
                    archiveImages = emptyList(),
                    archivesLoading = absoluteDir.isNotEmpty(),
                    archiveScanError = null,
                )
            }
            persistPathToMemory(rootPath)
            // 缓存里的内容也可能来自错配（历史 bug 写进去的），校验报 Error 就清掉重拉一次
            if (reportLayerValidation(cached.entries, categoryName, relativePath, rootPath)) {
                loadCurrentDir(categoryName)
                return
            }
            applyArchiveScan(absoluteDir, generation)
            return
        }

        // 未命中：只置加载态，**不提前造面包屑** —— 内容没到就写路径会显示"路径是新的、内容是旧的"
        val crumbs = listOf(categoryName) + pathStack
        val canGoUp = pathStack.isNotEmpty()

        channel.mutate {
            it.copy(
                isLoadingPage = true,
                isLoadingMore = false,
                pageError = null,
                breadcrumbs = emptyList(),
                // 换层：上一层的内容全部作废（目录与压缩包一起清，避免旧层的包内图留在新层里）
                dirEntries = emptyList(),
                hasMore = false,
                archiveDir = absoluteDir,
                archives = emptyList(),
                archiveImages = emptyList(),
                archivesLoading = absoluteDir.isNotEmpty(),
                archiveScanError = null,
            )
        }

        coroutineScope {
            val dirDeferred = async { activeRepository.loadDir(rootPath, relativePath) }
            val archiveDeferred = async { scanArchiveLayer(absoluteDir) }
            val result = dirDeferred.await()
            val archiveOutcome = archiveDeferred.await()
            // 回来时先比对代数：已换层/换分类/刷新过就整份丢弃（含压缩包，不留半层旧内容）
            if (generation != layerGeneration) return@coroutineScope

            when (result) {
                is ApiResult.Ok -> {
                    // 结果校验：这份数据是否仍对应当前意图。不等则丢弃（不写状态、不写缓存）——
                    // 慢响应后到时用户可能已经换了分类或换了层。
                    if (!isStillExpected(categoryName, relativePath)) return@coroutineScope

                    val entries = mapDirToEntries(result.value)
                    // 换层后若原来放大的那张已不在本层（或换了目录），必须清空：
                    // 否则会留下一张"看不见的图"仍在放大集合里，界面表现为下次进目录莫名放大
                    val expandedKey = channel.state.expandedEntryKey
                    val stillPresent = expandedKey != null && entries.any { entry ->
                        entry is GridEntry.Picture && entry.item.url.key == expandedKey
                    }
                    val loadedCount = result.value.images.size

                    layerCache.put(
                        cacheKey,
                        CachedLayer(
                            entries = entries,
                            breadcrumbs = crumbs,
                            canGoUp = canGoUp,
                            loadedCount = loadedCount,
                            totalCount = loadedCount,
                            hasMore = false,
                        ),
                    )

                    // 目录内容与压缩包内容在同一次 mutate 里写入：两者要么一起是这一层，要么都不写
                    channel.mutate {
                        it.copy(
                            dirEntries = entries,
                            breadcrumbs = crumbs,
                            canGoUp = canGoUp,
                            expandedEntryKey = if (stillPresent) expandedKey else null,
                            isLoadingPage = false,
                            // dir 接口不分页：本层一次给全，所以不存在"还有更多"
                            hasMore = false,
                            loadedCount = loadedCount,
                            totalCount = loadedCount,
                            archiveDir = archiveOutcome.dir,
                            archives = archiveOutcome.archives,
                            archiveImages = archiveOutcome.archiveImages,
                            archivesLoading = false,
                            archiveScanError = archiveOutcome.error,
                        )
                    }
                    // 写入挂在"拿到 Ok 之后"：恢复失效回退时，这里记下的是**回退后的真实路径**；
                    // 若写在 loadCategory 之后，就会把失效路径又写回去（下次还是错的那层）
                    persistPathToMemory(rootPath)
                    // 刚拉到的内容也可能不属于本层（服务端/客户端任一侧错乱），Error 就重拉一次
                    if (reportLayerValidation(entries, categoryName, relativePath, rootPath)) {
                        loadCurrentDir(categoryName)
                    }
                }

                is ApiResult.Err -> {
                    if (!isStillExpected(categoryName, relativePath)) return@coroutineScope
                    channel.mutate {
                        it.copy(
                            isLoadingPage = false,
                            pageError = result.error,
                            archiveDir = archiveOutcome.dir,
                            archives = archiveOutcome.archives,
                            archiveImages = archiveOutcome.archiveImages,
                            archivesLoading = false,
                            archiveScanError = archiveOutcome.error,
                        )
                    }
                }
            }
        }
    }

    /**
     * 只扫压缩包这一半（目录部分已经由缓存恢复时用），结果写回前比对代数。
     *
     * 代数变了说明用户已换层/换分类/刷新，这份结果属于旧层，丢弃 —— 不能把它盖到新层上。
     */
    private suspend fun applyArchiveScan(absoluteDir: String, generation: Long) {
        val outcome = scanArchiveLayer(absoluteDir)
        if (generation != layerGeneration) return
        channel.mutate { current ->
            current.copy(
                archiveDir = outcome.dir,
                archives = outcome.archives,
                archiveImages = outcome.archiveImages,
                archivesLoading = false,
                archiveScanError = outcome.error,
            )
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

    /**
     * 跑全部层校验并把结果交给上报口。
     *
     * 命中缓存与未命中两条路径都调 —— 缓存里的数据同样可能有问题（例如写入时就带着缺字段）。
     * 校验结果**不影响显示**：调用方在写完状态之后才调这里。
     */
    /**
     * 已经自动重载过的层 key。
     *
     * 防止"校验报错 → 重载 → 校验还报错 → 再重载"的死循环：同一层只自动刷一次，
     * 之后再有问题就只上报，交给用户手动刷新。
     */
    private val autoRetriedLayerKeys = mutableSetOf<String>()

    /**
     * 跑该层的校验器。
     *
     * 返回 true 表示"检出 Error 且已经清掉该层缓存，调用方应重新加载"。
     * 校验本身只读取条目、不改任何状态；副作用仅限"清缓存"这一步，且被 [autoRetriedLayerKeys] 限流。
     */
    private fun reportLayerValidation(
        entries: List<GridEntry>,
        categoryName: String,
        relativePath: String,
        rootPath: String,
    ): Boolean {
        val issues = LayerValidators.run(
            LayerSnapshot(
                entries = entries,
                categoryName = categoryName,
                relativePath = relativePath,
                rootPath = rootPath,
            ),
        )
        if (issues.isEmpty()) return false
        onValidationIssues(issues)

        // 只有 Error 级才值得打断用户去重载；Warn 只是观测信息
        if (issues.none { it.severity == ValidationSeverity.Error }) return false

        val key = layerCache.key(rootPath, relativePath)
        // add 返回 false 说明这一层已经自动刷过，不再循环
        if (!autoRetriedLayerKeys.add(key)) return false
        layerCache.invalidate(key)
        return true
    }

    /**
     * 响应是否仍对应当前意图：分类与相对路径都要相同。
     *
     * 用"结果自带的身份"比对，而不是请求序号 —— 新请求若因协程取消根本没发出，
     * 序号不会自增，旧响应就能通过序号检查；而身份比对在这种情况下依然会丢弃它。
     */
    private fun isStillExpected(categoryName: String, relativePath: String): Boolean =
        channel.state.filter == ContentFilter.Category(categoryName) &&
            currentRelativePath() == relativePath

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
     * 用本地缓存的张数把分类数字填上。
     *
     * 只给「缓存里有」的分类填：没见过的分类仍保持 UNKNOWN，等后台探测。
     * 缓存是增强不是真源 —— 读不到就当没有，不影响后面的刷新。
     */
    private fun applyCachedCounts(categories: List<CategoryView>): List<CategoryView> {
        val store = categoryCountStore ?: return categories
        val cached = runCatching { store.readCounts(serverKeyProvider()) }.getOrNull().orEmpty()
        if (cached.isEmpty()) return categories
        return categories.map { category ->
            val count = cached[SidebarEntryId.category(category.name)] ?: return@map category
            category.copy(imageCount = count, countState = CountState.READY)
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
        // 整批刷完写一次缓存：每个分类写一次 = 8 次序列化，没必要
        val store = categoryCountStore ?: return
        val counts = activeRepository.categories()
            .filter { it.countState == CountState.READY }
            .associate { SidebarEntryId.category(it.name) to it.imageCount }
        if (counts.isNotEmpty()) {
            runCatching { store.writeCounts(serverKeyProvider(), counts) }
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
                entries.add(
                    GridEntry.Picture(
                        image,
                        ownerDir = subdir.name,
                        // 同一个叶子目录的所有图共享该目录的 mtime，分组头显示与排序都用它
                        ownerMtime = subdir.mtime,
                    ),
                )
            }
            // else：无子目录且无图 → 真空目录，不产出
        }
    }
    page.images.forEach { image -> entries.add(GridEntry.Picture(image)) }
    return entries
}
