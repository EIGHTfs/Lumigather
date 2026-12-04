// 视觉优化第一批里"能算"的两条：端口框宽度、勾色对比度。
// 这两条的共同点是"数值算错就会看错/看不清"，靠断言锁住，避免以后被当成样式随手改回去。

package ui.screens.settings

import com.tencent.kuikly.compose.ui.unit.dp
import theme.Colors
import theme.Metrics
import ui.screens.sidebar.checkGlyphColorFor
import ui.screens.sidebar.relativeLuminanceOf
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class VisualFixesTest {

    @Test
    fun 端口框宽度等于三档大间距加一档小间距() {
        // 契约：spacingLg(24) × 3 + spacingSm(12) = 84dp
        assertEquals(84.dp, portFieldWidth(Metrics.Default))
    }

    @Test
    fun 端口框正文区容得下五位数字() {
        val metrics = Metrics.Default
        // 端口框自带两侧各 spacingMd 的内边距，扣掉后才是数字能用的宽度
        val textArea = portFieldWidth(metrics) - metrics.spacingMd * 2
        assertTrue(
            textArea.value >= FIVE_DIGITS_ALLOWANCE_DP,
            "端口正文区 ${textArea.value}dp 放不下 5 位数字（至少需要 ${FIVE_DIGITS_ALLOWANCE_DP}dp）",
        )
    }

    @Test
    fun 浅色块上的勾用主文字色() {
        // 黄、绿、紫这几个预设色块亮度都不低，近白色的勾在上面几乎看不见
        assertEquals(Colors.Light.textPrimary, checkGlyphColorFor("#fbbf24", Colors.Light))
        assertEquals(Colors.Light.textPrimary, checkGlyphColorFor("#4ade80", Colors.Light))
        assertEquals(Colors.Light.textPrimary, checkGlyphColorFor("#c084fc", Colors.Light))
    }

    @Test
    fun 深色块上的勾用表面色() {
        // 深底上用深色勾同样看不见，必须换回近白色（这条防的是"改成固定深色"的退化）
        assertEquals(Colors.Light.surface, checkGlyphColorFor("#101317", Colors.Light))
    }

    @Test
    fun 非法色串退回主文字色且不抛异常() {
        assertNull(relativeLuminanceOf("#xyz"))
        assertNull(relativeLuminanceOf(""))
        assertNull(relativeLuminanceOf("#12345"))
        assertEquals(Colors.Light.textPrimary, checkGlyphColorFor("not-a-color", Colors.Light))
    }

    @Test
    fun 相对亮度在黑白两端取到极值() {
        // 用两个端点校准公式：权重或 sRGB 线性化写错时，这里会立刻偏
        assertEquals(1.0, requireNotNull(relativeLuminanceOf("#ffffff")), ABSOLUTE_TOLERANCE)
        assertEquals(0.0, requireNotNull(relativeLuminanceOf("#000000")), ABSOLUTE_TOLERANCE)
    }
}

// 5 位数字在 13sp 下的实测宽度约 38dp：留够这个数才谈得上"完整可见"
private const val FIVE_DIGITS_ALLOWANCE_DP = 38.0

private const val ABSOLUTE_TOLERANCE = 1e-6
