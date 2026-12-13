// 排序性能的门禁测试。
//
// 为什么要这个：这一轮真机卡死（133 个文件夹层滑动卡）的根因是
// `java.text.Collator.getInstance()` 在**每次比较**里被调用 —— 133 个元素 ≈ 940 次比较，
// 实测单次排序约 94ms；而 `gridEntries` 是派生属性，界面重组就重算，于是滑动时每帧 94ms。
//
// 所以这里不验"逻辑对不对"（SortingTest 已经验了），只验**构造次数**：
//   一次排序只建一个比较器 —— 这是最硬的证据，与机器快慢无关。
//
// 刻意不验时间：时间断言在共享环境（CI / NAS）上会因 CPU 被抢占而假失败，
// 实测负载 3.4 时 30ms 的断言必挂、单独跑又过 —— 这种噪音每次都要人工分辨真伪，
// 而次数判据已经能完整覆盖那个 bug（修复前 940 次 vs 修复后 1 次）。

package data

import com.eightfs.lumigather.data.SortField
import com.eightfs.lumigather.data.SortOrder
import com.eightfs.lumigather.data.SortSpec
import com.eightfs.lumigather.data.createNameComparator
import com.eightfs.lumigather.data.sortFolders
import ui.screens.state.GridEntry
import kotlin.test.Test
import kotlin.test.assertEquals

private fun manyFolders(count: Int): List<GridEntry.Folder> =
    (0 until count).map { index ->
        // 名字带中文，确保真的走 Collator 而不是被短路径祝过
        GridEntry.Folder(name = "角色$index", path = "角色$index", count = index, mtime = 1000L + index)
    }

class SortingPerformanceTest {

    @Test
    fun oneSortBuildsExactlyOneComparator() {
        var createdComparators = 0
        val countingFactory: () -> Comparator<String> = {
            createdComparators += 1
            createNameComparator()
        }

        val items = manyFolders(133)
        sortFolders(items, SortSpec(SortField.Name, SortOrder.Asc), countingFactory)

        // 133 个元素 ≈ 940 次比较：修复前会是 940 次，修复后必须是 1 次
        assertEquals(1, createdComparators, "一次排序只能构造一个比较器，实际：$createdComparators")
    }

    @Test
    fun repeatedSortsInOneFrameCostOneComparatorEach() {
        var createdComparators = 0
        val countingFactory: () -> Comparator<String> = {
            createdComparators += 1
            createNameComparator()
        }
        val items = manyFolders(133)

        // 模拟"同一帧里 SortBar 与网格各算一次"：两次排序 = 两个比较器（不是 1880 个）
        repeat(2) { sortFolders(items, SortSpec(SortField.Time, SortOrder.Desc), countingFactory) }

        assertEquals(2, createdComparators)
    }

    @Test
    fun emptyAndSingleItemDoNotBuildComparator() {
        var createdComparators = 0
        val countingFactory: () -> Comparator<String> = {
            createdComparators += 1
            createNameComparator()
        }

        sortFolders(emptyList(), SortSpec(SortField.Name, SortOrder.Asc), countingFactory)
        sortFolders(manyFolders(1), SortSpec(SortField.Name, SortOrder.Asc), countingFactory)

        // 0/1 个元素没有比较的必要，不该付出构造比较器的代价
        assertEquals(0, createdComparators)
    }
}
