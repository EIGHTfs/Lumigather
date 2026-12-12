// 底部状态栏的状态行文案。
//
// 单独提出来是为了能被单测覆盖：这行文案的三条降级规则都是"不报假数字"，
// 一旦被谁改成"默认 0ms"或"—ms"，用户会以为网络确实这么快。

package ui.components

/**
 * 生成状态行。
 *
 * @param online 是否在线
 * @param statusText 在线/离线的基本文案（由状态层给，避免这里再造一套）
 * @param latencyMs 往返毫秒；null 表示没测出来
 *
 * 规则：
 * - 离线 → 只给基本文案
 * - 在线但没测出延迟 → 只给基本文案（**不补 `0ms` / `—ms`**）
 * - 在线且测出 → `在线 · 43ms`
 */
internal fun buildBottomStatusLine(online: Boolean, statusText: String, latencyMs: Long?): String {
    if (!online) return statusText
    val measured = latencyMs ?: return statusText
    return "$statusText · ${measured}ms"
}
