// 时间格式化的 Android 实现。
//
// 时区用 `SimpleDateFormat` 的默认时区 = `TimeZone.getDefault()` = **设备本地时区**。
// 刻意不硬编码 UTC：卡片上的时间要与系统文件管理器显示的一致。
// 单测通过 `TimeZone.setDefault(...)` 固定时区后断言，避免依赖跑测试那台机器的设置。

package com.eightfs.lumigather.data

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// 到分钟即可：文件夹粒度的时间不需要秒，多两位会让窄卡片更容易折行
private const val FOLDER_TIME_PATTERN = "yyyy-MM-dd HH:mm"

actual fun formatFolderTime(mtimeMs: Long): String {
    // 每次新建 formatter：SimpleDateFormat 不是线程安全的，缓存成单例会出不可预测结果
    return SimpleDateFormat(FOLDER_TIME_PATTERN, Locale.getDefault()).format(Date(mtimeMs))
}
