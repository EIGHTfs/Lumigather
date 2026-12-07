// 切分类时面包屑应立即重置 —— 中间态测试。
//
// 现象（真机）：从「分类甲」切到「分类乙」，加载过程中
//   顶栏 ✅ 分类乙 / chip ✅ 高亮 / 内容 ✅ 加载中 / **面包屑 ❌ 还是「分类甲 / 子目录」**。
//
// 根因：面包屑曾被统一改成"只在加载成功时与内容一起写"（为了修「路径新、内容旧」），
// 那对**进文件夹 / 返回上级**是对的（目标路径是内容的一部分，失败时不该显示不存在的路径），
// 但**切分类**不同：新分类的根路径是确定的、不依赖请求，而分类 chip 已经高亮了，
// 路径还写旧分类就是界面自相矛盾 —— 两种操作语义不同，不能用同一条规则。
//
// 所以：切分类时**发请求前**就重置面包屑，并在同一次写入里清空内容
// （只改面包屑不清内容 → 「面包屑是新分类、列表还是旧分类」，另一种错配）。

package ui.screens.dirbrowse

import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.AuthTokenStore
import com.eightfs.lumigather.data.HttpRawResponse
import com.eightfs.lumigather.data.HttpTransport
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import ui.screens.download.DownloadFailureKind
import ui.screens.download.DownloadResult
import ui.screens.download.ImageDownloader
import ui.screens.settings.ServerAddressStore
import ui.screens.state.ContentFilter
import ui.screens.state.GridEntry
import ui.screens.state.HomeStateHolder
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val CATEGORY_A = "分类甲"
private const val CATEGORY_B = "分类乙"
private const val CATEGORY_A_ROOT = "/root/category-a"
private const val CATEGORY_B_ROOT = "/root/category-b"

private const val TWO_CATEGORY_CONFIG_JSON = """
{"title":"拾光集","fsRoot":"/root","imagesPerRow":20,
 "categories":[
   {"name":"$CATEGORY_A","label":"$CATEGORY_A","color":"#c084fc"},
   {"name":"$CATEGORY_B","label":"$CATEGORY_B","color":"#38bdf8"}
 ],
 "directories":[
   {"path":"$CATEGORY_A_ROOT","category":"$CATEGORY_A"},
   {"path":"$CATEGORY_B_ROOT","category":"$CATEGORY_B"}
 ]}
"""

private const val CATEGORY_A_DIR_JSON = """
{"root":"$CATEGORY_A_ROOT","path":"","sig":1706502123893.9,
 "subdirs":[{"name":"folder-b","relPath":"folder-b","count":-1,"hasSub":true,"mtime":0}],
 "images":[]}
"""

private const val CATEGORY_B_DIR_JSON = """
{"root":"$CATEGORY_B_ROOT","path":"","sig":1706502123893.9,
 "subdirs":[{"name":"folder-t","relPath":"folder-t","count":-1,"hasSub":true,"mtime":0}],
 "images":[]}
"""

private const val STATUS_JSON = """{"ok":true,"version":"1.0.3"}"""

/**
 * 分类乙的 /api/dir 会被闸门挂住，直到测试放行 —— 这样才能观察"请求在途"的中间态。
 * `failStarRailDir = true` 时该请求以 500 返回（验证失败路径不回退旧分类）。
 */
private class CategorySwitchTransport(private val failStarRailDir: Boolean = false) : HttpTransport {
    /** 星铁 dir 请求已到达服务端的信号 */
    val GateBRequestStarted = CompletableDeferred<Unit>()

    /** 测试放行：完成它，星铁的 dir 请求才返回 */
    val GateBGate = CompletableDeferred<Unit>()

    override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
        when {
            url.endsWith("/api/lumigather") -> HttpRawResponse(200, TWO_CATEGORY_CONFIG_JSON, "application/json")
            url.endsWith("/api/status") -> HttpRawResponse(200, STATUS_JSON, "application/json")
            url.endsWith("/api/favorites") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/uploaded") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/zip/scan") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/dir") -> {
                val root = query["root"].orEmpty()
                if (root == CATEGORY_B_ROOT) {
                    GateBRequestStarted.complete(Unit)
                    GateBGate.await()
                    if (failStarRailDir) {
                        HttpRawResponse(500, """{"error":"读取失败"}""", "application/json")
                    } else {
                        HttpRawResponse(200, CATEGORY_B_DIR_JSON, "application/json")
                    }
                } else {
                    HttpRawResponse(200, CATEGORY_A_DIR_JSON, "application/json")
                }
            }
            else -> HttpRawResponse(404, "{}", "application/json")
        }
}

private class SwitchAddressStore : ServerAddressStore {
    override fun read(): String = "http://server.test"
    override fun write(address: String) = Unit
}

private object SwitchLoggedOutTokens : AuthTokenStore {
    override fun read() = null
    override fun write(token: String, expiresAtEpochMs: Long) = Unit
    override fun clear() = Unit
}

private object SwitchNoopDownloader : ImageDownloader {
    override suspend fun saveToGallery(imageUrl: String, fileName: String): DownloadResult =
        DownloadResult.Failure(DownloadFailureKind.Unknown, "切分类测试不下载")
}

private fun switchHolder(transport: HttpTransport): HomeStateHolder = HomeStateHolder(
    clientFactory = { address, onUnauthorized ->
        ApiClient(address, transport, onUnauthorized = onUnauthorized)
    },
    addressStore = SwitchAddressStore(),
    imageDownloader = SwitchNoopDownloader,
    authTokenStore = SwitchLoggedOutTokens,
    nowProvider = { 1_704_067_200_000L },
)

private fun folderNamesOf(entries: List<GridEntry>): List<String> =
    entries.filterIsInstance<GridEntry.Folder>().map { it.name }

class CategorySwitchBreadcrumbTest {

    @Test
    fun breadcrumbResetsImmediatelyWhileNewCategoryIsLoading() = runBlocking {
        val transport = CategorySwitchTransport()
        val stateHolder = switchHolder(transport)
        stateHolder.bootstrap()

        // 先落到「分类甲」这一层（bootstrap 已加载根层，这里再进去一层形成「分类甲/folder-b」的面包屑）
        stateHolder.enterFolder("folder-b")
        assertEquals(listOf(CATEGORY_A, "folder-b"), stateHolder.state.breadcrumbs, "前提：已进入子目录")

        // 切到分类乙：请求会被闸门挂住
        val switching = launch { stateHolder.selectFilter(ContentFilter.Category(CATEGORY_B)) }
        transport.GateBRequestStarted.await()   // 确认请求真的发出去了
        delay(30)                                  // 让它停在"在途"状态

        // 中间态：面包屑已经是新分类、内容已清空、加载态为真
        assertEquals(
            listOf(CATEGORY_B),
            stateHolder.state.breadcrumbs,
            "切分类时面包屑必须立即变成新分类（chip 已高亮，路径不能还写旧分类）",
        )
        assertTrue(
            stateHolder.state.dirEntries.isEmpty(),
            "必须同时清空内容 —— 否则是「面包屑新分类、列表旧分类」的另一种错配",
        )
        assertTrue(stateHolder.state.isLoadingPage, "此时应处于加载态")
        assertTrue(
            !stateHolder.state.canGoUp,
            "新分类根层不能在面包屑上显示「上级」",
        )

        // 放行，确认最终也落在新分类
        transport.GateBGate.complete(Unit)
        switching.join()

        assertEquals(listOf(CATEGORY_B), stateHolder.state.breadcrumbs)
        assertEquals(listOf("folder-t"), folderNamesOf(stateHolder.state.gridEntries))
        assertNull(stateHolder.state.pageError)
    }

    @Test
    fun failedCategorySwitchKeepsNewCategoryBreadcrumb() = runBlocking {
        val transport = CategorySwitchTransport(failStarRailDir = true)
        val stateHolder = switchHolder(transport)
        stateHolder.bootstrap()
        stateHolder.enterFolder("folder-b")
        assertEquals(listOf(CATEGORY_A, "folder-b"), stateHolder.state.breadcrumbs)

        val switching = launch { stateHolder.selectFilter(ContentFilter.Category(CATEGORY_B)) }
        transport.GateBRequestStarted.await()
        delay(30)
        transport.GateBGate.complete(Unit)
        switching.join()

        assertEquals(
            listOf(CATEGORY_B),
            stateHolder.state.breadcrumbs,
            "切分类失败也不能回退成旧分类 —— 用户点的是分类乙，路径就该显示它",
        )
        assertNotNull(stateHolder.state.pageError, "失败要有错误态")
        assertTrue(stateHolder.state.dirEntries.isEmpty(), "失败时不该留着旧分类的内容")
        assertTrue(folderNamesOf(stateHolder.state.gridEntries).isEmpty())
    }

    @Test
    fun switchingAgainBeforeFirstResponseStillEndsOnLatestCategory() = runBlocking {
        // 切分类途中又切走：旧分类的响应仍要被序号丢弃
        val transport = CategorySwitchTransport()
        val stateHolder = switchHolder(transport)
        stateHolder.bootstrap()

        val toStarRail = launch { stateHolder.selectFilter(ContentFilter.Category(CATEGORY_B)) }
        transport.GateBRequestStarted.await()
        delay(20)

        // 又切回分类甲（分类甲的响应是即时的）
        stateHolder.selectFilter(ContentFilter.Category(CATEGORY_A))

        // 放行星铁道的旧响应，它必须什么都不改
        transport.GateBGate.complete(Unit)
        toStarRail.join()

        assertEquals(listOf(CATEGORY_A), stateHolder.state.breadcrumbs, "最终应是分类甲")
        assertEquals(listOf("folder-b"), folderNamesOf(stateHolder.state.gridEntries), "最终内容是分类甲的")
    }
}
