// 分类编辑弹层：改「显示名 + 颜色」。
//
// 范围只有这两项：不做新增分类、不做删除、不动目录映射；`name`（内部标识）永不改，
// 因为 `directories[].category` 指向它，改了所有目录都会失联 —— 所以这里连输入框都不给 name。
//
// 视觉照参考实现的弹层规范（拖拽手柄 / 标题边缘对齐 / 分组卡内不画分隔线）映射到本项目令牌：
//   手柄 36×4 → spacingLg(24) × 1.5 宽、thicknessRule(1) × 4 高，颜色 textFaint + alpha 0.35
//   标题左右留白 → spacingLg(24)（参考是 20；本项目令牌粒度是 8/12/16/24，取最接近的 24）
//   分组卡 → 卡片容器 + radiusMd，组内行之间靠留白分组，不画分隔线
//
// 颜色选择用**预设色板**：Kuikly 没有系统取色器，而这些色值是服务端配置里真实在用的
// 分类颜色（与网页版一致）—— 它们是**数据**不是样式令牌，因此集中成一处常量，不散落在 UI 里。

package ui.screens.sidebar

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.clickable
import com.tencent.kuikly.compose.foundation.layout.Arrangement
import com.tencent.kuikly.compose.foundation.layout.aspectRatio
import com.tencent.kuikly.compose.foundation.layout.Box
import com.tencent.kuikly.compose.foundation.layout.Column
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.foundation.layout.width
import com.tencent.kuikly.compose.foundation.shape.CircleShape
import com.tencent.kuikly.compose.foundation.shape.RoundedCornerShape
import com.tencent.kuikly.compose.foundation.text.BasicTextField
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.draw.clip
import com.tencent.kuikly.compose.ui.graphics.SolidColor
import com.tencent.kuikly.compose.ui.text.TextStyle
import com.tencent.kuikly.compose.ui.text.style.TextOverflow
import theme.AppTheme
import ui.blocks.colorFromHex
import ui.components.AppBottomSheet
import ui.components.AppPillButton
import ui.components.PillSize
import ui.components.PillVariant
import ui.screens.state.CategoryEditUiState

/**
 * 预设色板：**服务端配置里真实在用的 8 个分类颜色**（与网页版配色一致）。
 *
 * 这是数据不是样式令牌 —— 所以它们是字符串色值而不是主题 token；
 * 但必须集中在这一个常量里，不许散落到 UI 各处。
 */
private val PRESET_CATEGORY_COLORS = listOf(
    "#c084fc",
    "#4ade80",
    "#f472b6",
    "#60a5fa",
    "#fbbf24",
    "#fb923c",
    "#38bdf8",
    "#34d399",
)

// 色块间距 = 4 倍发丝线（4dp）：要一行铺满 8 个，间距只能取最紧的一档
private const val SWATCH_GAP_RULE_MULTIPLIER = 4

// 拖拽手柄：宽度取 spacingLg 的 1.5 倍（=36），高度取 4 倍发丝线（=4）
private const val HANDLE_WIDTH_RATIO = 1.5f
private const val HANDLE_HEIGHT_RULE_MULTIPLIER = 4

// 手柄与色块的透明度：参考实现是 onSurfaceVariant alpha 0.35
private const val HANDLE_ALPHA = 0.35f

@Composable
fun CategoryEditSheet(
    visible: Boolean,
    title: String,
    label: String,
    selectedColor: String,
    state: CategoryEditUiState,
    onLabelChange: (String) -> Unit,
    onColorSelect: (String) -> Unit,
    onSave: () -> Unit,
    onDismiss: () -> Unit,
) {
    if (!visible) return

    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val isSubmitting = state is CategoryEditUiState.Submitting
    val isDone = state is CategoryEditUiState.Done

    AppBottomSheet(
        visible = visible,
        onDismissRequest = onDismiss,
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            SheetDragHandle(onDismiss = onDismiss)

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = metrics.spacingLg)
                    .padding(bottom = metrics.spacingLg),
                // 留白比内容型弹层更松：弹层从底边升起，标题/表单/按钮之间要能看出分段
                verticalArrangement = Arrangement.spacedBy(metrics.spacingLg),
            ) {
                // 标题 = 分类当前显示名：改名前先让用户确认在改哪一个
                Text(
                    text = title,
                    color = colors.textPrimary,
                    fontSize = metrics.fontTitle,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )

                // 分组卡：组内两行（显示名 / 颜色）靠留白分组，不画分隔线
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(metrics.radiusMd))
                        .background(colors.container),
                ) {
                    LabelRow(
                        label = label,
                        enabled = !isSubmitting && !isDone,
                        onLabelChange = onLabelChange,
                    )
                    ColorRow(
                        selectedColor = selectedColor,
                        enabled = !isSubmitting && !isDone,
                        onColorSelect = onColorSelect,
                    )
                }

                when (state) {
                    is CategoryEditUiState.Failed -> Text(
                        text = "⚠ ${state.message}",
                        color = colors.textPrimary,
                        fontSize = metrics.fontMicro,
                    )
                    CategoryEditUiState.Done -> Text(
                        text = "已保存",
                        color = colors.textSecondary,
                        fontSize = metrics.fontMicro,
                    )
                    else -> Unit
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(metrics.spacingSm),
                ) {
                    AppPillButton(
                        text = if (isDone) "完成" else "取消",
                        onClick = onDismiss,
                        modifier = Modifier.weight(1f),
                        variant = PillVariant.Ghost,
                        size = PillSize.Compact,
                    )
                    if (!isDone) {
                        AppPillButton(
                            text = if (isSubmitting) "保存中…" else "保存",
                            onClick = onSave,
                            modifier = Modifier.weight(1f),
                            size = PillSize.Compact,
                            // 保存中禁用：配置是整体替换，连点会产生两次"整表覆盖"
                            enabled = !isSubmitting,
                        )
                    }
                }
            }
        }
    }
}

/** 拖拽手柄：一根 36×4 的圆头短棒，点它也能关（参考实现给了 48 高的命中区）。 */
@Composable
private fun SheetDragHandle(onDismiss: () -> Unit) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = metrics.spacingXs, bottom = metrics.spacingSm)
            .clickable(onClick = onDismiss),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .width(metrics.spacingLg * HANDLE_WIDTH_RATIO)
                .height(metrics.thicknessRule * HANDLE_HEIGHT_RULE_MULTIPLIER)
                .clip(CircleShape)
                .background(colors.textFaint.copy(alpha = HANDLE_ALPHA)),
        )
    }
}

/** 显示名一行：左边固定标签、右边输入框（与详情信息行的"标签左、值右"一致）。 */
@Composable
private fun LabelRow(label: String, enabled: Boolean, onLabelChange: (String) -> Unit) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = metrics.spacingSm, vertical = metrics.spacingSm),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(metrics.spacingSm),
    ) {
        Text(text = "显示名", color = colors.textFaint, fontSize = metrics.fontSubtitle)
        BasicTextField(
            value = label,
            onValueChange = onLabelChange,
            modifier = Modifier.weight(1f),
            enabled = enabled,
            singleLine = true,
            textStyle = TextStyle(color = colors.textPrimary, fontSize = metrics.fontSubtitle),
            cursorBrush = SolidColor(colors.primary),
        )
    }
}

/** 颜色一行：标签 + 预设色块网格（当前色打勾）。 */
@Composable
private fun ColorRow(selectedColor: String, enabled: Boolean, onColorSelect: (String) -> Unit) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Column(
        modifier = Modifier.fillMaxWidth().padding(horizontal = metrics.spacingSm, vertical = metrics.spacingSm),
        verticalArrangement = Arrangement.spacedBy(metrics.spacingXs),
    ) {
        Text(text = "颜色", color = colors.textFaint, fontSize = metrics.fontSubtitle)
        // 一行铺满：8 个色块按可用宽度均分（weight + 等比高度），单块比固定小方块明显更大更好点。
        // 间距用 4 倍发丝线（比最小间距档更紧）：间距一大，每块就被压到 30dp 以下。
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(metrics.thicknessRule * SWATCH_GAP_RULE_MULTIPLIER),
        ) {
            PRESET_CATEGORY_COLORS.forEach { colorHex ->
                val isSelected = colorHex.equals(selectedColor, ignoreCase = true)
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .aspectRatio(1f)
                        .clip(CircleShape)
                        .background(colorFromHex(colorHex, colors.textFaint))
                        .then(if (enabled) Modifier.clickable { onColorSelect(colorHex) } else Modifier),
                    contentAlignment = Alignment.Center,
                ) {
                    // 选中打勾：色块上没有文字，勾是唯一能表达"当前用的是这个"的标记
                    if (isSelected) {
                        Text(
                            text = GLYPH_CHECKED,
                            color = colors.surface,
                            fontSize = metrics.fontCaption,
                        )
                    }
                }
            }
        }
    }
}

// 选中标记：不引图标库，用字符
private const val GLYPH_CHECKED = "✓"
