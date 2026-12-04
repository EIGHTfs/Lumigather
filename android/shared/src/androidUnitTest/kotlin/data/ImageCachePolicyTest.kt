// 图片磁盘缓存的决策逻辑测试。
//
// 缓存的坑几乎都不在"文件读写"上，而在这些判断里：阈值边界（20MB 整算不算）、
// 淘汰目标算错（删多了/删少了）、文件名撞车（两张不同的图共用一个缓存文件）、
// 304 判定漏了 ETag（把空缓存当有效）。
//
// SHA-256 是手写的（commonMain 没有 java.security，项目又不许加依赖），
// 所以这里用公开的已知向量验证 —— 不验证等于把"看起来像摘要的乱码"当摘要用。

package data

import com.eightfs.lumigather.data.ImageCachePolicy
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

private const val MB = 1024L * 1024L

class ImageCachePolicyTest {

    @Test
    fun cachesFilesUpToTwentyMegabytes() {
        assertTrue(ImageCachePolicy.shouldCache(1L), "1 字节的文件也该缓存")
        assertTrue(ImageCachePolicy.shouldCache(20L * MB), "恰好 20MB 要缓存（边界包含）")
        assertFalse(ImageCachePolicy.shouldCache(20L * MB + 1L), "超过 20MB 不缓存")
        assertFalse(ImageCachePolicy.shouldCache(0L), "空文件不缓存：落盘只会得到一个永远解码失败的条目")
    }

    @Test
    fun evictionTriggersOnlyAboveLimit() {
        val limit = 512L * MB
        assertFalse(ImageCachePolicy.shouldEvict(limit, limit), "等于上限不淘汰")
        assertTrue(ImageCachePolicy.shouldEvict(limit + 1L, limit), "超一点就该淘汰")
        assertFalse(ImageCachePolicy.shouldEvict(100L, 0L), "上限为 0（配置异常）时不做淘汰判断")
    }

    @Test
    fun evictionTargetsEightyPercent() {
        assertEquals(512L * MB * 80L / 100L, ImageCachePolicy.evictionTargetBytes(512L * MB))
        assertEquals(0L, ImageCachePolicy.evictionTargetBytes(0L), "上限为 0 时目标是 0，不能出现负值")
    }

    @Test
    fun limitComesFromConfiguredMegabytes() {
        assertEquals(512L * MB, ImageCachePolicy.limitBytesFromMb(ImageCachePolicy.DEFAULT_LIMIT_MB))
        assertEquals(1024L * MB, ImageCachePolicy.limitBytesFromMb(1024L), "配置值要生效")
        assertEquals(
            ImageCachePolicy.DEFAULT_LIMIT_MB * MB,
            ImageCachePolicy.limitBytesFromMb(0L),
            "配置缺失/为 0 时回落到缺省值，不能变成 0 字节上限",
        )
    }

    @Test
    fun freshOnlyWhenNotModifiedAndEtagMatched() {
        assertTrue(ImageCachePolicy.isFresh(304, etagMatches = true))
        assertFalse(ImageCachePolicy.isFresh(304, etagMatches = false), "没带 ETag 却收到 304 属于异常，不能当命中")
        assertFalse(ImageCachePolicy.isFresh(200, etagMatches = true), "200 是完整响应，不是命中")
        assertFalse(ImageCachePolicy.isFresh(404, etagMatches = true))
    }

    @Test
    fun freeSpaceGuard() {
        assertFalse(ImageCachePolicy.hasEnoughFreeSpace(199L * MB), "低于 200MB 不写")
        assertTrue(ImageCachePolicy.hasEnoughFreeSpace(200L * MB), "恰好 200MB 允许写")
    }

    @Test
    fun sha256MatchesKnownVectors() {
        // 公开测试向量：任何实现错误（填充、字节序、轮常量）都会在这里露出来
        assertEquals(
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            ImageCachePolicy.cacheFileName("abc"),
        )
        assertEquals(
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
            ImageCachePolicy.cacheFileName(""),
            "空串的摘要也要正确（填充分支最容易写错）",
        )
    }

    @Test
    fun cacheFileNameIsStableAndDistinct() {
        val first = ImageCachePolicy.cacheFileName("http://server.test/api/media?file=%2Fa.png")
        val second = ImageCachePolicy.cacheFileName("http://server.test/api/media?file=%2Fa.png")
        val other = ImageCachePolicy.cacheFileName("http://server.test/api/media?file=%2Fb.png")

        assertEquals(first, second, "同一 URL 必须得到同一个文件名")
        assertNotEquals(first, other, "不同 URL 不能撞同一个缓存文件")
        assertEquals(64, first.length, "SHA-256 十六进制固定 64 字符")
        assertTrue(first.all { character -> character in "0123456789abcdef" }, "必须是小写十六进制")
    }

    @Test
    fun fileNameHandlesAwkwardUrls() {
        // 真实 URL 里有中文、空格、查询串、超长路径 —— 都不该影响生成文件名
        val urls = listOf(
            "http://server.test/api/media?file=%2Fvolume6%2FGame.Patch%20N%20MOD%2F%E5%B4%A9%E5%9D%8F3%2Fa.png",
            "http://server.test/api/zip/img?path=%2Froot%2Fpack.zip&file=%E5%9B%BE%200.png",
            "http://server.test/" + "x".repeat(2000),
        )
        val names = urls.map { url -> ImageCachePolicy.cacheFileName(url) }
        assertEquals(names.size, names.toSet().size, "三个不同 URL 必须得到三个不同文件名")
        names.forEach { name -> assertEquals(64, name.length) }
    }
}
