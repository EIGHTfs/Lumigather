// 「服务端给了 gifUrl 就用它」的单测（T25）。
//
// 契约：`/api/zip/scan` 的每个包可能带 `gifUrl`（服务端判定"能合成"时给现成地址）。
// 客户端的职责只有一条 —— **有地址就用它渲染一张动图卡**；没有就按现状平铺包内图。
// 所以这里断言的是"两种字段取值下网格条目的形状"，不是"客户端有没有算对帧"]：
// 帧数、帧长、能不能合成全在服务端（server/lib/rule/gif-rule.js），客户端不参与。

package ui.screens.archive

import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.AuthTokenStore
import com.eightfs.lumigather.data.HttpRawResponse
import com.eightfs.lumigather.data.HttpTransport
import kotlinx.coroutines.runBlocking
import ui.screens.download.DownloadFailureKind
import ui.screens.download.DownloadResult
import ui.screens.download.ImageDownloader
import ui.screens.settings.ServerAddressStore
import ui.screens.state.GridEntry
import ui.screens.state.HomeStateHolder
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private const val NOW_MS = 1_704_067_200_000L
private const val SAMPLE_ROOT_PATH = "/root/honkai"
private const val SAMPLE_CATEGORY_NAME = "崩坏3"

// 服务端给的 gifUrl 是相对路径，客户端只负责拼成绝对地址
private const val SEQ_ZIP_PATH = "$SAMPLE_ROOT_PATH/seq.zip"
private const val SEQ_ZIP_GIF_URL = "/api/zip/gif?path=%2Froot%2Fhonkai%2Fseq.zip"

private const val SITE_CONFIG_JSON = """
{"title":"拾光集","fsRoot":"/root","imagesPerRow":20,
 "categories":[{"name":"$SAMPLE_CATEGORY_NAME","label":"$SAMPLE_CATEGORY_NAME","color":"#c084fc"}],
 "directories":[{"path":"$SAMPLE_ROOT_PATH","category":"$SAMPLE_CATEGORY_NAME"}]}
"""

private const val EMPTY_DIR_JSON = """
{"root":"$SAMPLE_ROOT_PATH","path":"","sig":0,"subdirs":[],"images":[]}
"""

private const val STATUS_JSON = """{"ok":true,"version":"1.0.3"}"""

/**
 * 三个包，正好覆盖三种形状：
 * - seq.zip：3 张连号帧 + gifUrl（服务端判定可合成）→ 期望 **1** 个动图条目
 * - plain.zip：2 张不连号图 + gifUrl=null → 期望 **2** 个平铺条目
 * - empty.zip：0 张图 + gifUrl=null → 期望 **0** 个条目
 */
private const val ZIPS_JSON = """
{"ok":true,"zips":[
  {"path":"$SEQ_ZIP_PATH","name":"seq.zip",
   "images":[{"name":"frame0.png","size":100},{"name":"frame1.png","size":100},{"name":"frame2.png","size":100}],
   "hasIni":false,"speed":null,"gifUrl":"$SEQ_ZIP_GIF_URL"},
  {"path":"$SAMPLE_ROOT_PATH/plain.zip","name":"plain.zip",
   "images":[{"name":"a.png","size":100},{"name":"b.png","size":100}],
   "hasIni":false,"speed":null,"gifUrl":null},
  {"path":"$SAMPLE_ROOT_PATH/empty.zip","name":"empty.zip","images":[],"hasIni":false,"speed":null,"gifUrl":null}
]}
"""

private class GifFixedAddressStore : ServerAddressStore {
    override fun read(): String = "http://server.test"
    override fun write(address: String) = Unit
}

private object GifLoggedOutTokens : AuthTokenStore {
    override fun read() = null
    override fun write(token: String, expiresAtEpochMs: Long) = Unit
    override fun clear() = Unit
}

private object GifNoopDownloader : ImageDownloader {
    override suspend fun saveToGallery(imageUrl: String, fileName: String): DownloadResult =
        DownloadResult.Failure(DownloadFailureKind.Unknown, "测试不下载")
}

private class GifScanTransport : HttpTransport {
    override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
        when {
            url.endsWith("/api/lumigather") -> HttpRawResponse(200, SITE_CONFIG_JSON, "application/json")
            url.endsWith("/api/dir") -> HttpRawResponse(200, EMPTY_DIR_JSON, "application/json")
            url.endsWith("/api/status") -> HttpRawResponse(200, STATUS_JSON, "application/json")
            url.endsWith("/api/favorites") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/uploaded") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/zip/scan") -> HttpRawResponse(200, ZIPS_JSON, "application/json")
            else -> HttpRawResponse(404, "{}", "application/json")
        }
}

private fun holder(): HomeStateHolder = HomeStateHolder(
    clientFactory = { address, onUnauthorized ->
        ApiClient(address, GifScanTransport(), onUnauthorized = onUnauthorized)
    },
    addressStore = GifFixedAddressStore(),
    imageDownloader = GifNoopDownloader,
    authTokenStore = GifLoggedOutTokens,
    nowProvider = { NOW_MS },
)

private fun HomeStateHolder.pictures(): List<GridEntry.Picture> =
    state.gridEntries.filterIsInstance<GridEntry.Picture>()

class ArchiveGifUrlTest {

    @Test
    fun archiveWithGifUrlProducesExactlyOneAnimatedEntry() = runBlocking {
        val stateHolder = holder()

        stateHolder.bootstrap()

        // 3 张连号帧不该摊成 3 张静帧，而是 1 个动图条目
        val seqEntries = stateHolder.pictures().filter { picture -> picture.item.name == "seq.zip" }
        assertEquals(1, seqEntries.size, "有 gifUrl 的包应只产出一个条目，实际：${stateHolder.pictures().map { it.item.name }}")
        // name 用包名，让用户看出这是"某个包合成出来的动图"
        assertEquals("seq.zip", seqEntries.single().item.name)
        // loadableUrl 必须是 gifUrl 拼上基址后的绝对地址（客户端只做拼接，不做改写）
        assertEquals(
            "http://server.test" + SEQ_ZIP_GIF_URL,
            seqEntries.single().item.url.loadableUrl,
        )
    }

    @Test
    fun archiveWithoutGifUrlStillTilesItsImages() = runBlocking {
        val stateHolder = holder()

        stateHolder.bootstrap()

        // 回归：没有 gifUrl 的包必须保持现状（逐张平铺），不能因为新增字段而少显示
        val plainNames = stateHolder.pictures().map { it.item.name }.filter { name ->
            name == "a.png" || name == "b.png"
        }
        assertEquals(listOf("a.png", "b.png"), plainNames)
    }

    @Test
    fun emptyArchiveProducesNothing() = runBlocking {
        val stateHolder = holder()

        stateHolder.bootstrap()

        // 空包既没有图也没有 gifUrl → 一条都不产出（也不能出现「0 张」的卡）
        assertEquals(
            3,
            stateHolder.pictures().size,
            "应为 seq 的 1 个动图 + plain 的 2 张 = 3，实际：${stateHolder.pictures().map { it.item.name }}",
        )
        assertTrue(stateHolder.state.archives.none { entry -> entry.name == "empty.zip" }, "空包不该留在状态里")
    }

    @Test
    fun gifUrlNullLiteralIsTreatedAsAbsent() = runBlocking {
        // 服务端给 JSON null；解析层必须把它归一成 Kotlin null。
        // 这里直接验证解析结果，避免"null 字面串被当地址"这类只在真机上才暴露的错。
        val stateHolder = holder()

        stateHolder.bootstrap()

        val plain = stateHolder.state.archives.first { entry -> entry.name == "plain.zip" }
        assertEquals(null, plain.gifUrl, "JSON null 必须解析成 Kotlin null，不能是字符串 \"null\"")
        val seq = stateHolder.state.archives.first { entry -> entry.name == "seq.zip" }
        assertEquals(SEQ_ZIP_GIF_URL, seq.gifUrl)
    }
}
