// 文件夹卡片上的时间文本。
//
// 为什么单独一个文件：格式化规则要能被单测钉住（时区、格式、未知值），
// 写死在 Composable 里就只剩"眼睛看"这一种验证方式。
//
// **时区选择：设备本地时区**（不是 UTC）。
// 理由：用户看到的时间要与他用系统文件管理器看到的一致 —— 那是本机时钟的本地时间，
// 而不是一个需要心算偏移的绝对时间。实现见 androidMain 的 actual。

package com.eightfs.lumigather.data

/** 未知时间的判据：后端没给 mtime（或给了 0/负数）。这种条目**不显示时间行**。 */
fun hasKnownTime(mtimeMs: Long): Boolean = mtimeMs > 0L

/**
 * 卡片上要显示的时间文本；未知时间返回空串（调用方据此**整行不渲染**）。
 *
 * 返回空串而不是「—」之类的占位：卡片上多一行占位只会让本来就紧凑的三行更挤，
 * 而且"这行没有内容"本身就是正确表达。
 */
fun folderTimeText(mtimeMs: Long): String = if (hasKnownTime(mtimeMs)) formatFolderTime(mtimeMs) else ""

/**
 * 把毫秒时间戳格式化成 `YYYY-MM-DD HH:mm`（与网页端一致的显示粒度：到分钟，不显示秒）。
 *
 * expect/actual 的原因：`commonMain` 没有时区与日期格式化 API。
 * android 实现用 `SimpleDateFormat`，其默认时区就是**设备本地时区**。
 */
expect fun formatFolderTime(mtimeMs: Long): String
