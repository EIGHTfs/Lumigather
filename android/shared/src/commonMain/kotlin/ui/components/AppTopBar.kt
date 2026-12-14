package ui.components

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.layout.Box
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.text.font.FontWeight
import theme.AppTheme

/**
 * 页面顶栏：左侧返回钮 + 居中标题。
 *
 * 设置页与它的二级页共用一套 —— 两页顶栏若各写一份，迟早出现「一个 52 高、一个 56 高」
 * 这种切换页面时标题上下跳的毛病。
 *
 * 标题用 Box 居中而不是 Row 三等分：三等分在标题长的时候会被两侧按钮挤歪，
 * Box 叠加则始终相对整条顶栏居中。
 */
@Composable
fun AppTopBar(
    title: String,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    // 顶栏高 = 圆形按钮 + 上下各留 4，让按钮不贴屏幕边
    val barHeight = metrics.sizeIconButton + metrics.spacingXs

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(barHeight)
            .padding(horizontal = metrics.spacingSm),
    ) {
        AppIconButton(
            onClick = onBack,
            modifier = Modifier.align(Alignment.CenterStart),
        ) {
            BackArrowIcon(color = colors.textPrimary)
        }

        Text(
            text = title,
            color = colors.textPrimary,
            fontSize = metrics.fontTitle,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.align(Alignment.Center),
        )
    }
}
