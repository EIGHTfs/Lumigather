// 分组折叠状态的纯逻辑测试。

package data

import com.eightfs.lumigather.data.toggleCollapsedGroup
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class GroupCollapseTest {

    @Test
    fun collapseAddsAndExpandRemoves() {
        val collapsed = toggleCollapsedGroup(emptySet(), "folder-a")
        assertEquals(setOf("folder-a"), collapsed)

        val expanded = toggleCollapsedGroup(collapsed, "folder-a")
        assertTrue(expanded.isEmpty(), "同一个分组再切一次应回到展开")
    }

    @Test
    fun togglingTwiceReturnsToOriginalState() {
        val original = setOf("folder-a", "folder-b")

        val roundTrip = toggleCollapsedGroup(toggleCollapsedGroup(original, "folder-c"), "folder-c")

        assertEquals(original, roundTrip, "连续切换两次必须幂等")
    }

    @Test
    fun togglingOneGroupKeepsOthers() {
        val collapsed = toggleCollapsedGroup(setOf("folder-a", "folder-b"), "folder-a")

        assertEquals(setOf("folder-b"), collapsed, "只影响目标分组")
    }

    @Test
    fun emptyKeyChangesNothing() {
        assertEquals(emptySet(), toggleCollapsedGroup(emptySet(), ""))
        assertEquals(setOf("a"), toggleCollapsedGroup(setOf("a"), ""), "空 key 不该在集合里留下匹配不到的项")
    }

    @Test
    fun returnsNewSetInsteadOfMutatingInput() {
        val original = setOf("folder-a")

        val collapsed = toggleCollapsedGroup(original, "folder-b")

        assertEquals(setOf("folder-a"), original, "入参不能被改动")
        assertEquals(setOf("folder-a", "folder-b"), collapsed)
    }
}
