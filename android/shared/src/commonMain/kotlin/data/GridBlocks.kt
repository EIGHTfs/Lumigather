// 把扁平的条目列表切成渲染块：文件夹块 / 叶子目录分组块 / 末尾直放图块。
//
// 为什么需要"切块"：图片原先跨目录混在瀑布流里，没有"组"这个单位可排；
// 切块后排序以整组为最小单位，组头与组内图片一起移动。

package com.eightfs.lumigather.data

import ui.screens.state.GridEntry

/**
 * 分组归属的合并方式。
 *
 * 两种视图的语义本来就不同，用一个参数显式区分，避免拿错规则产生"同名多组"。
 */
enum class MergeMode {
    /** 连续才合并：分类视图。叶子目录名在同一层唯一，切组即换目录，能保住层级顺序。 */
    Contiguous,

    /** 按归属名全局合并：收藏视图。同一分类的图在收藏列表里可能不连续，必须收进同一组。 */
    ByKey,
}

sealed interface GridBlock {
    /** 段 1：还有子目录的文件夹，保持原有卡片形态。 */
    data class FolderBlock(val folder: GridEntry.Folder) : GridBlock

    /** 段 2：某个叶子目录下的全部图片，会被包在同一个分组头下面。 */
    data class GroupBlock(
        val ownerDir: String,
        val mtime: Long,
        val pictures: List<GridEntry.Picture>,
    ) : GridBlock

    /** 段 2 末尾：本层直接放的图，没有所属目录，因此不带头。 */
    data class LooseBlock(val pictures: List<GridEntry.Picture>) : GridBlock
}

/**
 * 切成渲染块并按 [spec] 排序。
 *
 * 输入约定：文件夹已经在图片之前（`arrangeEntries` 的产出）。这里仍会先把所有文件夹收进段 1，
 * 因此即使输入顺序被打乱，输出结构也保持"文件夹段恒在前"。
 *
 * 排序作用于**两段各自**：文件夹段按自身字段排、分组段按自身字段排（名称取目录名、
 * 数量取图片张数、时间取该目录的 mtime）。组内图片保持原有相对顺序。
 */
fun buildGridBlocks(
    entries: List<GridEntry>,
    // 传 null 表示"不排序，保持切块顺序"：虚拟视图（如收藏）的顺序由数据源决定，
    // 界面上也不提供排序控件，此时再按某个默认键重排反而会打乱它。
    spec: SortSpec? = SortSpec(SortField.Name, SortOrder.Asc),
    mergeMode: MergeMode = MergeMode.Contiguous,
): List<GridBlock> {
    if (entries.isEmpty()) return emptyList()

    val folderBlocks = ArrayList<GridBlock.FolderBlock>()
    val groupBlocks = ArrayList<GridBlock.GroupBlock>()
    val loosePictures = ArrayList<GridEntry.Picture>()

    if (mergeMode == MergeMode.ByKey) {
        // 全量分桶：同一归属名不论在数组里隔多远都落进同一个桶，因此只会产出一个分组。
        // 组的先后取决于首次出现顺序 —— 调用方需要先把输入按期望顺序排好。
        val buckets = LinkedHashMap<String, MutableList<GridEntry.Picture>>()
        for (entry in entries) {
            when (entry) {
                is GridEntry.Folder -> folderBlocks.add(GridBlock.FolderBlock(entry))
                is GridEntry.Picture -> {
                    val owner = entry.ownerDir
                    if (owner == null) {
                        loosePictures.add(entry)
                    } else {
                        buckets.getOrPut(owner) { ArrayList() }.add(entry)
                    }
                }
            }
        }
        buckets.forEach { (owner, pictures) ->
            groupBlocks.add(GridBlock.GroupBlock(owner, pictures.first().ownerMtime, pictures))
        }
    } else {
        var currentOwner: String? = null
        var currentMtime: Long = 0L
        var currentPictures = ArrayList<GridEntry.Picture>()

        fun flushGroup() {
            val owner = currentOwner
            if (owner != null && currentPictures.isNotEmpty()) {
                groupBlocks.add(GridBlock.GroupBlock(owner, currentMtime, currentPictures))
            }
            currentPictures = ArrayList()
        }

        for (entry in entries) {
            when (entry) {
                is GridEntry.Folder -> folderBlocks.add(GridBlock.FolderBlock(entry))

                is GridEntry.Picture -> {
                    val owner = entry.ownerDir
                    if (owner == null) {
                        flushGroup()
                        currentOwner = null
                        loosePictures.add(entry)
                    } else {
                        if (owner != currentOwner) {
                            flushGroup()
                            currentOwner = owner
                            currentMtime = entry.ownerMtime
                        }
                        currentPictures.add(entry)
                    }
                }
            }
        }
        flushGroup()
    }

    // 两段各自排序；段 1 恒在段 2 之前。spec 为 null 时保持切块顺序。
    val sortedFolders = if (spec == null) folderBlocks else folderBlocks.sortedWith(compareFolders(spec))
    val sortedGroups = if (spec == null) groupBlocks else groupBlocks.sortedWith(compareGroups(spec))

    val result = ArrayList<GridBlock>(sortedFolders.size + sortedGroups.size + 1)
    result.addAll(sortedFolders)
    result.addAll(sortedGroups)
    if (loosePictures.isNotEmpty()) result.add(GridBlock.LooseBlock(loosePictures))
    return result
}

/**
 * 文件夹段比较器：缺值恒排末尾（不随方向翻转）、主键相等时按名称升序。
 * 与 `Sorting.kt` 的规则保持一致，避免两套排序语义。
 */
private fun compareFolders(spec: SortSpec): Comparator<GridBlock.FolderBlock> {
    val nameCmp = createNameComparator()
    return Comparator { a, b ->
        val fa = a.folder
        val fb = b.folder
        val missingA = isMissingFolder(fa, spec.field)
        val missingB = isMissingFolder(fb, spec.field)
        if (missingA || missingB) {
            if (missingA && missingB) return@Comparator nameCmp.compare(fa.name, fb.name)
            return@Comparator if (missingA) 1 else -1
        }
        val base = when (spec.field) {
            SortField.Name -> nameCmp.compare(fa.name, fb.name)
            SortField.Count -> fa.count.compareTo(fb.count)
            SortField.Time -> fa.mtime.compareTo(fb.mtime)
        }
        val directed = if (spec.order == SortOrder.Asc) base else -base
        if (directed != 0) return@Comparator directed
        nameCmp.compare(fa.name, fb.name)
    }
}

private fun isMissingFolder(folder: GridEntry.Folder, field: SortField): Boolean = when (field) {
    SortField.Name -> folder.name.isEmpty()
    SortField.Count -> folder.count < 0
    SortField.Time -> folder.mtime <= 0L
}

/**
 * 分组段比较器：名称取目录名、数量取图片张数、时间取目录 mtime。
 * 缺值规则同上；主键相等时按目录名升序。
 */
private fun compareGroups(spec: SortSpec): Comparator<GridBlock.GroupBlock> {
    val nameCmp = createNameComparator()
    return Comparator { a, b ->
        val missingA = isMissingGroup(a, spec.field)
        val missingB = isMissingGroup(b, spec.field)
        if (missingA || missingB) {
            if (missingA && missingB) return@Comparator nameCmp.compare(a.ownerDir, b.ownerDir)
            return@Comparator if (missingA) 1 else -1
        }
        val base = when (spec.field) {
            SortField.Name -> nameCmp.compare(a.ownerDir, b.ownerDir)
            SortField.Count -> a.pictures.size.compareTo(b.pictures.size)
            SortField.Time -> a.mtime.compareTo(b.mtime)
        }
        val directed = if (spec.order == SortOrder.Asc) base else -base
        if (directed != 0) return@Comparator directed
        nameCmp.compare(a.ownerDir, b.ownerDir)
    }
}

private fun isMissingGroup(group: GridBlock.GroupBlock, field: SortField): Boolean = when (field) {
    SortField.Name -> group.ownerDir.isEmpty()
    SortField.Count -> group.pictures.isEmpty()
    SortField.Time -> group.mtime <= 0L
}
