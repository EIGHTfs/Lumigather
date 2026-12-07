// 按层缓存的目录快照（LRU，上限 50 层）。
//
// 为什么不缓存"全量数据"：部署端 163k 图片 / 57k 目录，全量塞手机约 76–91MB 且要解析 24MB JSON。
// 按层缓存单层约 100–200KB，50 层约 5–10MB。
//
// 访问顺序手工维护（不依赖 java.util.LinkedHashMap 的 accessOrder——
// commonMain 里的 LinkedHashMap 没有那个构造参数）。

package com.eightfs.lumigather.data

import ui.screens.state.GridEntry

/** 一层目录的完整快照：切回来时用它一次性恢复界面，不需要请求。 */
data class CachedLayer(
    val entries: List<GridEntry>,
    val breadcrumbs: List<String>,
    val canGoUp: Boolean,
    val loadedCount: Int,
    val totalCount: Int,
    val hasMore: Boolean,
)

/** 缓存上限：层数。50 层 ≈ 5–10MB，够覆盖"切过又切回"的实际路径。 */
const val MAX_CACHED_LAYERS = 50

class LayerCache(private val maxLayers: Int = MAX_CACHED_LAYERS) {

    // 迭代顺序 = 从最久未用 到 最近使用
    private val layers = LinkedHashMap<String, CachedLayer>()

    val size: Int get() = layers.size

    fun key(rootPath: String, relativePath: String): String = "$rootPath|$relativePath"

    fun get(key: String): CachedLayer? {
        val layer = layers.remove(key) ?: return null
        layers[key] = layer   // 取出再放回 = 标记为最近使用
        return layer
    }

    fun put(key: String, layer: CachedLayer) {
        layers.remove(key)
        layers[key] = layer
        while (layers.size > maxLayers) {
            layers.remove(layers.keys.first())
        }
    }

    /** 手动刷新：只清当前层。 */
    fun invalidate(key: String) {
        layers.remove(key)
    }

    /** 上传成功：该根下的所有层都过期，其它根不受影响。 */
    fun invalidateRoot(rootPath: String) {
        val prefix = "$rootPath|"
        layers.keys.filter { it.startsWith(prefix) }.forEach { layers.remove(it) }
    }

    /** 换服务器：全清。 */
    fun clear() {
        layers.clear()
    }
}
