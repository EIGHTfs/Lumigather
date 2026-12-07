// 排序规则的测试。
//
// 这是本任务最硬的证据：没有真机也能证明逻辑对。
// 重点两条：
//   ① **缺失值恒排末尾**（不分升降）—— 若当成 0 参与比较，升序时缺失会跑到最前面
//   ② **中文按拼音序**：用「阿尔法 / 北斗 / 长离」这三个词验证。
//      判据必须是**纯中文之间**的比较：拼音序 `阿尔法(a) < 北斗(b) < 长离(c)`，
//      而码点序恰好相反（北斗 U+5317 < 长离 U+957F < 阿尔法 U+963F）——
//      所以两者结果不同，能真正区分"比较器是否生效"。
//      （用「中文名 vs 拉丁名」做判据是无效的：平台实现下它与码点序同号，两边结论一样。）

package data

import com.eightfs.lumigather.data.DEFAULT_SORT_ORDER
import com.eightfs.lumigather.data.SortField
import com.eightfs.lumigather.data.SortOrder
import com.eightfs.lumigather.data.SortSpec
import com.eightfs.lumigather.data.compareNames
import com.eightfs.lumigather.data.folderTimeText
import com.eightfs.lumigather.data.nextSortSpec
import com.eightfs.lumigather.data.sortFolders
import ui.screens.state.GridEntry
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private fun folder(name: String, count: Int = 1, mtime: Long = 1000L) =
    GridEntry.Folder(name = name, path = "/$name", count = count, mtime = mtime)

class SortingTest {

    @Test
    fun chineseNamesUsePinyinOrder() {
        // 判据选「纯中文之间」的拼音序，而不是「中文 vs 拉丁」：
        //   实测 java.text.Collator(Locale.CHINA) 对 中文 vs 拉丁 的规则是**拉丁在前**
        //   （实测「中文名 vs 拉丁名」两侧结果相反），而码点序又与其中一侧同号 —— 用它做判据区分不出，
        //   若拿这条当"Collator 是否生效"的判据，会得到错误结论（而且它与码点序恰好同号，根本区分不出）。
        //
        // 纯中文才是有区分度的判据：
        //   拼音序  阿尔法(a) < 北斗(b) < 长离(c)
        //   码点序  北斗(U+5317) < 长离(U+957F) < 阿尔法(U+963F)  ← 完全相反
        assertTrue(
            "北斗" < "阿尔法",
            "前提：码点序里 北斗 在 阿尔法 之前",
        )
        assertTrue(
            compareNames("阿尔法", "北斗") < 0,
            "拼音序：阿尔法(a) 应在 北斗(b) 之前 —— 若失败说明退化成码点序（Collator 没生效）",
        )
        assertTrue(compareNames("北斗", "长离") < 0, "拼音序：北斗(b) < 长离(c)")
        assertEquals(0, compareNames("示例3", "示例3"))
    }

    @Test
    fun nameAscendingAndDescending() {
        val items = listOf(folder("c"), folder("a"), folder("b"))

        assertEquals(
            listOf("a", "b", "c"),
            sortFolders(items, SortSpec(SortField.Name, SortOrder.Asc)).map { it.name },
        )
        assertEquals(
            listOf("c", "b", "a"),
            sortFolders(items, SortSpec(SortField.Name, SortOrder.Desc)).map { it.name },
        )
    }

    @Test
    fun countOrdersByNumber() {
        val items = listOf(folder("a", count = 5), folder("b", count = 20), folder("c", count = 1))

        assertEquals(
            listOf("c", "a", "b"),
            sortFolders(items, SortSpec(SortField.Count, SortOrder.Asc)).map { it.name },
        )
        assertEquals(
            listOf("b", "a", "c"),
            sortFolders(items, SortSpec(SortField.Count, SortOrder.Desc)).map { it.name },
        )
    }

    @Test
    fun timeOrdersByMtime() {
        val items = listOf(folder("old", mtime = 100L), folder("new", mtime = 900L), folder("mid", mtime = 500L))

        assertEquals(
            listOf("old", "mid", "new"),
            sortFolders(items, SortSpec(SortField.Time, SortOrder.Asc)).map { it.name },
        )
        assertEquals(
            listOf("new", "mid", "old"),
            sortFolders(items, SortSpec(SortField.Time, SortOrder.Desc)).map { it.name },
        )
    }

    @Test
    fun timeOrderMatchesTheTextUsersActuallySee() {
        // 「肉眼核对时间排序」的机器化版本：
        // 卡片显示的是 `yyyy-MM-dd HH:mm`，这个格式是**字典序友好**的（年月日时分的字符串序 == 时间序），
        // 所以"卡片上的文本是否单调"可以直接用字符串比较来判断，不需要真的看屏幕。
        val older = folder("older", mtime = 1_700_000_000_000L)   // 2023-11-15
        val middle = folder("middle", mtime = 1_758_000_000_000L) // 2025-09-15
        val newer = folder("newer", mtime = 1_790_000_000_000L)   // 2026-09-22

        val descending = sortFolders(listOf(older, middle, newer), SortSpec(SortField.Time, SortOrder.Desc))
        val descendingTexts = descending.map { folderTimeText(it.mtime) }

        assertEquals(
            listOf("newer", "middle", "older"),
            descending.map { it.name },
            "时间降序 = 新的在前",
        )
        assertEquals(
            descendingTexts.sortedDescending(),
            descendingTexts,
            "用户看到的文本必须随时间单调递减：$descendingTexts",
        )

        val ascending = sortFolders(listOf(older, middle, newer), SortSpec(SortField.Time, SortOrder.Asc))
        val ascendingTexts = ascending.map { folderTimeText(it.mtime) }

        assertEquals(listOf("older", "middle", "newer"), ascending.map { it.name }, "时间升序 = 旧的在前")
        assertEquals(
            ascendingTexts.sorted(),
            ascendingTexts,
            "升序时文本必须单调递增：$ascendingTexts",
        )
    }

    @Test
    fun missingValuesAlwaysGoLastRegardlessOfDirection() {
        // 未知张数用负数表示（界面显示「目录」）
        val items = listOf(folder("unknown", count = -1), folder("ten", count = 10), folder("one", count = 1))

        val ascending = sortFolders(items, SortSpec(SortField.Count, SortOrder.Asc)).map { it.name }
        val descending = sortFolders(items, SortSpec(SortField.Count, SortOrder.Desc)).map { it.name }

        assertEquals("unknown", ascending.last(), "升序时缺失也必须排末尾（不能当成 0 跑到最前）")
        assertEquals("unknown", descending.last(), "降序时缺失同样在末尾")
        assertEquals(listOf("one", "ten"), ascending.dropLast(1))
        assertEquals(listOf("ten", "one"), descending.dropLast(1))
    }

    @Test
    fun missingTimesGoLast() {
        // mtime = 0 表示没拿到时间
        val items = listOf(folder("noTime", mtime = 0L), folder("t100", mtime = 100L))

        assertEquals(listOf("t100", "noTime"), sortFolders(items, SortSpec(SortField.Time, SortOrder.Asc)).map { it.name })
        assertEquals(listOf("t100", "noTime"), sortFolders(items, SortSpec(SortField.Time, SortOrder.Desc)).map { it.name })
    }

    @Test
    fun twoMissingItemsFallBackToNameOrder() {
        val items = listOf(folder("z", count = -1), folder("a", count = -1))

        assertEquals(
            listOf("a", "z"),
            sortFolders(items, SortSpec(SortField.Count, SortOrder.Desc)).map { it.name },
            "两个都缺失时按名称升序（方向不影响 tie-break）",
        )
    }

    @Test
    fun tiesBreakByNameAscendingRegardlessOfDirection() {
        val items = listOf(folder("b", count = 3), folder("a", count = 3), folder("c", count = 3))

        val ascending = sortFolders(items, SortSpec(SortField.Count, SortOrder.Asc)).map { it.name }
        val descending = sortFolders(items, SortSpec(SortField.Count, SortOrder.Desc)).map { it.name }

        assertEquals(listOf("a", "b", "c"), ascending, "主键相等时按名称升序")
        assertEquals(listOf("a", "b", "c"), descending, "方向只作用于主键，平局仍按名称升序")
    }

    @Test
    fun returnsNewListAndKeepsInputUntouched() {
        val original = listOf(folder("c"), folder("a"), folder("b"))
        val snapshot = original.map { it.name }

        val sorted = sortFolders(original, SortSpec(SortField.Name, SortOrder.Asc))

        assertEquals(snapshot, original.map { it.name }, "入参不能被改动")
        assertEquals(listOf("a", "b", "c"), sorted.map { it.name })
        assertTrue(sorted !== original, "必须返回新列表")
    }

    @Test
    fun emptyAndSingleItemAreSafe() {
        assertEquals(emptyList(), sortFolders(emptyList(), SortSpec(SortField.Name, SortOrder.Asc)))
        val single = listOf(folder("only"))
        assertEquals(listOf("only"), sortFolders(single, SortSpec(SortField.Time, SortOrder.Desc)).map { it.name })
    }

    @Test
    fun clickingCurrentFieldFlipsOrderOthersUseDefault() {
        val nameAsc = SortSpec(SortField.Name, SortOrder.Asc)

        // 点当前字段 → 翻转
        assertEquals(SortSpec(SortField.Name, SortOrder.Desc), nextSortSpec(nameAsc, SortField.Name))
        assertEquals(SortSpec(SortField.Name, SortOrder.Asc), nextSortSpec(
            SortSpec(SortField.Name, SortOrder.Desc), SortField.Name,
        ))

        // 点别的字段 → 用该字段默认方向（数量/时间默认降序），不沿用当前方向
        assertEquals(SortSpec(SortField.Count, SortOrder.Desc), nextSortSpec(nameAsc, SortField.Count))
        assertEquals(SortSpec(SortField.Time, SortOrder.Desc), nextSortSpec(nameAsc, SortField.Time))
        assertEquals(SortOrder.Asc, DEFAULT_SORT_ORDER.getValue(SortField.Name))
        assertEquals(SortOrder.Desc, DEFAULT_SORT_ORDER.getValue(SortField.Count))
        assertEquals(SortOrder.Desc, DEFAULT_SORT_ORDER.getValue(SortField.Time))
    }
}
