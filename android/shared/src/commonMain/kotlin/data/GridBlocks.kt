// 把已排序的网格条目切成"渲染块"序列：文件夹块 / 叶子目录分组块 / 直放图块。
//
// 分成两步是为了让"怎么分组"能被单测钉住（UI 只负责按块渲染）：
// 数据层 `arrangeEntries` 保证段 1（文件夹）在段 2（图片）之前、段 2 内同归属图的相邻性；
// 这里再把它切成块，遇到归属切换就切一个分组块。
//
// 直放图（无归属目录）不带头，统一并成最后一块 —— 它们不属于任何一个子目录。

package com.eightfs.lumigather.data

import ui.screens.state.GridEntry

sealed interface GridBlock {
    /** 一个真文件夹（有子目录），渲染成文件夹卡。 */
    data class FolderBlock(val folder: GridEntry.Folder) : GridBlock

    /** 一个叶子目录摊平出来的图片组：渲染「分组头 + 组内图片」。 */
    data class GroupBlock(val ownerDir: String, val pictures: List<GridEntry.Picture>) : GridBlock

    /** 本层直放的图片：**不带头**，接在分组之后。 */
    data class LooseBlock(val pictures: List<GridEntry.Picture>) : GridBlock
}

/**
 * 切成渲染块。
 *
 * 输入约定：文件夹已经在图片之前（`arrangeEntries` 的产出）。这里仍会先把所有文件夹收进段 1，
 * 因此即使输入顺序被打乱，输出结构也保持"文件夹段恒在前"。
 */
fun buildGridBlocks(entries: List<GridEntry>): List<GridBlock> {
    if (entries.isEmpty()) return emptyList()

    val blocks = ArrayList<GridBlock>()
    val folderBlocks = ArrayList<GridBlock.FolderBlock>()
    var currentOwner: String? = null
    var currentPictures = ArrayList<GridEntry.Picture>()
    val loosePictures = ArrayList<GridEntry.Picture>()

    fun flushGroup() {
        val owner = currentOwner
        if (owner != null && currentPictures.isNotEmpty()) {
            blocks.add(GridBlock.GroupBlock(owner, currentPictures))
        }
        currentPictures = ArrayList()
    }

    for (entry in entries) {
        when (entry) {
            is GridEntry.Folder -> folderBlocks.add(GridBlock.FolderBlock(entry))

            is GridEntry.Picture -> {
                val owner = entry.ownerDir
                if (owner == null) {
                    // 直放图先攒着，最后统一接在末尾
                    flushGroup()
                    currentOwner = null
                    loosePictures.add(entry)
                } else {
                    if (owner != currentOwner) {
                        flushGroup()
                        currentOwner = owner
                    }
                    currentPictures.add(entry)
                }
            }
        }
    }
    flushGroup()

    // 文件夹段恒在前
    blocks.addAll(0, folderBlocks)
    if (loosePictures.isNotEmpty()) blocks.add(GridBlock.LooseBlock(loosePictures))
    return blocks
}
