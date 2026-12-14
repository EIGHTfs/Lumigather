// 顶栏内容注册的测试。
//
// 核心判据：**不同的视图各自注册自己的标题**，任何一个视图都不该回落到站点名；
// 数量未获取时整个副标题不注册（null），而不是显示占位。

package data

import com.eightfs.lumigather.data.CategoryView
import com.eightfs.lumigather.data.ImageItem
import com.eightfs.lumigather.data.ImageRef
import com.eightfs.lumigather.data.CountState
import ui.screens.state.ContentFilter
import ui.screens.state.HomeUiState
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

private fun category(
    name: String = "cat-a",
    label: String = "仓库甲",
    imageCount: Int = 1262,
    countState: CountState = CountState.READY,
) = CategoryView(
    name = name,
    label = label,
    color = "#7c5cff",
    rootPath = "/root/alpha",
    imageCount = imageCount,
    countState = countState,
)

private fun image(name: String = "a.jpg") = ImageItem(
    name = name,
    path = "/root/alpha/$name",
    relativeUrl = "/api/media?file=$name",
    sizeText = "1 MB",
    modifiedIso = "2024-01-01T00:00:00.000Z",
    url = ImageRef.File("http://t/api/media?file=$name"),
)

class TopBarContentTest {

    @Test
    fun categoryViewRegistersRepositoryNameAndCount() {
        val state = HomeUiState(
            filter = ContentFilter.Category("cat-a"),
            categories = listOf(category()),
        )

        assertEquals("仓库甲", state.topBarContent.title, "标题是仓库名，不是站点名")
        assertEquals("1,262 张", state.topBarContent.subtitle, "副标题只有数量，不带连接状态")
    }

    @Test
    fun unknownCountRegistersNoSubtitle() {
        val state = HomeUiState(
            filter = ContentFilter.Category("cat-a"),
            categories = listOf(category(countState = CountState.UNKNOWN)),
        )

        assertEquals("仓库甲", state.topBarContent.title)
        assertNull(state.topBarContent.subtitle, "数量未获取时整条副标题不注册")
    }

    @Test
    fun favoritesAndGuestRegisterTheirOwnTitles() {
        val favorites = HomeUiState(
            filter = ContentFilter.Favorites,
            favoriteImages = listOf(image("a.jpg"), image("b.jpg")),
            favoriteCount = 2,
        )
        assertEquals("收藏", favorites.topBarContent.title)
        assertEquals("2 张", favorites.topBarContent.subtitle)

        val emptyGuest = HomeUiState(filter = ContentFilter.Guest)
        assertEquals("游客", emptyGuest.topBarContent.title)
        assertNull(emptyGuest.topBarContent.subtitle, "空列表不注册数量")
    }

    @Test
    fun searchRegistersItsOwnTitle() {
        val state = HomeUiState(
            filter = ContentFilter.Search,
            searchResult = emptyList(),
        )

        assertEquals("搜索", state.topBarContent.title)
        assertEquals("0 个目录", state.topBarContent.subtitle, "搜索过但无结果，报 0 是准确的")
    }

    @Test
    fun categoryNotInListRegistersEmptyTitle() {
        // 分类名对不上任何分类时不该硬塞站点名，交给调用方去处理空标题
        val state = HomeUiState(
            filter = ContentFilter.Category("missing"),
            categories = listOf(category()),
        )

        assertEquals("", state.topBarContent.title)
    }
}
