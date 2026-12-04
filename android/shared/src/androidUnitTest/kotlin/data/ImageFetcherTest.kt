// ImageFetcher 的行为测试：用**本地 JVM HTTP 服务器**验证缓存协商真的发生了。
//
// 为什么不用 mock：这段逻辑的核心就是"服务端到底收到了什么"。只断言"返回了字节"是不够的 ——
// 一个每次都全量下载、从不带 If-None-Match 的实现，也能让"返回字节正确"通过。
// 所以这里的每条用例都同时断言**服务端侧的观测值**（请求次数、If-None-Match 的值、状态码）。
//
// 服务器用 JDK 自带的 com.sun.net.httpserver.HttpServer，不引任何依赖。

package data

import com.eightfs.lumigather.data.ImageDiskCache
import com.eightfs.lumigather.data.ImageFetcher
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.io.File
import java.net.InetSocketAddress
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val MB = 1024L * 1024L
private const val SAMPLE_PATH = "/api/media"

class ImageFetcherTest {

    private lateinit var cacheDir: File
    private lateinit var server: HttpServer
    private lateinit var fetcher: ImageFetcher

    // ---- 服务端侧的可观测状态（断言的就是这些）----
    private var requestCount = 0
    private val receivedIfNoneMatch = mutableListOf<String?>()
    private var currentEtag = "\"v1-1704067200000\""
    private var currentPayload = byteArrayOf(1, 2, 3, 4, 5)
    private var currentContentType = "image/png"
    private var forcedStatus = 0

    @BeforeTest
    fun setUp() {
        cacheDir = Files.createTempDirectory("image-fetcher-test").toFile()
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext(SAMPLE_PATH) { exchange -> handle(exchange) }
        server.start()
        fetcher = ImageFetcher(
            diskCache = ImageDiskCache(cacheDir = cacheDir, limitMbProvider = { 512L }),
            connectTimeoutMs = 2_000,
            readTimeoutMs = 5_000,
        )
    }

    @AfterTest
    fun tearDown() {
        runCatching { server.stop(0) }
        cacheDir.deleteRecursively()
    }

    private fun url(): String = "http://127.0.0.1:${server.address.port}$SAMPLE_PATH?file=%2Fa.png"

    private fun handle(exchange: HttpExchange) {
        requestCount += 1
        val ifNoneMatch = exchange.requestHeaders.getFirst("If-None-Match")
        receivedIfNoneMatch.add(ifNoneMatch)
        // 打一行服务端视角的日志：报告里要贴"服务端实际收到了什么"，这是唯一可信来源
        println("[server] #$requestCount If-None-Match=${ifNoneMatch ?: "<none>"}")
        try {
            when {
                forcedStatus == 404 -> exchange.sendResponseHeaders(404, -1)
                forcedStatus == 500 -> exchange.sendResponseHeaders(500, -1)
                // 服务端：带对了 ETag 就 304（零字节）
                ifNoneMatch != null && ifNoneMatch == currentEtag -> exchange.sendResponseHeaders(304, -1)
                else -> {
                    exchange.responseHeaders.add("ETag", currentEtag)
                    exchange.responseHeaders.add("Content-Type", currentContentType)
                    exchange.sendResponseHeaders(200, currentPayload.size.toLong())
                    exchange.responseBody.use { body -> body.write(currentPayload) }
                }
            }
        } finally {
            exchange.close()
        }
    }

    private fun cachedFileCount(): Int =
        cacheDir.listFiles()?.count { file -> !file.name.endsWith(".meta") && !file.name.endsWith(".tmp") } ?: 0

    @Test
    fun firstRequestHasNoConditionalHeaderAndWritesCache() {
        val fetched = fetcher.fetch(url())

        assertContentEquals(currentPayload, fetched?.bytes, "首次应拿到服务端字节")
        assertEquals(1, requestCount, "应该只发了一次请求")
        assertNull(receivedIfNoneMatch.single(), "首次没有缓存，不该带 If-None-Match")
        assertEquals(1, cachedFileCount(), "首次之后磁盘上应出现一个缓存文件")
        assertFalse(fetched!!.fromCache, "首次是网络来的，不是缓存命中")
    }

    @Test
    fun secondRequestSendsTheEtagAndGetsNotModified() {
        val first = fetcher.fetch(url())
        val firstEtag = currentEtag

        val second = fetcher.fetch(url())

        assertEquals(2, requestCount, "第二次也应真的发请求（我们不用 max-age 跳过请求）")
        assertEquals(
            firstEtag,
            receivedIfNoneMatch[1],
            "第二次必须把首次响应的 ETag 放进 If-None-Match —— 这是缓存协商的实质",
        )
        assertContentEquals(first!!.bytes, second?.bytes, "304 时应返回磁盘上的同一份字节")
        assertTrue(second!!.fromCache, "304 属于缓存命中")
    }

    @Test
    fun changedEtagFetchesAndOverwritesCache() {
        fetcher.fetch(url())

        // 服务端换图：ETag 与字节都变
        currentEtag = "\"v2-1704153600000\""
        currentPayload = byteArrayOf(9, 8, 7)
        val refreshed = fetcher.fetch(url())

        assertContentEquals(currentPayload, refreshed?.bytes, "ETag 变了就该拿到新字节")
        assertFalse(refreshed!!.fromCache, "这次是 200，不是命中")

        // 磁盘上也被覆盖：再请求一次应带**新** ETag
        fetcher.fetch(url())
        assertEquals(currentEtag, receivedIfNoneMatch.last(), "缓存里存的 ETag 要跟着更新")
    }

    @Test
    fun serverDownFallsBackToDiskBytes() {
        val first = fetcher.fetch(url())
        assertContentEquals(currentPayload, first!!.bytes, "前提：先有一次成功缓存")

        // 关掉服务器 = 断网
        server.stop(0)

        val degraded = fetcher.fetch(url())

        assertContentEquals(currentPayload, degraded?.bytes, "断网时应返回磁盘旧字节，而不是 null")
        assertTrue(degraded!!.fromCache, "降级也属于用缓存")
    }

    @Test
    fun notFoundDeletesCacheAndReturnsNull() {
        fetcher.fetch(url())
        assertEquals(1, cachedFileCount(), "前提：已有缓存")

        forcedStatus = 404
        val result = fetcher.fetch(url())

        assertNull(result, "404 表示文件已不存在，不该再显示旧图")
        assertEquals(0, cachedFileCount(), "404 应把缓存文件删掉")
    }

    @Test
    fun serverErrorUsesCacheWhenPresent() {
        fetcher.fetch(url())
        forcedStatus = 500

        val withCache = fetcher.fetch(url())
        assertContentEquals(currentPayload, withCache?.bytes, "5xx 时有缓存就用旧字节")
        assertTrue(withCache!!.fromCache)
    }

    @Test
    fun serverErrorWithoutCacheReturnsNull() {
        forcedStatus = 500

        assertNull(fetcher.fetch(url()), "5xx 且没有缓存时只能返回 null（格子显示占位）")
        assertEquals(0, cachedFileCount(), "失败时不该凭空产生缓存文件")
    }

    @Test
    fun oversizedResponseIsReturnedButNotCached() {
        // 20MB + 1 字节：超过单文件上限
        currentPayload = ByteArray((20L * MB + 1L).toInt()) { index -> (index % 251).toByte() }

        val fetched = fetcher.fetch(url())

        assertTrue(fetched != null, "超大图仍应能显示（只是不缓存）")
        assertEquals(currentPayload.size, fetched!!.bytes.size)
        assertEquals(0, cachedFileCount(), "超过 20MB 不该写盘")

        // 不写盘的后果：下次仍会发请求，且不带条件头
        fetcher.fetch(url())
        assertEquals(2, requestCount, "没缓存时每次都该重新请求")
        assertNull(receivedIfNoneMatch.last(), "没有缓存就不带 If-None-Match")
    }

    @Test
    fun corruptedMetaIsTreatedAsNoCache() {
        fetcher.fetch(url())
        val metaFile = cacheDir.listFiles()!!.first { file -> file.name.endsWith(".meta") }
        metaFile.writeText("{ not json")

        val fetched = fetcher.fetch(url())

        assertEquals(2, requestCount, "meta 坏了应退化成普通 GET")
        assertNull(receivedIfNoneMatch.last(), "读不出 ETag 就不该带条件头")
        assertContentEquals(currentPayload, fetched?.bytes, "仍应正常拿到字节，不能崩")
        assertEquals(1, cachedFileCount(), "重新写回后仍是一个缓存文件")
    }
}
