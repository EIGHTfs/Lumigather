// 文字自动滚动的度量规则测试。
//
// 滚动效果本身没有设备验不了，但"该不该滚 / 每帧走多远 / 何时算到头 / 何时该让路"
// 都是确定判断，可以钉死。这是这部分唯一可机器验证的核心。

package data

import com.eightfs.lumigather.data.autoScrollStepDp
import com.eightfs.lumigather.data.hasReachedScrollEnd
import com.eightfs.lumigather.data.isLayoutMeasured
import com.eightfs.lumigather.data.overflowsContainer
import com.eightfs.lumigather.data.shouldPauseAutoScroll
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AutoScrollMetricsTest {

    @Test
    fun stepIsSpeedTimesFrame() {
        // 24dp/s × 16ms = 0.384dp/帧（60fps 下视觉连续）
        assertEquals(0.384f, autoScrollStepDp(24f, 16L), 0.0001f)
        assertEquals(0.48f, autoScrollStepDp(30f, 16L), 0.0001f)
    }

    @Test
    fun zeroSpeedOrZeroFrameGivesNoStep() {
        assertEquals(0f, autoScrollStepDp(0f, 16L), "速度为 0 不能滚")
        assertEquals(0f, autoScrollStepDp(-5f, 16L))
        assertEquals(0f, autoScrollStepDp(24f, 0L), "帧时长为 0 会除出无穷步长，必须挡掉")
    }

    @Test
    fun overflowDecidesWhetherToScroll() {
        assertTrue(overflowsContainer(contentWidthDp = 200f, containerWidthDp = 100f))
        assertFalse(overflowsContainer(100f, 100f), "正好等宽时没有位移空间，滚起来只会露白")
        assertFalse(overflowsContainer(100.3f, 100f), "浮点测量误差内不算溢出（容差 0.5dp）")
        assertTrue(overflowsContainer(101f, 100f))
    }

    @Test
    fun endIsReachedAtOverflowDistance() {
        assertTrue(hasReachedScrollEnd(scrolledDp = 100f, overflowDp = 100f))
        assertFalse(hasReachedScrollEnd(scrolledDp = 99f, overflowDp = 100f))
        assertTrue(hasReachedScrollEnd(scrolledDp = 99.6f, overflowDp = 100f), "末尾 0.4dp 内即算到头（不追 0.4dp）")
    }

    @Test
    fun layoutReadinessIsDistinguishedFromScrolledToEnd() {
        // 首帧 layoutInfo 是初始值（totalItemsCount = 0），此时 canScrollForward 也是 false ——
        // 必须能区分"还没测量"与"真到底"，否则开局会空转一个停留周期。
        assertFalse(isLayoutMeasured(0), "totalItemsCount = 0 → 布局未完成，不能当成到末尾")
        assertTrue(isLayoutMeasured(1), "本组件的 LazyRow 恒为 1 个条目，测量完成后就是 1")
        assertTrue(isLayoutMeasured(5))
    }

    @Test
    fun pausesForUserScrollOrWhenNothingToShow() {
        assertFalse(shouldPauseAutoScroll(isUserScrolling = false, hasContent = true, enabled = true), "正常应滚动")
        assertTrue(shouldPauseAutoScroll(isUserScrolling = true, hasContent = true, enabled = true), "用户手动滑 → 让路")
        assertTrue(shouldPauseAutoScroll(isUserScrolling = false, hasContent = false, enabled = true), "没内容不滚")
        assertTrue(shouldPauseAutoScroll(isUserScrolling = false, hasContent = true, enabled = false), "功能关掉不滚")
    }
}
