package ui.components

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.layout.Box
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.heightIn
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.foundation.layout.size
import com.tencent.kuikly.compose.foundation.layout.width
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import theme.AppTheme

/**
 * 设置行：卡片内的一行「图标 + 标题 + 右侧值 / 尾部」。
 *
 * 与 [AppListRow] 的分工 —— AppListRow 自己就是一张卡片（自带底色与圆角），
 * 用于左栏分类那种「每项独立、可选中」的列表；本组件**不带任何底色**，
 * 必须长在 [AppCard] 里，靠卡片内的 [AppDivider] 分行。
 * 两者视觉结构不同，不要为了省一个组件把 AppListRow 改成两种模式。
 *
 * @param leading 左侧图标插槽。**没图标时也要占住宽度**（组件内部已用固定尺寸 Box 兜底），
 *   否则同卡片里其它行的文字会顶到左边，看着像排版错位。
 * @param danger 危险动作（退出登录）：标题改用警示色，其余样式不变。
 *   只改文字色不做红底 —— 大块红底会让整页读起来像报错。
 * @param value 右侧数值/状态文字；给了 [trailing] 时以 trailing 为准。
 */
@Composable
fun AppSettingsRow(
    title: String,
    modifier: Modifier = Modifier,
    value: String? = null,
    danger: Boolean = false,
    enabled: Boolean = true,
    onClick: (() -> Unit)? = null,
    leading: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    val titleColor = when {
        !enabled -> colors.textGhost
        danger -> colors.danger
        else -> colors.textPrimary
    }

    Row(
        modifier = modifier
            .fillMaxWidth()
            // 用最小高度而不是固定高度：右侧值在窄屏折成两行时不该被裁掉
            .heightIn(min = metrics.heightRow)
            .then(
                clickGestureModifier(
                    onClick = onClick,
                    onLongClick = null,
                    enabled = enabled,
                ),
            )
            .padding(horizontal = metrics.spacingMd),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(modifier = Modifier.size(metrics.sizeRowIcon)) {
            if (leading != null) {
                leading()
            }
        }
        Spacer(modifier = Modifier.width(metrics.spacingSm))

        Text(
            text = title,
            color = titleColor,
            fontSize = metrics.fontBody,
            modifier = Modifier.weight(1f),
        )

        when {
            trailing != null -> trailing()
            value != null -> Text(
                text = value,
                color = colors.textFaint,
                fontSize = metrics.fontSubtitle,
            )
        }
    }
}
