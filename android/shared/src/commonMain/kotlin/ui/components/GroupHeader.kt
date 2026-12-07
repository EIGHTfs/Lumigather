// 分组头：叶子目录分组上方的那一条（白底圆角胶囊，与排序按钮同族）。
//
// 样式全部在本文件里 —— 业务代码只传"标题 / 张数 / 修改时间"，不参与任何视觉决策。

package ui.components

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.foundation.layout.width
import com.tencent.kuikly.compose.foundation.shape.RoundedCornerShape
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.draw.clip
import com.tencent.kuikly.compose.ui.text.style.TextOverflow
import com.eightfs.lumigather.data.folderTimeText
import theme.AppTheme

@Composable
fun GroupHeader(
    title: String,
    pictureCount: Int,
    mtime: Long = 0L,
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
            .padding(horizontal = metrics.spacingMd, vertical = metrics.spacingSm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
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
