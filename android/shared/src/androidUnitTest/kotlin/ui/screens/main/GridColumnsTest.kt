// 网格列数自适应规则的测试。
//
// 规则只有一条：按可用宽度算列数、并 clamp 在 [2, 3]。
// 这条规则决定了"手机上每格多宽"，写错了肉眼要盯很久才发现，所以把跳变点钉死。
//
// **跳变点在 600dp，不是 500dp**：
//   columnsForWidth = (width / 200).toInt().coerceIn(2, 3)
//   500 / 200 = 2.5 → toInt = 2 → 2 列
//   600 / 200 = 3.0 → toInt = 3 → 3 列
// （最初口头估算的"499.9/500 是跳变点"是算错了，这里按实际公式断言。）

package ui.screens.main

import ui.screens.HomeLayout
import kotlin.test.Test
import kotlin.test.assertEquals

class GridColumnsTest {

    @Test
    fun phonePortraitUsesTwoColumns() {
        assertEquals(2, HomeLayout.columnsForWidth(360f), "360dp 手机竖屏：三列每格只有 ~104dp，太窄")
    }

    @Test
    fun commonPhoneWidthsStayTwoColumns() {
        assertEquals(2, HomeLayout.columnsForWidth(430f))
        assertEquals(2, HomeLayout.columnsForWidth(499.9f))
        // 500 仍是 2 列 —— 500/200=2.5 向下取整是 2，这里不是跳变点
        assertEquals(2, HomeLayout.columnsForWidth(500f))
    }

    @Test
    fun tabletWidthsUseThreeColumns() {
        assertEquals(3, HomeLayout.columnsForWidth(600f), "600dp 起三列：200×3 刚好铺满")
        assertEquals(3, HomeLayout.columnsForWidth(800f), "800dp 平板仍是三列（上限锁 3）")
        assertEquals(3, HomeLayout.columnsForWidth(1280f), "1280dp 横屏也不超过三列")
    }

    @Test
    fun breakpointIsAtSixHundred() {
        assertEquals(2, HomeLayout.columnsForWidth(599.9f), "599.9 仍是 2 列")
        assertEquals(3, HomeLayout.columnsForWidth(600f), "600 起跳 3 列")
    }

    @Test
    fun degenerateWidthsFallBackToMinimum() {
        // 宽度还没测出来（0）或异常负值时按下限，绝不返回 0 列（0 列会让网格什么都不渲染）
        assertEquals(2, HomeLayout.columnsForWidth(0f))
        assertEquals(2, HomeLayout.columnsForWidth(-100f))
        assertEquals(2, HomeLayout.columnsForWidth(50f), "极窄也保底 2 列")
        assertEquals(3, HomeLayout.columnsForWidth(3000f), "极宽也封顶 3 列")
    }
}
