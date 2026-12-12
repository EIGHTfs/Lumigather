// 文件夹类图标（普通文件夹 / 打开态 / 压缩包），全部 Canvas 手绘描边风格。
//
// 形状取自网页端的 24×24 stroke 图标，这里按"24 单位坐标系 × 目标边长"归一化绘制，
// 所以同一份路径在任何尺寸下比例都一致。
//
// 关于 SVG 的圆弧：SVG `a` 指令给的是"端点 + 半径 + 大弧/方向标志"，而 Kuikly 的 `arcTo`
// 是"圆心 + 角度"，两者语义不通用。这里对每段 90° 圆角用三次贝塞尔近似
// （控制点距离 = 半径 × 0.5523，标准圆近似系数），24 单位尺度下误差远小于一个像素。

package ui.components

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.Canvas
import com.tencent.kuikly.compose.foundation.layout.size
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.geometry.Offset
import com.tencent.kuikly.compose.ui.graphics.Color
import com.tencent.kuikly.compose.ui.graphics.Path
import com.tencent.kuikly.compose.ui.graphics.StrokeCap
import com.tencent.kuikly.compose.ui.graphics.drawscope.Stroke
import com.tencent.kuikly.compose.ui.unit.Dp
import theme.AppTheme

// 原始图标的坐标系边长
private const val ICON_VIEWBOX_SIZE = 24f

// 原始图标的描边宽度（24 单位下为 2）
private const val ICON_STROKE_IN_VIEWBOX = 2f

// 90° 圆弧的三次贝塞尔近似系数（半径的 0.5523 倍）：这是标准圆近似的常用取值
private const val CORNER_ARC_K = 0.5523f

// 圆角半径（24 单位下的 2）
private const val CORNER_RADIUS = 2f

/** 普通文件夹：折叠态卡片与详情面板的子目录行都用它。 */
@Composable
fun FolderIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeInlineIcon,
    modifier: Modifier = Modifier,
) {
    FolderGlyph(
        color = color,
        size = size,
        modifier = modifier,
        drawOpenFlap = false,
    )
}

/** 打开态文件夹：分组胶囊用（展开时它也代表"里面有东西"）。 */
@Composable
fun FolderOpenIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeInlineIcon,
    modifier: Modifier = Modifier,
) {
    FolderGlyph(
        color = color,
        size = size,
        modifier = modifier,
        drawOpenFlap = true,
    )
}

/**
 * 压缩包图标。
 *
 * **当前零调用**：压缩包与普通文件夹在界面上不做区分，这个形状先备着，
 * 等以后要区分"这里是一包图还是一个目录"时直接用，不必再画一次。
 */
@Composable
fun ArchiveIcon(
    color: Color,
    size: Dp = AppTheme.metrics.sizeInlineIcon,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val unit = this.size.width / ICON_VIEWBOX_SIZE
        val strokeWidth = ICON_STROKE_IN_VIEWBOX * unit
        val path = Path().apply {
            // 盒体：矩形
            moveTo(4.6f * unit, 7.6f * unit)
            lineTo(19.4f * unit, 7.6f * unit)
            lineTo(19.4f * unit, 19.5f * unit)
            lineTo(4.6f * unit, 19.5f * unit)
            close()
            // 上盖：矩形
            moveTo(3.6f * unit, 4.6f * unit)
            lineTo(20.4f * unit, 4.6f * unit)
            lineTo(20.4f * unit, 7.6f * unit)
            lineTo(3.6f * unit, 7.6f * unit)
            close()
            // 拉链：四条短竖线
            drawZipper(path = this, unit = unit)
        }
        drawPath(path = path, color = color, style = strokeStyle(strokeWidth))
    }
}

// 拉链：两根竖列、每列两小段（24 单位坐标系）
private const val ZIPPER_LEFT_X = 11f
private const val ZIPPER_RIGHT_X = 13f
private const val ZIPPER_LOWER_TOP_Y = 15.2f
private const val ZIPPER_LOWER_BOTTOM_Y = 17f

private fun drawZipper(path: Path, unit: Float) {
    // 上段
    path.moveTo(ZIPPER_LEFT_X * unit, ZIPPER_UPPER_TOP_Y * unit)
    path.lineTo(ZIPPER_LEFT_X * unit, ZIPPER_UPPER_BOTTOM_Y * unit)
    path.moveTo(ZIPPER_RIGHT_X * unit, ZIPPER_UPPER_TOP_Y * unit)
    path.lineTo(ZIPPER_RIGHT_X * unit, ZIPPER_UPPER_BOTTOM_Y * unit)
    // 下段
    path.moveTo(ZIPPER_LEFT_X * unit, ZIPPER_LOWER_TOP_Y * unit)
    path.lineTo(ZIPPER_LEFT_X * unit, ZIPPER_LOWER_BOTTOM_Y * unit)
    path.moveTo(ZIPPER_RIGHT_X * unit, ZIPPER_LOWER_TOP_Y * unit)
    path.lineTo(ZIPPER_RIGHT_X * unit, ZIPPER_LOWER_BOTTOM_Y * unit)
}

private const val ZIPPER_UPPER_TOP_Y = 11.4f
private const val ZIPPER_UPPER_BOTTOM_Y = 13.2f

/** 文件夹的两个态共用一个绘制函数：只有"打开的那片前脸"有无的区别。 */
@Composable
private fun FolderGlyph(
    color: Color,
    size: Dp,
    modifier: Modifier,
    drawOpenFlap: Boolean,
) {
    Canvas(modifier = modifier.size(size)) {
        val unit = this.size.width / ICON_VIEWBOX_SIZE
        val strokeWidth = ICON_STROKE_IN_VIEWBOX * unit
        val path = Path().apply {
            buildFolderBody(path = this, unit = unit)
            if (drawOpenFlap) buildOpenFlap(path = this, unit = unit)
        }
        drawPath(path = path, color = color, style = strokeStyle(strokeWidth))
    }
}

// 文件夹本体的关键坐标（24 单位坐标系）
private const val BODY_LEFT_X = 3.5f
private const val BODY_TOP_Y = 6f
private const val BODY_BOTTOM_Y = 19f
private const val BODY_TAB_END_X = 8.9f
private const val BODY_NOTCH_X = 10.6f
private const val BODY_RIGHT_TOP_X = 17.5f
private const val BODY_RIGHT_X = 19.5f
private const val BODY_BOTTOM_RIGHT_Y = 17f

private fun buildFolderBody(path: Path, unit: Float) {
    val left = BODY_LEFT_X * unit
    val top = BODY_TOP_Y * unit
    val bottom = BODY_BOTTOM_Y * unit
    val right = BODY_RIGHT_X * unit
    val corner = CORNER_RADIUS * unit
    val control = corner * CORNER_ARC_K

    // 左上圆角：从左侧竖边起笔，绕到上边
    path.moveTo(left, (BODY_TOP_Y + CORNER_RADIUS) * unit)
    path.cubicTo(
        left, top + control,
        left + corner - control, top,
        left + corner, top,
    )
    // 文件夹口：上边 → 斜角 → 上边
    path.lineTo(BODY_TAB_END_X * unit, top)
    path.lineTo(BODY_NOTCH_X * unit, (BODY_TOP_Y + CORNER_RADIUS) * unit)
    path.lineTo(BODY_RIGHT_TOP_X * unit, (BODY_TOP_Y + CORNER_RADIUS) * unit)
    // 右上圆角
    path.cubicTo(
        right - corner + control, top,
        right, top + control,
        right, top + corner,
    )
    // 右侧竖边 → 右下圆角
    path.lineTo(right, BODY_BOTTOM_RIGHT_Y * unit)
    path.cubicTo(
        right, bottom - control,
        right - corner + control, bottom,
        right - corner, bottom,
    )
    // 底边 → 左下圆角 → 闭合
    path.lineTo(left + corner, bottom)
    path.cubicTo(
        left + control, bottom,
        left, bottom - control,
        left, bottom - corner,
    )
    path.close()
}

// 打开态前脸的关键坐标
private const val FLAP_START_X = 4.4f
private const val FLAP_START_Y = 17.5f
private const val FLAP_TOP_RIGHT_Y = 10.8f
private const val FLAP_RIGHT_X = 19.6f
private const val FLAP_END_X = 17.5f
private const val FLAP_END_Y = 16.2f

private fun buildOpenFlap(path: Path, unit: Float) {
    val control = CORNER_RADIUS * CORNER_ARC_K * unit

    // 从左上角起笔，斜向右下再收平：这片前脸压在文件夹本体上
    path.moveTo(FLAP_START_X * unit, FLAP_START_Y * unit)
    path.lineTo((FLAP_START_X + CORNER_RADIUS) * unit, (FLAP_START_Y - 5.4f) * unit)
    // 小圆角过渡（原图是半径 2 的圆弧，这里按 90° 近似）
    path.cubicTo(
        (FLAP_START_X + CORNER_RADIUS) * unit, (FLAP_START_Y - 5.4f) * unit - control,
        (FLAP_START_X + 3.9f) * unit - control, FLAP_TOP_RIGHT_Y * unit,
        (FLAP_START_X + 3.9f) * unit, FLAP_TOP_RIGHT_Y * unit,
    )
    path.lineTo(FLAP_RIGHT_X * unit, FLAP_TOP_RIGHT_Y * unit)
    path.lineTo(FLAP_END_X * unit, FLAP_END_Y * unit)
    // 右下小圆角后闭合
    path.cubicTo(
        (FLAP_END_X + CORNER_RADIUS) * unit, FLAP_END_Y * unit + control,
        (FLAP_END_X + 1.9f) * unit, FLAP_START_Y * unit,
        (FLAP_END_X + 1.9f) * unit, FLAP_START_Y * unit,
    )
    path.close()
}

/** 统一的描边样式：圆角笔帽让转角不出现尖角缺口。 */
private fun strokeStyle(strokeWidth: Float): Stroke {
    return Stroke(width = strokeWidth, cap = StrokeCap.Round)
}
