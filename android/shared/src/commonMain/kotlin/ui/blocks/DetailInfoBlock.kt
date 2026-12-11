// 详情信息区：PageHero 式头部（标题 + 副标题 + 统计）+ 信息行。
//
// 为什么独立成块：详情区在「点图看大图」与「组件展示页」两处都要用，而且它的字段映射
// 有几处容易写错的地方（大小是后端格式化好的字符串、格式要从文件名推、修改时间只取日期），
// 这些推导必须只有一处实现，否则两个入口显示的元信息会不一致。
//
// 纯展示：数据由 [image] 传入，块内不请求接口、不缓存全局状态、也不放操作按钮 ——
// 操作归右栏底部的图标栏（下载 / 收藏 / 关闭），这里只负责"看清这是什么文件"。
//
// 排版规则（三条都是刻意的）：
//   1. 标题是**文件名**，最多两行：详情页第一眼要回答"这是哪个文件"
//   2. 副标题一行，放「分类 · 修改时间」；统计区与标题之间留一段明显的间距，让头部成为一个整体
//   3. 统计值拆成「数字 + 单位」（数字大、单位小）；信息行标签在左、值右对齐，路径允许两行

package ui.blocks

import androidx.compose.runtime.Composable
import com.eightfs.lumigather.data.DetailField
import com.eightfs.lumigather.data.ImageItem
import com.tencent.kuikly.compose.foundation.layout.Arrangement
import com.tencent.kuikly.compose.foundation.layout.Column
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.foundation.layout.width
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.text.style.TextAlign
import com.tencent.kuikly.compose.ui.text.style.TextOverflow
import com.tencent.kuikly.compose.ui.unit.dp
import theme.AppTheme

@Composable
fun DetailInfoBlock(
    image: ImageItem,
    modifier: Modifier = Modifier,
    categoryName: String = "",
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Column(modifier = modifier.fillMaxWidth()) {
        // 标题 = 文件名。两行封顶：文件名可能很长，三行以上会把图片挤出视口
        Text(
            text = image.name,
            color = colors.textPrimary,
            fontSize = metrics.fontDisplay,
            maxLines = TITLE_MAX_LINES,
            overflow = TextOverflow.Ellipsis,
        )

        val subtitle = subtitleOf(categoryName = categoryName, modifiedDate = image.modifiedDateText)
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

        // 统计：头部与统计之间留一段明显间距，视觉上把「标题+副标题+数字」收成一个 hero 区
        val stats = statsOf(image = image)
        if (stats.isNotEmpty()) {
            Spacer(modifier = Modifier.height(metrics.spacingMd))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(metrics.spacingSm),
            ) {
                stats.forEach { spec ->
                    StatFigure(
                        value = spec.value,
                        label = spec.label,
                        compact = spec.compact,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }

        // 信息行：与统计之间同样留一段间距，避免读成一坨。
        // 路径只显示**父文件夹名**（渲染前做一次转换），完整路径仍留在 image.path 上供
        // 下载/收藏等逻辑使用 —— 数据源与服务端都没动。
        if (image.path.isNotBlank()) {
            Spacer(modifier = Modifier.height(metrics.spacingMd))
            // 与文件夹详情共用同一张字段卡片，两屏的字段区视觉一致
            DetailFieldsCard(
                fields = listOf(DetailField("路径", parentFolderName(image.path).ifBlank { EMPTY_VALUE })),
            )
        }
    }
}

/**
 * 一列统计：值拆成「数字 + 单位」，标签压在下面。
 *
 * 为什么用 Row 拼两个 Text 而不是富文本：这个版本的文本组件没有 `Text.rich` / AnnotatedString，
 * 两个 Text 底对齐后视觉等价（数字大、单位小且弱化），而且能各自继承字号令牌。
 */
@Composable
internal fun StatFigure(
    value: String,
    label: String,
    modifier: Modifier = Modifier,
    // 见 StatSpec.compact：整体小一档且不拆分级（尺寸列专用）
    compact: Boolean = false,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val parts = if (compact) null else splitStatValue(value)

    Column(modifier = modifier) {
        if (parts == null) {
            // 没有可拆的单位（`68`、`JPG`、版本号）：整体用数字样式，不做二次切分
            Text(
                text = value,
                color = colors.textPrimary,
                fontSize = if (compact) metrics.fontBody else metrics.fontTitle,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        } else {
            Row(verticalAlignment = Alignment.Bottom) {
                Text(text = parts.number, color = colors.textPrimary, fontSize = metrics.fontTitle)
                Text(text = parts.suffix, color = colors.textFaint, fontSize = metrics.fontCaption)
            }
        }
        Spacer(modifier = Modifier.height(metrics.thicknessRule * TIGHT_GAP_RULE_MULTIPLIER))
        Text(
            text = label,
            color = colors.textFaint,
            fontSize = metrics.fontCaption,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/**
 * 一条信息：标签固定靠左、值靠右对齐。
 *
 * 值右对齐而不是紧跟标签：路径长度差异极大（`a.png` vs 深层目录），
 * 右对齐能让所有值形成一条看齐的右边线，扫读时不用每次重新找起点。
 * 路径允许两行 —— 单行截断成 `Honkai Im…` 对"这是哪个目录"毫无帮助。
 */
@Composable
internal fun InfoLine(label: String, value: String) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        // 设计稿 .field dt：width + flex 都锁 64px —— label 宽度不能随文字变，否则值起点对不齐
        Text(
            text = label,
            color = colors.textFaint,
            fontSize = metrics.fontSubtitle,
            modifier = Modifier.width(DETAIL_FIELD_LABEL_WIDTH),
        )
        // 设计稿 .field{gap: var(--sp-xs)} = 8px
        Spacer(modifier = Modifier.width(metrics.spacingXs))
        Text(
            text = value,
            // 设计稿 .field dd 是 --text-primary，不是次要色
            color = colors.textPrimary,
            fontSize = metrics.fontSubtitle,
            maxLines = VALUE_MAX_LINES,
            overflow = TextOverflow.Ellipsis,
            // 设计稿 .field dd 没有 text-align，默认左对齐；之前这里靠右，长值会贴着面板边缘
            textAlign = TextAlign.Start,
            modifier = Modifier.weight(1f),
        )
    }
}

// 副标题：分类与修改时间用间隔点连起来，缺哪个就少哪段（都不缺才是一条完整信息）
internal fun subtitleOf(categoryName: String, modifiedDate: String): String {
    val parts = listOf(categoryName.trim(), modifiedDate.trim()).filter { part -> part.isNotEmpty() }
    return parts.joinToString(separator = SUBTITLE_SEPARATOR)
}

/**
 * 统计要展示的两列：大小、格式。
 *
 * 为什么只有两列而不是三列：第三个候选"分类"已经进了副标题，再进统计就是同一信息出现两次 ——
 * 这正是这套界面原来被指出的毛病（格式在统计与信息行各出现一次）。宁可少一列，也不重复。
 */
internal fun statsOf(image: ImageItem): List<StatSpec> = buildList {
    add(StatSpec(value = image.sizeText.ifBlank { EMPTY_VALUE }, label = "大小"))
    add(StatSpec(value = image.extensionText.ifBlank { EMPTY_VALUE }, label = "格式"))
    // 尺寸是"两个数字"，与大小/格式那种"数值 + 单位"不同：见 StatSpec.compact 的说明
    add(
        StatSpec(
            value = image.dimensionText.ifBlank { EMPTY_VALUE },
            label = "尺寸",
            compact = true,
        ),
    )
}

/**
 * 一列统计。
 *
 * [compact] 表示"整体小一档、不做数字+单位分级"。尺寸列必须用它：
 * - 拆分级会让 `1920×1080` 变成 `1920`（大）+ `×1080`（小），两个维度一主一次，读起来不对称
 * - 不拆分级又用正常字号（18sp），九个字符在三列均分的约 80dp 里会被单行截断
 */
internal data class StatSpec(
    val value: String,
    val label: String,
    val compact: Boolean = false,
)

/** 缺值占位：用一个短横而不是空字符串，让「没有这项」和「排版错位」区分开 */
private const val EMPTY_VALUE = "—"

private const val SUBTITLE_SEPARATOR = " · "
private const val TITLE_MAX_LINES = 2
private const val VALUE_MAX_LINES = 2

// 4 倍发丝线 = 4dp：比 spacingXs(8) 紧一档，专用于"同一组信息内部"的行间距
internal const val TIGHT_GAP_RULE_MULTIPLIER = 4

// 设计稿 --label-w：字段区标签固定宽（改名/换字号都不该让它漂）
private val DETAIL_FIELD_LABEL_WIDTH = 64.dp
