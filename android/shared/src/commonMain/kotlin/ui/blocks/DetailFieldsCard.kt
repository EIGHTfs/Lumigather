// 详情面板的字段区：一整块白卡片，行与行之间 1px 发丝线。
//
// 参考的设置项卡片样式：整块容器承载所有行，而不是每行各自一个块 ——
// 这样"一组信息"在视觉上是一个整体，扫读时不会被行间空隙切断。

package ui.blocks

import androidx.compose.runtime.Composable
import com.eightfs.lumigather.data.DetailField
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.layout.Column
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.foundation.layout.heightIn
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.foundation.layout.width
import com.tencent.kuikly.compose.foundation.shape.RoundedCornerShape
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.draw.clip
import com.tencent.kuikly.compose.ui.text.style.TextAlign
import com.tencent.kuikly.compose.ui.text.style.TextOverflow
import theme.AppTheme

/**
 * 字段卡片：白底、16dp 圆角、整块 clip。
 *
 * 空列表直接不渲染 —— 没有字段的对象（将来可能有）不该留一张空卡片。
 */
@Composable
fun DetailFieldsCard(fields: List<DetailField>, modifier: Modifier = Modifier) {
    if (fields.isEmpty()) return
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(metrics.radiusMd))
            .background(colors.surface),
    ) {
        fields.forEachIndexed { index, field ->
            // 首行不画线：卡片上边缘本身就是边界
            if (index > 0) {
                Spacer(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(metrics.thicknessRule)
                        .background(colors.rule),
                )
            }
            DetailFieldRow(field = field)
        }
        // 最后一行下面补一小段内边距：否则行高贴到卡片圆角，视觉上像被切掉
        Spacer(modifier = Modifier.height(metrics.spacingXs))
    }
}

@Composable
private fun DetailFieldRow(field: DetailField) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = metrics.heightPillLarge)
            .padding(horizontal = metrics.spacingMd),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = field.label,
            color = colors.textFaint,
            fontSize = metrics.fontSubtitle,
            maxLines = 1,
            // 标签按内容自适应：不同语言的标签长度差很多，固定宽会截断或留大片空白
        )
        Spacer(modifier = Modifier.width(metrics.spacingSm))
        Text(
            text = field.value,
            color = colors.textPrimary,
            fontSize = metrics.fontSubtitle,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            // 值右对齐：多行时也贴着右边界，扫读一排值时视线不用横跨
            textAlign = TextAlign.End,
            modifier = Modifier.weight(1f),
        )
    }
}
