// 层加载统一入口（设计 A）的回归测试：
// 当前层内容 = 目录内容 + 压缩包内容，必须由同一个层加载按**同一个绝对路径**取回、同一代次提交。
//
// 要钉住的用户感受：
// - 启动恢复停在深路径时，压缩包扫描必须扫那一层（不是分类根）→ 网格里 zip 图不少
// - 刷新当前层会连压缩包一起重扫（不是只重拉目录）→ 刷新后 zip 图还在
// - 换层时代数变了，旧层迟到的压缩包结果必须丢弃，不能盖到新层上

package ui.screens.state

import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.AuthTokenStore
import com.eightfs.lumigather.data.DirMemoryStore
import com.eightfs.lumigather.data.HttpRawResponse
import com.eightfs.lumigather.data.HttpTransport
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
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
private const val ROOT_PATH = "/root/honkai"
private const val SERVER_KEY = "http://server.test"
private const val CATEGORY_NAME = "崩坏3"
private const val DEEP_PATH = "Mods"

private const val SITE_CONFIG_JSON = """
{"title":"拾光集","fsRoot":"/root","imagesPerRow":20,
 "categories":[{"name":"$CATEGORY_NAME","label":"$CATEGORY_NAME","color":"#c084fc"}],
 "directories":[{"path":"$ROOT_PATH","category":"$CATEGORY_NAME"}]}
"""

private const val STATUS_JSON = """{"ok":true,"version":"1.0.3"}"""

private const val DIR_ROOT_JSON = """
{"root":"$ROOT_PATH","path":"","sig":1.0,"subdirs":[
  {"name":"Mods","relPath":"Mods","count":1,"hasSub":true,"mtime":1700000000000}],"images":[]}
"""

private const val DIR_MODS_JSON = """
{"root":"$ROOT_PATH","path":"Mods","sig":1.0,"subdirs":[],"images":[
  {"name":"dir-image.png","path":"$ROOT_PATH/Mods/dir-image.png","url":"/api/media?file=%2Fdir","size":"1 KB","modified":"2023-08-18T06:56:03.097Z"}]}
"""

private const val ZIP_ROOT_JSON = """{"ok":true,"zips":[]}"""

private const val ZIP_DEEP_JSON = """
{"ok":true,"zips":[
  {"path":"$ROOT_PATH/Mods/deep.zip","name":"deep.zip","images":[{"name":"zip-image.png","size":100}],"hasIni":false}]}
"""

private class FixedAddressStore : ServerAddressStore {
    override fun read(): String = SERVER_KEY
    override fun write(address: String) = Unit
}

private object LoggedOutTokens : AuthTokenStore {
    override fun read() = null
    override fun write(token: String, expiresAtEpochMs: Long) = Unit
    override fun clear() = Unit
}

private object NoopDownloader : ImageDownloader {
    override suspend fun saveToGallery(imageUrl: String, fileName: String): DownloadResult =
        DownloadResult.Failure(DownloadFailureKind.Unknown, "测试不下载")
}

private class RecordingTransport(
    private val slowDirSuffix: String? = null,
    private val slowDirDelayMs: Long = 0L,
) : HttpTransport {
    val scanDirs: MutableList<String> = mutableListOf()
    var dirRequests: Int = 0
        private set

    override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
        when {
            url.endsWith("/api/lumigather") -> HttpRawResponse(200, SITE_CONFIG_JSON, "application/json")
            url.endsWith("/api/status") -> HttpRawResponse(200, STATUS_JSON, "application/json")
            url.endsWith("/api/favorites") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/uploaded") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/dir") -> {
                dirRequests += 1
                val body = if (query["path"] == DEEP_PATH) DIR_MODS_JSON else DIR_ROOT_JSON
                HttpRawResponse(200, body, "application/json")
            }
            url.endsWith("/api/zip/scan") -> {
                val dir = query["dir"].orEmpty()
                scanDirs += dir
                if (slowDirSuffix != null && dir.endsWith(slowDirSuffix)) {
                    delay(slowDirDelayMs)
                    HttpRawResponse(200, ZIP_DEEP_JSON, "application/json")
                } else if (dir == "$ROOT_PATH/$DEEP_PATH") {
                    HttpRawResponse(200, ZIP_DEEP_JSON, "application/json")
                } else {
                    HttpRawResponse(200, ZIP_ROOT_JSON, "application/json")
                }
            }
            else -> HttpRawResponse(404, "{}", "application/json")
        }
}

/** 内存目录记忆：预置"启动时该恢复的路径"。 */
private class SeededDirMemoryStore(private val lastPath: String) : DirMemoryStore {
    private val paths: MutableMap<String, MutableMap<String, String>> = mutableMapOf()
    private val active: MutableMap<String, String> = mutableMapOf()

    override fun readLastPath(serverKey: String, categoryRoot: String): String =
        paths[serverKey]?.get(categoryRoot) ?: lastPath

    override fun readActiveCategory(serverKey: String): String? = active[serverKey] ?: ROOT_PATH

    override fun writeActiveCategory(serverKey: String, categoryRoot: String) {
        active[serverKey] = categoryRoot
    }

    override fun writeLastPath(serverKey: String, categoryRoot: String, relativePath: String) {
        paths.getOrPut(serverKey) { mutableMapOf() }[categoryRoot] = relativePath
    }

    override fun clearServer(serverKey: String) {
        paths.remove(serverKey)
        active.remove(serverKey)
    }
}

private fun holder(
    transport: HttpTransport,
    store: DirMemoryStore,
): HomeStateHolder = HomeStateHolder(
    clientFactory = { address, onUnauthorized ->
        ApiClient(address, transport, onUnauthorized = onUnauthorized)
    },
    addressStore = FixedAddressStore(),
    imageDownloader = NoopDownloader,
    authTokenStore = LoggedOutTokens,
    nowProvider = { NOW_MS },
    dirMemoryStoreProvider = { store },
)

class LayerLoadUnificationTest {

    @Test
    fun startupRestoredDeepLayerScansArchivesAtTheSameAbsolutePath() = runBlocking {
        val transport = RecordingTransport()
        val stateHolder = holder(transport, SeededDirMemoryStore(lastPath = DEEP_PATH))

        stateHolder.bootstrap()

        // 启动恢复停在深路径
        assertEquals(listOf(CATEGORY_NAME, DEEP_PATH), stateHolder.state.breadcrumbs)
        // 压缩包扫描必须用恢复后那一层的绝对路径，而不是分类根
        assertEquals("$ROOT_PATH/$DEEP_PATH", transport.scanDirs.last(), "扫描目录应与当前层一致")
        // 目录内容与压缩包内容同时在网格里
        val pictureNames = stateHolder.state.gridEntries
            .filterIsInstance<GridEntry.Picture>()
            .map { it.item.name }
        assertTrue(pictureNames.contains("dir-image.png"), "目录图应在网格里：$pictureNames")
        assertTrue(pictureNames.contains("zip-image.png"), "压缩包图应在网格里：$pictureNames")
    }

    @Test
    fun retryRescansArchivesForTheCurrentLayer() = runBlocking {
        val transport = RecordingTransport()
        val stateHolder = holder(transport, SeededDirMemoryStore(lastPath = DEEP_PATH))
        stateHolder.bootstrap()
        val scansBeforeRetry = transport.scanDirs.size
        val dirRequestsBeforeRetry = transport.dirRequests

        stateHolder.retry()

        // 刷新 = 重新加载当前层：目录与压缩包都要重取
        assertTrue(transport.dirRequests > dirRequestsBeforeRetry, "刷新应重新请求目录")
        assertTrue(transport.scanDirs.size > scansBeforeRetry, "刷新应重新扫描压缩包")
        assertEquals("$ROOT_PATH/$DEEP_PATH", transport.scanDirs.last())
        assertTrue(
            stateHolder.state.archiveImages.isNotEmpty(),
            "刷新后压缩包图不能丢：${stateHolder.state.archiveImages}",
        )
    }

    @Test
    fun staleArchiveScanFromPreviousLayerIsDiscarded() = runBlocking {
        // Mods 这一层的扫包故意慢；用户进层后马上退回根层，慢结果晚到时必须被丢弃
        val transport = RecordingTransport(slowDirSuffix = DEEP_PATH, slowDirDelayMs = 200L)
        val stateHolder = holder(transport, SeededDirMemoryStore(lastPath = ""))
        stateHolder.bootstrap()
        assertEquals(listOf(CATEGORY_NAME), stateHolder.state.breadcrumbs)

        val entering = launch { stateHolder.enterFolder(DEEP_PATH) }
        delay(30L)
        stateHolder.goUp()
        entering.join()

        // 当前在根层：不能留下深层的压缩包结果
        assertEquals(listOf(CATEGORY_NAME), stateHolder.state.breadcrumbs)
        assertFalse(
            stateHolder.state.archiveImages.any { image -> image.name == "zip-image.png" },
            "旧层迟到的压缩包结果不该写进当前层：${stateHolder.state.archiveImages.map { it.name }}",
        )
    }
}
