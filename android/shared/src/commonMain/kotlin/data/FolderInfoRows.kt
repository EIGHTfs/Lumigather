// 文件夹面板要显示的信息行（纯函数，可单测）。
//
// 取值范围严格限制在**后端已经给到的字段**上（/api/dir 的 subdirs 与 DirSubdir 一致）：
// name / relPath / count / hasSub / mtime。
// 后端**没有**子目录精确数量、文件夹总字节数、直属图片数 —— 所以这些行不做，
// 也不为了凑信息去改服务端。

package com.eightfs.lumigather.data

// 与 Sorting.kt 一样：data 层引用网格条目类型，依赖方向一致（ui.screens.state 不反向依赖 data 的这个模块）
import ui.screens.state.GridEntry

/** 信息面板的一行：左标签 + 右值。 */
data class InfoRow(val label: String, val value: String)

/** 标签常量：面板与测试共用同一份文案，避免两处各写一遍导致不一致。 */
object FolderInfoLabels {
    const val NAME = "名称"
    const val PATH = "路径"
    const val IMAGE_COUNT = "图片"
    const val SUB_FOLDERS = "子文件夹"
    const val MODIFIED = "修改时间"
}

/**
 * 张数文案。
 *
 * **必须带上"含子文件夹"**：`count` 是**含所有后代**的图片总数，不是直属图片数。
 * 不写清楚会让用户以为这个目录下直接放着这么多图。
 */
fun folderImageCountText(count: Int): String = when {
    count < 0 -> "未知（未统计）"        // 后端未统计时给负数（与「目录」占位同一语义）
    count == 0 -> "没有图片"
    else -> "含子文件夹共 $count 张"
}

/** 子目录文案。注意 `hasSub` 只表示**有无**，不是数量（后端没给数量，不能编一个）。 */
fun folderSubFoldersText(hasSub: Boolean): String = if (hasSub) "有" else "无"

/** 子目录条目右侧的张数文案。与网格里的规则一致：后端未统计（负数）时说「目录」而不是编一个 0。 */
fun folderSubdirCountText(count: Int): String = if (count >= 0) "$count 张" else "目录"
