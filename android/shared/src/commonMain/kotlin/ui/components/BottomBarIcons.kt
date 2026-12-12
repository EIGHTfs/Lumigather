// 底部状态栏用到的两个图标：服务器（显示器）与设置（齿轮）。
//
// 与项目其余图标一样是 Canvas 手绘：这两个符号的字符版在不同 ROM 上是彩色位图或粗细不一，
// 在浅底栏上会显得脏。

package ui.components

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.Canvas
import com.tencent.kuikly.compose.foundation.layout.size
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.geometry.Offset
import com.tencent.kuikly.compose.ui.graphics.Color
import com.tencent.kuikly.compose.ui.graphics.StrokeCap
import com.tencent.kuikly.compose.ui.graphics.drawscope.Stroke
import com.tencent.kuikly.compose.ui.unit.Dp
import theme.AppTheme

// 归一化基准（1×1 画布）：所有比例都相对实际边长
private const val ICON_STROKE_RATIO = 0.085f

// 显示器：外框占画布的比例，屏幕底边到基座的间距
private const val MONITOR_LEFT = 0.16f
private const val MONITOR_RIGHT = 0.84f
private const val MONITOR_TOP = 0.24f
private const val MONITOR_BOTTOM = 0.62f
private const val MONITOR_STAND_TOP = 0.66f
private const val MONITOR_BASE_Y = 0.78f
private const val MONITOR_BASE_LEFT = 0.32f
private const val MONITOR_BASE_RIGHT = 0.68f

// 齿轮：中心圆环半径与齿的内外半径
private const val GEAR_RING_RADIUS = 0.30f
private const val GEAR_TOOTH_INNER = 0.40f
private const val GEAR_TOOTH_OUTER = 0.62f

// 齿数：8 个在这个尺寸下已经能读出"齿轮"，再多会糊成一团
private const val GEAR_TOOTH_COUNT = 8

private const val TWO_PI = 6.2831855f

/** 服务器图标：显示器外框 + 立柱 + 底座。 */
@Composable
fun ServerIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeInlineIcon,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val width = this.size.width
        val height = this.size.height
        val stroke = width * ICON_STROKE_RATIO

        // 屏幕外框（四条边围成矩形，不闭合以免与立柱重叠处出现双线）
        val left = width * MONITOR_LEFT
        val right = width * MONITOR_RIGHT
        val top = height * MONITOR_TOP
        val bottom = height * MONITOR_BOTTOM

        drawLine(color, Offset(left, top), Offset(right, top), stroke)
        drawLine(color, Offset(right, top), Offset(right, bottom), stroke)
        drawLine(color, Offset(right, bottom), Offset(left, bottom), stroke)
        drawLine(color, Offset(left, bottom), Offset(left, top), stroke)

        // 立柱
        drawLine(
            color = color,
            start = Offset(width * 0.5f, bottom),
            end = Offset(width * 0.5f, height * MONITOR_STAND_TOP),
            strokeWidth = stroke,
        )
        // 底座
        drawLine(
            color = color,
            start = Offset(width * MONITOR_BASE_LEFT, height * MONITOR_BASE_Y),
            end = Offset(width * MONITOR_BASE_RIGHT, height * MONITOR_BASE_Y),
            strokeWidth = stroke,
            cap = StrokeCap.Round,
        )
    }
}

/**
 * 设置图标：中心圆环 + 八根径向齿。
 *
 * 没有画真正的齿轮轮廓（那要一长串弧+直线坐标）：在这个尺寸下，
 * "圆环 + 均匀分布的短齿"已经能被稳定读成齿轮，且坐标简单、各处比例一致。
 */
@Composable
fun SettingsIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeInlineIcon,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val width = this.size.width
        val height = this.size.height
        val stroke = width * ICON_STROKE_RATIO
        val center = Offset(width * 0.5f, height * 0.5f)

        drawCircle(
            color = color,
            radius = width * GEAR_RING_RADIUS,
            center = center,
            style = Stroke(width = stroke),
        )

        val inner = width * GEAR_TOOTH_INNER
        val outer = width * GEAR_TOOTH_OUTER
        repeat(GEAR_TOOTH_COUNT) { index ->
            val angle = TWO_PI * index / GEAR_TOOTH_COUNT
            val cos = kotlin.math.cos(angle)
            val sin = kotlin.math.sin(angle)
            drawLine(
                color = color,
                start = Offset(center.x + cos * inner, center.y + sin * inner),
                end = Offset(center.x + cos * outer, center.y + sin * outer),
                strokeWidth = stroke,
                cap = StrokeCap.Round,
            )
        }
    }
}
