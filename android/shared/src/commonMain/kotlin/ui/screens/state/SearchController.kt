// 内容搜索（回车触发）。
//
// 与左侧栏输入框的"分类名过滤"是**两件独立的事**：
//   - 输入内容（未回车）→ 只过滤可见分类列表，不碰搜索状态
//   - 回车 → 调后端搜索，产出虚拟分类「搜索」
// 所以这里既不读也不写 searchQuery。

package ui.screens.state

import com.eightfs.lumigather.data.ApiResult
import com.eightfs.lumigather.data.LumigatherRepository
import com.eightfs.lumigather.data.parseSearchNdjson

class SearchController(
    private val channel: StateChannel,
    private val repositoryProvider: () -> LumigatherRepository?,
) {

    /**
     * 回车搜索。
     *
     * 结果**不写按层缓存**：搜索是临时视图，缓存它会让"切回分类"读到过期命中。
     * 空关键词按"清空搜索"处理，而不是发一个必返回全部的请求。
     */
    suspend fun submit(keyword: String) {
        val trimmed = keyword.trim()
        if (trimmed.isEmpty()) {
            clear()
            return
        }

        val repository = repositoryProvider() ?: return
        // 进入加载态并切到搜索视图：结果没回来时也不该继续显示旧分类内容
        channel.mutate {
            it.copy(
                filter = ContentFilter.Search,
                isSearching = true,
                searchError = null,
                searchResult = it.searchResult,
            )
        }

        when (val result = repository.searchRaw(trimmed)) {
            is ApiResult.Ok -> {
                // 用当前分类表反推归属：结果行里不带分类字段
                val hits = parseSearchNdjson(result.value, channel.state.categories)
                channel.mutate {
                    it.copy(searchResult = hits, isSearching = false, searchError = null)
                }
            }

            is ApiResult.Err -> channel.mutate {
                it.copy(isSearching = false, searchError = result.error.userMessage)
            }
        }
    }

    /** 清空搜索：回到"没搜过"的状态，而不是"搜过但没结果"。 */
    fun clear() {
        channel.mutate {
            it.copy(searchResult = null, isSearching = false, searchError = null)
        }
    }
}
