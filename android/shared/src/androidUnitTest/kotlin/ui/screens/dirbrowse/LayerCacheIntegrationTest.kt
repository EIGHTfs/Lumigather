// 按层缓存的集成测试：命中零请求、旧响应被丢弃。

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
import ui.screens.state.GridEntry
import ui.screens.state.HomeStateHolder
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val CACHE_CATEGORY = "分类甲"
private const val CACHE_ROOT = "/root/cache"

private const val CACHE_CONFIG_JSON = """
{"title":"拾集","fsRoot":"/root","imagesPerRow":20,
 "categories":[{"name":"$CACHE_CATEGORY","label":"$CACHE_CATEGORY","color":"#c084fc"}],
 "directories":[{"path":"$CACHE_ROOT","category":"$CACHE_CATEGORY"}]}
"""

private const val CACHE_ROOT_DIR_JSON = """
{"root":"$CACHE_ROOT","path":"","sig":1,
 "subdirs":[
   {"name":"folder-a","relPath":"folder-a","count":-1,"hasSub":true,"mtime":0},
   {"name":"folder-slow","relPath":"folder-slow","count":-1,"hasSub":true,"mtime":0}
 ],
 "images":[]}
"""

private const val CACHE_SUB_DIR_JSON = """
{"root":"$CACHE_ROOT","path":"folder-a","sig":1,
 "subdirs":[{"name":"deep","relPath":"folder-a/deep","count":-1,"hasSub":true,"mtime":0}],
 "images":[]}
"""

private const val CACHE_SLOW_DIR_JSON = """
{"root":"$CACHE_ROOT","path":"folder-slow","sig":1,
 "subdirs":[{"name":"slow-child","relPath":"folder-slow/slow-child","count":-1,"hasSub":false,"mtime":0}],
 "images":[]}
"""

private const val CACHE_STATUS_JSON = """{"ok":true,"version":"1.0.0"}"""

/** 记录每次 /api/dir 的请求键（root|path），并可挂住指定层的响应。 */
private class CountingTransport : HttpTransport {
    val dirRequests = mutableListOf<String>()
    val heldPaths = mutableSetOf<String>()
    val gate = CompletableDeferred<Unit>()

    val dirRequestCount: Int get() = dirRequests.size

    override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
        when {
            url.endsWith("/api/lumigather") -> HttpRawResponse(200, CACHE_CONFIG_JSON, "application/json")
            url.endsWith("/api/status") -> HttpRawResponse(200, CACHE_STATUS_JSON, "application/json")
            url.endsWith("/api/favorites") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/uploaded") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/zip/scan") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/dir") -> {
                val path = query["path"].orEmpty()
                dirRequests.add(query["root"].orEmpty() + "|" + path)
                if (path in heldPaths) {
                    gate.await()
                }
                val body = when (path) {
                    "" -> CACHE_ROOT_DIR_JSON
                    "folder-a" -> CACHE_SUB_DIR_JSON
                    "folder-slow" -> CACHE_SLOW_DIR_JSON
                    else -> """{"root":"$CACHE_ROOT","path":"$path","sig":1,"subdirs":[],"images":[]}"""
                }
                HttpRawResponse(200, body, "application/json")
            }
            else -> HttpRawResponse(404, "{}", "application/json")
        }
}

private class CacheAddressStore : ServerAddressStore {
    override fun read(): String = "http://server.test"
    override fun write(address: String) = Unit
}

private object CacheLoggedOutTokens : AuthTokenStore {
    override fun read() = null
    override fun write(token: String, expiresAtEpochMs: Long) = Unit
    override fun clear() = Unit
}

private object CacheNoopDownloader : ImageDownloader {
    override suspend fun saveToGallery(imageUrl: String, fileName: String): DownloadResult =
        DownloadResult.Failure(DownloadFailureKind.Unknown, "缓存测试不下载")
}

private fun cacheHolder(
    transport: HttpTransport,
    onValidationIssues: (List<com.eightfs.lumigather.data.ValidationIssue>) -> Unit = {},
): HomeStateHolder = HomeStateHolder(
    clientFactory = { address, onUnauthorized ->
        ApiClient(address, transport, onUnauthorized = onUnauthorized)
    },
    addressStore = CacheAddressStore(),
    imageDownloader = CacheNoopDownloader,
    authTokenStore = CacheLoggedOutTokens,
    nowProvider = { 1_704_067_200_000L },
    onValidationIssues = onValidationIssues,
)

private fun List<GridEntry>.cacheFolderNames(): List<String> =
    filterIsInstance<GridEntry.Folder>().map { it.name }

class LayerCacheIntegrationTest {

    @Test
    fun revisitingCachedLayerIssuesNoRequest() = runBlocking {
        val transport = CountingTransport()
        val stateHolder = cacheHolder(transport)
        stateHolder.bootstrap()

        stateHolder.enterFolder("folder-a")
        assertEquals(listOf("deep"), stateHolder.state.gridEntries.cacheFolderNames())

        val requestsAfterFirstVisit = transport.dirRequestCount
        stateHolder.goUp()
        assertEquals(listOf("folder-a", "folder-slow"), stateHolder.state.gridEntries.cacheFolderNames())

        // 再进同一层：应命中缓存，零请求
        stateHolder.enterFolder("folder-a")
        assertEquals(
            requestsAfterFirstVisit,
            transport.dirRequestCount,
            "重进已看过的层不应再发 /api/dir，实际请求：${transport.dirRequests}",
        )
        assertEquals(listOf("deep"), stateHolder.state.gridEntries.cacheFolderNames(), "内容必须是缓存里的")
        assertTrue(!stateHolder.state.isLoadingPage, "命中缓存不应进入加载态")
    }

    @Test
    fun goingBackToRootAlsoHitsCache() = runBlocking {
        val transport = CountingTransport()
        val stateHolder = cacheHolder(transport)
        stateHolder.bootstrap()                    // 根层已缓存

        stateHolder.enterFolder("folder-a")
        val before = transport.dirRequestCount
        stateHolder.goUp()                         // 回根层 → 命中

        assertEquals(before, transport.dirRequestCount, "返回根层不应再请求")
        assertEquals(listOf("folder-a", "folder-slow"), stateHolder.state.gridEntries.cacheFolderNames())
    }

    @Test
    fun staleResponseIsDiscarded() = runBlocking {
        val transport = CountingTransport()
        transport.heldPaths.add("folder-slow")     // 挂住这层的响应
        val stateHolder = cacheHolder(transport)
        stateHolder.bootstrap()

        val enteringSlow = launch { stateHolder.enterFolder("folder-slow") }
        delay(50)                                  // 让它停在在途状态
        stateHolder.goUp()                         // 用户返回根层（命中缓存，立即生效）

        transport.gate.complete(Unit)              // 放行旧响应
        enteringSlow.join()

        // 三方一致：面包屑、内容都属于根层，没有被 stale 响应覆盖
        assertEquals(listOf(CACHE_CATEGORY), stateHolder.state.breadcrumbs)
        assertEquals(listOf("folder-a", "folder-slow"), stateHolder.state.gridEntries.cacheFolderNames())
        assertNull(stateHolder.state.pageError)
    }

    @Test
    fun validationRunsOnCacheHitToo() = runBlocking {
        // 缓存里的数据同样可能有问题（写入时就缺字段），命中路径也要校验
        var reportCount = 0
        val transport = CountingTransport()
        val stateHolder = cacheHolder(transport) { reportCount += 1 }

        stateHolder.bootstrap()                    // 未命中 → 校验一次（根层目录 mtime=0 → 有告警）
        assertTrue(reportCount >= 1, "未命中路径要跑校验")

        stateHolder.enterFolder("folder-a")        // 未命中 → 再校验
        val afterMiss = reportCount
        stateHolder.goUp()                         // 命中根层缓存 → 仍要校验

        assertTrue(
            reportCount > afterMiss,
            "命中缓存路径同样要跑校验，实际上报次数 $reportCount（命中前 $afterMiss）",
        )
        // 校验只上报，不改显示：内容仍是缓存里的根层
        assertEquals(listOf("folder-a", "folder-slow"), stateHolder.state.gridEntries.cacheFolderNames())
        assertNull(stateHolder.state.pageError)
    }

    @Test
    fun retryInvalidatesCurrentLayerOnly() = runBlocking {
        val transport = CountingTransport()
        val stateHolder = cacheHolder(transport)
        stateHolder.bootstrap()

        stateHolder.enterFolder("folder-a")
        val afterEnter = transport.dirRequestCount

        stateHolder.retry()                        // 当前层重试 → 清当前层 → 重新请求

        assertEquals(afterEnter + 1, transport.dirRequestCount, "重试应重新请求当前层")
        // 根层缓存仍在：返回上级不该再请求
        val beforeGoUp = transport.dirRequestCount
        stateHolder.goUp()
        assertEquals(beforeGoUp, transport.dirRequestCount, "其它层缓存不受重试影响")
    }
}
