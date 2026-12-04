// 图片 L2 磁盘缓存：把**原图字节**按 URL 存到本地，配合服务端 ETag 做条件请求。
//
// 为什么在 androidMain 而不是 app 模块：它只用 `java.io.File`（不碰 Context/Resources），
// 所以做成"传一个目录进来"的纯 JVM 类，就能被 androidUnitTest 直接测（读写、meta 解析、
// 淘汰、原子写都不必靠真机）。调用方只负责把 `File(context.cacheDir, "images")` 传进来。
//
// 决策逻辑（该不该缓存、多大、怎么命名、304 判定）在 commonMain 的 ImageCachePolicy 里，
// 那边是纯函数；这里只负责读写文件。
//
// 三条设计取舍：
// 1. 存**原图字节**，不转码不缩放 —— 画质零损失。缩略图省空间，但详情页看到的也是缩过的图，
//    这是不可接受的降级。
// 2. **不依赖 Cache-Control: max-age** —— 那会让客户端在一小时内完全不发请求，服务端换了图
//    也看不到。这里每次都发条件请求：命中就 304（零字节），代价极小。
// 3. meta 里必须存 contentType：GIF 判定靠 `image/gif`，而缓存命中时**没有响应头**，
//    不存它就会把动图当静图解码（表现为"缓存命中的 GIF 不动了"）。

package com.eightfs.lumigather.data

import com.tencent.kuikly.core.nvi.serialization.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap

class ImageDiskCache(
    // 缓存目录（调用方传 cacheDir/images）。不用 Context：这个类不需要 Android 上下文，
    // 传目录才能被单测直接构造。
    private val cacheDir: File,
    private val limitMbProvider: () -> Long,
) {

    /** 缓存命中时返回的内容：字节 + ETag（下次条件请求用）+ 原始 Content-Type（判动图用）。 */
    data class CachedEntry(val bytes: ByteArray, val etag: String, val contentType: String)

    // 同一 URL 的读写串行化。用显式 map 而不是 String.intern()：
    // intern 池是 JVM 全局共享的，拿它当锁会和别处的 intern 用法互相阻塞。
    private val locks = ConcurrentHashMap<String, Any>()

    private fun lockFor(url: String): Any = locks.getOrPut(url) { Any() }

    // 目录按需创建：调用方可能传一个还不存在的路径（首次启动）
    private fun ensureDirectory(): File = cacheDir.apply { if (!exists()) mkdirs() }

    /**
     * 读缓存；没有或已损坏返回 null。
     *
     * 命中时更新 lastUsedMs —— 淘汰按"最久未用"排序，不更新就会把正在看的图删掉。
     */
    fun get(url: String): CachedEntry? = synchronized(lockFor(url)) {
        runCatching {
            val dataFile = dataFile(url)
            val metaFile = metaFile(url)
            if (!dataFile.exists() || !metaFile.exists()) return null

            val meta = JSONObject(metaFile.readText())
            val etag = meta.optString(META_ETAG, "")
            val contentType = meta.optString(META_CONTENT_TYPE, "")
            val expectedSize = meta.optLong(META_SIZE_BYTES, NO_SIZE_RECORDED)

            val bytes = dataFile.readBytes()
            // 大小对不上说明文件被截断/替换过：当没缓存，重新下载
            if (expectedSize != NO_SIZE_RECORDED && bytes.size.toLong() != expectedSize) return null

            writeMeta(url, etag = etag, sizeBytes = bytes.size.toLong(), contentType = contentType, lastUsedMs = nowMs())
            CachedEntry(bytes = bytes, etag = etag, contentType = contentType)
        }.getOrNull()
    }

    /**
     * 写缓存。任何一步不满足就静默放弃 —— 缓存是增强，不能因为它让图片加载失败。
     *
     * 不缓存的情形：单文件超 20MB、剩余空间不足 200MB、没有 ETag
     * （没 ETag 就没法做条件请求，存下来也永远只能全量重下）。
     */
    fun put(url: String, bytes: ByteArray, etag: String, contentType: String) {
        if (!ImageCachePolicy.shouldCache(bytes.size.toLong())) return
        if (etag.isBlank()) return
        if (!ImageCachePolicy.hasEnoughFreeSpace(ensureDirectory().usableSpace)) return

        synchronized(lockFor(url)) {
            runCatching {
                val target = dataFile(url)
                // 原子写：先落临时文件再改名，避免进程被杀时留下半张图
                val temporary = File(target.path + TEMP_SUFFIX)
                temporary.writeBytes(bytes)
                if (target.exists()) target.delete()
                if (!temporary.renameTo(target)) {
                    temporary.delete()
                    return
                }
                writeMeta(
                    url = url,
                    etag = etag,
                    sizeBytes = bytes.size.toLong(),
                    contentType = contentType,
                    lastUsedMs = nowMs(),
                )
            }
        }
        evictIfNeeded()
    }

    /** 删掉某 URL 的缓存。服务端返回 404/403 时调用：文件已经没了，留着只会一直显示旧图。 */
    fun delete(url: String) {
        synchronized(lockFor(url)) {
            runCatching {
                dataFile(url).delete()
                metaFile(url).delete()
            }
        }
    }

    /**
     * 超过上限就按 lastUsedMs 升序删到 80%。
     *
     * 每次写入后调用一次：不这么做缓存会一直长到磁盘满；而只在启动时清理又会让冷启动
     * 一次删掉几千个文件。
     */
    fun evictIfNeeded() {
        runCatching {
            val limitBytes = ImageCachePolicy.limitBytesFromMb(limitMbProvider())
            val entries = collectEntries()
            val totalBytes = entries.sumOf { entry -> entry.sizeBytes }
            if (!ImageCachePolicy.shouldEvict(totalBytes, limitBytes)) return

            val targetBytes = ImageCachePolicy.evictionTargetBytes(limitBytes)
            var remaining = totalBytes
            entries.sortedBy { entry -> entry.lastUsedMs }.forEach { entry ->
                if (remaining <= targetBytes) return@forEach
                dataFileFor(entry.hash).delete()
                metaFileFor(entry.hash).delete()
                remaining -= entry.sizeBytes
            }
        }
    }

    private class EntryInfo(val hash: String, val sizeBytes: Long, val lastUsedMs: Long)

    // 扫一遍目录：数据文件与 meta 成对出现才算一条有效记录
    private fun collectEntries(): List<EntryInfo> {
        val files = cacheDir.listFiles() ?: return emptyList()
        // 数据文件没有后缀，所以靠"排除 meta/tmp"来识别，而不是 endsWith("")（那个恒为真）
        return files
            .filter { file -> file.isFile && !file.name.endsWith(META_SUFFIX) && !file.name.endsWith(TEMP_SUFFIX) }
            .mapNotNull { file ->
                runCatching {
                    EntryInfo(
                        hash = file.name,
                        sizeBytes = file.length(),
                        lastUsedMs = JSONObject(metaFileFor(file.name).readText()).optLong(META_LAST_USED_MS, 0L),
                    )
                }.getOrNull()
            }
    }

    private fun dataFile(url: String): File = dataFileFor(ImageCachePolicy.cacheFileName(url))

    private fun metaFile(url: String): File = metaFileFor(ImageCachePolicy.cacheFileName(url))

    private fun dataFileFor(hash: String): File = File(ensureDirectory(), hash)

    private fun metaFileFor(hash: String): File = File(ensureDirectory(), hash + META_SUFFIX)

    private fun writeMeta(url: String, etag: String, sizeBytes: Long, contentType: String, lastUsedMs: Long) {
        val meta = JSONObject()
            .put(META_ETAG, etag)
            .put(META_SIZE_BYTES, sizeBytes)
            .put(META_LAST_USED_MS, lastUsedMs)
            .put(META_CONTENT_TYPE, contentType)
        // meta 也走临时文件：半截 JSON 会让这一条永远读不出来（并被当成"没缓存"）
        val target = metaFile(url)
        val temporary = File(target.path + TEMP_SUFFIX)
        temporary.writeText(meta.toString())
        if (target.exists()) target.delete()
        if (!temporary.renameTo(target)) temporary.delete()
    }

    private fun nowMs(): Long = System.currentTimeMillis()

    private companion object {
        const val META_SUFFIX = ".meta"
        const val TEMP_SUFFIX = ".tmp"
        const val META_ETAG = "etag"
        const val META_SIZE_BYTES = "sizeBytes"
        const val META_LAST_USED_MS = "lastUsedMs"
        const val META_CONTENT_TYPE = "contentType"

        // meta 里没记大小时用这个哨兵：-1 表示"没有记录"，0 表示"记录的是空文件"
        const val NO_SIZE_RECORDED = -1L
    }
}
