// 收藏子状态机：收藏列表、游客上传列表、"当前这张图收没收藏"、增删中状态、失败提示。
//
// 它是第 6 个子状态机，和浏览/下载/登录/设置/侧栏同级：只通过 StateChannel 读写状态，
// 跨功能的动作全部靠构造时注入的回调，不持有任何兄弟状态机：
//   - [repositoryProvider]：拿"现在那台服务器"的仓库（换地址会整体替换，所以给 provider 不给实例）；
//   - [tokenProvider]：写接口要 Bearer token，token 归登录子状态机管，这里只"取用"不"保管"；
//   - [onRequestLogin]：未登录时点收藏 → 直接借用登录弹层的入口，**不在这里重新实现登录判断**。
//
// src 一律走 MediaSrc.normalize：收藏的比对与去重全靠它，混用原始写法会让同一张图被当成两张。

package ui.screens.state

import com.eightfs.lumigather.data.ApiError
import com.eightfs.lumigather.data.ApiResult
import com.eightfs.lumigather.data.CategoryCountStore
import com.eightfs.lumigather.data.CategoryView
import com.eightfs.lumigather.data.FavoriteEntry
import com.eightfs.lumigather.data.FavoriteRequest
import com.eightfs.lumigather.data.ImageRef
import com.eightfs.lumigather.data.LumigatherRepository
import com.eightfs.lumigather.data.MediaSrc
import com.eightfs.lumigather.data.UploadedEntry
import com.eightfs.lumigather.data.VIRTUAL_COUNT_FAVORITES
import com.eightfs.lumigather.data.VIRTUAL_COUNT_GUEST
import com.eightfs.lumigather.data.toImageItem

class FavoriteController(
    private val channel: StateChannel,
    private val repositoryProvider: () -> LumigatherRepository?,
    private val tokenProvider: () -> String,
    private val onRequestLogin: () -> Unit,
    // 收藏/游客张数缓存：列表拉回来后写一次，下次启动首屏先显示它
    private val categoryCountStoreProvider: (() -> CategoryCountStore)? = null,
    private val serverKeyProvider: () -> String = { "" },
) {

    /** 拉收藏列表（游客也能看）。失败给中文提示，不静默。 */
    suspend fun loadFavorites() {
        val activeRepository = repositoryProvider() ?: return
        channel.mutate { it.copy(favoritesLoading = true) }
        when (val result = activeRepository.loadFavorites()) {
            is ApiResult.Ok -> applyFavorites(result.value, activeRepository)
            is ApiResult.Err -> channel.mutate {
                it.copy(
                    favoritesLoading = false,
                    actionHint = describeFailure(LOAD_FAVORITES_FAILED, result.error),
                )
            }
        }
    }

    /** 拉游客上传列表（游客也能看）。 */
    suspend fun loadGuestUploads() {
        val activeRepository = repositoryProvider() ?: return
        channel.mutate { it.copy(guestLoading = true) }
        when (val result = activeRepository.loadUploaded()) {
            is ApiResult.Ok -> applyGuest(result.value, activeRepository)
            is ApiResult.Err -> channel.mutate {
                it.copy(
                    guestLoading = false,
                    actionHint = describeFailure(LOAD_GUEST_FAILED, result.error),
                )
            }
        }
    }

    /**
     * 收藏 / 取消收藏当前详情图。
     *
     * 三个前置判断的顺序就是用户能感知到的行为：
     * 1) 没有选中图 → 什么都不做；
     * 2) 未登录 → 弹登录（登录成功后用户再点一次即可，不做"登录后自动补收藏"这种隐式动作）；
     * 3) 已有一次增删在飞 → 直接返回（防连点，服务端没有幂等保护）。
     */
    suspend fun toggleFavorite() {
        val image = channel.state.selectedImage ?: return
        toggleFavorite(image)
    }

    /**
     * 收藏/取消收藏**指定那张图**（卡片右下角的心形走这条）。
     *
     * 与上面无参版本共用同一套前置判断与增删逻辑：登录判断只有一份，
     * "已有一次增删在飞就返回"也只有一份（服务端没有幂等保护，连点会产生两次相反请求）。
     */
    suspend fun toggleFavorite(image: com.eightfs.lumigather.data.ImageItem) {
        val current = channel.state
        if (!current.auth.loggedIn) {
            onRequestLogin()
            return
        }
        if (current.favoriteActionSrc.isNotEmpty()) return

        val activeRepository = repositoryProvider() ?: return
        val src = image.relativeUrl
        if (src.isEmpty()) {
            channel.mutate { it.copy(actionHint = NO_MEDIA_SRC) }
            return
        }

        channel.mutate { it.copy(favoriteActionSrc = src) }
        val token = tokenProvider()
        if (src in current.favoriteSrcs) {
            remove(activeRepository, src, token)
        } else {
            // cat 要取"这张图自己属于哪个分类"，不能取"当前正在看哪个视图"：
            // 在收藏视图里取消再收藏时当前视图是 Favorites，取视图分类会得到空值，写进去就变未分类。
            // 图片自身的 category 只在它是真实分类名时采信（压缩包图的 category 存的是包名，不能当分类）。
            val ownCategory = image.category.takeIf { candidate ->
                candidate.isNotBlank() && current.categories.any { it.name == candidate }
            }
            val categoryForFavorite = ownCategory ?: current.selectedCategoryView?.name.orEmpty()
            // root 同理：跟随上面确定的分类取它配置的根，而不是"当前视图"的根
            val rootForFavorite = current.categories
                .firstOrNull { it.name == categoryForFavorite }
                ?.rootPath
                ?: current.selectedCategoryView?.rootPath.orEmpty()
            add(
                activeRepository, image, src, categoryForFavorite,
                rootForFavorite, token,
            )
        }
    }

    private suspend fun add(
        activeRepository: LumigatherRepository,
        image: com.eightfs.lumigather.data.ImageItem,
        src: String,
        categoryLabel: String,
        categoryRoot: String,
        token: String,
    ) {
        val request = FavoriteRequest(
            src = src,
            name = image.name,
            title = image.name,
            cat = categoryLabel,
            dir = image.path.substringBeforeLast('/'),
            size = image.sizeText,
            root = categoryRoot,
        )
        when (val result = activeRepository.addFavorite(request, token)) {
            is ApiResult.Ok -> {
                applyFavorites(result.value.favorites, activeRepository)
                channel.mutate {
                    it.copy(
                        favoriteActionSrc = "",
                        actionHint = if (result.value.alreadyExists) ALREADY_FAVORITED else FAVORITED,
                    )
                }
            }

            is ApiResult.Err -> channel.mutate {
                it.copy(favoriteActionSrc = "", actionHint = describeFailure(ADD_FAILED, result.error))
            }
        }
    }

    private suspend fun remove(activeRepository: LumigatherRepository, src: String, token: String) {
        when (val result = activeRepository.removeFavorite(src, token)) {
            is ApiResult.Ok -> {
                applyFavorites(result.value, activeRepository)
                channel.mutate { it.copy(favoriteActionSrc = "", actionHint = UNFAVORITED) }
            }

            is ApiResult.Err -> channel.mutate {
                it.copy(favoriteActionSrc = "", actionHint = describeFailure(REMOVE_FAILED, result.error))
            }
        }
    }

    /**
     * 用服务端回传的列表整体替换本地收藏。
     *
     * 不做"本地增删一条"的增量更新：服务端在 alreadyExists / 并发删除等情况下回的是权威列表，
     * 以它为准才不会出现"界面已收藏、服务端没有"的漂移。
     */
    private fun applyFavorites(entries: List<FavoriteEntry>, activeRepository: LumigatherRepository) {
        // 按规范化 src 去重：旧数据里同一张图可能同时存在"完整 URL"和"相对路径"两条记录，
        // 不去重的话网格里会出现两张一模一样的图、计数也会虚高。
        val uniqueEntries = entries.distinctBy { it.src }
        val categoryList = channel.state.categories
        val images = uniqueEntries.map { entry ->
            // 历史记录里的 cat 可能是展示用的 label（例如 "崩坏 3"），与内部 name（"崩坏3"）差一个空格。
            // 收藏分组按 cat 精确分桶，不归一就会裂成两组，所以读取时统一折回 name。
            val normalized = normalizeFavoriteCategory(entry.cat, categoryList)
            // cat 为空的老记录：用 root 绝对路径按最长前缀反推所属分类（与网页端 favCat 同一口径），
            // 推不出来才落到"未分类"分组，而不是当成无归属的散图。
            val finalCategory = if (normalized.isBlank()) {
                inferCategoryFromRoot(entry.root, categoryList).ifBlank { UNCATEGORIZED_LABEL }
            } else {
                normalized
            }
            entry.copy(cat = finalCategory)
                .toImageItem(ImageRef.File(activeRepository.resolveMediaUrl(entry.src)))
        }
        channel.mutate {
            it.copy(
                favoriteImages = images,
                favoriteSrcs = uniqueEntries.map { it.src }.toSet(),
                favoriteCount = images.size,
                favoritesLoading = false,
            )
        }
        writeVirtualCount(VIRTUAL_COUNT_FAVORITES, images.size)
    }

    /**
     * 用图片所在根目录反推它属于哪个分类。
     *
     * 老收藏记录可能没有分类值，只剩 root 绝对路径；这里按"最长前缀优先"匹配配置目录，
     * 与网页端反推同一口径（更深的配置目录更精确）。
     */
    private fun inferCategoryFromRoot(root: String, categories: List<CategoryView>): String {
        if (root.isBlank()) return ""
        return categories
            .filter { it.rootPath.isNotBlank() }
            .sortedByDescending { it.rootPath.length }
            .firstOrNull { root == it.rootPath || root.startsWith(it.rootPath + "/") }
            ?.name
            .orEmpty()
    }

    /**
     * 把收藏记录里的分类值折回分类的内部 name。
     *
     * 归一顺序固定：name 精确 → label 精确 → 去空白后 name → 去空白后 label → 原样返回。
     * 只用于显示分组，不改存储里的原值（以后真要迁移数据还留有原始依据）。
     */
    private fun normalizeFavoriteCategory(
        rawCategory: String,
        categories: List<CategoryView>,
    ): String {
        if (rawCategory.isBlank()) return rawCategory
        categories.firstOrNull { it.name == rawCategory }?.let { return it.name }
        categories.firstOrNull { it.label == rawCategory }?.let { return it.name }
        val compact = rawCategory.filterNot { it.isWhitespace() }
        categories.firstOrNull { it.name.filterNot { ch -> ch.isWhitespace() } == compact }
            ?.let { return it.name }
        categories.firstOrNull { it.label.filterNot { ch -> ch.isWhitespace() } == compact }
            ?.let { return it.name }
        return rawCategory
    }

    /**
     * 清空两套列表（换服务器时由 facade 调用）。
     *
     * 不清的话，用户换了服务器还会看到上一台的收藏与游客上传 —— 那些地址在新服务器上根本不存在，
     * 点开会 404，而界面上看不出任何异常。
     */
    fun resetLists() {
        channel.mutate {
            it.copy(
                favoriteImages = emptyList(),
                favoriteSrcs = emptySet(),
                guestImages = emptyList(),
                favoriteCount = 0,
                guestCount = 0,
                favoritesLoading = false,
                guestLoading = false,
                favoriteActionSrc = "",
            )
        }
    }

    private fun applyGuest(entries: List<UploadedEntry>, activeRepository: LumigatherRepository) {
        val images = entries.map { entry ->
            // 上传项的 url 与 src 都是相对地址（/uploads/xxx）；优先用 url（服务端明确给的可加载地址）
            entry.toImageItem(ImageRef.File(activeRepository.resolveMediaUrl(entry.url.ifBlank { entry.src })))
        }
        channel.mutate { it.copy(guestImages = images, guestCount = images.size, guestLoading = false) }
        writeVirtualCount(VIRTUAL_COUNT_GUEST, images.size)
    }

    private fun writeVirtualCount(key: String, count: Int) {
        val store = runCatching { categoryCountStoreProvider?.invoke() }.getOrNull() ?: return
        val serverKey = runCatching { serverKeyProvider() }.getOrDefault("")
        if (serverKey.isBlank()) return
        runCatching { store.writeVirtualCount(serverKey, key, count) }
    }

    // 失败提示统一成「做什么 + 为什么」：只说"失败"用户没法判断该重试还是该去登录
    private fun describeFailure(action: String, error: ApiError): String = "$action：${error.userMessage}"
}

private const val LOAD_FAVORITES_FAILED = "加载收藏失败"
// 收藏里既没有分类值、又推不出所属分类时，归到这个显式分组，而不是当成无归属的散图
private const val UNCATEGORIZED_LABEL = "未分类"
private const val LOAD_GUEST_FAILED = "加载游客上传失败"
private const val ADD_FAILED = "收藏失败"
private const val REMOVE_FAILED = "取消收藏失败"
private const val FAVORITED = "已收藏"
private const val UNFAVORITED = "已取消收藏"
private const val ALREADY_FAVORITED = "已经在收藏里了"
private const val NO_MEDIA_SRC = "这张图没有可收藏的地址"
