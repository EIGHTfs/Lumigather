package ui.components

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.Canvas
import com.tencent.kuikly.compose.foundation.layout.size
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.geometry.Offset
import com.tencent.kuikly.compose.ui.geometry.Size
import com.tencent.kuikly.compose.ui.graphics.Color
import com.tencent.kuikly.compose.ui.graphics.drawscope.Stroke
import com.tencent.kuikly.compose.ui.unit.Dp
import theme.AppTheme

// 设置页专用的线性图标。
//
// 全部走 Canvas 手绘而不是 emoji / 字形符号：那类字符在不同 ROM 上粗细、基线、
// 颜色都不可控，混在同一个列表里会一眼看出参差。
//
// 描边粗细统一按边长取比例，和 DetailIcons / BottomBarIcons 同一套观感 ——
// 三处图标同屏出现时（设置页行图标 + 尾部箭头）粗细才一致。

private const val ICON_STROKE_RATIO = 0.08f

/** 用户：头 + 肩弧。用于「登录状态」「账号」。 */
@Composable
fun UserIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeRowIcon,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val width = this.size.width
        val height = this.size.height
        val stroke = width * ICON_STROKE_RATIO

        drawCircle(
            color = color,
            radius = width * 0.17f,
            center = Offset(width * 0.5f, height * 0.32f),
            style = Stroke(width = stroke),
        )
        // 肩：上半弧。起点 180°（左）扫 180° 到 0°（右），经过顶部
        drawArc(
            color = color,
            startAngle = 180f,
            sweepAngle = 180f,
            useCenter = false,
            topLeft = Offset(width * 0.2f, height * 0.58f),
            size = Size(width * 0.6f, height * 0.42f),
            style = Stroke(width = stroke),
        )
    }
}

/** 滑块：两条横轨 + 两个圆钮。用于「更多设置」入口。 */
@Composable
fun SlidersIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeRowIcon,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val width = this.size.width
        val height = this.size.height
        val stroke = width * ICON_STROKE_RATIO
        val radius = width * 0.13f

        drawLine(
            color = color,
            start = Offset(width * 0.12f, height * 0.33f),
            end = Offset(width * 0.88f, height * 0.33f),
            strokeWidth = stroke,
        )
        drawLine(
            color = color,
            start = Offset(width * 0.12f, height * 0.67f),
            end = Offset(width * 0.88f, height * 0.67f),
            strokeWidth = stroke,
        )
        drawCircle(color, radius, Offset(width * 0.36f, height * 0.33f), style = Stroke(stroke))
        drawCircle(color, radius, Offset(width * 0.64f, height * 0.67f), style = Stroke(stroke))
    }
}

/** 主题：外圆 + 右半实心。用于「外观 / 主题」。 */
@Composable
fun ThemeIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeRowIcon,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val width = this.size.width
        val height = this.size.height
        val stroke = width * ICON_STROKE_RATIO

        drawCircle(
            color = color,
            radius = width * 0.36f,
            center = Offset(width * 0.5f, height * 0.5f),
            style = Stroke(width = stroke),
        )
        // 右半填充：-90°（顶）扫 180° 到 90°（底），useCenter 让扇形闭合
        drawArc(
            color = color,
            startAngle = -90f,
            sweepAngle = 180f,
            useCenter = true,
            topLeft = Offset(width * 0.14f, height * 0.14f),
            size = Size(width * 0.72f, height * 0.72f),
        )
    }
}

/** 刷新：缺口圆环 + 箭头。用于「应用更新 / 检查更新」。 */
@Composable
fun RefreshIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeRowIcon,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val width = this.size.width
        val height = this.size.height
        val stroke = width * ICON_STROKE_RATIO

        // 留 60° 缺口给箭头，避免环和箭头叠在一起看着像打了个结
        drawArc(
            color = color,
            startAngle = 60f,
            sweepAngle = 270f,
            useCenter = false,
            topLeft = Offset(width * 0.16f, height * 0.16f),
            size = Size(width * 0.68f, height * 0.68f),
            style = Stroke(width = stroke),
        )
        // 箭头：缺口右上角两笔，指向顺时针方向
        drawLine(
            color = color,
            start = Offset(width * 0.82f, height * 0.34f),
            end = Offset(width * 0.66f, height * 0.34f),
            strokeWidth = stroke,
        )
        drawLine(
            color = color,
            start = Offset(width * 0.82f, height * 0.34f),
            end = Offset(width * 0.82f, height * 0.5f),
            strokeWidth = stroke,
        )
    }
}

/** 右箭头：一行右侧的「可以进去」。 */
@Composable
fun ChevronRightIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeInlineIcon,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val width = this.size.width
        val height = this.size.height
        val stroke = width * 0.11f

        drawLine(
            color = color,
            start = Offset(width * 0.38f, height * 0.24f),
            end = Offset(width * 0.62f, height * 0.5f),
            strokeWidth = stroke,
        )
        drawLine(
            color = color,
            start = Offset(width * 0.62f, height * 0.5f),
            end = Offset(width * 0.38f, height * 0.76f),
            strokeWidth = stroke,
        )
    }
}

/** 返回箭头：顶栏左上角的「回上一级」。 */
@Composable
fun BackArrowIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeInlineIcon,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val width = this.size.width
        val height = this.size.height
        val stroke = width * 0.11f

        drawLine(
            color = color,
            start = Offset(width * 0.62f, height * 0.24f),
            end = Offset(width * 0.38f, height * 0.5f),
            strokeWidth = stroke,
        )
        drawLine(
            color = color,
            start = Offset(width * 0.38f, height * 0.5f),
            end = Offset(width * 0.62f, height * 0.76f),
            strokeWidth = stroke,
        )
    }
}
