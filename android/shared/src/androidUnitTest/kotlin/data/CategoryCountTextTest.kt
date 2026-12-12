// 分类张数文案的测试。
//
// 核心判据：**没统计出来就不能报 0**。

package data

import com.eightfs.lumigather.data.CountState
import ui.components.categoryImageCountText
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse

class CategoryCountTextTest {

    @Test
    fun unknownStateShowsDashInsteadOfZero() {
        val text = categoryImageCountText(imageCount = 0, countState = CountState.UNKNOWN)

        assertEquals("— 张", text)
        assertFalse(text.contains('0'), "未统计时不能出现 0，否则会被读成「真的没有图」")
    }

    @Test
    fun readyStateShowsThousandsSeparatedCount() {
        // 千分位复用现成格式化函数，不另写一份
        assertEquals("1,262 张", categoryImageCountText(imageCount = 1262, countState = CountState.READY))
        assertEquals("0 张", categoryImageCountText(imageCount = 0, countState = CountState.READY))
        assertEquals("854 张", categoryImageCountText(imageCount = 854, countState = CountState.READY))
    }

    @Test
    fun negativeCountUnderReadyAlsoFallsBack() {
        // 服务端异常数据：状态说 READY 但值是负数，同样不能硬报
        assertEquals("— 张", categoryImageCountText(imageCount = -1, countState = CountState.READY))
    }

    @Test
    fun loadingAndFailedHaveTheirOwnText() {
        assertEquals("统计中", categoryImageCountText(imageCount = 0, countState = CountState.LOADING))
        assertEquals("统计失败", categoryImageCountText(imageCount = 0, countState = CountState.FAILED))
    }
}
