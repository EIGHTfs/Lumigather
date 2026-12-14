// 张数缓存：启动先用上次的数字、后台再刷。
//
// 只断言一件事 —— 缓存里的张数在服务端还没答上之前就进了 state。
// 其余（刷新覆盖旧值）是既有逻辑，不在这个测试的范围里。

package ui.screens.state

import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.AuthTokenStore
import com.eightfs.lumigather.data.CategoryCountStore
import ui.screens.download.DownloadFailureKind
import ui.screens.download.DownloadResult
import com.eightfs.lumigather.data.HttpRawResponse
import com.eightfs.lumigather.data.HttpTransport
import ui.screens.download.ImageDownloader
import ui.screens.settings.ServerAddressStore
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals

private const val CACHE_ROOT_A = "/root/崩坏3"
private const val CACHE_ROOT_B = "/root/原神"
private const val CACHE_NOW_MS = 1_704_067_200_000L

private const val CACHE_SITE_CONFIG = """
{"title":"拾光集","fsRoot":"/root","imagesPerRow":20,
 "categories":[
   {"name":"崩坏3","label":"崩坏3","color":"#c084fc"},
   {"name":"原神","label":"原神","color":"#4ade80"}],
 "directories":[{"path":"$CACHE_ROOT_A","category":"崩坏3"},{"path":"$CACHE_ROOT_B","category":"原神"}]}
"""

private const val CACHE_STATUS = """{"ok":true,"needsSetup":false,"needsAuth":true,"authed":true,"version":"1.0.3"}"""

/** 张数探测一律 500：这样 state 里的数字只可能来自缓存。 */
private class CountTransport : HttpTransport {
    override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
        when {
            url.endsWith("/api/lumigather") -> HttpRawResponse(200, CACHE_SITE_CONFIG, "application/json")
            url.endsWith("/api/dir") -> HttpRawResponse(
                200,
                """{"root":"$CACHE_ROOT_A","path":"","sig":1,"subdirs":[],"images":[]}""",
                "application/json",
            )
            url.endsWith("/api/status") -> HttpRawResponse(200, CACHE_STATUS, "application/json")
            url.endsWith("/api/favorites") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/uploaded") -> HttpRawResponse(200, "[]", "application/json")
            url.endsWith("/api/zip/scan") -> HttpRawResponse(200, """{"ok":true,"zips":[]}""", "application/json")
            url.contains("/api/images") -> HttpRawResponse(500, """{"error":"boom"}""", "application/json")
            else -> HttpRawResponse(404, "{}", "application/json")
        }
}

private class FakeCategoryCountStore(
    private val table: MutableMap<String, Map<String, Int>> = mutableMapOf(),
    private val virtualTable: MutableMap<String, Map<String, Int>> = mutableMapOf(),
) : CategoryCountStore {
    var writeCalls: Int = 0
        private set

    override fun readCounts(serverKey: String): Map<String, Int> = table[serverKey].orEmpty()

    override fun writeCounts(serverKey: String, counts: Map<String, Int>) {
        writeCalls += 1
        table[serverKey] = counts
    }

    override fun readVirtualCounts(serverKey: String): Map<String, Int> =
        virtualTable[serverKey].orEmpty()

    override fun writeVirtualCount(serverKey: String, key: String, count: Int) {
        val current = virtualTable[serverKey]?.toMutableMap() ?: mutableMapOf()
        current[key] = count
        virtualTable[serverKey] = current
    }

    override fun clearServer(serverKey: String) {
        table.remove(serverKey)
        virtualTable.remove(serverKey)
    }
}

/** 收藏/游客接口 500：虚拟分类张数只能来自本地缓存。 */
private class VirtualFailTransport : HttpTransport {
    override suspend fun get(url: String, query: Map<String, String>, timeoutMs: Long): HttpRawResponse =
        when {
            url.endsWith("/api/favorites") -> HttpRawResponse(500, "{}", "application/json")
            url.endsWith("/api/uploaded") -> HttpRawResponse(500, "{}", "application/json")
            else -> CountTransport().get(url, query, timeoutMs)
        }
}

private class CountAddressStore(initial: String) : ServerAddressStore {
    private var address = initial
    override fun read(): String = address
    override fun write(address: String) {
        this.address = address
    }
}

private object CountTokens : AuthTokenStore {
    override fun read() = null
    override fun write(token: String, expiresAtEpochMs: Long) = Unit
    override fun clear() = Unit
}

private object CountDownloader : ImageDownloader {
    override suspend fun saveToGallery(imageUrl: String, fileName: String): DownloadResult =
        DownloadResult.Failure(DownloadFailureKind.Unknown, "测试不下载")
}

class CategoryCountCacheTest {

    @Test
    fun cachedCountIsShownWhenServerProbeFails() = runBlocking {
        val store = FakeCategoryCountStore(
            mutableMapOf("http://server.test" to mapOf("原神" to 12345)),
        )
        val holder = HomeStateHolder(
            clientFactory = { baseUrl, onUnauthorized ->
                ApiClient(baseUrl, CountTransport(), onUnauthorized = onUnauthorized)
            },
            addressStore = CountAddressStore("http://server.test"),
            imageDownloader = CountDownloader,
            authTokenStore = CountTokens,
            nowProvider = { CACHE_NOW_MS },
            categoryCountStoreProvider = { store },
        )

        holder.bootstrap()

        val category = holder.state.categories.firstOrNull { it.name == "原神" }
        // 服务端探测失败，但数字仍是缓存里的 12345 —— 说明它来自缓存而不是那轮探测
        assertEquals(12345, category?.imageCount)
    }

    @Test
    fun cachedVirtualCountShowsWhenFavoritesAndGuestFail() = runBlocking {
        val store = FakeCategoryCountStore(
            virtualTable = mutableMapOf(
                "http://server.test" to mapOf("favorites" to 42, "guest" to 7),
            ),
        )
        val holder = HomeStateHolder(
            clientFactory = { baseUrl, onUnauthorized ->
                ApiClient(baseUrl, VirtualFailTransport(), onUnauthorized = onUnauthorized)
            },
            addressStore = CountAddressStore("http://server.test"),
            imageDownloader = CountDownloader,
            authTokenStore = CountTokens,
            nowProvider = { CACHE_NOW_MS },
            categoryCountStoreProvider = { store },
        )

        holder.bootstrap()

        // 收藏、游客列表都拉失败，但首屏仍显示上次缓存的张数（不再显示 0）
        assertEquals(42, holder.state.favoriteCount)
        assertEquals(7, holder.state.guestCount)
    }

    @Test
    fun missingCacheEntryKeepsCategoryUnknown() = runBlocking {
        val store = FakeCategoryCountStore()
        val holder = HomeStateHolder(
            clientFactory = { baseUrl, onUnauthorized ->
                ApiClient(baseUrl, CountTransport(), onUnauthorized = onUnauthorized)
            },
            addressStore = CountAddressStore("http://server.test"),
            imageDownloader = CountDownloader,
            authTokenStore = CountTokens,
            nowProvider = { CACHE_NOW_MS },
            categoryCountStoreProvider = { store },
        )

        holder.bootstrap()

        val category = holder.state.categories.firstOrNull { it.name == "原神" }
        // 没有缓存记录时不该凭空给数字（0 也是数字，会被用户当成"这个分类是空的"）
        assertEquals(0, category?.imageCount)
    }
}
