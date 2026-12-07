// 网格排序栏（纯消费者 Composable）。
//
// 视觉对齐网页端的排序栏：
//   标签「排序」 + 三个胶囊按钮（名称/数量/时间） + 激活项主色底白字 + **只有激活项带箭头**
//   + 右侧「N 个文件夹」。
// 箭头用字形（↑/↓）而不是"同一个箭头旋转 180°"：视觉等价，且不需要 `Modifier.rotate`
// （这个 Kuikly 版本没有该 Modifier，用字形省掉一次 API 探测）。
//
// **纯消费者**：不持有业务状态、不取数据、只回调。[onSortChange] 收到的 spec 由
// [com.eightfs.lumigather.data.nextSortSpec] 算好 —— 那是个纯函数（点当前项翻转方向、
// 点其他字段用该字段默认方向），逻辑与网页端一致且可单测。

package ui.components

import androidx.compose.runtime.Composable
import com.eightfs.lumigather.data.SortField
import com.eightfs.lumigather.data.SortOrder
import com.eightfs.lumigather.data.SortSpec
import com.eightfs.lumigather.data.nextSortSpec
import com.tencent.kuikly.compose.foundation.layout.Arrangement
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import theme.AppTheme

// 三个排序项的顺序与文案（与网页端「名称 / 数量 / 时间」一致）
private val SORT_FIELDS = listOf(SortField.Name, SortField.Count, SortField.Time)

private const val LABEL_SORT = "排序"
private const val ARROW_ASC = " ↑"
private const val ARROW_DESC = " ↓"

private fun fieldLabel(field: SortField): String = when (field) {
    SortField.Name -> "名称"
    SortField.Count -> "数量"
    SortField.Time -> "时间"
}

@Composable
fun SortBar(
    field: SortField,
    order: SortOrder,
    folderCount: Int,
    onSortChange: (SortSpec) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val current = SortSpec(field, order)

    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = metrics.spacingLg, vertical = metrics.spacingXs),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(metrics.spacingXs),
    ) {
        Text(text = LABEL_SORT, color = colors.textFaint, fontSize = metrics.fontCaption)

        SORT_FIELDS.forEach { eachField ->
            val isActive = eachField == field
            AppPillButton(
                // 只有激活项显示箭头：箭头表达"当前按这个排、以及往哪排"
                text = if (isActive) {
                    fieldLabel(eachField) + if (order == SortOrder.Asc) ARROW_ASC else ARROW_DESC
                } else {
                    fieldLabel(eachField)
                },
                onClick = { onSortChange(nextSortSpec(current, eachField)) },
                // 激活项主色底、其余透明：与网页端一致的视觉层级
                variant = if (isActive) PillVariant.Primary else PillVariant.Ghost,
                size = PillSize.Compact,
            )
        }

        // 把计数推到最右：与网页端「右侧 N 个文件夹」一致
        Spacer(modifier = Modifier.weight(1f))
        if (folderCount > 0) {
            Text(
                text = "$folderCount 个文件夹",
                color = colors.textFaint,
                fontSize = metrics.fontMicro,
            )
        }
    }
}
