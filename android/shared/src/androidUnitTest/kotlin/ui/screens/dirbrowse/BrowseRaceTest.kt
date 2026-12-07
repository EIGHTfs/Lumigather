// 加载竞态的单测：慢请求不得覆盖快请求。
//
// 真机复现路径：
//   1. 在「层级目录」（很多子文件夹）
//   2. 点进「folder-slow」→ 加载慢，迟迟不出来
//   3. 等不及，点「返回上级」→ 面包屑变成「层级目录」
//   4. 界面变成：面包屑「分类甲 / 层级目录」，但列表是「folder-slow 的内容」（2 个子目录 + 一堆图）
//
// 机制：folder-slow 的请求后到，**无条件写状态**，把「层级目录」的条目覆盖成了它的。
// 而且面包屑曾在**发请求之前**就更新，所以即使它的响应被丢弃，
// 请求在途期间界面也一直处于「路径是新的、内容是旧的」错配态。
//
// 修法两条，这里各有一条用例：
//   ① 页面级请求带序号，被取代的响应什么都不写（含 pageError）
//   ② 面包屑与内容在同一次状态写入里更新，请求在途期间不再提前改路径

package ui.screens.dirbrowse

import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.AuthTokenStore
import com.eightfs.lumigather.data.HttpRawResponse
import com.eightfs.lumigather.data.HttpTransport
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

private const val ROLE_ROOT_PATH = "/root/category-a"
private const val CATEGORY = "分类甲"

// 「层级目录」这一层：3 个子文件夹、本身没有直放图片
private const val ROLE_DIR_JSON = """
{"root":"$ROLE_ROOT_PATH","path":"","sig":1706502123893.9,
 "subdirs":[
   {"name":"folder-slow","relPath":"folder-slow","count":-1,"hasSub":true,"mtime":0},
   {"name":"folder-k","relPath":"folder-k","count":-1,"hasSub":true,"mtime":0},
   {"name":"folder-a","relPath":"folder-a","count":-1,"hasSub":true,"mtime":0}
 ],
 "images":[]}
"""

// 「folder-slow」这一层：2 个子文件夹 + 1 张直放图片（真机上就是"2 个文件夹 + 一堆图"的形态）
private const val BARBARA_DIR_JSON = """
{"root":"$ROLE_ROOT_PATH","path":"folder-slow","sig":1706502123893.9,
 "subdirs":[
   {"name":"sub-a","relPath":"folder-slow/sub-a","count":-1,"hasSub":false,"mtime":0},
   {"name":"sub-b","relPath":"folder-slow/sub-b","count":-1,"hasSub":false,"mtime":0}
 ],
 "images":[{"name":"barbara-1.png","path":"$ROLE_ROOT_PATH/folder-slow/barbara-1.png","url":"/api/media?file=%2Fbarbara1","size":"1 KB","modified":"2023-08-18T06:56:03.097Z"}]}
"""

private const val SITE_CONFIG_JSON = """
{"title":"拾光集","fsRoot":"/root","imagesPerRow":20,
 "categories":[{"name":"$CATEGORY","label":"$CATEGORY","color":"#c084fc"}],
 "directories":[{"path":"$ROLE_ROOT_PATH","category":"$CATEGORY"}]}
"""

private const val STATUS_JSON = """{"ok":true,"version":"1.0.3"}"""

/**
 * 可控延迟的 transport：
 * `enterFolder("folder-slow")` 走 `path=folder-slow` 分支，`goUp()` 走 `path=""` 分支，
 * 两者的延迟可以分别设定，从而构造出任意先后顺序。
 */
private class RaceTransport(
    private var barbaraDelayMs: Long = 200L,
    private var roleDelayMs: Long = 10L,
) : HttpTransport {

    /** 记录 /api/dir 各层被请求的次数（验证用例真的并发发起了两次） */
    val requestCounts = mutableMapOf<String, Int>()

    override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
        when {
            url.endsWith("/api/lumigather") -> HttpRawResponse(200, SITE_CONFIG_JSON, "application/json")
            url.endsWith("/api/status") -> HttpRawResponse(200, STATUS_JSON, "application/json")
            url.endsWith("/api/favorites") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/uploaded") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/zip/scan") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/dir") -> {
                val path = query["path"].orEmpty()
                requestCounts[path] = (requestCounts[path] ?: 0) + 1
                when (path) {
                    "folder-slow" -> {
                        delay(barbaraDelayMs)
                        HttpRawResponse(200, BARBARA_DIR_JSON, "application/json")
                    }
                    "" -> {
                        delay(roleDelayMs)
                        HttpRawResponse(200, ROLE_DIR_JSON, "application/json")
                    }
                    else -> HttpRawResponse(200, ROLE_DIR_JSON, "application/json")
                }
            }
            else -> HttpRawResponse(404, "{}", "application/json")
        }
}

private class RaceAddressStore : ServerAddressStore {
    override fun read(): String = "http://server.test"
    override fun write(address: String) = Unit
}

private object RaceLoggedOutTokens : AuthTokenStore {
    override fun read() = null
    override fun write(token: String, expiresAtEpochMs: Long) = Unit
    override fun clear() = Unit
}

private object RaceNoopDownloader : ImageDownloader {
    override suspend fun saveToGallery(imageUrl: String, fileName: String): DownloadResult =
        DownloadResult.Failure(DownloadFailureKind.Unknown, "竞态测试不下载")
}

private fun holder(transport: HttpTransport): HomeStateHolder = HomeStateHolder(
    clientFactory = { address, onUnauthorized ->
        ApiClient(address, transport, onUnauthorized = onUnauthorized)
    },
    addressStore = RaceAddressStore(),
    imageDownloader = RaceNoopDownloader,
    authTokenStore = RaceLoggedOutTokens,
    nowProvider = { 1_704_067_200_000L },
)

private fun List<GridEntry>.folderNames(): List<String> =
    filterIsInstance<GridEntry.Folder>().map { it.name }

private fun List<GridEntry>.pictureNames(): List<String> =
    filterIsInstance<GridEntry.Picture>().map { it.item.name }

class BrowseRaceTest {

    @Test
    fun slowEnterFolderDoesNotOverwriteFastGoUp() = runBlocking {
        // 用户真实序列：进 folder-slow（慢 200ms）→ 等不及 → 返回上级（快 10ms）
        val transport = RaceTransport(barbaraDelayMs = 200L, roleDelayMs = 10L)
        val stateHolder = holder(transport)
        stateHolder.bootstrap()

        val enteringSlowFolder = launch { stateHolder.enterFolder("folder-slow") }
        delay(30)                    // 让 enterFolder 真的先发出去
        stateHolder.goUp()           // 用户返回上级
        enteringSlowFolder.join()       // 等慢响应回来（它必须什么都不改）

        assertEquals(
            listOf(CATEGORY),
            stateHolder.state.breadcrumbs,
            "面包屑应是「分类甲」（goUp 之后），实际：${stateHolder.state.breadcrumbs}",
        )
        assertEquals(
            // 用集合而不是有序列表：网格默认按名称升序（拼音 folder-a < folder-slow < folder-k），
            // 顺序不是本用例要验的东西 —— 要验的是"内容属于「层级目录」这一层"
            setOf("folder-slow", "folder-k", "folder-a"),
            stateHolder.state.gridEntries.folderNames().toSet(),
            "列表应是「层级目录」这一层的 3 个子文件夹 —— 若出现 sub-a/sub-b 说明 folder-slow 的响应覆盖了",
        )
        assertTrue(
            stateHolder.state.gridEntries.pictureNames().isEmpty(),
            "「层级目录」层没有直放图片，出现图片说明拿到的是 folder-slow 的那一层：${stateHolder.state.gridEntries.pictureNames()}",
        )
        assertNull(stateHolder.state.pageError, "正常切层不该留下错误")
        // 前提确认：两次请求真的都发出去了（否则用例是假通过）
        assertEquals(1, transport.requestCounts["folder-slow"], "folder-slow 层应当被请求过一次")
        assertTrue((transport.requestCounts[""] ?: 0) >= 2, "角色层至少被请求过两次（bootstrap + goUp）")
    }

    @Test
    fun slowGoUpStillWinsBecauseItWasIssuedLast() = runBlocking {
        // 反向：进去得很快、返回很慢。用户最后看到的是「层级目录」——因为 goUp 是后发起的
        val transport = RaceTransport(barbaraDelayMs = 10L, roleDelayMs = 200L)
        val stateHolder = holder(transport)
        stateHolder.bootstrap()

        val enteringSlowFolder = launch { stateHolder.enterFolder("folder-slow") }
        delay(5)
        stateHolder.goUp()           // 后发起，但响应慢（200ms）
        enteringSlowFolder.join()

        assertEquals(listOf(CATEGORY), stateHolder.state.breadcrumbs)
        assertEquals(
            setOf("folder-slow", "folder-k", "folder-a"),
            stateHolder.state.gridEntries.folderNames().toSet(),
            "最后发起的是 goUp，最终内容必须是「层级目录」",
        )
    }

    @Test
    fun discardedErrorDoesNotTouchPageError() = runBlocking {
        // folder-slow 请求先失败（慢），期间用户已返回上级（成功）→ pageError 必须保持为空
        val transport = object : HttpTransport {
            override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
                when {
                    url.endsWith("/api/lumigather") -> HttpRawResponse(200, SITE_CONFIG_JSON, "application/json")
                    url.endsWith("/api/status") -> HttpRawResponse(200, STATUS_JSON, "application/json")
                    url.endsWith("/api/favorites") -> HttpRawResponse(200, "[]", "application/json")
                    url.endsWith("/api/uploaded") -> HttpRawResponse(200, "[]", "application/json")
                    url.endsWith("/api/zip/scan") -> HttpRawResponse(200, "[]", "application/json")
                    url.endsWith("/api/dir") -> {
                        val path = query["path"].orEmpty()
                        if (path == "folder-slow") {
                            delay(200)
                            HttpRawResponse(500, """{"error":"磁盘读取失败"}""", "application/json")
                        } else {
                            delay(10)
                            HttpRawResponse(200, ROLE_DIR_JSON, "application/json")
                        }
                    }
                    else -> HttpRawResponse(404, "{}", "application/json")
                }
        }
        val stateHolder = holder(transport)
        stateHolder.bootstrap()

        val failingEnter = launch { stateHolder.enterFolder("folder-slow") }
        delay(30)
        stateHolder.goUp()
        failingEnter.join()

        assertNull(
            stateHolder.state.pageError,
            "被取代的失败响应不能把 pageError 写上 —— 屏幕上显示的是成功加载的「层级目录」",
        )
        assertEquals(setOf("folder-slow", "folder-k", "folder-a"), stateHolder.state.gridEntries.folderNames().toSet())
    }

    @Test
    fun breadcrumbDoesNotChangeBeforeContentArrives() = runBlocking {
        // 面包屑与内容必须同源：请求在途期间，面包屑不能先变成新目录
        val transport = RaceTransport(barbaraDelayMs = 200L, roleDelayMs = 10L)
        val stateHolder = holder(transport)
        stateHolder.bootstrap()
        val breadcrumbsBefore = stateHolder.state.breadcrumbs

        val enteringSlowFolder = launch { stateHolder.enterFolder("folder-slow") }
        delay(50)   // folder-slow 的请求已在途（200ms 才回来）

        assertEquals(
            breadcrumbsBefore,
            stateHolder.state.breadcrumbs,
            "请求还没回来时面包屑不该提前改成 folder-slow 那层（否则界面处于路径新、内容旧的错配态）",
        )
        assertTrue(
            stateHolder.state.isLoadingPage,
            "此时应处于加载态（内容已清空、等新内容），实际 isLoadingPage=${stateHolder.state.isLoadingPage}",
        )

        enteringSlowFolder.join()
        // 等它正常回来之后，面包屑才应该变成 folder-slow
        assertEquals(listOf(CATEGORY, "folder-slow"), stateHolder.state.breadcrumbs)
    }
}
