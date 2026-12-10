// 分组头：叶子目录分组上方的那一条（白底圆角胶囊，与排序按钮同族）。
//
// 样式全部在本文件里 —— 业务代码只传"标题 / 张数 / 修改时间 / 折叠状态"，不参与任何视觉决策。
//
// 折叠时这一条是分组的唯一可见部分，所以「N 张 · 时间」必须照常显示 ——
// 否则收起后用户既看不到图，也不知道里面有多少东西。

package ui.components

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.Canvas
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.clickable
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.foundation.layout.size
import com.tencent.kuikly.compose.foundation.layout.width
import com.tencent.kuikly.compose.foundation.shape.RoundedCornerShape
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.draw.clip
import com.tencent.kuikly.compose.ui.geometry.Offset
import com.tencent.kuikly.compose.ui.text.style.TextOverflow
import com.eightfs.lumigather.data.folderTimeText
import theme.AppTheme

// 展开态：V 朝下（两条线从上方两侧汇到底部中点）
private const val ARROW_EXPANDED_LEFT_X = 0.22f
private const val ARROW_EXPANDED_RIGHT_X = 0.78f
private const val ARROW_EXPANDED_TOP_Y = 0.36f
private const val ARROW_EXPANDED_TIP_X = 0.50f
private const val ARROW_EXPANDED_TIP_Y = 0.66f

// 折叠态：尖角朝右（左侧上下两点汇到右边中点）
// 本版本没有 `Modifier.rotate`，所以这是**另一套坐标**，不是同一个图形转过去
private const val ARROW_COLLAPSED_LEFT_X = 0.36f
private const val ARROW_COLLAPSED_TOP_Y = 0.24f
private const val ARROW_COLLAPSED_BOTTOM_Y = 0.76f
private const val ARROW_COLLAPSED_TIP_X = 0.66f
private const val ARROW_COLLAPSED_TIP_Y = 0.50f

@Composable
fun GroupHeader(
    title: String,
    pictureCount: Int,
    mtime: Long = 0L,
    collapsed: Boolean = false,
    onToggle: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    // 未知时间（<=0）不显示日期段，避免出现 1970 之类的假值
    val timeText = folderTimeText(mtime)
    val metaText = if (timeText.isEmpty()) "$pictureCount 张" else "$pictureCount 张 · $timeText"

    Row(
        modifier = modifier
            .fillMaxWidth()
            // 胶囊形状与排序按钮同一套圆角令牌，混排时属于同一视觉族
            .clip(RoundedCornerShape(metrics.radiusPill))
            .background(colors.surface)
            // 没有回调就保持不可点（其它调用点不必跟着改）
            .then(if (onToggle != null) Modifier.clickable(onClick = onToggle) else Modifier)
            .padding(horizontal = metrics.spacingMd, vertical = metrics.spacingSm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (onToggle != null) {
            CollapseArrow(collapsed = collapsed)
            Spacer(Modifier.width(metrics.spacingXs))
        }

        // 与文件夹卡片同一个图标字形，让"这是目录"的语义连贯
        Text(
            text = "📁",
            fontSize = metrics.fontCaption,
        )
        Spacer(Modifier.width(metrics.spacingSm))
        Text(
            text = title,
            color = colors.textPrimary,
            fontSize = metrics.fontCaption,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            // 长目录名靠省略号收尾：分组头是单行分隔条，不该把网格撑高
            modifier = Modifier.weight(1f),
        )
        Spacer(Modifier.width(metrics.spacingSm))
        Text(
            text = metaText,
            color = colors.textFaint,
            fontSize = metrics.fontMicro,
            maxLines = 1,
        )
    }
}

/**
 * 折叠指示箭头（V 形两条线，Canvas 手绘）。
 *
 * 用矢量而不是 `▸`/`▾` 或 emoji：那类字形在不同 ROM 上粗细、基线、颜色都不一样。
 */
@Composable
private fun CollapseArrow(collapsed: Boolean) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val strokeWidth = metrics.thicknessRule

    Canvas(modifier = Modifier.size(metrics.sizeInlineIcon)) {
        val strokePx = strokeWidth.toPx()
        val width = size.width
        val height = size.height

        if (collapsed) {
            val tip = Offset(width * ARROW_COLLAPSED_TIP_X, height * ARROW_COLLAPSED_TIP_Y)
            drawLine(
                color = colors.textFaint,
                start = Offset(width * ARROW_COLLAPSED_LEFT_X, height * ARROW_COLLAPSED_TOP_Y),
                end = tip,
                strokeWidth = strokePx,
            )
            drawLine(
                color = colors.textFaint,
                start = Offset(width * ARROW_COLLAPSED_LEFT_X, height * ARROW_COLLAPSED_BOTTOM_Y),
                end = tip,
                strokeWidth = strokePx,
            )
        } else {
            val tip = Offset(width * ARROW_EXPANDED_TIP_X, height * ARROW_EXPANDED_TIP_Y)
            drawLine(
                color = colors.textFaint,
                start = Offset(width * ARROW_EXPANDED_LEFT_X, height * ARROW_EXPANDED_TOP_Y),
                end = tip,
                strokeWidth = strokePx,
            )
            drawLine(
                color = colors.textFaint,
                start = Offset(width * ARROW_EXPANDED_RIGHT_X, height * ARROW_EXPANDED_TOP_Y),
                end = tip,
                strokeWidth = strokePx,
            )
        }
    }
}
