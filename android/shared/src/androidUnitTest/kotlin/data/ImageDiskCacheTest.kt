// 图片 L2 磁盘缓存的读写测试。
//
// 缓存类被做成"传一个目录进来"的纯 JVM 类，就是为了这里能直接测：
// 读写、meta 解析、覆盖写、20MB 上限、淘汰顺序、原子写、坏 meta 容错 ——
// 这些恰恰是"真机上偶发、日志里看不见"的那类问题，只能靠单测钉。
//
// 每个用例用独立临时目录，绝不碰真实 cacheDir。

package data

import com.eightfs.lumigather.data.ImageDiskCache
import java.io.File
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val KB = 1024L
private const val MB = 1024L * 1024L
private const val SAMPLE_URL = "http://server.test/api/media?file=%2Fa.png"
private const val SAMPLE_ETAG = "\"12345-1704067200000\""
private const val SAMPLE_CONTENT_TYPE = "image/png"

class ImageDiskCacheTest {

    private lateinit var cacheDir: File

    @BeforeTest
    fun setUp() {
        cacheDir = Files.createTempDirectory("image-cache-test").toFile()
    }

    @AfterTest
    fun tearDown() {
        cacheDir.deleteRecursively()
    }

    private fun cache(limitMb: Long = 512L) = ImageDiskCache(cacheDir = cacheDir, limitMbProvider = { limitMb })

    private fun bytes(sizeBytes: Long): ByteArray = ByteArray(sizeBytes.toInt()) { index -> (index % 251).toByte() }

    @Test
    fun putThenGetReturnsBytesAndMeta() {
        val cache = cache()
        val payload = bytes(1024L)

        cache.put(SAMPLE_URL, payload, SAMPLE_ETAG, SAMPLE_CONTENT_TYPE)
        val entry = cache.get(SAMPLE_URL)

        assertTrue(entry != null, "刚写进去的内容应该能读回来")
        assertContentEquals(payload, entry.bytes, "字节必须原样返回（缓存的是原图，不转码）")
        assertEquals(SAMPLE_ETAG, entry.etag, "ETag 要留着，下次条件请求用")
        assertEquals(SAMPLE_CONTENT_TYPE, entry.contentType, "contentType 要留着：缓存命中的 GIF 靠它判动图")
    }

    @Test
    fun secondPutOverwritesWithoutExtraFile() {
        val cache = cache()
        cache.put(SAMPLE_URL, bytes(512L), "\"v1\"", "image/png")
        cache.put(SAMPLE_URL, bytes(800L), "\"v2\"", "image/jpeg")

        val entry = cache.get(SAMPLE_URL)
        assertEquals("\"v2\"", entry?.etag, "第二次写入应覆盖第一次")
        assertEquals("image/jpeg", entry?.contentType)
        assertEquals(800, entry?.bytes?.size, "字节也要是新的")

        // 一个 URL 只该占一个数据文件 + 一个 meta 文件
        val dataFiles = cacheDir.listFiles()!!.filter { file -> !file.name.endsWith(".meta") && !file.name.endsWith(".tmp") }
        assertEquals(1, dataFiles.size, "同一 URL 不能留下两份数据文件：${dataFiles.map { it.name }}")
    }

    @Test
    fun oversizedFileIsNotCached() {
        val cache = cache()
        // 20MB + 1 字节：超过单文件上限，不该落盘
        cache.put(SAMPLE_URL, bytes(20L * MB + 1L), SAMPLE_ETAG, SAMPLE_CONTENT_TYPE)

        assertNull(cache.get(SAMPLE_URL), "超 20MB 的文件不缓存")
        assertFalse(cacheDir.listFiles()!!.any { file -> file.length() > 20L * MB }, "目录里不该出现超大文件")
    }

    @Test
    fun evictionDropsOldestButKeepsRecentlyUsed() {
        // 上限 2MB：写 3 个 800KB 会到 2.4MB，触发淘汰到 1.6MB（删一个）
        val cache = cache(limitMb = 2L)
        val urlA = "http://server.test/a.png"
        val urlB = "http://server.test/b.png"
        val urlC = "http://server.test/c.png"

        cache.put(urlA, bytes(800L * KB), "\"a\"", SAMPLE_CONTENT_TYPE)
        Thread.sleep(5)
        cache.put(urlB, bytes(800L * KB), "\"b\"", SAMPLE_CONTENT_TYPE)
        Thread.sleep(5)
        // 把 A 读一次：它的 lastUsedMs 变成最新，淘汰时不该被删
        cache.get(urlA)
        Thread.sleep(5)

        cache.put(urlC, bytes(800L * KB), "\"c\"", SAMPLE_CONTENT_TYPE)

        assertTrue(cache.get(urlA) != null, "刚用过的 A 不该被淘汰")
        assertTrue(cache.get(urlC) != null, "刚写入的 C 当然要在")
        assertNull(cache.get(urlB), "最久未用的 B 应被淘汰")
    }

    @Test
    fun evictionLeavesNoHalfWrittenTemporaryFiles() {
        // 原子写的可观测证据：目录里不该长期残留 .tmp（正常路径写完就改名了）
        val cache = cache()
        cache.put(SAMPLE_URL, bytes(256L * KB), SAMPLE_ETAG, SAMPLE_CONTENT_TYPE)

        val leftovers = cacheDir.listFiles()!!.filter { file -> file.name.endsWith(".tmp") }
        assertTrue(leftovers.isEmpty(), "正常写完后不该留下临时文件：${leftovers.map { it.name }}")
    }

    @Test
    fun corruptedOrMissingMetaIsTreatedAsNoCache() {
        val cache = cache()
        cache.put(SAMPLE_URL, bytes(1024L), SAMPLE_ETAG, SAMPLE_CONTENT_TYPE)
        val metaFile = cacheDir.listFiles()!!.first { file -> file.name.endsWith(".meta") }

        // meta 内容坏掉：解析失败要当"没有缓存"，不能把异常抛给图片加载
        metaFile.writeText("{ this is not json")
        assertNull(cache.get(SAMPLE_URL), "坏 meta 应视为无缓存而不是崩溃")

        // meta 直接删掉：同样视为无缓存
        metaFile.delete()
        assertNull(cache.get(SAMPLE_URL), "缺 meta 应视为无缓存")
    }

    @Test
    fun sizeMismatchIsTreatedAsNoCache() {
        val cache = cache()
        cache.put(SAMPLE_URL, bytes(1024L), SAMPLE_ETAG, SAMPLE_CONTENT_TYPE)
        val dataFile = cacheDir.listFiles()!!.first { file -> !file.name.endsWith(".meta") }

        // 数据文件被截断（进程被杀、磁盘满）：大小与 meta 记录不符 → 当无缓存
        dataFile.writeBytes(bytes(100L))
        assertNull(cache.get(SAMPLE_URL), "大小不符应视为无缓存，否则会把半张图交给解码器")
    }

    @Test
    fun deleteRemovesBothFilesAndGetReturnsNull() {
        val cache = cache()
        cache.put(SAMPLE_URL, bytes(1024L), SAMPLE_ETAG, SAMPLE_CONTENT_TYPE)
        assertTrue(cache.get(SAMPLE_URL) != null, "前提：已写入")

        cache.delete(SAMPLE_URL)

        assertNull(cache.get(SAMPLE_URL), "删掉后应视为无缓存（服务端 404/403 时走这条）")
        assertTrue(
            cacheDir.listFiles()!!.none { file -> !file.name.endsWith(".tmp") },
            "delete 应把数据文件与 meta 都清掉：${cacheDir.listFiles()!!.map { it.name }}",
        )
    }

    @Test
    fun blankEtagIsNotCached() {
        // 没有 ETag 就没法做条件请求，存下来永远只能全量重下，等于白占空间
        val cache = cache()
        cache.put(SAMPLE_URL, bytes(1024L), etag = "", contentType = SAMPLE_CONTENT_TYPE)
        assertNull(cache.get(SAMPLE_URL), "没有 ETag 的响应不缓存")
    }
}
