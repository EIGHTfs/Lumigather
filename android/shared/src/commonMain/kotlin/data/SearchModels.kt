// 内容搜索的结果模型与解析（纯函数，可单测）。
//
// 后端 `/api/search` 返回 ndjson（已去重、已剔除 header 行），每行是一个目录条目：
// `{k, dir, dirMtime, items}` —— **行里不带分类**，归属要用 `dir` 反推。

package com.eightfs.lumigather.data

import com.tencent.kuikly.core.nvi.serialization.json.JSONArray
import com.tencent.kuikly.core.nvi.serialization.json.JSONObject

/** 一条搜索命中：一个目录 + 它的图片张数。 */
data class SearchHit(
    val category: String,
    val dir: String,
    val dirMtime: Long,
    val imageCount: Int,
)

/**
 * 用 `dir` 反推它属于哪个分类：取 `rootPath` 是 `dir` 前缀的最长那个。
 *
 * 取最长是为了处理"一个根是另一个根的子目录"的情况 —— 短前缀会把文件归到外层分类去。
 * 边界：前缀必须落在路径分隔符上，否则 `/root/a` 会把 `/root/ab/x` 也算成自己的。
 */
fun resolveCategoryOfDir(dir: String, categories: List<CategoryView>): String {
    if (dir.isEmpty()) return ""
    return categories
        .filter { category ->
            val root = category.rootPath
            if (root.isEmpty()) return@filter false
            dir == root || dir.startsWith(root.trimEnd('/') + "/")
        }
        .maxByOrNull { it.rootPath.length }
        ?.name
        .orEmpty()
}

/**
 * 统计一行 `items` 里真正的图片数。
 *
 * `items` 混排目录与文件：`{"t":"d","name":…}` 是子目录、`{"t":"f","img":{…}}` 才是图片。
 * 缩略图一类的系统目录同样以目录形式出现，不算图片。
 */
internal fun countImageEntries(items: JSONArray?): Int {
    if (items == null) return 0
    var imageCount = 0
    for (index in 0 until items.length()) {
        val item = items.optJSONObject(index) ?: continue
        if (item.optString("t", "") == "f") imageCount += 1
    }
    return imageCount
}

/**
 * 解析搜索响应。
 *
 * 单行坏数据直接跳过而不是整体失败：搜索是渐进式体验，一行坏了不该让整次搜索空白。
 */
fun parseSearchNdjson(ndjson: String, categories: List<CategoryView>): List<SearchHit> {
    if (ndjson.isBlank()) return emptyList()

    val hits = ArrayList<SearchHit>()
    for (rawLine in ndjson.lineSequence()) {
        val line = rawLine.trim()
        if (line.isEmpty()) continue
        val json = runCatching { JSONObject(line) }.getOrNull() ?: continue
        val dir = json.optString("dir", "")
        if (dir.isEmpty()) continue
        val items = json.optJSONArray("items")
        val hit = runCatching {
            SearchHit(
                category = resolveCategoryOfDir(dir, categories),
                dir = dir,
                // 该字段可能缺失：先判存在再取，避免走某些实现的 fallback 分支
                dirMtime = if (json.has("dirMtime")) json.optLong("dirMtime", 0L) else 0L,
                // items 是**目录与文件混排**数组（`{"t":"d"}` 目录 / `{"t":"f","img":…}` 文件）。
                // 直接取数组长度会把子目录也算成图片，卡片上就会显示一个远大于实际张数的数字。
                imageCount = countImageEntries(items),
            )
        }.getOrNull() ?: continue
        hits.add(hit)
    }
    return hits
}

/** 命中的目录名（末段），用于卡片标题。 */
fun SearchHit.displayName(): String = dir.trimEnd('/').substringAfterLast('/').ifEmpty { dir }

/** 命中的相对路径：相对它所属分类的根。取不到归属时给完整路径。 */
fun SearchHit.relativePath(categories: List<CategoryView>): String {
    val root = categories.firstOrNull { it.name == category }?.rootPath ?: return dir
    if (!dir.startsWith(root)) return dir
    return dir.removePrefix(root).trimStart('/')
}
