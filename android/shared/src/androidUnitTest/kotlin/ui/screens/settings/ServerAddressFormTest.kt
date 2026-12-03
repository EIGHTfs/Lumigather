// 三段式地址表单的状态测试。
//
// 这里守的是"界面拆成三段后，保存链路还和以前一样"：
// - 打开设置页，已存地址要正确拆回三段（拆错就会让用户改着改着把地址改坏）
// - 协议切换只动协议
// - 端口越界要能拦住（归一不判端口范围，不拦就会存进一个连不上的地址）
// - 保存时拼出来的仍是完整 URL（存储格式不变，消费方不用改）
// - 历史上带路径的地址要被识别出来并提示，用户一改就自愈

package ui.screens.settings

import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.AuthTokenStore
import com.eightfs.lumigather.data.HttpRawResponse
import com.eightfs.lumigather.data.HttpTransport
import kotlinx.coroutines.runBlocking
import ui.screens.download.DownloadFailureKind
import ui.screens.download.DownloadResult
import ui.screens.download.ImageDownloader
import ui.screens.state.HomeStateHolder
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val NOW_MS = 1_704_067_200_000L

private const val SITE_CONFIG_JSON = """
{"title":"拾光集","fsRoot":"/root","imagesPerRow":20,
 "categories":[{"name":"崩坏3","label":"崩坏3","color":"#c084fc"}],
 "directories":[{"path":"/root/a","category":"崩坏3"}]}
"""

private const val STATUS_JSON = """{"ok":true,"needsSetup":true,"needsAuth":false,"authed":false,"version":"1.0.3"}"""

/** 记录写入值，供断言"存进去的仍是完整 URL"。 */
private class RecordingAddressStore(initial: String = "") : ServerAddressStore {
    var written: String? = null
        private set
    private var current = initial
    override fun read(): String = current
    override fun write(address: String) {
        current = address
        written = address
    }
}

private object FormTokens : AuthTokenStore {
    override fun read() = null
    override fun write(token: String, expiresAtEpochMs: Long) = Unit
    override fun clear() = Unit
}

private object FormDownloader : ImageDownloader {
    override suspend fun saveToGallery(imageUrl: String, fileName: String): DownloadResult =
        DownloadResult.Failure(DownloadFailureKind.Unknown, "测试不下载")
}

private class FormTransport : HttpTransport {
    override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
        when {
            url.endsWith("/api/lumigather") -> HttpRawResponse(200, SITE_CONFIG_JSON, "application/json")
            url.endsWith("/api/dir") -> HttpRawResponse(200, """{"root":"/root/a","path":"","sig":0,"subdirs":[],"images":[]}""", "application/json")
            url.endsWith("/api/status") -> HttpRawResponse(200, STATUS_JSON, "application/json")
            url.endsWith("/api/favorites") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/uploaded") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/zip/scan") -> HttpRawResponse(200, """{"ok":true,"zips":[]}""", "application/json")
            else -> HttpRawResponse(404, "{}", "application/json")
        }
}

private fun holder(store: ServerAddressStore): HomeStateHolder = HomeStateHolder(
    clientFactory = { baseUrl, onUnauthorized ->
        ApiClient(baseUrl, FormTransport(), onUnauthorized = onUnauthorized)
    },
    addressStore = store,
    imageDownloader = FormDownloader,
    authTokenStore = FormTokens,
    nowProvider = { NOW_MS },
)

class ServerAddressFormTest {

    @Test
    fun openingSettingsSplitsSavedAddressIntoThreeParts() {
        val store = RecordingAddressStore("http://10.10.10.64:8081")
        val stateHolder = holder(store)

        stateHolder.openSettings()

        val state = stateHolder.state
        assertEquals(ServerAddressRules.SCHEME_HTTP, state.addressScheme)
        assertEquals("10.10.10.64", state.addressHost)
        assertEquals("8081", state.addressPort)
        assertNull(state.addressError)
    }

    @Test
    fun savedAddressWithoutPortFallsBackToDefaultPort() {
        val store = RecordingAddressStore("https://sa6400.local")
        val stateHolder = holder(store)

        stateHolder.openSettings()

        assertEquals(ServerAddressRules.SCHEME_HTTPS, stateHolder.state.addressScheme)
        assertEquals("sa6400.local", stateHolder.state.addressHost)
        assertEquals(ServerAddressRules.PORT_DEFAULT, stateHolder.state.addressPort, "没写端口时给默认值，端口框才有可编辑的起点")
    }

    @Test
    fun togglingSchemeOnlyChangesScheme() {
        val store = RecordingAddressStore("http://nas.local:8081")
        val stateHolder = holder(store)
        stateHolder.openSettings()

        stateHolder.toggleAddressScheme()

        val state = stateHolder.state
        assertEquals(ServerAddressRules.SCHEME_HTTPS, state.addressScheme)
        assertEquals("nas.local", state.addressHost, "切协议不该动主机")
        assertEquals("8081", state.addressPort, "切协议不该动端口")
        assertEquals("https://nas.local:8081", state.addressDraft, "拼出来的完整地址要跟着变")

        // 再点一下切回 http
        stateHolder.toggleAddressScheme()
        assertEquals(ServerAddressRules.SCHEME_HTTP, stateHolder.state.addressScheme)
    }

    @Test
    fun httpsSchemeShowsEnvironmentHint() {
        val store = RecordingAddressStore("http://nas.local:8081")
        val stateHolder = holder(store)
        stateHolder.openSettings()

        // http 时不提示：这句话只在"用户主动切到 https"时才需要看，常驻就是噪音
        assertNull(stateHolder.state.addressSchemeHint)

        stateHolder.toggleAddressScheme()

        assertEquals(
            ServerAddressRules.HINT_HTTPS_DEFAULT_OFF,
            stateHolder.state.addressSchemeHint,
            "切到 https 后要出现环境说明",
        )
        // 它只是说明，不能影响能不能存：用户可能真的配了 TLS，客户端无权替他判断
        assertTrue(stateHolder.state.addressSaveEnabled, "有提示不代表不能保存")
    }

    @Test
    fun invalidPortBlocksSaving() = runBlocking {
        val store = RecordingAddressStore("http://nas.local:8081")
        val stateHolder = holder(store)
        stateHolder.openSettings()
        stateHolder.updateAddressPort("65536")

        assertFalse(stateHolder.state.addressSaveEnabled, "端口越界时保存按钮应禁用")
        stateHolder.saveAddress()

        assertEquals("端口需为 1-65535", stateHolder.state.addressError)
        assertNull(store.written, "端口非法时不该写入存储")
    }

    @Test
    fun savingComposesFullUrl() = runBlocking {
        val store = RecordingAddressStore("http://nas.local:8081")
        val stateHolder = holder(store)
        stateHolder.openSettings()
        stateHolder.updateAddressHost("10.10.10.64")
        stateHolder.updateAddressPort("9090")

        stateHolder.saveAddress()

        assertEquals("http://10.10.10.64:9090", store.written, "存的仍是完整 URL，消费方不用改")
    }

    @Test
    fun legacyPathAddressIsFlaggedAndHealsOnEdit() = runBlocking {
        // 历史里存过带路径的地址（服务端没有子路径部署，这种地址一定连不上）
        val store = RecordingAddressStore("http://nas.local:8081/gallery")
        val stateHolder = holder(store)

        stateHolder.openSettings()
        assertEquals("nas.local", stateHolder.state.addressHost)
        assertEquals(
            ServerAddressRules.MESSAGE_PATH_NOT_ALLOWED,
            stateHolder.state.addressError,
            "要立刻提示地址不能带路径，而不是等用户保存时才发现",
        )
        assertFalse(stateHolder.state.addressSaveEnabled.not(), "主机与端口本身是合法的")

        // 用户随手改一下主机：旧路径被丢弃，地址自愈
        stateHolder.updateAddressHost("nas.local")
        assertEquals("", stateHolder.state.addressPath)
        assertNull(stateHolder.state.addressError)

        stateHolder.saveAddress()
        assertEquals("http://nas.local:8081", store.written, "保存后不再带路径")
    }

    @Test
    fun emptyHostBlocksSaving() = runBlocking {
        val store = RecordingAddressStore("http://nas.local:8081")
        val stateHolder = holder(store)
        stateHolder.openSettings()
        stateHolder.updateAddressHost("")

        assertFalse(stateHolder.state.addressSaveEnabled)
        stateHolder.saveAddress()
        assertTrue(stateHolder.state.addressError?.isNotBlank() == true, "主机为空要有提示")
        assertNull(store.written)
    }
}
