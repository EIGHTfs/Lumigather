// 改密码的契约对接测试。
//
// 要钉住的都是"客户端会不会多管闲事"：
// - 该带的字段带对（旧密码只在服务端已设过密码时带）
// - 服务端的两种拒绝（400 密码太短 / 403 旧密码错）原文照显示，不被翻译成自造话术
// - 两次输入不一致就不发请求（纯输入校验，唯一允许客户端自己判的一条）
// - 成功后**不踢人**：服务端会话表与 passwordHash 无关，改密不会让已签发 token 失效
//
// 客户端不测"密码 4 位"这类规则本身 —— 那是服务端的判决，客户端只转发文案。

package ui.screens.settings

import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.AuthTokenStore
import com.eightfs.lumigather.data.HttpRawResponse
import com.eightfs.lumigather.data.HttpTransport
import com.eightfs.lumigather.data.StoredAuthToken
import kotlinx.coroutines.runBlocking
import ui.screens.download.DownloadFailureKind
import ui.screens.download.DownloadResult
import ui.screens.download.ImageDownloader
import ui.screens.state.ChangePasswordUiState
import ui.screens.state.HomeStateHolder
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

private const val NOW_MS = 1_704_067_200_000L
private const val SAMPLE_ROOT_PATH = "/root/honkai"
private const val SAMPLE_CATEGORY_NAME = "崩坏3"

private const val SITE_CONFIG_JSON = """
{"title":"拾光集","fsRoot":"/root","imagesPerRow":20,
 "categories":[{"name":"$SAMPLE_CATEGORY_NAME","label":"$SAMPLE_CATEGORY_NAME","color":"#c084fc"}],
 "directories":[{"path":"$SAMPLE_ROOT_PATH","category":"$SAMPLE_CATEGORY_NAME"}]}
"""

private const val EMPTY_DIR_JSON = """{"root":"$SAMPLE_ROOT_PATH","path":"","sig":0,"subdirs":[],"images":[]}"""

// needsSetup=true 表示服务端还没有密码（客户端存成 auth.noPassword）
private fun statusJson(needsSetup: Boolean): String =
    """{"ok":true,"needsSetup":$needsSetup,"needsAuth":${!needsSetup},"authed":true,"version":"1.0.3"}"""

private class PwAddressStore : ServerAddressStore {
    override fun read(): String = "http://server.test"
    override fun write(address: String) = Unit
}

private class PwTokenStore(initial: StoredAuthToken?) : AuthTokenStore {
    private var stored: StoredAuthToken? = initial
    override fun read(): StoredAuthToken? = stored
    override fun write(token: String, expiresAtEpochMs: Long) {
        stored = StoredAuthToken(token, expiresAtEpochMs)
    }
    override fun clear() {
        stored = null
    }
}

private object PwDownloader : ImageDownloader {
    override suspend fun saveToGallery(imageUrl: String, fileName: String): DownloadResult =
        DownloadResult.Failure(DownloadFailureKind.Unknown, "测试不下载")
}

private class ChangePasswordTransport(
    private val needsSetup: Boolean,
    private val changeCode: Int = 200,
    private val changeBody: String = """{"ok":true}""",
) : HttpTransport {
    var changeCalls: Int = 0
        private set
    var lastBody: String = ""
    var lastAuth: String? = null

    override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
        when {
            url.endsWith("/api/lumigather") -> HttpRawResponse(200, SITE_CONFIG_JSON, "application/json")
            url.endsWith("/api/dir") -> HttpRawResponse(200, EMPTY_DIR_JSON, "application/json")
            url.endsWith("/api/status") -> HttpRawResponse(200, statusJson(needsSetup), "application/json")
            url.endsWith("/api/favorites") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/uploaded") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/zip/scan") -> HttpRawResponse(200, """{"ok":true,"zips":[]}""", "application/json")
            else -> HttpRawResponse(404, "{}", "application/json")
        }

    override suspend fun post(
        url: String,
        body: String,
        contentType: String,
        headers: Map<String, String>,
        timeoutMs: Long,
    ): HttpRawResponse {
        if (url.endsWith("/api/change-password")) {
            changeCalls += 1
            lastBody = body
            lastAuth = headers["Authorization"]
            return HttpRawResponse(changeCode, changeBody, "application/json")
        }
        return HttpRawResponse(404, "{}", "application/json")
    }
}

private fun holder(
    transport: HttpTransport,
    tokenStore: AuthTokenStore = PwTokenStore(StoredAuthToken("tok-1", NOW_MS + 10 * 3_600_000L)),
): HomeStateHolder = HomeStateHolder(
    clientFactory = { address, onUnauthorized ->
        ApiClient(address, transport, onUnauthorized = onUnauthorized)
    },
    addressStore = PwAddressStore(),
    imageDownloader = PwDownloader,
    authTokenStore = tokenStore,
    nowProvider = { NOW_MS },
)

class ChangePasswordTest {

    @Test
    fun submittingSendsNewPasswordWithOldPasswordWhenServerHasOne() = runBlocking {
        val transport = ChangePasswordTransport(needsSetup = false)
        val stateHolder = holder(transport)
        stateHolder.bootstrap()
        stateHolder.openChangePasswordSheet()
        stateHolder.updateChangePasswordOld("old-pass")
        stateHolder.updateChangePasswordNew("new-pass")
        stateHolder.updateChangePasswordConfirm("new-pass")

        stateHolder.submitChangePassword()

        assertEquals(1, transport.changeCalls)
        assertTrue(transport.lastBody.contains("\"password\""), "实际：${transport.lastBody}")
        assertTrue(transport.lastBody.contains("new-pass"), "实际：${transport.lastBody}")
        assertTrue(transport.lastBody.contains("\"oldPassword\""), "已设密码时必须带旧密码，实际：${transport.lastBody}")
        assertTrue(transport.lastBody.contains("old-pass"), "实际：${transport.lastBody}")
        assertEquals("Bearer tok-1", transport.lastAuth, "改密接口需鉴权")
        assertEquals(ChangePasswordUiState.Done, stateHolder.state.changePasswordState)
    }

    @Test
    fun firstTimeSetupDoesNotSendOldPassword() = runBlocking {
        // needsSetup=true：服务端还没有密码 → 首次设置，不该带 oldPassword
        val transport = ChangePasswordTransport(needsSetup = true)
        val stateHolder = holder(transport)
        stateHolder.bootstrap()
        assertTrue(stateHolder.state.changePasswordNeedsOld.not(), "未设密码时不该要求旧密码")
        stateHolder.openChangePasswordSheet()
        stateHolder.updateChangePasswordNew("new-pass")
        stateHolder.updateChangePasswordConfirm("new-pass")

        stateHolder.submitChangePassword()

        assertEquals(1, transport.changeCalls)
        assertFalse(
            transport.lastBody.contains("oldPassword"),
            "首次设置不该带 oldPassword，实际：${transport.lastBody}",
        )
    }

    @Test
    fun shortPasswordShowsServerMessageVerbatim() = runBlocking {
        val transport = ChangePasswordTransport(
            needsSetup = true,
            changeCode = 400,
            changeBody = """{"ok":false,"error":"密码至少 4 位"}""",
        )
        val stateHolder = holder(transport)
        stateHolder.bootstrap()
        stateHolder.openChangePasswordSheet()
        stateHolder.updateChangePasswordNew("abc")
        stateHolder.updateChangePasswordConfirm("abc")

        stateHolder.submitChangePassword()

        val failed = stateHolder.state.changePasswordState as ChangePasswordUiState.Failed
        // 客户端不自己编"太短了"这类话术，原样显示服务端的
        assertEquals("密码至少 4 位", failed.message)
    }

    @Test
    fun wrongOldPasswordShowsServerMessageVerbatim() = runBlocking {
        val transport = ChangePasswordTransport(
            needsSetup = false,
            changeCode = 403,
            changeBody = """{"ok":false,"error":"旧密码错误"}""",
        )
        val stateHolder = holder(transport)
        stateHolder.bootstrap()
        stateHolder.openChangePasswordSheet()
        stateHolder.updateChangePasswordOld("wrong")
        stateHolder.updateChangePasswordNew("new-pass")
        stateHolder.updateChangePasswordConfirm("new-pass")

        stateHolder.submitChangePassword()

        val failed = stateHolder.state.changePasswordState as ChangePasswordUiState.Failed
        assertEquals("旧密码错误", failed.message)
    }

    @Test
    fun mismatchDoesNotSendRequest() = runBlocking {
        val transport = ChangePasswordTransport(needsSetup = true)
        val stateHolder = holder(transport)
        stateHolder.bootstrap()
        stateHolder.openChangePasswordSheet()
        stateHolder.updateChangePasswordNew("new-pass")
        stateHolder.updateChangePasswordConfirm("new-pas")
        assertTrue(stateHolder.state.changePasswordMismatch, "两次不一致应被派生出来")

        stateHolder.submitChangePassword()

        assertEquals(0, transport.changeCalls, "两次不一致时不该发请求")
        assertEquals(ChangePasswordUiState.Idle, stateHolder.state.changePasswordState)
    }

    @Test
    fun successKeepsUserLoggedIn() = runBlocking {
        // 服务端会话表与 passwordHash 无关：改密不会让已签发 token 失效，
        // 所以成功后不该踢人（踢了反而要用户重新输一次密码）
        val transport = ChangePasswordTransport(needsSetup = false)
        val stateHolder = holder(transport)
        stateHolder.bootstrap()
        assertTrue(stateHolder.state.auth.loggedIn, "前提：本地有有效会话")
        stateHolder.openChangePasswordSheet()
        stateHolder.updateChangePasswordOld("old-pass")
        stateHolder.updateChangePasswordNew("new-pass")
        stateHolder.updateChangePasswordConfirm("new-pass")

        stateHolder.submitChangePassword()

        assertEquals(ChangePasswordUiState.Done, stateHolder.state.changePasswordState)
        assertTrue(stateHolder.state.auth.loggedIn, "改密成功不该退出登录")
        // 明文密码从状态里清掉，避免留在内存/界面
        assertEquals("", stateHolder.state.changePasswordNew)
        assertEquals("", stateHolder.state.changePasswordConfirm)
    }
}
