// 详情面板底部操作按钮。
//
// 这里刻意**不复用** AppPillButton / AppIconButton：那两个是胶囊形状，左栏与分类编辑弹层也在用，
// 改它们的默认形状会波及别处。详情面板要的是"圆角方形 + 描边"这套，所以单独写一份。

package ui.blocks

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.border
import com.tencent.kuikly.compose.foundation.clickable
import com.tencent.kuikly.compose.foundation.layout.Box
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.foundation.layout.size
import com.tencent.kuikly.compose.foundation.shape.RoundedCornerShape
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.draw.clip
import com.tencent.kuikly.compose.ui.text.font.FontWeight
import com.tencent.kuikly.compose.ui.text.style.TextAlign
import theme.AppTheme

/** 主按钮：圆角方形（radiusMd）、与胶囊大号同高、正文基准字号 + 半粗。 */
@Composable
fun DetailPrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val shape = RoundedCornerShape(metrics.radiusMd)

    // 禁用态不靠调透明度（浅底上压透明会发灰）：换成 container 底 + ghost 文字
    val background = if (enabled) colors.primary else colors.container
    val textColor = if (enabled) colors.onPrimary else colors.textGhost

    Box(
        modifier = modifier
            .height(metrics.heightPillLarge)
            .clip(shape)
            .background(background)
            .then(if (enabled) Modifier.clickable(onClick = onClick) else Modifier),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = text,
            color = textColor,
            fontSize = metrics.fontBody,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            textAlign = TextAlign.Center,
        )
    }
}

/** 图标按钮：正方（与大号胶囊同高）圆角方形 + 发丝描边。 */
@Composable
fun DetailIconButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    content: @Composable () -> Unit,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val shape = RoundedCornerShape(metrics.radiusMd)

    Box(
        modifier = modifier
            .size(metrics.heightPillLarge)
            .clip(shape)
            .background(colors.surface)
            .border(width = metrics.thicknessRule, color = colors.rule, shape = shape)
            .then(if (enabled) Modifier.clickable(onClick = onClick) else Modifier),
        contentAlignment = Alignment.Center,
    ) {
        content()
    }
}
