// 图片网格的排序（纯客户端、纯函数）。
//
// 规则逐条对齐网页端 `web/src/sort/client.js` 的 `sortInMemory`：
//   ① 缺失值**恒排末尾，与方向无关**（不是当成 0 参与比较 —— 升序时它们会跑到最前面）
//   ② 两个都缺失 → 按名称升序
//   ③ 主键相等 → 平局也按名称升序（方向只作用于主键，不影响 tie-break）
//   ④ 返回**新列表**，不改入参
//
// 各字段默认方向沿用既有行为：名称升序、数量降序、时间降序（"新的/多的在前"）。

package com.eightfs.lumigather.data

import ui.screens.state.GridEntry

/** 排序字段。对外名字与网页端一致（name / count / time）。 */
enum class SortField { Name, Count, Time }

/** 排序方向。 */
enum class SortOrder { Asc, Desc }

/** 一次排序请求（字段 + 方向）。 */
data class SortSpec(val field: SortField, val order: SortOrder)

/** 各字段的默认方向。点一个"别的字段"时用它；点"当前字段"则翻转方向。 */
val DEFAULT_SORT_ORDER: Map<SortField, SortOrder> = mapOf(
    SortField.Name to SortOrder.Asc,
    SortField.Count to SortOrder.Desc,
    SortField.Time to SortOrder.Desc,
)

/**
 * 名称比较：中文按**拼音序**（与网页端的 `Intl.Collator("zh-CN")` 对齐）。
 *
 * `commonMain` 里没有 locale-aware 比较器，所以用 expect/actual：
 * android 用 `java.text.Collator.getInstance(Locale.CHINA)`，其它平台退化码点序
 * （见 androidMain 的实现与注释 —— 那确实是与网页端不同的降级，不是等价物）。
 */
/**
 * 造一个名称比较器。
 *
 * **必须按"一次排序一个"来用，不要在每次比较里新建**：
 * 平台实现（android）用的是 `java.text.Collator`，`getInstance` 是重量级操作
 * （查 locale 数据 + 构造 collator）。133 个文件夹的一次排序约 940 次比较，
 * 逐次新建实测约 94ms —— 每帧重算排序时足以把主线程钉住（真机表现为滑动卡死）。
 *
 * 也不能做成全局单例：Collator 有状态、非线程安全。折中就是"一次排序建一次"，
 * 同一线程顺序调用，安全且够快。
 */
expect fun createNameComparator(): Comparator<String>

/** 单次比较的便捷写法（非热路径用；排序内部请走 [createNameComparator] 复用）。 */
fun compareNames(first: String, second: String): Int = createNameComparator().compare(first, second)

/**
 * 点一个排序按钮后的新 spec。
 *
 * - 点**当前字段** → 翻转方向
 * - 点**其他字段** → 用该字段的默认方向（而不是沿用当前方向）
 */
fun nextSortSpec(current: SortSpec, clicked: SortField): SortSpec =
    if (current.field == clicked) {
        current.copy(order = if (current.order == SortOrder.Asc) SortOrder.Desc else SortOrder.Asc)
    } else {
        SortSpec(clicked, DEFAULT_SORT_ORDER.getValue(clicked))
    }

/**
 * 这个字段在该条目上算不算"缺失"。
 *
 * 网页端判据是 null / undefined / NaN；这里的等价物：
 *   - 名称：空白串（正常条目不会有，接口异常时才出现）
 *   - 数量：负数 —— 后端未统计时给的就是负值，界面显示「目录」而不是「0 张」
 *   - 时间：≤ 0 —— 没拿到 mtime
 */
private fun isMissingValue(item: GridEntry.Folder, field: SortField): Boolean = when (field) {
    SortField.Name -> item.name.isBlank()
    SortField.Count -> item.count < 0
    SortField.Time -> item.mtime <= 0L
}

/** 主键比较：统一按"升序语义"写，方向在 [sortFolders] 里统一施加。 */
private fun comparePrimary(
    first: GridEntry.Folder,
    second: GridEntry.Folder,
    field: SortField,
    nameOrder: Comparator<String>,
): Int = when (field) {
    SortField.Name -> nameOrder.compare(first.name, second.name)
    // 用 compareTo 而不是相减：Long/Int 相减在极端值上会溢出，溢出后比较结果就反了
    SortField.Count -> first.count.compareTo(second.count)
    SortField.Time -> first.mtime.compareTo(second.mtime)
}

/**
 * 排序文件夹条目。**返回新列表，不改入参**（与网页端 `[...items].sort()` 一致）。
 *
 * @param nameComparator 名称比较器工厂。**一次排序只调用一次** —— 它内部只建一个比较器，
 *   排序过程中反复使用。做成参数是为了让测试能注入"计数版工厂"，
 *   从而断言「133 个元素的排序只建了 1 个比较器」这个性能判据。
 */
fun sortFolders(
    items: List<GridEntry.Folder>,
    spec: SortSpec,
    nameComparator: () -> Comparator<String> = { createNameComparator() },
): List<GridEntry.Folder> {
    if (items.size <= 1) return items.toList()

    // 整个排序共用这一份：Collator.getInstance 是重量级操作，逐次比较新建会把主线程钉住
    val nameOrder = nameComparator()
    val direction = if (spec.order == SortOrder.Desc) -1 else 1

    return items.sortedWith { first, second ->
        val firstMissing = isMissingValue(first, spec.field)
        val secondMissing = isMissingValue(second, spec.field)

        if (firstMissing || secondMissing) {
            when {
                // 都缺失 → 按名称升序（彼此之间也要有确定顺序）
                firstMissing && secondMissing -> nameOrder.compare(first.name, second.name)
                // 缺失的恒排末尾：升序返回 1、降序同样返回 1（**不受 direction 影响**）
                firstMissing -> 1
                else -> -1
            }
        } else {
            val delta = direction * comparePrimary(first, second, spec.field, nameOrder)
            // 平局按名称升序；方向只作用于主键
            if (delta != 0) delta else nameOrder.compare(first.name, second.name)
        }
    }
}

/**
 * 在**混合条目列表**里只重排文件夹占据的槽位，其它条目（图片）原位不动。
 *
 * 为什么要这个而不是「把文件夹全排好、图片全挪到后面」：
 * `mapDirToEntries` 会把"无子目录但有图"的叶子目录**就地摊平成图片**，夹在文件夹之间。
 * 整体重排会让那些摊平出来的图突然集中到末尾 —— 那是视觉变化，超出"只排目录"的范围。
 */
/**
 * 编排网格条目：**先所有文件夹、再所有图片**。
 *
 * 两段结构**不随排序键变化**：图片的父目录就是当前目录本身，层级低于真子目录，
 * 所以它们永远排在文件夹之后。排序键只决定两段**内部**的顺序。
 *
 * 图片段按「所属目录在整理后的位置」排：叶子目录里的图是从那个目录摊平出来的，
 * 文件夹按名称/数量/时间重排之后，图若还留在原下标就与所属目录脱节了。
 * 没有归属目录的图（本层直放、压缩包内图、收藏/上传）统一排段 2 末尾。
 *
 * 复杂度 **O(n + m log m)**（m = 图片数）：先建「目录名 → 整理后下标」的 Map 再查表。
 * 不做"每张图遍历一遍目录列表"那种 O(n×m)（133 个目录 × 2000 张图时会明显卡）。
 * `sortedWith` 是稳定排序，因此同目录内的图片保持原有相对顺序。
 */
fun arrangeEntries(
    entries: List<GridEntry>,
    spec: SortSpec,
    nameComparator: () -> Comparator<String> = { createNameComparator() },
): List<GridEntry> {
    val folders = entries.filterIsInstance<GridEntry.Folder>()
    val pictures = entries.filterIsInstance<GridEntry.Picture>()

    // 没有文件夹时图片保持原顺序（也就不需要建表）
    if (folders.isEmpty()) return pictures
    val sortedFolders = sortFolders(folders, spec, nameComparator)
    if (pictures.isEmpty()) return sortedFolders

    // 按「所属目录」分桶（一次遍历），再按目录整理后的顺序拼回去 —— 整体 O(n)：
    // 不用对图片做比较排序（那是 m log m，实测 2000 张就 8ms，每帧算两次会顶到 60fps 预算）。
    // 桶用 LinkedHashMap + ArrayList 保持插入顺序，因此同目录内的相对顺序天然不变。
    val buckets = LinkedHashMap<String?, MutableList<GridEntry.Picture>>(minOf(pictures.size, 64))
    for (picture in pictures) {
        buckets.getOrPut(picture.ownerDir) { ArrayList() }.add(picture)
    }

    val orderedPictures = ArrayList<GridEntry.Picture>(pictures.size)
    // 先按目录在段 1 中的位置逐个取出
    for (folder in sortedFolders) {
        buckets.remove(folder.name)?.let { orderedPictures.addAll(it) }
    }
    // 剩下的（无所属目录，或所属目录已不在本层）按原顺序接在段 2 末尾
    for (bucket in buckets.values) orderedPictures.addAll(bucket)

    return sortedFolders + orderedPictures
}

/**
 * 在**混合条目列表**里只重排文件夹占据的槽位，其它条目（图片）原位不动。
 *
 * 这个函数只保留给"不需要图片跟随所属目录"的场景（当前无调用方）。
 * 网格请用 [arrangeEntries]：它显式维护"文件夹段在前、图片段在后"。
 */
fun sortFoldersInPlace(entries: List<GridEntry>, spec: SortSpec): List<GridEntry> {
    val folders = entries.filterIsInstance<GridEntry.Folder>()
    if (folders.size <= 1) return entries

    val sorted = sortFolders(folders, spec)
    var nextIndex = 0
    return entries.map { entry ->
        if (entry is GridEntry.Folder) sorted[nextIndex++] else entry
    }
}
