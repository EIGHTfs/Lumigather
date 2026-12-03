// 底部弹层统一外壳。
//
// 为什么要包一层：底层弹层组件有三个默认值不适合这个应用，而它被三处用（登录、改密码、分类编辑）。
// 三处各写一遍参数，迟早会有一处漏掉 —— 手感不一致比样式不一致更明显。
//
// 三个默认值的处理：
// 1. **圆角**：底层组件内部是 `Surface(modifier = modifier...fillMaxWidth(), color = ...)`，
//    没有暴露 shape 参数，Surface 自身默认直角。这里在传入的 modifier 上先 clip：
//    绘制顺序上 clip 位于 Surface 背景之前，能把整块背景裁成"只有上面两角是圆的"。
// 2. **拖拽**：底层已完整实现（横向不参与、纵向拖动 + 阈值判定 + 回弹动画），
//    但默认是关闭的。这里打开，并把阈值调到 0.4（见下面的常量说明）。
// 3. **底色**：三处都用同一个表面色，不再各自传 containerColor。

package ui.components

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.layout.ColumnScope
import com.tencent.kuikly.compose.foundation.shape.RoundedCornerShape
import com.tencent.kuikly.compose.material3.ModalBottomSheet
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.draw.clip
import theme.AppTheme

/**
 * 下拉关闭阈值：占弹层高度的比例。
 *
 * 底层实现只按**距离**判定（没有速度判据），所以这个数直接决定手感：
 * - 0.25（默认）太灵敏：内容高的弹层随手一划就没了
 * - 0.5 太沉：要拖掉半个屏幕才关
 * - 0.4 是折中：有明显下拉意图才关，误触后松手会回弹
 */
private const val SHEET_DISMISS_THRESHOLD = 0.4f

@Composable
fun AppBottomSheet(
    visible: Boolean,
    onDismissRequest: () -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    // 只圆上面两角：底部贴合屏幕边缘，圆了会露出背景
    val sheetShape = RoundedCornerShape(
        topStart = metrics.radiusSheet,
        topEnd = metrics.radiusSheet,
    )

    ModalBottomSheet(
        visible = visible,
        onDismissRequest = onDismissRequest,
        modifier = modifier.clip(sheetShape),
        containerColor = colors.surface,
        dismissOnDrag = true,
        dismissThreshold = SHEET_DISMISS_THRESHOLD,
    ) {
        content()
    }
}
