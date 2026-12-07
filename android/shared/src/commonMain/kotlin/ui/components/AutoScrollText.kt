// 单行文字自动滚动（长名称循环滚动：滚到末尾 → 停一下 → 跳回开头 → 继续）。
//
// 做成独立组件而不是写死在文件夹卡里：任何"一行放不下但要看完"的文字都能用
// （文件夹名、长路径、以后的标签/标题）。
//
// 两个关键实现约束：
//  1. **`weight(1f)` 必须由调用方加在 `modifier` 上（即加在 LazyRow 上），不能加在内部 Text 上。**
//     加在 Text 上会把文字压到容器宽度，它就永远不"溢出"，也就永远不滚。
//  2. 自动滚动与用户手动滑动**共用同一个 LazyListState**，所以不需要两套状态；
//     代价是必须给用户让路 —— 用 `isScrollInProgress` 判断，用户一滑就暂停。
//
// 跳回开头用 `scrollToItem(0)`（直接跳，不做平滑绕回）：两步之间没有"空白滑过"的观感，
// 这是这个交互惯用的做法。

package ui.components

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import com.eightfs.lumigather.data.autoScrollStepDp
import com.eightfs.lumigather.data.isLayoutMeasured
import com.eightfs.lumigather.data.shouldPauseAutoScroll
import com.tencent.kuikly.compose.foundation.gestures.scrollBy
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.foundation.lazy.LazyRow
import com.tencent.kuikly.compose.foundation.lazy.rememberLazyListState
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.graphics.Color
import com.tencent.kuikly.compose.ui.text.style.TextOverflow
import com.tencent.kuikly.compose.ui.unit.TextUnit
import kotlinx.coroutines.delay
import ui.screens.HomeLayout

/**
 * 单行自动滚动文字。
 *
 * @param text 要显示的文字；变化时旧的滚动循环会被取消（`LaunchedEffect` 以 text 为 key）
 * @param modifier **调用方在这里传 `weight(1f)`**，不要包一层容器再传
 * @param color 文字颜色
 * @param fontSize 字号
 */
@Composable
fun AutoScrollText(
    text: String,
    color: Color,
    fontSize: TextUnit,
    modifier: Modifier = Modifier,
) {
    val scrollState = rememberLazyListState()

    LaunchedEffect(text) {
        // key 含 text：文本变了就重启循环，否则旧循环还在按旧宽度滚（泄漏 + 错位）
        if (text.isEmpty()) return@LaunchedEffect

        val stepDp = autoScrollStepDp(
            speedDpPerSecond = HomeLayout.AUTO_SCROLL_SPEED_DP_PER_SECOND,
            frameIntervalMs = HomeLayout.AUTO_SCROLL_FRAME_MS,
        )
        if (stepDp <= 0f) return@LaunchedEffect

        while (true) {
            // 用户正在滑、或者没有内容 → 让路。600ms 后再看一次，够手指滑完一小段。
            if (shouldPauseAutoScroll(scrollState.isScrollInProgress, text.isNotEmpty(), enabled = true)) {
                delay(HomeLayout.AUTO_SCROLL_USER_PAUSE_MS)
                continue
            }

            if (scrollState.canScrollForward) {
                // 每帧走一小步：不用动画 API，靠帧间隔本身形成连续滑动，也不会与用户拖动抢同一套动画
                scrollState.scrollBy(stepDp)
                delay(HomeLayout.AUTO_SCROLL_FRAME_MS)
            } else {
                // 首帧还没测量完时 `canScrollForward` 也是 false，与"真的滚到底"无法区分 ——
                // 不区分就会在开局空转一个 STAY 周期（真机表现：进页面后第一秒不滚）。
                // totalItemsCount == 0 表示布局尚未完成 → 让出一帧再看，不消耗停留时间。
                if (!isLayoutMeasured(scrollState.layoutInfo.totalItemsCount)) {
                    delay(HomeLayout.AUTO_SCROLL_FRAME_MS)
                    continue
                }
                // 布局已完成且不能向前滚 = 真的到末尾（或本来就不溢出）：停一会儿再跳回开头
                delay(HomeLayout.AUTO_SCROLL_STAY_MS)
                scrollState.scrollToItem(0)
                delay(HomeLayout.AUTO_SCROLL_FRAME_MS)
            }
        }
    }

    LazyRow(
        state = scrollState,
        // modifier 里可以是 weight(1f)（由调用方给），也可以什么都不给
        modifier = modifier,
    ) {
        item {
            Text(
                text = text,
                color = color,
                fontSize = fontSize,
                // 单行且不省略：省略了就永远看不出被截掉的部分，滚动也就没意义
                maxLines = 1,
                overflow = TextOverflow.Visible,
            )
        }
    }
}
