// 底部状态栏文案的测试。
//
// 三条降级对应三个用例：离线不带延迟、在线但没测出不补数字、测出来才拼毫秒。

package data

import ui.components.buildBottomStatusLine
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse

class BottomBarStatusTest {

    @Test
    fun onlineWithLatencyShowsMilliseconds() {
        assertEquals("在线 · 43ms", buildBottomStatusLine(online = true, statusText = "在线", latencyMs = 43))
    }

    @Test
    fun onlineWithoutLatencyShowsNoNumber() {
        val text = buildBottomStatusLine(online = true, statusText = "在线", latencyMs = null)

        assertEquals("在线", text)
        // 关键：不能出现 0ms / —ms 这类占位，否则会被读成"网络确实这么快"
        assertFalse(text.contains("ms"), "没测出延迟时不该出现任何毫秒文案")
        assertFalse(text.contains('0'), "没测出延迟时不该出现 0")
    }

    @Test
    fun offlineIgnoresLatency() {
        assertEquals("离线", buildBottomStatusLine(online = false, statusText = "离线", latencyMs = 43))
    }

    @Test
    fun zeroLatencyIsARealMeasurement() {
        // 0ms 是合法测量值（本机回环），与"没测出"是两件事
        assertEquals("在线 · 0ms", buildBottomStatusLine(online = true, statusText = "在线", latencyMs = 0))
    }
}
