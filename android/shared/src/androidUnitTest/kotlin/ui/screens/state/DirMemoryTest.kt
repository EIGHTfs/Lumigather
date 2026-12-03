// 分类位置记忆的测试。
//
// 要钉住的都是"用户会直接感觉到"的行为：
// - 进两层 → 切走 → 切回，回到那两层（不是根）
// - 每个分类、每台服务器各记各的，互不污染
// - 记忆的路径被删了 → 只回退 1 级；再不行回根，并把纠正后的值写回
// - 存储写失败时导航照常（存储只是增强）
//
// 记忆的读/写都发生在浏览子状态机内部，所以这些断言全部走"切分类 / 进目录"这类用户动作，
// 不直接调用 store —— 顺带证明 UI 层确实不需要任何恢复/持久化回调。

package ui.screens.state

import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.AuthTokenStore
import com.eightfs.lumigather.data.DirMemoryStore
import com.eightfs.lumigather.data.HttpRawResponse
import com.eightfs.lumigather.data.HttpTransport
import kotlinx.coroutines.runBlocking
import ui.screens.download.DownloadFailureKind
import ui.screens.download.DownloadResult
import ui.screens.download.ImageDownloader
import ui.screens.settings.ServerAddressStore
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

private const val NOW_MS = 1_704_067_200_000L
private const val ROOT_A = "/root/a"
private const val ROOT_B = "/root/b"

private const val SITE_CONFIG_JSON = """
{"title":"拾光集","fsRoot":"/root","imagesPerRow":20,
 "categories":[
   {"name":"崩坏3","label":"崩坏3","color":"#c084fc"},
   {"name":"原神","label":"原神","color":"#4ade80"}],
 "directories":[{"path":"$ROOT_A","category":"崩坏3"},{"path":"$ROOT_B","category":"原神"}]}
"""

private const val STATUS_JSON = """{"ok":true,"needsSetup":false,"needsAuth":true,"authed":true,"version":"1.0.3"}"""

/** 目录内容按 path 分支：根 → Mods → .Mods 三层，其余（失效路径）一律空。 */
private fun dirJson(path: String): String = when (path) {
    "" -> """{"root":"$ROOT_A","path":"","sig":1,"subdirs":[
        {"name":"Mods","relPath":"Mods","count":3,"hasSub":true,"mtime":0}],"images":[]}"""

    "Mods" -> """{"root":"$ROOT_A","path":"Mods","sig":1,"subdirs":[
        {"name":".Mods","relPath":"Mods/.Mods","count":1,"hasSub":true,"mtime":0}],"images":[]}"""

    "Mods/.Mods" -> """{"root":"$ROOT_A","path":"Mods/.Mods","sig":1,"subdirs":[],"images":[
        {"name":"a.png","path":"$ROOT_A/Mods/.Mods/a.png","url":"/api/media?file=%2Fa","size":"1 KB","modified":"2023-08-18T06:56:03.097Z"}]}"""

    // 失效路径：目录被删后服务端对任何路径都返回空目录（不是 404）
    else -> """{"root":"$ROOT_A","path":"$path","sig":1,"subdirs":[],"images":[]}"""
}

private class MemoryAddressStore(initial: String) : ServerAddressStore {
    private var address = initial
    override fun read(): String = address
    override fun write(address: String) {
        this.address = address
    }
}

private object MemoryTokens : AuthTokenStore {
    override fun read() = null
    override fun write(token: String, expiresAtEpochMs: Long) = Unit
    override fun clear() = Unit
}

private object MemoryDownloader : ImageDownloader {
    override suspend fun saveToGallery(imageUrl: String, fileName: String): DownloadResult =
        DownloadResult.Failure(DownloadFailureKind.Unknown, "测试不下载")
}

private class DirTransport : HttpTransport {
    override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
        when {
            url.endsWith("/api/lumigather") -> HttpRawResponse(200, SITE_CONFIG_JSON, "application/json")
            url.endsWith("/api/dir") -> HttpRawResponse(200, dirJson(query["path"].orEmpty()), "application/json")
            url.endsWith("/api/status") -> HttpRawResponse(200, STATUS_JSON, "application/json")
            url.endsWith("/api/favorites") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/uploaded") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/zip/scan") -> HttpRawResponse(200, """{"ok":true,"zips":[]}""", "application/json")
            else -> HttpRawResponse(404, "{}", "application/json")
        }
}

/** 内存实现：可预置记录、可模拟写入失败、可断言最终落盘的值。 */
private class FakeDirMemoryStore(
    private val table: MutableMap<String, MutableMap<String, String>> = mutableMapOf(),
    private val failOnWrite: Boolean = false,
    private val activeCategories: MutableMap<String, String> = mutableMapOf(),
) : DirMemoryStore {
    var writeCalls: Int = 0
        private set

    override fun readLastPath(serverKey: String, categoryRoot: String): String =
        table[serverKey]?.get(categoryRoot).orEmpty()

    override fun readActiveCategory(serverKey: String): String? =
        activeCategories[serverKey]?.takeIf { it.isNotBlank() }

    override fun writeActiveCategory(serverKey: String, categoryRoot: String) {
        if (failOnWrite) throw IllegalStateException("disk full")
        activeCategories[serverKey] = categoryRoot
    }

    fun activeCategoryOf(serverKey: String): String? = activeCategories[serverKey]

    override fun writeLastPath(serverKey: String, categoryRoot: String, relativePath: String) {
        if (failOnWrite) throw IllegalStateException("disk full")
        writeCalls += 1
        table.getOrPut(serverKey) { mutableMapOf() }[categoryRoot] = relativePath
    }

    override fun clearServer(serverKey: String) {
        table.remove(serverKey)
        activeCategories.remove(serverKey)
    }

    fun valueOf(serverKey: String, categoryRoot: String): String =
        table[serverKey]?.get(categoryRoot).orEmpty()

    fun hasServer(serverKey: String): Boolean = table.containsKey(serverKey)
}

private fun holder(
    store: DirMemoryStore,
    address: String = "http://server.test",
): HomeStateHolder = HomeStateHolder(
    clientFactory = { baseUrl, onUnauthorized ->
        ApiClient(baseUrl, DirTransport(), onUnauthorized = onUnauthorized)
    },
    addressStore = MemoryAddressStore(address),
    imageDownloader = MemoryDownloader,
    authTokenStore = MemoryTokens,
    nowProvider = { NOW_MS },
    dirMemoryStoreProvider = { store },
)

class DirMemoryTest {

    @Test
    fun switchingBackToCategoryRestoresDeepPath() = runBlocking {
        val stateHolder = holder(FakeDirMemoryStore())
        stateHolder.bootstrap()
        // 进两层：崩坏3 → Mods → .Mods
        stateHolder.enterFolder("Mods")
        stateHolder.enterFolder(".Mods")
        assertEquals(listOf("崩坏3", "Mods", ".Mods"), stateHolder.state.breadcrumbs)

        stateHolder.selectFilter(ContentFilter.Category("原神"))
        stateHolder.selectFilter(ContentFilter.Category("崩坏3"))

        assertEquals(
            listOf("崩坏3", "Mods", ".Mods"),
            stateHolder.state.breadcrumbs,
            "切回该分类应停在原来那层，而不是回根",
        )
    }

    @Test
    fun twoCategoriesAreRememberedSeparately() = runBlocking {
        val store = FakeDirMemoryStore()
        val stateHolder = holder(store)
        stateHolder.bootstrap()
        // 崩坏3 进一层
        stateHolder.enterFolder("Mods")
        // 原神保持在根
        stateHolder.selectFilter(ContentFilter.Category("原神"))
        assertEquals(listOf("原神"), stateHolder.state.breadcrumbs)

        stateHolder.selectFilter(ContentFilter.Category("崩坏3"))
        assertEquals(listOf("崩坏3", "Mods"), stateHolder.state.breadcrumbs, "崩坏3 应回到 Mods")
        stateHolder.selectFilter(ContentFilter.Category("原神"))
        assertEquals(listOf("原神"), stateHolder.state.breadcrumbs, "原神应仍在根")
    }

    @Test
    fun twoServersDoNotShareMemory() = runBlocking {
        // 同一台 store、同一个 rootPath，但两台服务器：记忆必须按 serverKey 分栏
        val store = FakeDirMemoryStore()
        val first = holder(store, address = "http://nas-a.test:8081")
        first.bootstrap()
        first.enterFolder("Mods")
        val firstKey = "http://nas-a.test:8081"

        // 另一台服务器（同名 rootPath），不该命中第一台的记忆
        val second = holder(store, address = "http://nas-b.test:8081")
        second.bootstrap()

        assertEquals(listOf("崩坏3"), second.state.breadcrumbs, "另一台服务器应停在根")
        assertTrue(store.hasServer(firstKey), "第一台的记录还在")
    }

    @Test
    fun stalePathFallsBackOneLevelAndWritesBack() = runBlocking {
        val store = FakeDirMemoryStore(
            mutableMapOf("http://server.test" to mutableMapOf("$ROOT_A" to "Mods/Deleted")),
        )
        val stateHolder = holder(store)

        stateHolder.bootstrap()

        // Mods/Deleted 已失效（该层为空）→ 只回退 1 级到 Mods（Mods 有内容）
        assertEquals(listOf("崩坏3", "Mods"), stateHolder.state.breadcrumbs)
        assertEquals("Mods", store.valueOf("http://server.test", "$ROOT_A"), "要把回退后的真实路径写回")
    }

    @Test
    fun stalePathFallsBackToRootAndWritesEmpty() = runBlocking {
        val store = FakeDirMemoryStore(
            mutableMapOf("http://server.test" to mutableMapOf("$ROOT_A" to "Gone/Deep")),
        )
        val stateHolder = holder(store)

        stateHolder.bootstrap()

        // 退 1 级到 "Gone" 也是空 → 回根，并把 "" 写回（下次不再走这条失效路径）
        assertEquals(listOf("崩坏3"), stateHolder.state.breadcrumbs)
        assertEquals("", store.valueOf("http://server.test", "$ROOT_A"))
    }

    @Test
    fun writeFailureDoesNotBreakNavigation() = runBlocking {
        val store = FakeDirMemoryStore(failOnWrite = true)
        val stateHolder = holder(store)

        stateHolder.bootstrap()
        stateHolder.enterFolder("Mods")

        // 存储抛异常被吞掉：导航照常完成
        assertEquals(listOf("崩坏3", "Mods"), stateHolder.state.breadcrumbs)
        assertTrue(stateHolder.state.gridEntries.isNotEmpty() || stateHolder.state.breadcrumbs.size == 2)
    }

    @Test
    fun startupRestoresLastCategoryAndItsDirectoryLayer() = runBlocking {
        val store = FakeDirMemoryStore(
            table = mutableMapOf("http://server.test" to mutableMapOf("$ROOT_A" to "Mods/.Mods")),
            activeCategories = mutableMapOf("http://server.test" to ROOT_A),
        )
        val stateHolder = holder(store)

        stateHolder.bootstrap()

        // 上次看的是崩坏3 且停在 Mods/.Mods：启动后两者都该回来
        assertEquals(ContentFilter.Category("崩坏3"), stateHolder.state.filter)
        assertEquals(listOf("崩坏3", "Mods", ".Mods"), stateHolder.state.breadcrumbs)
    }

    @Test
    fun startupFallsBackToFirstCategoryWhenRememberedOneIsGone() = runBlocking {
        val store = FakeDirMemoryStore(
            activeCategories = mutableMapOf("http://server.test" to "/root/removed"),
        )
        val stateHolder = holder(store)

        stateHolder.bootstrap()

        assertEquals(ContentFilter.Category("崩坏3"), stateHolder.state.filter, "失效时回第一个分类")
        assertEquals(ROOT_A, store.activeCategoryOf("http://server.test"), "并把记忆纠正成第一个")
    }

    @Test
    fun startupWithoutMemoryUsesFirstCategory() = runBlocking {
        val stateHolder = holder(FakeDirMemoryStore())

        stateHolder.bootstrap()

        assertEquals(ContentFilter.Category("崩坏3"), stateHolder.state.filter)
        assertEquals(listOf("崩坏3"), stateHolder.state.breadcrumbs, "首次启动应停在根目录")
    }

    @Test
    fun twoServersRememberTheirOwnLastCategory() = runBlocking {
        val store = FakeDirMemoryStore()
        val first = holder(store, address = "http://nas-a.test:8081")
        first.bootstrap()
        first.selectFilter(ContentFilter.Category("原神"))
        assertEquals(ROOT_B, store.activeCategoryOf("http://nas-a.test:8081"))

        // 另一台服务器没有记忆 → 启动仍是第一个分类，不受 A 的记忆影响
        val second = holder(store, address = "http://nas-b.test:8081")
        second.bootstrap()

        assertEquals(ContentFilter.Category("崩坏3"), second.state.filter, "另一台服务器该用第一个分类")
    }

    @Test
    fun switchingCategoryUpdatesTheRememberedCategory() = runBlocking {
        val store = FakeDirMemoryStore()
        val stateHolder = holder(store)
        stateHolder.bootstrap()

        stateHolder.selectFilter(ContentFilter.Category("原神"))

        assertEquals(ROOT_B, store.activeCategoryOf("http://server.test"), "下次启动应回到原神")
    }

    @Test
    fun writeFailureDoesNotBreakStartup() = runBlocking {
        // 存储写就抛：启动仍要正常选出分类并加载
        val store = FakeDirMemoryStore(failOnWrite = true)
        val stateHolder = holder(store)

        stateHolder.bootstrap()

        assertEquals(ContentFilter.Category("崩坏3"), stateHolder.state.filter)
        assertTrue(stateHolder.state.categories.isNotEmpty(), "分类列表应正常加载")
    }

    @Test
    fun changingAddressKeepsOldServerMemory() = runBlocking {
        // 换地址**不清**旧服务器的记忆：隔离靠 serverKey 已经成立（各记一份互不干扰），
        // 保留的收益是切回旧地址时能直接停在上次的位置。
        // （曾经在这里清过，理由是"占地方/同名 rootPath 误解"——前者量级可忽略，后者被 serverKey 隔离本身挡住。）
        val store = FakeDirMemoryStore()
        val stateHolder = holder(store)
        stateHolder.bootstrap()
        stateHolder.enterFolder("Mods")
        val oldKey = "http://server.test"
        assertTrue(store.hasServer(oldKey), "前提：旧地址已有记录")

        stateHolder.openSettings()
        stateHolder.updateAddressDraft("http://other.test:8081")
        stateHolder.saveAddress()

        assertTrue(store.hasServer(oldKey), "换地址应保留旧服务器的目录记忆，切回去才能停在原处")
    }
}
