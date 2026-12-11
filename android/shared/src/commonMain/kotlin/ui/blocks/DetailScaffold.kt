// 详情面板的声明式骨架。
//
// 只认 `DetailSpec`：按顺序逐区渲染，**每区"有内容才渲染"**。
// 这里没有任何类型判断 —— 文件夹没有底栏不是"判断出是文件夹所以不画"，
// 而是它的 spec 里 `actions` 就是 null。将来加第三种对象（压缩包、目录树……）
// 也不需要在这个文件里加分支。
//
// 渲染值刻意复用 `StatFigure` / `InfoLine` / `subtitleOf`（同一份实现），
// 而不是在骨架里重写一遍字号与间距 —— 否则两处很容易漂移。

package ui.blocks

import androidx.compose.runtime.Composable
import com.eightfs.lumigather.data.DetailMetric
import com.eightfs.lumigather.data.DetailSpec
import com.eightfs.lumigather.data.DetailSubdir
import com.eightfs.lumigather.data.SubdirState
import com.tencent.kuikly.compose.foundation.clickable
import com.tencent.kuikly.compose.foundation.layout.width
import com.tencent.kuikly.compose.foundation.layout.Arrangement
import com.tencent.kuikly.compose.foundation.layout.Column
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.text.style.TextOverflow
import theme.AppTheme

// 标题封顶行数：详情第一眼要回答"这是什么"，但文件名可能很长，三行以上会把内容挤出视口
private const val DETAIL_TITLE_MAX_LINES = 2

private const val SUBDIR_LOADING_TEXT = "加载中…"
private const val SUBDIR_EMPTY_TEXT = "没有子目录"
private const val SUBDIR_RETRY_TEXT = "重试"

/**
 * 按 spec 渲染详情信息区。
 *
 * 负责的两个部分之外（预览图与底部操作栏）由宿主布局渲染 —— 它们依赖图片加载器与手势，
 * 放进骨架会把"数据描述"和"平台能力"绑在一起。
 *
 * @param onRetrySubdirs 子目录加载失败时的重试回调；为 null 时不显示重试
 */
@Composable
fun DetailScaffold(
    spec: DetailSpec,
    modifier: Modifier = Modifier,
    onRetrySubdirs: (() -> Unit)? = null,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Column(modifier = modifier.fillMaxWidth()) {
        Text(
            text = spec.title,
            color = colors.textPrimary,
            fontSize = metrics.fontDisplay,
            maxLines = DETAIL_TITLE_MAX_LINES,
            overflow = TextOverflow.Ellipsis,
        )

        val subtitle = spec.subtitle.orEmpty()
        if (subtitle.isNotEmpty()) {
            Spacer(modifier = Modifier.height(metrics.thicknessRule * TIGHT_GAP_RULE_MULTIPLIER))
            Text(
                text = subtitle,
                color = colors.textFaint,
                fontSize = metrics.fontSubtitle,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        if (spec.metrics.isNotEmpty()) {
            Spacer(modifier = Modifier.height(metrics.spacingMd))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(metrics.spacingSm),
            ) {
                // 每项等分（设计稿 .metric{flex:1}）：2 项各 1/2、3 项各 1/3，不需要两套
                spec.metrics.forEach { metric ->
                    MetricColumn(metric = metric, modifier = Modifier.weight(1f))
                }
            }
        }

        if (spec.fields.isNotEmpty()) {
            Spacer(modifier = Modifier.height(metrics.spacingMd))
            // 字段之间不加额外间距：与改造前 InfoLine 连续排布保持一致
            spec.fields.forEach { field ->
                InfoLine(label = field.label, value = field.value)
            }
        }

        // 子目录区：null = 没声明，整区不渲染（连标题都不出现）
        spec.subdirs?.let { subdirs ->
            Spacer(modifier = Modifier.height(metrics.spacingMd))
            SubdirsSection(
                title = SUBDIR_TITLE,
                subdirs = subdirs,
                onRetry = onRetrySubdirs,
            )
        }
    }
}

private const val SUBDIR_TITLE = "子目录"

@Composable
private fun MetricColumn(metric: DetailMetric, modifier: Modifier = Modifier) {
    StatFigure(
        value = metric.value,
        label = metric.label,
        compact = metric.compact,
        modifier = modifier,
    )
}

/**
 * 子目录区。
 *
 * 三态各自有明确表现：加载中不报数量、失败给重试、加载完成为空时说"没有子目录"。
 * `items` 为空且状态是 Loaded 与"还在加载"必须区分开，否则空目录看起来像卡住。
 */
@Composable
private fun SubdirsSection(
    title: String,
    subdirs: com.eightfs.lumigather.data.DetailSubdirs,
    onRetry: (() -> Unit)?,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Column(modifier = Modifier.fillMaxWidth()) {
        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                text = title,
                color = colors.textSecondary,
                fontSize = metrics.fontSubtitle,
                modifier = Modifier.weight(1f),
            )
            val total = subdirs.totalCountOrNull
            if (total != null) {
                Text(
                    text = "$total",
                    color = colors.textFaint,
                    fontSize = metrics.fontCaption,
                )
            }
        }

        Spacer(modifier = Modifier.height(metrics.spacingSm))

        when (val state = subdirs.state) {
            SubdirState.Loading -> SubdirHint(text = SUBDIR_LOADING_TEXT)

            is SubdirState.Failed -> SubdirHint(
                text = state.message.ifBlank { SUBDIR_EMPTY_TEXT },
                actionText = if (onRetry != null) SUBDIR_RETRY_TEXT else null,
                onAction = onRetry,
            )

            SubdirState.Loaded -> if (subdirs.items.isEmpty()) {
                SubdirHint(text = SUBDIR_EMPTY_TEXT)
            } else {
                subdirs.items.forEach { item -> SubdirRow(item = item) }
            }
        }
    }
}

@Composable
private fun SubdirRow(item: DetailSubdir) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = item.name,
            color = colors.textPrimary,
            fontSize = metrics.fontSubtitle,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Spacer(modifier = Modifier.width(metrics.spacingSm))
        Text(
            text = item.countText,
            color = colors.textFaint,
            fontSize = metrics.fontCaption,
            maxLines = 1,
        )
    }
}

@Composable
private fun SubdirHint(text: String, actionText: String? = null, onAction: (() -> Unit)? = null) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            text = text,
            color = colors.textFaint,
            fontSize = metrics.fontCaption,
            modifier = Modifier.weight(1f),
        )
        if (actionText != null && onAction != null) {
            Text(
                text = actionText,
                color = colors.primary,
                fontSize = metrics.fontCaption,
                modifier = Modifier.clickable(onClick = onAction),
            )
        }
    }
}
