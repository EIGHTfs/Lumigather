// 详情面板的声明式骨架。
//
// 只认 `DetailSpec`：按顺序逐区渲染，**每区"有内容才渲染"**。
// 这里没有任何类型判断 —— 文件夹没有底栏不是"判断出是文件夹所以不画"，
// 而是它的 spec 里 `actions` 就是 null。将来加第三种对象（压缩包、目录树……）
// 也不需要在这个文件里加分支。
//
// 渲染值刻意复用 `StatFigure` / `subtitleOf` / `DetailFieldsCard`（同一份实现），
// 而不是在骨架里重写一遍字号与间距 —— 否则两处很容易漂移。

package ui.blocks

import androidx.compose.runtime.Composable
import com.eightfs.lumigather.data.DetailMetric
import com.eightfs.lumigather.data.DetailSpec
import com.eightfs.lumigather.data.DetailSubdir
import com.eightfs.lumigather.data.DetailSubdirs
import com.eightfs.lumigather.data.DetailField
import com.eightfs.lumigather.data.SubdirState
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.shape.RoundedCornerShape
import com.tencent.kuikly.compose.ui.draw.clip
import com.tencent.kuikly.compose.foundation.clickable
import com.tencent.kuikly.compose.foundation.layout.width
import com.tencent.kuikly.compose.foundation.lazy.LazyColumn
import com.tencent.kuikly.compose.foundation.lazy.items
import com.tencent.kuikly.compose.foundation.layout.Arrangement
import com.tencent.kuikly.compose.foundation.layout.Column
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.foundation.layout.heightIn
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.text.style.TextOverflow
import com.tencent.kuikly.compose.ui.unit.dp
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
    onOpenSubdir: ((String) -> Unit)? = null,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        DetailHeader(title = spec.title, subtitle = spec.subtitle)
        MetricsRow(metrics = spec.metrics)
        FieldsSection(fields = spec.fields)

        // 子目录区：null = 没声明，整区不渲染（连标题都不出现）
        spec.subdirs?.let { subdirs ->
            Spacer(modifier = Modifier.height(AppTheme.metrics.spacingMd))
            // weight(1f)：子目录区吃掉剩余高度，列表内部才有可滚区；
            // 图片详情 subdirs 为 null，这一支不会走到，不受影响。
            SubdirsSection(
                title = SUBDIR_TITLE,
                subdirs = subdirs,
                onRetry = onRetrySubdirs,
                onOpen = onOpenSubdir,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

/** 头部：标题 +（可选）副标题。副标题为空时连那一段间距都不占。 */
@Composable
private fun DetailHeader(title: String, subtitle: String?) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Text(
        text = title,
        color = colors.textPrimary,
        fontSize = metrics.fontDisplay,
        maxLines = DETAIL_TITLE_MAX_LINES,
        overflow = TextOverflow.Ellipsis,
    )

    val subtitleText = subtitle.orEmpty()
    if (subtitleText.isNotEmpty()) {
        Spacer(modifier = Modifier.height(metrics.thicknessRule * TIGHT_GAP_RULE_MULTIPLIER))
        Text(
            text = subtitleText,
            color = colors.textFaint,
            fontSize = metrics.fontSubtitle,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** 指标行：每项等分（设计稿 `.metric{flex:1}`）—— 2 项各 1/2、3 项各 1/3，一套代码。 */
@Composable
private fun MetricsRow(metrics: List<DetailMetric>) {
    if (metrics.isEmpty()) return
    val themeMetrics = AppTheme.metrics
    Spacer(modifier = Modifier.height(themeMetrics.spacingMd))

    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(themeMetrics.spacingSm),
    ) {
        metrics.forEach { metric ->
            StatFigure(
                value = metric.value,
                label = metric.label,
                compact = metric.compact,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

/** 字段区：整块白卡片（行间 1px 发丝线），空列表整区不渲染。 */
@Composable
private fun FieldsSection(fields: List<DetailField>) {
    if (fields.isEmpty()) return
    Spacer(modifier = Modifier.height(AppTheme.metrics.spacingMd))

    DetailFieldsCard(fields = fields)
}

private const val SUBDIR_TITLE = "子目录"

// 子目录单行至少这么高：整行可点，指头够得着（低于 44dp 常被点空）
private val SUBDIR_ROW_MIN_HEIGHT = 44.dp

// 设计稿 .subdir-list{gap:2px}：项与项之间只留 2dp，靠背景块自身分隔
private val SUBDIR_ITEM_GAP = 2.dp

// 与网格卡片上的文件夹图标同源（设计稿 .subdir-item::before）
private const val SUBDIR_GLYPH = "📁"

/**
 * 子目录区。
 *
 * 三态各自有明确表现：加载中不报数量、失败给重试、加载完成为空时说"没有子目录"。
 * `items` 为空且状态是 Loaded 与"还在加载"必须区分开，否则空目录看起来像卡住。
 */
@Composable
private fun SubdirsSection(
    title: String,
    subdirs: DetailSubdirs,
    onRetry: (() -> Unit)?,
    onOpen: ((String) -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Column(modifier = modifier.fillMaxWidth()) {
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
                // 子目录可能有几十上百条，超出面板高度必须能滚 ——
                // 本版本没有 Modifier.verticalScroll，能滚的只有 Lazy 系。
                LazyColumn(
                    modifier = Modifier.fillMaxWidth().weight(1f),
                    verticalArrangement = Arrangement.spacedBy(SUBDIR_ITEM_GAP),
                ) {
                    items(count = subdirs.items.size, key = { index -> subdirs.items[index].name }) { index ->
                        val item = subdirs.items[index]
                        SubdirRow(item = item, onClick = onOpen?.let { open -> { open(item.name) } })
                    }
                }
            }
        }
    }
}

@Composable
private fun SubdirRow(item: DetailSubdir, onClick: (() -> Unit)? = null) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Row(
        modifier = Modifier
            .fillMaxWidth()
            // 设计稿 .subdir-item：min-height 44px / padding 0 8px / radius 10px / background #f6f9fe
            .heightIn(min = SUBDIR_ROW_MIN_HEIGHT)
            .clip(RoundedCornerShape(metrics.radiusSm))
            .background(colors.surfaceHigh)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = metrics.spacingXs),
        verticalAlignment = Alignment.CenterVertically,
        // 设计稿 gap: var(--sp-xs) = 8px
        horizontalArrangement = Arrangement.spacedBy(metrics.spacingXs),
    ) {
        // 图标在最左（::before），字号跟副标题一致，line-height:1 靠单行渲染近似
        Text(
            text = SUBDIR_GLYPH,
            fontSize = metrics.fontSubtitle,
        )
        Text(
            text = item.name,
            color = colors.textPrimary,
            fontSize = metrics.fontSubtitle,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        // 张数用 micro（11）而不是 caption（12）：设计稿 .subdir-meta 是 --fs-micro
        Text(
            text = item.countText,
            color = colors.textFaint,
            fontSize = metrics.fontMicro,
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
