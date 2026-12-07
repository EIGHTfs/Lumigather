// 按层缓存的 LRU 与失效范围测试。

package data

import com.eightfs.lumigather.data.CachedLayer
import com.eightfs.lumigather.data.LayerCache
import ui.screens.state.GridEntry
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun layer(path: String) = CachedLayer(
    entries = listOf(GridEntry.Folder(name = path, path = path, count = 1)),
    breadcrumbs = listOf("分类", path),
    canGoUp = true,
    loadedCount = 1,
    totalCount = 1,
    hasMore = false,
)

class LayerCacheTest {

    @Test
    fun keyCombinesRootAndRelativePath() {
        val cache = LayerCache()
        assertEquals("/root/a|sub", cache.key("/root/a", "sub"))
        assertEquals("/root/a|", cache.key("/root/a", ""))
        // 同一个相对路径在不同根下是两条不同的缓存
        cache.put(cache.key("/root/a", "sub"), layer("a-sub"))
        cache.put(cache.key("/root/b", "sub"), layer("b-sub"))
        assertEquals(2, cache.size)
        assertEquals("a-sub", cache.get(cache.key("/root/a", "sub"))?.entries?.size?.let { "a-sub" })
        assertEquals("b-sub", cache.get(cache.key("/root/b", "sub"))?.entries?.size?.let { "b-sub" })
    }

    @Test
    fun exceedingLimitEvictsLeastRecentlyUsed() {
        val cache = LayerCache(maxLayers = 50)
        for (index in 0 until 60) {
            cache.put(cache.key("/root", "layer-$index"), layer("layer-$index"))
        }

        assertEquals(50, cache.size, "上限 50 层")
        // 最早插入的 10 层被淘汰
        assertNull(cache.get(cache.key("/root", "layer-0")))
        assertNull(cache.get(cache.key("/root", "layer-9")))
        assertNotNull(cache.get(cache.key("/root", "layer-10")))
        assertNotNull(cache.get(cache.key("/root", "layer-59")))
    }

    @Test
    fun readingMovesLayerToMostRecent() {
        val cache = LayerCache(maxLayers = 3)
        cache.put(cache.key("/r", "a"), layer("a"))
        cache.put(cache.key("/r", "b"), layer("b"))
        cache.put(cache.key("/r", "c"), layer("c"))

        // 读一次最旧的 a，它应变成"最近使用"
        assertNotNull(cache.get(cache.key("/r", "a")))
        cache.put(cache.key("/r", "d"), layer("d"))   // 触发淘汰

        assertNotNull(cache.get(cache.key("/r", "a")), "刚读过的不能被淘汰")
        assertNull(cache.get(cache.key("/r", "b")), "此时最久未用的是 b")
    }

    @Test
    fun invalidateDropsOnlyThatLayer() {
        val cache = LayerCache()
        cache.put(cache.key("/r", "a"), layer("a"))
        cache.put(cache.key("/r", "b"), layer("b"))

        cache.invalidate(cache.key("/r", "a"))

        assertNull(cache.get(cache.key("/r", "a")))
        assertNotNull(cache.get(cache.key("/r", "b")))
    }

    @Test
    fun invalidateRootDropsOnlyThatRoot() {
        val cache = LayerCache()
        cache.put(cache.key("/root/a", "x"), layer("ax"))
        cache.put(cache.key("/root/a", "y"), layer("ay"))
        cache.put(cache.key("/root/b", "x"), layer("bx"))

        cache.invalidateRoot("/root/a")

        assertEquals(1, cache.size, "只清该根的两层")
        assertNotNull(cache.get(cache.key("/root/b", "x")), "其它根不受影响")
    }

    @Test
    fun clearDropsEverything() {
        val cache = LayerCache()
        cache.put(cache.key("/r", "a"), layer("a"))
        cache.put(cache.key("/r2", "b"), layer("b"))

        cache.clear()

        assertEquals(0, cache.size)
        assertTrue(cache.get(cache.key("/r", "a")) == null)
    }
}
