// 详情面板用到的两个矢量图标：心形（收藏）与叉（关闭）。
//
// 用路径而不是字符画：空心和实心两种字形在不同 ROM 上粗细、基线、可用性都不一样，
// 有的字体甚至缺空心形，会退化成方框。矢量线宽与尺寸都由令牌控制，跨设备一致。

package ui.components

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.Canvas
import com.tencent.kuikly.compose.foundation.layout.size
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.geometry.Offset
import com.tencent.kuikly.compose.ui.graphics.Color
import com.tencent.kuikly.compose.ui.graphics.Path
import com.tencent.kuikly.compose.ui.graphics.drawscope.Fill
import com.tencent.kuikly.compose.ui.graphics.drawscope.Stroke
import com.tencent.kuikly.compose.ui.unit.Dp
import theme.AppTheme

// 心形路径的比例坐标（1×1 归一化，再乘实际边长）。标准六段贝塞尔：
// 底部尖端 → 左下 → 左侧 → 左上 → 中间凹口 → 右上 → 右侧 → 底部尖端。
private const val HEART_TIP_X = 0.50f
private const val HEART_TIP_Y = 0.88f

private const val HEART_LOWER_CTRL1_X = 0.20f
private const val HEART_LOWER_CTRL1_Y = 0.62f
private const val HEART_LOWER_CTRL2_X = 0.08f
private const val HEART_LOWER_CTRL2_Y = 0.44f
private const val HEART_LEFT_SIDE_X = 0.08f
private const val HEART_LEFT_SIDE_Y = 0.30f

private const val HEART_UPPER_CTRL1_X = 0.08f
private const val HEART_UPPER_CTRL1_Y = 0.16f
private const val HEART_UPPER_CTRL2_X = 0.20f
private const val HEART_UPPER_CTRL2_Y = 0.08f
private const val HEART_LEFT_TOP_X = 0.32f
private const val HEART_LEFT_TOP_Y = 0.08f

private const val HEART_DIP_CTRL1_X = 0.40f
private const val HEART_DIP_CTRL1_Y = 0.08f
private const val HEART_DIP_CTRL2_X = 0.46f
private const val HEART_DIP_CTRL2_Y = 0.12f
private const val HEART_DIP_X = 0.50f
private const val HEART_DIP_Y = 0.18f

private const val HEART_DIP_RIGHT_CTRL1_X = 0.54f
private const val HEART_DIP_RIGHT_CTRL1_Y = 0.12f
private const val HEART_DIP_RIGHT_CTRL2_X = 0.60f
private const val HEART_DIP_RIGHT_CTRL2_Y = 0.08f
private const val HEART_RIGHT_TOP_X = 0.68f
private const val HEART_RIGHT_TOP_Y = 0.08f

private const val HEART_RIGHT_CTRL1_X = 0.80f
private const val HEART_RIGHT_CTRL1_Y = 0.08f
private const val HEART_RIGHT_CTRL2_X = 0.92f
private const val HEART_RIGHT_CTRL2_Y = 0.16f
private const val HEART_RIGHT_SIDE_X = 0.92f
private const val HEART_RIGHT_SIDE_Y = 0.30f

private const val HEART_LOWER_RIGHT_CTRL1_X = 0.92f
private const val HEART_LOWER_RIGHT_CTRL1_Y = 0.44f
private const val HEART_LOWER_RIGHT_CTRL2_X = 0.80f
private const val HEART_LOWER_RIGHT_CTRL2_Y = 0.62f

// 叉：两条线从四角穿到对角，留一点内缩让它不顶满方形
private const val CLOSE_INSET = 0.26f
private const val CLOSE_END = 0.74f

// 空心时的线宽比例（相对边长）：太细会糊，太粗空心就看不见了
private const val HEART_STROKE_RATIO = 0.09f
private const val CLOSE_STROKE_RATIO = 0.10f

/** 收藏心形：[filled] 为 true 画实心，false 画空心（线宽按边长比例）。 */
@Composable
fun HeartIcon(
    filled: Boolean,
    color: Color,
    size: Dp = AppTheme.metrics.sizeInlineIcon,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val width = this.size.width
        val height = this.size.height
        val path = Path().apply {
            moveTo(width * HEART_TIP_X, height * HEART_TIP_Y)
            // 底部尖端 → 左侧
            cubicTo(
                width * HEART_LOWER_CTRL1_X, height * HEART_LOWER_CTRL1_Y,
                width * HEART_LOWER_CTRL2_X, height * HEART_LOWER_CTRL2_Y,
                width * HEART_LEFT_SIDE_X, height * HEART_LEFT_SIDE_Y,
            )
            // 左侧 → 左上
            cubicTo(
                width * HEART_UPPER_CTRL1_X, height * HEART_UPPER_CTRL1_Y,
                width * HEART_UPPER_CTRL2_X, height * HEART_UPPER_CTRL2_Y,
                width * HEART_LEFT_TOP_X, height * HEART_LEFT_TOP_Y,
            )
            // 左上 → 中间凹口
            cubicTo(
                width * HEART_DIP_CTRL1_X, height * HEART_DIP_CTRL1_Y,
                width * HEART_DIP_CTRL2_X, height * HEART_DIP_CTRL2_Y,
                width * HEART_DIP_X, height * HEART_DIP_Y,
            )
            // 中间凹口 → 右上
            cubicTo(
                width * HEART_DIP_RIGHT_CTRL1_X, height * HEART_DIP_RIGHT_CTRL1_Y,
                width * HEART_DIP_RIGHT_CTRL2_X, height * HEART_DIP_RIGHT_CTRL2_Y,
                width * HEART_RIGHT_TOP_X, height * HEART_RIGHT_TOP_Y,
            )
            // 右上 → 右侧
            cubicTo(
                width * HEART_RIGHT_CTRL1_X, height * HEART_RIGHT_CTRL1_Y,
                width * HEART_RIGHT_CTRL2_X, height * HEART_RIGHT_CTRL2_Y,
                width * HEART_RIGHT_SIDE_X, height * HEART_RIGHT_SIDE_Y,
            )
            // 右侧 → 底部尖端
            cubicTo(
                width * HEART_LOWER_RIGHT_CTRL1_X, height * HEART_LOWER_RIGHT_CTRL1_Y,
                width * HEART_LOWER_RIGHT_CTRL2_X, height * HEART_LOWER_RIGHT_CTRL2_Y,
                width * HEART_TIP_X, height * HEART_TIP_Y,
            )
            close()
        }

        drawPath(
            path = path,
            color = color,
            style = if (filled) Fill else Stroke(width = width * HEART_STROKE_RATIO),
        )
    }
}

/** 关闭叉：两条对角线。 */
@Composable
fun CloseIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeInlineIcon,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val width = this.size.width
        val height = this.size.height
        val stroke = width * CLOSE_STROKE_RATIO

        drawLine(
            color = color,
            start = Offset(width * CLOSE_INSET, height * CLOSE_INSET),
            end = Offset(width * CLOSE_END, height * CLOSE_END),
            strokeWidth = stroke,
        )
        drawLine(
            color = color,
            start = Offset(width * CLOSE_END, height * CLOSE_INSET),
            end = Offset(width * CLOSE_INSET, height * CLOSE_END),
            strokeWidth = stroke,
        )
    }
}
