package ui.screens

import org.junit.Assert.assertEquals
import org.junit.Test

// 手势方向判定的边界：它决定"斜向滑动到底滚页面还是开侧栏"，判错就是误操作。
// 项目没有 Compose UI 测试环境（手势本身跑不起来），所以把决策抽成纯函数钉在这里。
class DragAxisTest {

    private val touchSlop = 8f

    @Test
    fun belowSlopStaysUndecided() {
        // 两轴都没够到 slop：还没到能判定的时候，不能提前锁定
        assertEquals(DragAxis.Undecided, decideDragAxis(3f, 5f, touchSlop))
        assertEquals(DragAxis.Undecided, decideDragAxis(0f, 0f, touchSlop))
    }

    @Test
    fun verticalWinsWhenVerticalDistanceLarger() {
        // 上下量大 → 交给网格滚动，侧栏不响应
        assertEquals(DragAxis.Vertical, decideDragAxis(2f, 20f, touchSlop))
        // 斜向但上下占优（用户场景：手指略微偏斜地上下滑）
        assertEquals(DragAxis.Vertical, decideDragAxis(6f, 12f, touchSlop))
    }

    @Test
    fun horizontalWinsWhenHorizontalDistanceLarger() {
        // 左右量大 → 侧栏跟手，网格不响应
        assertEquals(DragAxis.Horizontal, decideDragAxis(20f, 2f, touchSlop))
        assertEquals(DragAxis.Horizontal, decideDragAxis(12f, 6f, touchSlop))
    }

    @Test
    fun exactTieGoesToVertical() {
        // 严格 45°：浏览图片是主行为，侧栏是辅助操作，不确定时优先保证滚动顺畅
        assertEquals(DragAxis.Vertical, decideDragAxis(10f, 10f, touchSlop))
        assertEquals(DragAxis.Vertical, decideDragAxis(-10f, 10f, touchSlop))
        assertEquals(DragAxis.Vertical, decideDragAxis(10f, -10f, touchSlop))
    }

    @Test
    fun negativeDirectionIsJudgedByMagnitude() {
        // 上滑（dy 为负）与左滑（dx 为负）都要按绝对值判，不能只看正方向
        assertEquals(DragAxis.Vertical, decideDragAxis(2f, -20f, touchSlop))
        assertEquals(DragAxis.Horizontal, decideDragAxis(-20f, 2f, touchSlop))
    }

    @Test
    fun exactlyAtSlopCounts() {
        // 正好等于 slop 就该判定（>= 而非 >），否则临界值会一直卡在未定状态
        assertEquals(DragAxis.Vertical, decideDragAxis(0f, touchSlop, touchSlop))
        assertEquals(DragAxis.Horizontal, decideDragAxis(touchSlop, 0f, touchSlop))
    }
}
