// 图片身份（ImageRef）的测试。
//
// 这一层要守的是"同一张图"的判据：网格放大态、收藏去重、下载取地址都靠它。
// 判错的后果不是崩，而是"看起来正常的错"——比如两张不同的包内图被判成同一张，
// 点一张另一张跟着放大；或者包内图与普通文件撞键。
//
// 另外两条覆盖"来源类型确实被标对了"：压缩包内图必须是 Archive（不是 File），
// 收藏/游客转换出来的必须是 File。

package data

import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.AuthTokenStore
import com.eightfs.lumigather.data.FavoriteEntry
import com.eightfs.lumigather.data.HttpRawResponse
import com.eightfs.lumigather.data.HttpTransport
import com.eightfs.lumigather.data.ImageItem
import com.eightfs.lumigather.data.ImageRef
import com.eightfs.lumigather.data.UploadedEntry
import com.eightfs.lumigather.data.toImageItem
import kotlinx.coroutines.runBlocking
import ui.screens.download.DownloadFailureKind
import ui.screens.download.DownloadResult
import ui.screens.download.ImageDownloader
import ui.screens.settings.ServerAddressStore
import ui.screens.state.GridEntry
import ui.screens.state.HomeStateHolder
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

private const val NOW_MS = 1_704_067_200_000L
private const val SAMPLE_URL = "http://server.test/api/media?file=%2Fa.png"
private const val SAMPLE_ZIP = "/root/a/pack.zip"
private const val SAMPLE_ENTRY = "frame0.png"

private const val SITE_CONFIG_JSON = """
{"title":"拾光集","fsRoot":"/root","imagesPerRow":20,
 "categories":[{"name":"崩坏3","label":"崩坏3","color":"#c084fc"}],
 "directories":[{"path":"/root/a","category":"崩坏3"}]}
"""

private const val STATUS_JSON = """{"ok":true,"needsSetup":true,"needsAuth":false,"authed":false,"version":"1.0.3"}"""

// 一个能合成的包（3 帧连号）+ 一个不能合成的包（2 张不连号）
private const val ZIPS_JSON = """
{"ok":true,"zips":[
  {"path":"$SAMPLE_ZIP","name":"pack.zip",
   "images":[{"name":"$SAMPLE_ENTRY","size":100},{"name":"frame1.png","size":100},{"name":"frame2.png","size":100}],
   "hasIni":false,"speed":null,"gifUrl":null},
  {"path":"/root/a/plain.zip","name":"plain.zip",
   "images":[{"name":"a.png","size":100},{"name":"b.png","size":100}],
   "hasIni":false,"speed":null,"gifUrl":null}
]}
"""

private class RefAddressStore : ServerAddressStore {
    override fun read(): String = "http://server.test"
    override fun write(address: String) = Unit
}

private object RefTokens : AuthTokenStore {
    override fun read() = null
    override fun write(token: String, expiresAtEpochMs: Long) = Unit
    override fun clear() = Unit
}

private object RefDownloader : ImageDownloader {
    override suspend fun saveToGallery(imageUrl: String, fileName: String): DownloadResult =
        DownloadResult.Failure(DownloadFailureKind.Unknown, "测试不下载")
}

private class RefTransport : HttpTransport {
    override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
        when {
            url.endsWith("/api/lumigather") -> HttpRawResponse(200, SITE_CONFIG_JSON, "application/json")
            url.endsWith("/api/dir") -> HttpRawResponse(200, """{"root":"/root/a","path":"","sig":0,"subdirs":[],"images":[]}""", "application/json")
            url.endsWith("/api/status") -> HttpRawResponse(200, STATUS_JSON, "application/json")
            url.endsWith("/api/favorites") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/uploaded") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/zip/scan") -> HttpRawResponse(200, ZIPS_JSON, "application/json")
            else -> HttpRawResponse(404, "{}", "application/json")
        }
}

class ImageRefTest {

    @Test
    fun fileKeyIsStableAndEqualsUrl() {
        val first = ImageRef.File(SAMPLE_URL)
        val second = ImageRef.File(SAMPLE_URL)

        assertEquals(first.key, second.key, "同一地址两次构造必须得到同一个键")
        assertEquals(SAMPLE_URL, first.key)
        assertEquals(SAMPLE_URL, first.loadableUrl)
    }

    @Test
    fun archiveKeyContainsZipPathAndEntry() {
        val ref = ImageRef.Archive(
            zipPath = SAMPLE_ZIP,
            entry = SAMPLE_ENTRY,
            url = "http://server.test/api/zip/img?path=...&file=...",
        )

        assertTrue(ref.key.contains(SAMPLE_ZIP), "键里要有包路径：${ref.key}")
        assertTrue(ref.key.contains(SAMPLE_ENTRY), "键里要有包内条目：${ref.key}")
        // loadableUrl 仍是拼好的地址：适配器不需要知道包内图怎么拼
        assertEquals(ref.url, ref.loadableUrl)
    }

    @Test
    fun localKeyIsContentUri() {
        val ref = ImageRef.Local("content://media/external/images/media/42")
        assertEquals("content://media/external/images/media/42", ref.key)
        assertEquals("content://media/external/images/media/42", ref.loadableUrl, "本机图不该被拼上 baseUrl")
    }

    @Test
    fun sameUrlDifferentSourceProducesDifferentKey() {
        // 同一个地址被两个来源持有：判重必须能区分，否则"点一张另一张跟着变"
        val file = ImageRef.File(SAMPLE_URL)
        val archive = ImageRef.Archive(zipPath = SAMPLE_ZIP, entry = SAMPLE_ENTRY, url = SAMPLE_URL)

        assertNotEquals(file.key, archive.key, "File 与 Archive 用同一 url 时键必须不同")
    }

    @Test
    fun differentArchiveEntriesNeverCollide() {
        val first = ImageRef.Archive(zipPath = SAMPLE_ZIP, entry = "frame0.png", url = "u1")
        val second = ImageRef.Archive(zipPath = SAMPLE_ZIP, entry = "frame1.png", url = "u2")
        val otherZip = ImageRef.Archive(zipPath = "/root/a/other.zip", entry = "frame0.png", url = "u3")

        assertNotEquals(first.key, second.key, "同包不同条目要区分")
        assertNotEquals(first.key, otherZip.key, "不同包的同名条目要区分")
    }

    @Test
    fun imageItemHasUsableDefaultRef() {
        // 默认值的存在是为了让"只填几个字段"的构造点不必关心来源；
        // 它必须是个能取 key/loadableUrl 的对象，而不是 null
        val item = ImageItem(name = "x.png")
        assertEquals("", item.url.loadableUrl)
        assertEquals("", item.url.key)
        assertTrue(item.url is ImageRef.File, "默认来源按服务端文件算")
    }

    @Test
    fun archiveControllerProducesArchiveRefWithSourceFields() = runBlocking {
        val stateHolder = HomeStateHolder(
            clientFactory = { baseUrl, onUnauthorized ->
                ApiClient(baseUrl, RefTransport(), onUnauthorized = onUnauthorized)
            },
            addressStore = RefAddressStore(),
            imageDownloader = RefDownloader,
            authTokenStore = RefTokens,
            nowProvider = { NOW_MS },
        )

        stateHolder.bootstrap()

        val archivePictures = stateHolder.state.gridEntries
            .filterIsInstance<GridEntry.Picture>()
            .filter { picture -> picture.item.url is ImageRef.Archive }
        assertTrue(archivePictures.isNotEmpty(), "压缩包内图应被标成 Archive")

        val first = archivePictures.first().item
        val ref = first.url as ImageRef.Archive
        assertEquals(SAMPLE_ZIP, ref.zipPath, "包路径要与扫描结果一致")
        assertTrue(ref.entry.isNotBlank(), "包内条目不能为空")
        // 地址仍然是拼好的：/api/zip/img?path=...&file=...
        assertTrue(ref.url.contains("/api/zip/img"), "Archive 也要带拼好的地址：${ref.url}")
        assertTrue(ref.url.contains("path="), "实际：${ref.url}")
        assertTrue(ref.url.contains("file="), "实际：${ref.url}")
    }

    @Test
    fun favoriteAndUploadedEntriesBecomeFileRefs() {
        val favorite = FavoriteEntry(
            name = "a.png",
            title = "a.png",
            dir = "/root/a",
            size = "1 KB",
            src = "/api/media?file=%2Fa.png",
            addedAt = NOW_MS,
        ).toImageItem(ImageRef.File(SAMPLE_URL))

        val uploaded = UploadedEntry(
            id = "u1",
            name = "up.png",
            src = "/uploads/up.png",
            url = "/uploads/up.png",
        ).toImageItem(ImageRef.File("http://server.test/uploads/up.png"))

        assertTrue(favorite.url is ImageRef.File, "收藏条目应标成服务端文件")
        assertTrue(uploaded.url is ImageRef.File, "游客上传条目应标成服务端文件")
        assertEquals(SAMPLE_URL, favorite.url.loadableUrl)
        assertEquals("http://server.test/uploads/up.png", uploaded.url.loadableUrl)
    }
}
