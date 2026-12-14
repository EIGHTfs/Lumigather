package ui.components

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.unit.Dp
import theme.AppTheme

/**
 * 分组标题：卡片外的一行小字，用来把「连接」「账号」「更多」分开。
 *
 * 与 [GroupHeader] 的区别 —— 那个是目录分组头（带张数、折叠箭头、本身可点），
 * 这个是纯文字分隔：不可点、不带交互、不占点击区。
 *
 * 之所以放在卡片**外面**而不是卡片里当小标题：设置页一张卡可能装两三行，
 * 标题在卡内会被误读成「第一行的字段名」。放外面才是「这一组叫什么」。
 *
 * @param topPadding 与上一组的间距。首个分组要传小值 —— 页面顶端已有顶栏，
 *   再给默认的 24 会空出一块，看着像内容没加载完。
 */
@Composable
fun AppGroupLabel(
    text: String,
    modifier: Modifier = Modifier,
    topPadding: Dp = AppTheme.metrics.spacingLg,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Text(
        text = text,
        color = colors.textGhost,
        fontSize = metrics.fontCaption,
        modifier = modifier.padding(
            start = metrics.spacingXs,
            end = metrics.spacingXs,
            top = topPadding,
            bottom = metrics.spacingXs,
        ),
    )
}
