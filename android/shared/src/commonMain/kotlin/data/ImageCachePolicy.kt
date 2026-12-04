// 图片磁盘缓存的**决策逻辑**（纯函数，无 IO、无 Android 依赖）。
//
// 为什么把这些抽出来：真正的读写在 app 模块（要用 Context 的 cacheDir），
// 而 app 模块没有单测基础设施；这里全是"给定输入算出该不该/该多少"的判断，
// 放在 shared 的纯 JVM 代码里就能被单测钉住 —— 缓存最容易出的错恰恰是这些阈值与命名规则，
// 而不是文件读写本身。
//
// 四个容量数值的来源：上限从设置里读（键 image_cache_limit_mb，缺省 512MB），
// 单文件 20MB、淘汰到 80%、剩余空间 200MB 是固定策略。

package com.eightfs.lumigather.data

object ImageCachePolicy {

    /** 上限缺省值（MB）。真实值由调用方从设置里读，读不到才用它。 */
    const val DEFAULT_LIMIT_MB: Long = 512L

    /** 单文件上限：超过就不缓存。几十 MB 的图会瞬间吃掉大量配额，且解码也容易 OOM。 */
    const val MAX_FILE_BYTES: Long = 20L * 1024 * 1024

    /** 淘汰目标比例：超上限后删到 80%，留出余量避免"每写一张就触发一次淘汰"。 */
    const val EVICTION_TARGET_PERCENT: Long = 80L

    /** 剩余空间保护线：低于它就不写。缓存是增强，不能把设备写满。 */
    const val MIN_FREE_SPACE_BYTES: Long = 200L * 1024 * 1024

    /** 条件请求命中：服务端说"没变"，零字节。 */
    const val HTTP_NOT_MODIFIED: Int = 304

    private const val BYTES_PER_MB: Long = 1024L * 1024L

    /** MB → 字节。设置里存的是 MB（整数），换算只在这里做一次。 */
    fun limitBytesFromMb(limitMb: Long): Long =
        if (limitMb <= 0L) DEFAULT_LIMIT_MB * BYTES_PER_MB else limitMb * BYTES_PER_MB

    /**
     * 这个大小的文件值不值得缓存。
     *
     * 空文件不缓存（0 字节落盘只会产生一个"永远解码失败"的缓存条目）；
     * 恰好等于上限**要**缓存（边界包含，避免"20MB 整"这种真实尺寸被误判）。
     */
    fun shouldCache(fileSizeBytes: Long): Boolean =
        fileSizeBytes in 1..MAX_FILE_BYTES

    /** 总量超过上限就该淘汰。等于上限不淘汰（没超）。 */
    fun shouldEvict(totalBytes: Long, limitBytes: Long): Boolean =
        limitBytes > 0L && totalBytes > limitBytes

    /** 淘汰目标：删到上限的 80%。 */
    fun evictionTargetBytes(limitBytes: Long): Long =
        if (limitBytes <= 0L) 0L else limitBytes * EVICTION_TARGET_PERCENT / 100L

    /** 剩余空间够不够写：低于 200MB 就放弃写（下次再试）。 */
    fun hasEnoughFreeSpace(freeBytes: Long): Boolean = freeBytes >= MIN_FREE_SPACE_BYTES

    /**
     * 响应是否表示"缓存仍然有效"：只有 304 且我们确实带了 ETag 才算。
     *
     * 不带 ETag 时收到 304 属于服务端异常（没有可复用的副本），按"没命中"处理，
     * 否则会把一个空缓存当成有效内容。
     */
    fun isFresh(responseCode: Int, etagMatches: Boolean): Boolean =
        responseCode == HTTP_NOT_MODIFIED && etagMatches

    /**
     * 缓存文件名：URL 的 SHA-256 十六进制。
     *
     * 不能直接拿 URL 当文件名：含中文、空格、`?`、`&`，长度也常常超过文件系统上限。
     * 用摘要后固定 64 个十六进制字符，且不同 URL 几乎不可能撞。
     */
    fun cacheFileName(url: String): String = sha256Hex(url.encodeToByteArray())
}

// ---- SHA-256（纯 Kotlin，无 java.security）----
//
// commonMain 里没有 java.security.MessageDigest，而项目禁止新增依赖，所以自己实现。
// 只用于"把 URL 变成文件名"，不涉及密钥，标准实现即可。
private val SHA256_K = longArrayOf(
    0x428a2f98L, 0x71374491L, 0xb5c0fbcfL, 0xe9b5dba5L, 0x3956c25bL, 0x59f111f1L, 0x923f82a4L, 0xab1c5ed5L,
    0xd807aa98L, 0x12835b01L, 0x243185beL, 0x550c7dc3L, 0x72be5d74L, 0x80deb1feL, 0x9bdc06a7L, 0xc19bf174L,
    0xe49b69c1L, 0xefbe4786L, 0x0fc19dc6L, 0x240ca1ccL, 0x2de92c6fL, 0x4a7484aaL, 0x5cb0a9dcL, 0x76f988daL,
    0x983e5152L, 0xa831c66dL, 0xb00327c8L, 0xbf597fc7L, 0xc6e00bf3L, 0xd5a79147L, 0x06ca6351L, 0x14292967L,
    0x27b70a85L, 0x2e1b2138L, 0x4d2c6dfcL, 0x53380d13L, 0x650a7354L, 0x766a0abbL, 0x81c2c92eL, 0x92722c85L,
    0xa2bfe8a1L, 0xa81a664bL, 0xc24b8b70L, 0xc76c51a3L, 0xd192e819L, 0xd6990624L, 0xf40e3585L, 0x106aa070L,
    0x19a4c116L, 0x1e376c08L, 0x2748774cL, 0x34b0bcb5L, 0x391c0cb3L, 0x4ed8aa4aL, 0x5b9cca4fL, 0x682e6ff3L,
    0x748f82eeL, 0x78a5636fL, 0x84c87814L, 0x8cc70208L, 0x90befffaL, 0xa4506cebL, 0xbef9a3f7L, 0xc67178f2L,
)

private const val SHA256_BLOCK_BYTES = 64
private const val SHA256_LENGTH_BYTES = 8
private const val SHA256_WORD_MASK = 0xffffffffL
private const val BITS_PER_BYTE = 8L
private const val BITS_PER_BYTE_SHIFT = 8

private fun sha256Hex(input: ByteArray): String {
    val digest = sha256(input)
    val hex = StringBuilder(digest.size * 2)
    digest.forEach { byte ->
        val value = byte.toInt() and 0xff
        hex.append(HEX_DIGITS[value ushr 4])
        hex.append(HEX_DIGITS[value and 0x0f])
    }
    return hex.toString()
}

private const val HEX_DIGITS = "0123456789abcdef"

private fun sha256(input: ByteArray): ByteArray {
    // 初始哈希值（FIPS 180-4）
    val state = longArrayOf(
        0x6a09e667L, 0xbb67ae85L, 0x3c6ef372L, 0xa54ff53aL,
        0x510e527fL, 0x9b05688cL, 0x1f83d9abL, 0x5be0cd19L,
    )

    // 填充：0x80 + 若干 0x00，末尾 8 字节放原始比特长度
    val messageLengthBits = input.size.toLong() * BITS_PER_BYTE
    val paddedSize = ((input.size + SHA256_LENGTH_BYTES) / SHA256_BLOCK_BYTES + 1) * SHA256_BLOCK_BYTES
    val padded = ByteArray(paddedSize)
    input.copyInto(padded)
    padded[input.size] = 0x80.toByte()
    for (index in 0 until SHA256_LENGTH_BYTES) {
        padded[paddedSize - 1 - index] = (messageLengthBits ushr (index * BITS_PER_BYTE_SHIFT)).toByte()
    }

    val schedule = LongArray(64)
    var offset = 0
    while (offset < paddedSize) {
        for (index in 0 until 16) {
            val base = offset + index * 4
            schedule[index] =
                ((padded[base].toLong() and 0xffL) shl 24) or
                    ((padded[base + 1].toLong() and 0xffL) shl 16) or
                    ((padded[base + 2].toLong() and 0xffL) shl 8) or
                    (padded[base + 3].toLong() and 0xffL)
        }
        for (index in 16 until 64) {
            val s0 = schedule[index - 15].rotateRight(7) xor schedule[index - 15].rotateRight(18) xor
                (schedule[index - 15] ushr 3)
            val s1 = schedule[index - 2].rotateRight(17) xor schedule[index - 2].rotateRight(19) xor
                (schedule[index - 2] ushr 10)
            schedule[index] = (schedule[index - 16] + s0 + schedule[index - 7] + s1) and SHA256_WORD_MASK
        }

        var a = state[0]
        var b = state[1]
        var c = state[2]
        var d = state[3]
        var e = state[4]
        var f = state[5]
        var g = state[6]
        var h = state[7]

        for (index in 0 until 64) {
            val s1 = e.rotateRight(6) xor e.rotateRight(11) xor e.rotateRight(25)
            val choose = (e and f) xor (e.inv() and g)
            val temp1 = (h + s1 + choose + SHA256_K[index] + schedule[index]) and SHA256_WORD_MASK
            val s0 = a.rotateRight(2) xor a.rotateRight(13) xor a.rotateRight(22)
            val majority = (a and b) xor (a and c) xor (b and c)
            val temp2 = (s0 + majority) and SHA256_WORD_MASK

            h = g
            g = f
            f = e
            e = (d + temp1) and SHA256_WORD_MASK
            d = c
            c = b
            b = a
            a = (temp1 + temp2) and SHA256_WORD_MASK
        }

        state[0] = (state[0] + a) and SHA256_WORD_MASK
        state[1] = (state[1] + b) and SHA256_WORD_MASK
        state[2] = (state[2] + c) and SHA256_WORD_MASK
        state[3] = (state[3] + d) and SHA256_WORD_MASK
        state[4] = (state[4] + e) and SHA256_WORD_MASK
        state[5] = (state[5] + f) and SHA256_WORD_MASK
        state[6] = (state[6] + g) and SHA256_WORD_MASK
        state[7] = (state[7] + h) and SHA256_WORD_MASK

        offset += SHA256_BLOCK_BYTES
    }

    val digest = ByteArray(32)
    for (wordIndex in state.indices) {
        val word = state[wordIndex]
        digest[wordIndex * 4] = (word ushr 24).toByte()
        digest[wordIndex * 4 + 1] = (word ushr 16).toByte()
        digest[wordIndex * 4 + 2] = (word ushr 8).toByte()
        digest[wordIndex * 4 + 3] = word.toByte()
    }
    return digest
}

private fun Long.rotateRight(bits: Int): Long =
    ((this ushr bits) or (this shl (32 - bits))) and SHA256_WORD_MASK
