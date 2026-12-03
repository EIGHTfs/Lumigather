// 分类长按编辑的测试。
//
// 要钉住四件事：
// 1. 长按只是"打开编辑表单"，**不等于**选中该分类（筛选值不该变）
// 2. 保存提交的是**整份分类数组** —— 服务端对 categories 是整体替换，少传就会丢分类
// 3. `name` 不变（它是 directories[].category 的锚点），只改 label/color
// 4. 未登录不开表单（先弹登录），保存成功后重新拉一次站点配置
//
// 另外一条展示逻辑也在这里钉：显示名留空要回退到 name，不能提交一个空标题。

package ui.screens.sidebar

import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.AuthTokenStore
import com.eightfs.lumigather.data.HttpRawResponse
import com.eightfs.lumigather.data.HttpTransport
import com.eightfs.lumigather.data.StoredAuthToken
import kotlinx.coroutines.runBlocking
import ui.screens.download.DownloadFailureKind
import ui.screens.download.DownloadResult
import ui.screens.download.ImageDownloader
import ui.screens.settings.ServerAddressStore
import ui.screens.state.CategoryEditUiState
import ui.screens.state.ContentFilter
import ui.screens.state.HomeStateHolder
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val NOW_MS = 1_704_067_200_000L
private const val CAT_A = "/root/a"
private const val CAT_B = "/root/b"
private const val CAT_C = "/root/c"

// 三个分类：把"整体替换"的语义测出来（只传一项就会丢掉另外两项）
private const val SITE_CONFIG_JSON = """
{"title":"拾光集","fsRoot":"/root","imagesPerRow":20,
 "categories":[
   {"name":"崩坏3","label":"崩坏3","color":"#c084fc"},
   {"name":"原神","label":"原神","color":"#4ade80"},
   {"name":"鸣潮","label":"鸣潮","color":"#f472b6"}],
 "directories":[{"path":"$CAT_A","category":"崩坏3"},
                {"path":"$CAT_B","category":"原神"},
                {"path":"$CAT_C","category":"鸣潮"}]}
"""

private const val EMPTY_DIR_JSON = """{"root":"$CAT_A","path":"","sig":0,"subdirs":[],"images":[]}"""
private const val STATUS_JSON = """{"ok":true,"needsSetup":false,"needsAuth":true,"authed":true,"version":"1.0.3"}"""

private class CatEditAddressStore : ServerAddressStore {
    override fun read(): String = "http://server.test"
    override fun write(address: String) = Unit
}

private class CatEditTokenStore(initial: StoredAuthToken?) : AuthTokenStore {
    private var stored: StoredAuthToken? = initial
    override fun read(): StoredAuthToken? = stored
    override fun write(token: String, expiresAtEpochMs: Long) {
        stored = StoredAuthToken(token, expiresAtEpochMs)
    }
    override fun clear() {
        stored = null
    }
}

private object CatEditDownloader : ImageDownloader {
    override suspend fun saveToGallery(imageUrl: String, fileName: String): DownloadResult =
        DownloadResult.Failure(DownloadFailureKind.Unknown, "测试不下载")
}

/** 记下每次 POST 的 body 与站点配置的 GET 次数（用来验证"保存后重新拉配置"）。 */
private class CategoryTransport(
    private val saveCode: Int = 200,
    private val saveBody: String = """{"ok":true}""",
) : HttpTransport {
    var siteConfigGets: Int = 0
        private set
    var saveCalls: Int = 0
        private set
    var lastSaveBody: String = ""
    var lastAuth: String? = null

    override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
        when {
            url.endsWith("/api/lumigather") -> {
                siteConfigGets += 1
                HttpRawResponse(200, SITE_CONFIG_JSON, "application/json")
            }
            url.endsWith("/api/dir") -> HttpRawResponse(200, EMPTY_DIR_JSON, "application/json")
            url.endsWith("/api/status") -> HttpRawResponse(200, STATUS_JSON, "application/json")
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
        if (url.endsWith("/api/lumigather")) {
            saveCalls += 1
            lastSaveBody = body
            lastAuth = headers["Authorization"]
            return HttpRawResponse(saveCode, saveBody, "application/json")
        }
        return HttpRawResponse(404, "{}", "application/json")
    }
}

private fun holder(
    transport: HttpTransport,
    loggedIn: Boolean = true,
): HomeStateHolder = HomeStateHolder(
    clientFactory = { address, onUnauthorized ->
        ApiClient(address, transport, onUnauthorized = onUnauthorized)
    },
    addressStore = CatEditAddressStore(),
    imageDownloader = CatEditDownloader,
    authTokenStore = CatEditTokenStore(
        if (loggedIn) StoredAuthToken("tok-1", NOW_MS + 10 * 3_600_000L) else null,
    ),
    nowProvider = { NOW_MS },
)

class CategoryEditTest {

    @Test
    fun longPressOpensEditorWithoutSelectingTheCategory() = runBlocking {
        val stateHolder = holder(CategoryTransport())
        stateHolder.bootstrap()
        val filterBefore = stateHolder.state.filter
        assertTrue(filterBefore is ContentFilter.Category, "前提：启动后停在某个分类")

        // 长按落到的就是这个入口；它只负责"打开表单"
        stateHolder.openCategoryEdit("原神")

        assertTrue(stateHolder.state.categoryEditOpen)
        assertEquals("原神", stateHolder.state.categoryEditName)
        assertEquals("原神", stateHolder.state.categoryEditLabel, "表单要预填当前显示名")
        assertEquals(filterBefore, stateHolder.state.filter, "长按不该切换筛选")
    }

    @Test
    fun saveSubmitsWholeCategoryListAndKeepsInternalNames() = runBlocking {
        val transport = CategoryTransport()
        val stateHolder = holder(transport)
        stateHolder.bootstrap()
        stateHolder.openCategoryEdit("原神")
        stateHolder.updateCategoryEditLabel("提瓦特")
        stateHolder.selectCategoryEditColor("#60a5fa")

        stateHolder.saveCategoryEdit()

        assertEquals(1, transport.saveCalls)
        assertEquals("Bearer tok-1", transport.lastAuth, "保存配置需要鉴权")
        val body = transport.lastSaveBody
        // 三个分类都要在：服务端是整体替换，少传就丢
        assertTrue(body.contains("崩坏3"), "实际：$body")
        assertTrue(body.contains("原神"), "name 必须原样回传（directories 靠它关联），实际：$body")
        assertTrue(body.contains("鸣潮"), "实际：$body")
        // 只有目标项变了
        assertTrue(body.contains("提瓦特"), "改后的显示名要提交，实际：$body")
        assertTrue(body.contains("#60a5fa"), "改后的颜色要提交，实际：$body")
        assertFalse(body.contains("#4ade80"), "旧颜色不该再出现，实际：$body")
        assertEquals(CategoryEditUiState.Done, stateHolder.state.categoryEditState)
    }

    @Test
    fun blankLabelFallsBackToInternalName() = runBlocking {
        val transport = CategoryTransport()
        val stateHolder = holder(transport)
        stateHolder.bootstrap()
        stateHolder.openCategoryEdit("鸣潮")
        // 只留空白：左栏会显示一行看不见的标题，所以展示层回退到 name
        stateHolder.updateCategoryEditLabel("   ")

        stateHolder.saveCategoryEdit()

        val body = transport.lastSaveBody
        assertTrue(
            Regex("\"label\"\\s*:\\s*\"鸣潮\"").containsMatchIn(body),
            "空显示名要回退成 name，实际：$body",
        )
    }

    @Test
    fun notLoggedInOpensLoginInsteadOfEditor() = runBlocking {
        val stateHolder = holder(CategoryTransport(), loggedIn = false)
        stateHolder.bootstrap()
        assertFalse(stateHolder.state.auth.loggedIn, "前提：本地没有有效会话")

        stateHolder.openCategoryEdit("原神")

        assertFalse(stateHolder.state.categoryEditOpen, "未登录不该开编辑表单")
        assertTrue(stateHolder.state.loginSheetOpen, "应该先弹登录（复用既有登录引导）")
    }

    @Test
    fun afterSaveSiteConfigIsReloaded() = runBlocking {
        val transport = CategoryTransport()
        val stateHolder = holder(transport)
        stateHolder.bootstrap()
        val getsAfterBootstrap = transport.siteConfigGets
        stateHolder.openCategoryEdit("崩坏3")
        stateHolder.updateCategoryEditLabel("崩坏")
        stateHolder.selectCategoryEditColor("#fbbf24")

        stateHolder.saveCategoryEdit()

        assertTrue(
            transport.siteConfigGets > getsAfterBootstrap,
            "保存后要重新拉配置让左栏立即生效，实际：$getsAfterBootstrap -> ${transport.siteConfigGets}",
        )
    }

    @Test
    fun saveFailureShowsServerMessage() = runBlocking {
        val transport = CategoryTransport(saveCode = 401, saveBody = """{"ok":false,"error":"请先登录"}""")
        val stateHolder = holder(transport)
        stateHolder.bootstrap()
        stateHolder.openCategoryEdit("原神")
        stateHolder.updateCategoryEditLabel("提瓦特")

        stateHolder.saveCategoryEdit()

        val failed = stateHolder.state.categoryEditState as CategoryEditUiState.Failed
        assertEquals("请先登录", failed.message, "失败要显示服务端原文")
    }

    @Test
    fun closingEditorClearsDraft() = runBlocking {
        val stateHolder = holder(CategoryTransport())
        stateHolder.bootstrap()
        stateHolder.openCategoryEdit("原神")
        stateHolder.updateCategoryEditLabel("临时草稿")

        stateHolder.closeCategoryEdit()

        assertFalse(stateHolder.state.categoryEditOpen)
        assertEquals("", stateHolder.state.categoryEditLabel, "关掉要清草稿，别把半截输入留在状态里")
        assertNull(stateHolder.state.categoryEditState.takeIf { it is CategoryEditUiState.Failed })
    }
}
