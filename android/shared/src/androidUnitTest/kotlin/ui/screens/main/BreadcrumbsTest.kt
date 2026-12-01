// 面包屑的滚动规则单测。
//
// 为什么只测"该滚到第几项"这个纯函数：本项目没有 Compose UI 测试环境
// （shared 没有 compose test 依赖，也没有任何 compose 测试用例），
// `LazyListState.firstVisibleItemIndex` 在纯 JVM 单测里拿不到。
// 所以把"层级变化 → 滚到当前层（最后一项）"这段决策从 composable 里抽出来钉死，
// 剩下的只有"把 index 交给 scrollToItem"一行调用 —— 那一行无法测，但也不会被改坏而不被发现
// （改坏了会直接编译失败或滚错位置，真机一眼可见）。
//
// 交互语义（点某一级跳回、canGoUp 控制上级按钮）在 DirBrowseFlowTest 里用状态层断言覆盖：
// 面包屑的 onClick 是 `onCrumbClick(index)` 一行直传，落到 facade 的 jumpToCrumb(index)。

package ui.screens.main

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class BreadcrumbsTest {

    @Test
    fun emptyCrumbsDoNotScroll() {
        // 没有路径（收藏/游客视图、或分类还没加载出来）时不该有任何滚动动作
        assertNull(breadcrumbScrollTarget(emptyList()))
    }

    @Test
    fun singleCrumbTargetsFirstItemWithoutError() {
        // 只有分类根一级：滚到第 0 项 = 原地不动，不能报错
        assertEquals(0, breadcrumbScrollTarget(listOf("崩坏3")))
    }

    @Test
    fun deepHierarchyTargetsCurrentLevel() {
        // 最深目录：默认要看到的是当前层，所以目标是最后一项
        val crumbs = listOf("崩坏3", "Mods", ".Mods", ".Mods", "213f22dba36679b5")
        assertEquals(crumbs.lastIndex, breadcrumbScrollTarget(crumbs))
        assertEquals(4, breadcrumbScrollTarget(crumbs))
    }

    @Test
    fun levelChangeMovesTargetToNewCurrentLevel() {
        // 进目录：目标随之后移
        assertEquals(2, breadcrumbScrollTarget(listOf("崩坏3", "Mods", ".Mods")))
        assertEquals(3, breadcrumbScrollTarget(listOf("崩坏3", "Mods", ".Mods", ".Mods")))
        // 退上级：目标随之前移
        assertEquals(1, breadcrumbScrollTarget(listOf("崩坏3", "Mods")))
        // 切分类：仍只有一级，回到 0
        assertEquals(0, breadcrumbScrollTarget(listOf("原神")))
    }
}
