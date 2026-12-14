package ui.components

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.clickable
import com.tencent.kuikly.compose.foundation.layout.Box
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.foundation.shape.RoundedCornerShape
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.draw.clip
import com.tencent.kuikly.compose.ui.graphics.Color
import com.tencent.kuikly.compose.ui.text.font.FontWeight
import theme.AppTheme

/**
 * 分段控件：一行里二选一（浅色 / 深色），必有一个选中。
 *
 * 与 [AppChip] 的分工 —— chip 表达「筛掉哪些」，选中态用主色实心，可以在一条里连排十几个；
 * 分段表达「二选一」，所以整体是一块容器底，选中项靠**明度**浮起而不是靠主色。
 * 用主色的话，用户会分不清这是「筛选条件」还是「当前值」。
 *
 * 选中项不加投影：36dp 高的块在暗色主题下加 shadow 会糊成一团，明度差本身已经够分辨。
 *
 * @param options 各项文案，顺序即显示顺序
 * @param selectedIndex 当前选中项下标；越界时视为无选中（不崩，只是都不高亮）
 */
@Composable
fun AppSegmented(
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val shape = RoundedCornerShape(metrics.radiusSm)

    Row(
        modifier = modifier
            .clip(shape)
            .background(colors.container)
            .padding(metrics.sizeSegmentInset),
    ) {
        options.forEachIndexed { index, label ->
            val selected = index == selectedIndex
            Box(
                modifier = Modifier
                    .height(metrics.heightSegment)
                    .clip(shape)
                    .background(if (selected) colors.surface else Color.Transparent)
                    .clickable { onSelect(index) }
                    .padding(horizontal = metrics.spacingMd),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = label,
                    color = if (selected) colors.textPrimary else colors.textSecondary,
                    fontSize = metrics.fontSubtitle,
                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                )
            }
        }
    }
}
