// 图片取字节：HTTP + 缓存协商。
//
// 从 Android 适配器里抽出来，是因为这四件事（建连接、判状态码、读写缓存、降级）里
// **没有一件是 Android 特有的** —— HttpURLConnection 是 JDK 类。放在适配器里只能靠真机验，
// 抽到 androidMain 后就能用本地 HTTP 服务器在 JVM 里断言"服务端到底收到了什么"。
//
// 职责边界：
//   做：条件请求、状态码分支、缓存读写、失败降级
//   不做：解码位图（BitmapFactory 在适配器里）、判 GIF（那是展示层判断，用 contentType 在适配器做）
//
// 为什么每次都发请求而不是靠 Cache-Control: max-age：max-age 会让客户端一小时内完全不发请求，
// 服务端换了图也看不到。条件请求的代价只有一次往返 + 304 空响应，换来"换图立刻可见"。

package com.eightfs.lumigather.data

import java.net.HttpURLConnection
import java.net.URL

class ImageFetcher(
    private val diskCache: ImageDiskCache,
    private val connectTimeoutMs: Int = DEFAULT_CONNECT_TIMEOUT_MS,
    private val readTimeoutMs: Int = DEFAULT_READ_TIMEOUT_MS,
) {

    /**
     * 取到的内容。[fromCache] 表示"这次用的是磁盘上已有的字节"（304 或降级），
     * 调用方可据此决定要不要跳过某些后处理（比如再次写缓存）。
     */
    data class Fetched(
        val bytes: ByteArray,
        val contentType: String,
        val fromCache: Boolean,
    )

    /**
     * 取图字节；彻底拿不到时返回 null（调用方显示占位）。
     *
     * 五种结局：
     * - 304 且确实带了 ETag → 用磁盘字节（[Fetched.fromCache] = true）
     * - 2xx → 用新字节并写盘
     * - 404/403 → 删本地缓存并返回 null（文件已经没了，留着只会一直显示旧图）
     * - 其它状态码 / 网络异常 → 有缓存就用旧字节降级，没有才 null
     */
    fun fetch(url: String): Fetched? {
        val cached = diskCache.get(url)
        val connection = runCatching { URL(url).openConnection() as HttpURLConnection }.getOrNull()
            ?: return cached?.asFetched()

        return try {
            connection.connectTimeout = connectTimeoutMs
            connection.readTimeout = readTimeoutMs
            connection.requestMethod = "GET"
            connection.instanceFollowRedirects = true
            // 有缓存才带条件头：没有 ETag 却发 If-None-Match 是无效请求
            if (cached != null && cached.etag.isNotBlank()) {
                connection.setRequestProperty(HEADER_IF_NONE_MATCH, cached.etag)
            }

            val responseCode = connection.responseCode
            when {
                // 只有 304 且我们确实带过 ETag 才算命中（见 ImageCachePolicy.isFresh）
                responseCode == HTTP_NOT_MODIFIED_CODE ->
                    if (ImageCachePolicy.isFresh(responseCode, etagMatches = cached != null)) cached?.asFetched() else null

                responseCode in HTTP_OK_RANGE -> {
                    val contentType = connection.contentType.orEmpty()
                    val bytes = connection.inputStream.use { stream -> stream.readBytes() }
                    val etag = connection.getHeaderField(HEADER_ETAG).orEmpty()
                    // 存盘失败不影响这次显示：缓存是增强（超过 20MB / 空间不足都会被拒）
                    diskCache.put(url = url, bytes = bytes, etag = etag, contentType = contentType)
                    Fetched(bytes = bytes, contentType = contentType, fromCache = false)
                }

                responseCode == HTTP_FORBIDDEN || responseCode == HTTP_NOT_FOUND -> {
                    diskCache.delete(url)
                    null
                }

                else -> cached?.asFetched()
            }
        } catch (failure: Exception) {
            // 断网、超时、DNS 失败：有旧字节就用旧的（比空白好），没有才返回 null
            cached?.asFetched()
        } finally {
            connection.disconnect()
        }
    }

    private fun ImageDiskCache.CachedEntry.asFetched(): Fetched =
        Fetched(bytes = bytes, contentType = contentType, fromCache = true)

    private companion object {
        val HTTP_OK_RANGE = 200..299
        const val HTTP_NOT_MODIFIED_CODE = 304
        const val HTTP_FORBIDDEN = 403
        const val HTTP_NOT_FOUND = 404
        const val HEADER_IF_NONE_MATCH = "If-None-Match"
        const val HEADER_ETAG = "ETag"
        const val DEFAULT_CONNECT_TIMEOUT_MS = 10_000
        const val DEFAULT_READ_TIMEOUT_MS = 30_000
    }
}
