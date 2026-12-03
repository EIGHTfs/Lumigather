// 点击 / 长按的组合手势（两处以上要用，收成一处）。
//
// 为什么必须是 `combinedClickable`：Kuikly 的 `Clickable.kt` 里只有它把 `onLongClick`
// 接到了 `detectTapGestures(onLongPress)`；`Modifier.clickable` 没有长按参数，
// 而 `pointerInput { detectTapGestures(...) }` 虽然底层存在，直接用会丢掉 clickable 的
// indication 与无障碍节点上的"长按"动作。
//
// 为什么按需升级：`combinedClickable` 带 `@ExperimentalFoundationApi`。没有长按的调用方
// 继续走稳定的 `clickable`，把实验面收窄到真正需要长按的那几类行/卡片。

package ui.components

import com.tencent.kuikly.compose.foundation.ExperimentalFoundationApi
import com.tencent.kuikly.compose.foundation.clickable
import com.tencent.kuikly.compose.foundation.combinedClickable
import com.tencent.kuikly.compose.ui.Modifier

@OptIn(ExperimentalFoundationApi::class)
internal fun clickGestureModifier(
    onClick: (() -> Unit)?,
    onLongClick: (() -> Unit)?,
    enabled: Boolean = true,
): Modifier = when {
    onLongClick == null && onClick == null -> Modifier
    onLongClick == null -> Modifier.clickable(enabled = enabled, onClick = onClick ?: {})
    else -> Modifier.combinedClickable(
        enabled = enabled,
        onClick = onClick ?: {},
        onLongClick = onLongClick,
    )
}
