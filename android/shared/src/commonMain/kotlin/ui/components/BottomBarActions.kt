// 底部栏的动作按钮：注册什么画什么。
//
// 声明式的意义在于"加动作不碰布局"：新增一个动作只需改这个枚举、下面的注册列表、
// 以及 [BottomBarActionButton] 的 when 分支，调用方的布局代码一行不用动。

package ui.components

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.ui.graphics.Color

/** 底部栏支持的动作。当前只有设置 —— 没有需求的动作不注册。 */
enum class BottomBarActionKind { Settings }

/** 已注册的动作，按顺序渲染。 */
val REGISTERED_BOTTOM_BAR_ACTIONS: List<BottomBarActionKind> = listOf(BottomBarActionKind.Settings)

/**
 * 渲染单个动作按钮。
 *
 * 新动作在这里补一个分支：图标与回调都由动作自己决定，宿主不需要知道有几个动作。
 */
@Composable
fun BottomBarActionButton(
    kind: BottomBarActionKind,
    color: Color,
    onOpenSettings: () -> Unit,
) {
    when (kind) {
        BottomBarActionKind.Settings -> AppIconButton(onClick = onOpenSettings) {
            SettingsIcon(color = color)
        }
    }
}
