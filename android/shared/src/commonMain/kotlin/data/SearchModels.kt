// 内容搜索的结果模型与解析（纯函数，可单测）。
//
// 后端 `/api/search` 返回 ndjson（已去重、已剔除 header 行），每行是一个目录条目：
// `{k, dir, dirMtime, items}` —— **行里不带分类**，归属要用 `dir` 反推。

package com.eightfs.lumigather.data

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
        hits.add(
            SearchHit(
                category = resolveCategoryOfDir(dir, categories),
                dir = dir,
                dirMtime = json.optLong("dirMtime", 0L),
                imageCount = json.optJSONArray("items")?.length() ?: 0,
            ),
        )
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
