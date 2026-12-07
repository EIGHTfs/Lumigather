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

/**
 * 生成文件夹面板的信息行。
 *
 * 路径**只显示相对 root 的路径**（`relPath`），不拼成绝对路径：
 * 绝对路径太长一行放不下、里面的挂载前缀对用户也没有信息量，
 * 而看侧边栏时用户本来就在当前目录的上下文里，相对路径足够定位。
 *
 * @return 行列表。两类行会在**数据不支持时整行省略**，不留空值占位：
 *   - 路径：`relPath` 为空（当前层本身就是根）时不显示
 *   - 时间：`mtime <= 0` 时不显示（不出现 1970-01-01）
 */
fun folderInfoRows(folder: GridEntry.Folder): List<InfoRow> {
    val rows = mutableListOf(InfoRow(FolderInfoLabels.NAME, folder.name))

    // 根层没有相对路径可显示 —— 显示空串或「/」都只会让人以为出了错
    if (folder.path.isNotEmpty()) {
        rows.add(InfoRow(FolderInfoLabels.PATH, folder.path))
    }

    rows.add(InfoRow(FolderInfoLabels.IMAGE_COUNT, folderImageCountText(folder.count)))
    rows.add(InfoRow(FolderInfoLabels.SUB_FOLDERS, folderSubFoldersText(folder.hasSub)))

    // 时间未知就不给这一行：留一个空值行只会让人猜是不是坏了
    val timeText = folderTimeText(folder.mtime)
    if (timeText.isNotEmpty()) rows.add(InfoRow(FolderInfoLabels.MODIFIED, timeText))

    return rows
}
