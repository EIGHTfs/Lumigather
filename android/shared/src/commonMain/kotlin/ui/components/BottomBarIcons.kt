// 底部状态栏与主界面顶栏用到的图标：服务器（显示器）、设置（齿轮）、菜单（三条横线）。
//
// 与项目其余图标一样是 Canvas 手绘：这些符号的字符版在不同 ROM 上是彩色位图或粗细不一，
// 在浅底栏上会显得脏 —— 顶栏那个 ⟳ 就是活例子，混在矢量图标里一眼看出是字形。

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
import com.tencent.kuikly.compose.ui.graphics.StrokeJoin
import kotlin.math.cos
import kotlin.math.sin
import com.tencent.kuikly.compose.ui.graphics.Path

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

// 齿轮几何（全部相对边长）：
// 外半径（齿顶）/ 内半径（齿根）/ 中心孔半径
private const val GEAR_TIP_RADIUS = 0.42f
private const val GEAR_ROOT_RADIUS = 0.31f
private const val GEAR_HOLE_RADIUS = 0.12f

// 齿数：8 个在这个尺寸下能读出齿轮；再多会糊成一团
private const val GEAR_TOOTH_COUNT = 8

// 单个齿的齿顶角宽（度）与齿间空隙角宽（度）。
// 两者相加必须等于 360 / 齿数（45°），否则轮廓会自交。
private const val GEAR_TOOTH_TOP_DEGREES = 20f
private const val GEAR_TOOTH_GAP_DEGREES = 25f

private const val DEGREES_PER_TURN = 360f
private const val DEGREES_TO_RADIANS = 0.017453292f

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
 * 设置图标：闭合的八齿轮廓 + 中心孔。
 *
 * 早期版本画的是"圆环 + 八根从圆心向外的短线"，那个形状在视觉上是太阳/亮度图标，
 * 用户会误以为它是主题切换。齿轮的关键特征是**凸起的块状齿**，所以这里用 32 个点
 * 连成一条闭合轮廓：每齿 4 点（齿顶起、齿顶止、同一角度的齿根、齿根止），
 * 齿与齿之间靠"同一角度上从齿顶半径跳到齿根半径"形成径向边——也就是方齿的侧壁。
 *
 * 轮廓走描边而不是填充：项目里所有图标都是线性风格，填充会让它在同排图标里显得沉。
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
        val tipRadius = width * GEAR_TIP_RADIUS
        val rootRadius = width * GEAR_ROOT_RADIUS

        val path = Path().apply {
            repeat(GEAR_TOOTH_COUNT) { index ->
                val toothCenterDegrees = DEGREES_PER_TURN * index / GEAR_TOOTH_COUNT
                val tipStartDegrees = toothCenterDegrees - GEAR_TOOTH_TOP_DEGREES / 2f
                val tipEndDegrees = toothCenterDegrees + GEAR_TOOTH_TOP_DEGREES / 2f
                val rootStartDegrees = tipEndDegrees
                val rootEndDegrees = tipEndDegrees + GEAR_TOOTH_GAP_DEGREES

                val tipStart = pointAt(center, tipRadius, tipStartDegrees)
                val tipEnd = pointAt(center, tipRadius, tipEndDegrees)
                val rootStart = pointAt(center, rootRadius, rootStartDegrees)
                val rootEnd = pointAt(center, rootRadius, rootEndDegrees)

                if (index == 0) {
                    moveTo(tipStart.x, tipStart.y)
                } else {
                    // 从上一齿根爬回本齿齿顶：同一角度、半径跳变 = 齿的径向侧壁
                    lineTo(tipStart.x, tipStart.y)
                }
                lineTo(tipEnd.x, tipEnd.y)
                lineTo(rootStart.x, rootStart.y)
                lineTo(rootEnd.x, rootEnd.y)
            }
            // 闭合回第一齿的齿顶起点
            close()
        }

        drawPath(path = path, color = color, style = Stroke(width = stroke, join = StrokeJoin.Round))

        // 中心孔：单独画一个描边小圆，读起来就是"轴孔"
        drawCircle(
            color = color,
            radius = width * GEAR_HOLE_RADIUS,
            center = center,
            style = Stroke(width = stroke),
        )
    }
}

/** 极坐标 → 画布坐标。角度以 0° 指向上方、顺时针增加（与常见图标坐标一致）。 */
private fun pointAt(center: Offset, radius: Float, degrees: Float): Offset {
    // 减 90° 让 0° 指向上方，而不是指向右侧
    val radians = (degrees - 90f) * DEGREES_TO_RADIANS
    return Offset(
        x = center.x + cos(radians) * radius,
        y = center.y + sin(radians) * radius,
    )
}

/** 菜单：三条横线。用于主界面顶栏左侧的分类栏入口。 */
@Composable
fun MenuIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeInlineIcon,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val width = this.size.width
        val height = this.size.height
        val stroke = width * ICON_STROKE_RATIO
        val left = width * 0.18f
        val right = width * 0.82f

        drawLine(color, Offset(left, height * 0.28f), Offset(right, height * 0.28f), stroke)
        drawLine(color, Offset(left, height * 0.5f), Offset(right, height * 0.5f), stroke)
        drawLine(color, Offset(left, height * 0.72f), Offset(right, height * 0.72f), stroke)
    }
}
