// 文件夹卡片时间文本的测试。
//
// 三个点必须钉住：
//   ① 未知时间（mtime <= 0）返回空串 → 卡片不渲染那一行（不能出现 1970-01-01 这种假值）
//   ② 格式是 `YYYY-MM-DD HH:mm`（到分钟，与网页端一致）
//   ③ 用的是**设备本地时区**：同一个时间戳在上海与 UTC 应显示不同的钟面时间。
//      第 ③ 条同时起到"没有硬编码 UTC"的反证作用。

package data

import com.eightfs.lumigather.data.folderTimeText
import com.eightfs.lumigather.data.formatFolderTime
import com.eightfs.lumigather.data.hasKnownTime
import java.util.Calendar
import java.util.TimeZone
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

private const val ZONE_SHANGHAI = "Asia/Shanghai"
private const val ZONE_UTC = "UTC"

/** 用固定时区构造一个"本地时间"对应的毫秒戳（避免手算 epoch，也算错就不会自洽通过）。 */
private fun epochOf(year: Int, month: Int, day: Int, hour: Int, minute: Int, zoneId: String): Long =
    Calendar.getInstance(TimeZone.getTimeZone(zoneId)).apply {
        set(year, month, day, hour, minute, 0)
        set(Calendar.MILLISECOND, 0)
    }.timeInMillis

private fun <T> withDefaultZone(zoneId: String, block: () -> T): T {
    val original = TimeZone.getDefault()
    try {
        TimeZone.setDefault(TimeZone.getTimeZone(zoneId))
        return block()
    } finally {
        TimeZone.setDefault(original)
    }
}

class FolderTimeTextTest {

    @Test
    fun unknownTimeProducesEmptyText() {
        assertEquals("", folderTimeText(0L), "0 表示没拿到时间，不能显示 1970-01-01")
        assertEquals("", folderTimeText(-1L))
        assertFalse(hasKnownTime(0L))
        assertTrue(hasKnownTime(1L))
    }

    @Test
    fun formatsToMinutePrecision() {
        val epoch = epochOf(2026, Calendar.OCTOBER, 5, 8, 30, ZONE_SHANGHAI)

        val text = withDefaultZone(ZONE_SHANGHAI) { formatFolderTime(epoch) }

        assertEquals("2026-10-05 08:30", text, "格式应为 YYYY-MM-DD HH:mm（到分钟）")
    }

    @Test
    fun usesDeviceLocalTimeZoneNotUtc() {
        val epoch = epochOf(2026, Calendar.OCTOBER, 5, 8, 30, ZONE_SHANGHAI)

        val shanghai = withDefaultZone(ZONE_SHANGHAI) { formatFolderTime(epoch) }
        val utc = withDefaultZone(ZONE_UTC) { formatFolderTime(epoch) }

        assertEquals("2026-10-05 08:30", shanghai)
        assertEquals("2026-10-05 00:30", utc, "同一时刻在 UTC 应早 8 小时 → 证明用的是设备时区")
        // 若实现硬编码了 UTC，这两行必然相同，断言会失败
        assertTrue(shanghai != utc)
    }

    @Test
    fun midnightAndYearBoundary() {
        val epoch = epochOf(2027, Calendar.JANUARY, 1, 0, 0, ZONE_SHANGHAI)
        val text = withDefaultZone(ZONE_SHANGHAI) { formatFolderTime(epoch) }
        assertEquals("2027-01-01 00:00", text, "跨年与零点不能被格式化吃掉（月/日要补零）")
    }
}
