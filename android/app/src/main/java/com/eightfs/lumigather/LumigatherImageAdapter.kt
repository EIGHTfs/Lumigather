// 图片加载适配器：把 Kuikly 的图片请求接到本机可用的加载实现上。
//
// 为什么必须有它：Kuikly 的 Image / coil3 painter 最终都落到渲染层的 KRImageView，
// 而 KRImageView 只通过 KuiklyRenderAdapterManager.krImageAdapter 去取图。
// 没注册适配器时编译、打包、启动全都正常，但真机上**所有图永远停在占位态**——
// 这是最容易误判成"网络不通"的静默失败，所以注册这一步写在 MainActivity 里且不吞异常。
//
// 为什么自己实现而不引入 Glide：官方 demo 用 Glide 是为演示图片变换能力；
// 本项目只需要"把 URL 变成 Bitmap"，用系统自带的 HttpURLConnection + BitmapFactory 就够，
// 少一个第三方库、少一套注解处理器，也不与 Kuikly 的依赖树互相牵制。

package com.eightfs.lumigather

import android.content.Context
import com.eightfs.lumigather.data.ImageCachePolicy
import com.eightfs.lumigather.data.ImageDiskCache
import ui.screens.settings.SETTINGS_PREFERENCES_NAME
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.LruCache
import com.tencent.kuikly.core.render.android.KuiklyRenderViewContext
import com.tencent.kuikly.core.render.android.adapter.HRImageLoadOption
import com.tencent.kuikly.core.render.android.adapter.IKRImageAdapter
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.nio.ByteBuffer
import java.net.URL
import java.util.concurrent.Executors

// 下载并发数：网格一屏 9~12 格，4 个并发既能让首屏较快铺满，又不会把 NAS 的带宽与磁盘压满。
private const val DOWNLOAD_THREAD_COUNT = 4

// 连接/读超时：局域网内正常 1 秒内连通；大图几 MB，读取给到 20 秒。
private const val CONNECT_TIMEOUT_MS = 10_000
private const val READ_TIMEOUT_MS = 20_000

// 内存缓存占可用堆的比例。图片网格最容易吃内存，1/8 是 Android 官方推荐量级。
private const val CACHE_HEAP_DIVISOR = 8

// 缓存下限，避免小内存设备上算出接近 0 的容量。
private const val MIN_CACHE_BYTES = 8 * 1024 * 1024

// 请求宽高为 0 表示 Kuikly 没量出目标尺寸，此时按原图解码、不降采样。
private const val NO_SIZE_HINT = 0

// 降采样只按 2 的幂递增，这是 BitmapFactory.inSampleSize 的硬性要求。
private const val SAMPLE_SIZE_STEP = 2
private const val SAMPLE_SIZE_MIN = 1

private const val SCHEME_FILE_PREFIX = "file://"

// 动图判定：Content-Type 前缀 + 扩展名
private const val GIF_CONTENT_TYPE_PREFIX = "image/gif"
private const val GIF_EXTENSION = ".gif"
private const val BASE64_PAYLOAD_SEPARATOR = ","
private val HTTP_OK_RANGE = 200..299

// 条件请求与"资源已不存在"的状态码
private const val HEADER_IF_NONE_MATCH = "If-None-Match"
private const val HEADER_ETAG = "ETag"
private const val HTTP_FORBIDDEN = 403
private const val HTTP_NOT_FOUND = 404

// 缓存上限的存储键（MB）。界面上暂时没有入口，将来加设置项时读同一个键。
private const val KEY_IMAGE_CACHE_LIMIT_MB = "image_cache_limit_mb"

// 缓存目录名：放在 cacheDir 下（系统可回收），不与用户数据混
private const val IMAGE_CACHE_DIRECTORY = "images"

/**
 * 基于系统 HTTP 与 BitmapFactory 的图片适配器。
 *
 * 线程模型：Kuikly 可能在任意线程调 [fetchDrawable]（接口注释里明确说明了），所以取图丢到固定线程池，
 * 结果用主线程 Handler 回投 —— 回调里会写 View，必须在主线程。
 */
class LumigatherImageAdapter(
    private val context: Context,
) : IKRImageAdapter {

    // L2 磁盘缓存：存原图字节，配合服务端 ETag 做条件请求（命中 304 零字节）。
    // 上限从设置读（键 image_cache_limit_mb），读不到用缺省 512MB —— 不写死在代码里。
    private val diskCache = ImageDiskCache(
        // 目录由这里决定：缓存类本身不认识 Context，只认识一个 File 目录
        cacheDir = File(context.cacheDir, IMAGE_CACHE_DIRECTORY),
        limitMbProvider = { readCacheLimitMb() },
    )

    // 键是「地址 + 目标尺寸」：同一张图在缩略图与大图两种尺寸下是不同的位图，不能共用键。
    private val memoryCache: LruCache<String, Bitmap> = object : LruCache<String, Bitmap>(cacheSizeBytes()) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }

    private val executor = Executors.newFixedThreadPool(DOWNLOAD_THREAD_COUNT)
    private val mainHandler = Handler(Looper.getMainLooper())

    // 旧接口（Kuikly 已标废弃，但部分内部路径仍会调用），委托到同一实现，
    // 避免新旧两条路径行为不一致（比如一条带缓存一条不带）。
    @Deprecated("Kuikly 已改用带 imageParams 的重载，这里保留以兼容旧调用路径")
    override fun fetchDrawable(imageLoadOption: HRImageLoadOption, callback: (drawable: Drawable?) -> Unit) {
        fetchDrawable(imageLoadOption, null, callback)
    }

    override fun fetchDrawable(
        imageLoadOption: HRImageLoadOption,
        imageParams: JSONObject?,
        callback: (drawable: Drawable?) -> Unit,
    ) {
        executor.execute {
            // 取图失败不能抛：一格的失败只该让那一格显示占位，不能让整个网格崩掉。
            val drawable = runCatching { loadDrawable(imageLoadOption) }.getOrNull()
            mainHandler.post { callback(drawable) }
        }
    }

    // 位图是按像素解出来的，不再乘 density —— 乘了会让布局按错误尺寸排版（图片被放大）。
    override fun getDrawableWidth(kuiklyRenderViewContext: KuiklyRenderViewContext, drawable: Drawable): Float =
        drawable.intrinsicWidth.toFloat()

    override fun getDrawableHeight(kuiklyRenderViewContext: KuiklyRenderViewContext, drawable: Drawable): Float =
        drawable.intrinsicHeight.toFloat()

    private fun loadDrawable(option: HRImageLoadOption): Drawable? {
        if (option.src.isEmpty()) return null

        val cacheKey = buildCacheKey(option)
        memoryCache.get(cacheKey)?.let { cached -> return BitmapDrawable(context.resources, cached) }

        // 动图（服务端合成的序列帧 GIF）必须走"动画 Drawable"，不能按位图解 ——
        // BitmapFactory 只取首帧，画出来的是一张静止图。动图也不进位图缓存（缓存的 key 与位图模型对不上）。
        if (option.isWebUrl()) {
            val download = download(option.src) ?: return null
            if (download.isGif) {
                return decodeAnimatedGif(download.bytes)
            }
            val bitmap = decodeBytesToBitmap(download.bytes, option) ?: return null
            memoryCache.put(cacheKey, bitmap)
            return BitmapDrawable(context.resources, bitmap)
        }

        // 其余来源共用一个解码入口，目标尺寸从 option 透传下去（而不是藏在字段里，
        // 那样多线程并发时会互相覆盖，采样率算错）。
        //
        // TODO(本地模式)：本机图片走 content:// 时，分支加在这里 ——
        //   用 context.contentResolver.openInputStream(uri) 拿流再解码，
        //   而不是当 http 地址下载（option.isWebUrl() 为 false 时不会走到上面的下载分支）。
        //   届时还要考虑：content uri 的权限可能随时被撤销，失败要回落占位图而不是抛。
        val bitmap = when {
            option.isBase64() -> decodeBase64(option.src)
            option.isAssets() -> decodeAssets(option.src, option)
            option.isFile() -> decodeFile(option)
            else -> null
        } ?: return null

        memoryCache.put(cacheKey, bitmap)
        return BitmapDrawable(context.resources, bitmap)
    }

    // 键里带目标尺寸：同一 URL 的缩略图与大图各自缓存，避免大图被缩略图尺寸的位图顶替。
    private fun buildCacheKey(option: HRImageLoadOption): String =
        "${option.src}#${option.requestWidth}x${option.requestHeight}"

    // base64 图没有尺寸可调，直接解（通常是小图标）。
    private fun decodeBase64(source: String): Bitmap? {
        val payload = source.substringAfter(BASE64_PAYLOAD_SEPARATOR, source)
        val bytes = runCatching { Base64.decode(payload, Base64.DEFAULT) }.getOrNull() ?: return null
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
    }

    private fun decodeAssets(source: String, option: HRImageLoadOption): Bitmap? {
        val assetPath = source.removePrefix(HRImageLoadOption.SCHEME_ASSETS)
        val bytes = runCatching { context.assets.open(assetPath).use { stream -> stream.readBytes() } }
            .getOrNull() ?: return null
        return decodeBytesToBitmap(bytes, option)
    }

    private fun decodeFile(option: HRImageLoadOption): Bitmap? {
        val path = Uri.parse(option.src).path ?: option.src.removePrefix(SCHEME_FILE_PREFIX)
        if (!java.io.File(path).exists()) return null
        return decodeWithSampling(option) { options -> BitmapFactory.decodeFile(path, options) }
    }

    // 网络图：先读字节（顺便拿 Content-Type，用来判断是不是动图），再按目标尺寸降采样解码。
    // 直接 decodeStream 会把大图按原尺寸展开，NAS 上的图常见几 MB、几千像素宽，
    // 网格里同时解 9 张很容易 OOM。
    private fun decodeBytesToBitmap(bytes: ByteArray, option: HRImageLoadOption): Bitmap? =
        decodeWithSampling(option) { options -> BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) }

    // 一次下载的结果：字节 + 是否动图
    private class DownloadedPayload(val bytes: ByteArray, val isGif: Boolean)

    /**
     * 取图：先看 L2 缓存，再发**条件请求**。
     *
     * 为什么不直接用 Cache-Control: max-age —— 那会让客户端一小时内完全不发请求，
     * 服务端换了图也看不到。这里每次都问一次"变了没"：没变就 304（零字节），代价极小。
     *
     * 四种结局：
     * - 304（且确实带了 ETag）→ 用磁盘字节，动图判定从 meta 里的 contentType 读
     * - 2xx → 用新字节，顺手存盘（带响应 ETag 与 contentType）
     * - 404/403 → 文件已经没了，删掉本地缓存并显示占位（留着只会一直显示旧图）
     * - 其它/网络异常 → 有缓存就用旧字节（比空白好），没有才返回 null
     */
    private fun download(url: String): DownloadedPayload? {
        val cached = diskCache.get(url)
        val connection = runCatching { URL(url).openConnection() as HttpURLConnection }.getOrNull()
            ?: return cached?.toPayload(url)

        return try {
            connection.connectTimeout = CONNECT_TIMEOUT_MS
            connection.readTimeout = READ_TIMEOUT_MS
            connection.requestMethod = "GET"
            connection.instanceFollowRedirects = true
            if (cached != null && cached.etag.isNotBlank()) {
                connection.setRequestProperty(HEADER_IF_NONE_MATCH, cached.etag)
            }

            val responseCode = connection.responseCode
            when {
                ImageCachePolicy.isFresh(responseCode, etagMatches = cached != null) ->
                    cached?.toPayload(url)

                responseCode in HTTP_OK_RANGE -> {
                    val contentType = connection.contentType.orEmpty()
                    val bytes = connection.inputStream.use { stream -> stream.readBytes() }
                    val etag = connection.getHeaderField(HEADER_ETAG).orEmpty()
                    // 存盘失败不影响这次显示：缓存是增强
                    diskCache.put(url = url, bytes = bytes, etag = etag, contentType = contentType)
                    DownloadedPayload(bytes = bytes, isGif = isGifImage(url, contentType))
                }

                responseCode == HTTP_FORBIDDEN || responseCode == HTTP_NOT_FOUND -> {
                    diskCache.delete(url)
                    null
                }

                else -> cached?.toPayload(url)
            }
        } catch (failure: Exception) {
            // 单张图失败是常态（文件被删、临时断网）。有缓存就用旧字节，没有才让格子显示占位。
            cached?.toPayload(url)
        } finally {
            connection.disconnect()
        }
    }

    // 缓存命中 → 交给解码层。动图判定必须用 meta 里的 contentType：
    // 命中时没有响应头，只看 URL 后缀会把服务端合成的 /api/zip/gif（无扩展名）当成静图。
    private fun ImageDiskCache.CachedEntry.toPayload(url: String): DownloadedPayload =
        DownloadedPayload(bytes = bytes, isGif = isGifImage(url, contentType))

    // 缓存上限（MB）：从设置里读，缺省用策略层的默认值。读不到（首次启动）不报错，用默认。
    private fun readCacheLimitMb(): Long {
        val preferences = context.getSharedPreferences(SETTINGS_PREFERENCES_NAME, Context.MODE_PRIVATE)
        return preferences.getLong(KEY_IMAGE_CACHE_LIMIT_MB, ImageCachePolicy.DEFAULT_LIMIT_MB)
    }

    // 判据两条：Content-Type 是 image/gif，或 URL 本身以 .gif 结尾。
    // 服务端的 /api/gif、/api/zip/gif 没有扩展名，靠前者；本地 .gif 文件靠后者。
    private fun isGifImage(url: String, contentType: String): Boolean =
        contentType.startsWith(GIF_CONTENT_TYPE_PREFIX, ignoreCase = true) ||
            url.substringBefore('?').endsWith(GIF_EXTENSION, ignoreCase = true)

    /**
     * 动图解码：API 28+ 用 ImageDecoder（返回的 AnimatedImageDrawable 被 ImageView 挂上后会自动播放）。
     *
     * API 24–27 没有 ImageDecoder，这里退回位图（只显示首帧）—— 本工程 minSdk 24，
     * 但要用动图必须 28+。这是系统能力差异，不是可以"优化"的地方，故显式保留降级并注释。
     */
    private fun decodeAnimatedGif(bytes: ByteArray): Drawable? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            val firstFrame = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return null
            return BitmapDrawable(context.resources, firstFrame)
        }
        return runCatching {
            ImageDecoder.decodeDrawable(ImageDecoder.createSource(ByteBuffer.wrap(bytes)))
        }.getOrNull()
    }

    // 两段式解码：先只读尺寸算出 inSampleSize，再真正解码。
    // 这样内存峰值是"目标尺寸"而不是"原图尺寸"。
    private fun decodeWithSampling(
        option: HRImageLoadOption,
        decoder: (BitmapFactory.Options) -> Bitmap?,
    ): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        decoder(bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        val sampleSize = calculateSampleSize(
            sourceWidth = bounds.outWidth,
            sourceHeight = bounds.outHeight,
            targetWidth = option.requestWidth,
            targetHeight = option.requestHeight,
        )
        val decodeOptions = BitmapFactory.Options().apply {
            inSampleSize = sampleSize
            // RGB_565：网格缩略图不需要 alpha，能省一半内存；详情大图另走一次请求（尺寸更大）
            inPreferredConfig = Bitmap.Config.RGB_565
        }
        return decoder(decodeOptions)
    }

    private fun calculateSampleSize(
        sourceWidth: Int,
        sourceHeight: Int,
        targetWidth: Int,
        targetHeight: Int,
    ): Int {
        if (targetWidth <= NO_SIZE_HINT || targetHeight <= NO_SIZE_HINT) return SAMPLE_SIZE_MIN
        var sampleSize = SAMPLE_SIZE_MIN
        while (sourceWidth / (sampleSize * SAMPLE_SIZE_STEP) >= targetWidth &&
            sourceHeight / (sampleSize * SAMPLE_SIZE_STEP) >= targetHeight
        ) {
            sampleSize *= SAMPLE_SIZE_STEP
        }
        return sampleSize
    }

    companion object {
        // 缓存上限取可用堆的 1/8，但不低于下限，避免小内存设备上容量趋近 0。
        // maxMemory() 是 Long，LruCache 要 Int：先整除再取整，1/8 的截断误差可以忽略。
        private fun cacheSizeBytes(): Int {
            val oneEighth = (Runtime.getRuntime().maxMemory() / CACHE_HEAP_DIVISOR).toInt()
            return oneEighth.coerceAtLeast(MIN_CACHE_BYTES)
        }
    }
}
