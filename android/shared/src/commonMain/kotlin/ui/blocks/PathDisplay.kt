// 路径的**展示用**转换（纯函数）。
//
// 为什么在渲染处做而不是改数据源：`ImageItem.path` 是完整绝对路径，下载、收藏比对、
// 打开详情都可能还要用它。只在"展示"这一步降级成短名，影响面最小 —— 数据源与服务端一概不动。
//
// 只取**一级**父目录名。父目录名可能重复（很多目录都叫 `(gamebanana)`），
// 但路径行本来就只是"这图大概来自哪里"的线索；要精确定位另有完整路径可查。

package ui.blocks

private const val SEARCH_FORWARD = '/'
private const val SEARCH_BACKWARD = '\\'

private fun Char.isPathSeparator(): Boolean = this == SEARCH_FORWARD || this == SEARCH_BACKWARD

/**
 * 把完整路径转成父文件夹名（只取最后一段目录，不含文件名）。
 *
 * 边界（都有单测）：
 * - `/a/b/c/f.png` → `c`
 * - `/a/b/c/`（目录路径，尾斜杠）→ `c`；尾斜杠表示"路径本身就是目录"，
 *   这时最后一段就是父文件夹，不能再往上退一级
 * - `/f.png`（文件直接在根下）→ 空串（根没有名字）
 * - `f.png`（无分隔符）→ 空串
 * - `/` 或 `\`（根）→ 原样返回分隔符
 * - `C:\x\y\f.png`（Windows 反斜杠）→ `y`
 * - 空串 / 纯空白 → 空串
 *
 * 返回空串表示"没有父目录名可显示"，由调用方决定显示占位符还是整行不显示。
 */
fun parentFolderName(path: String): String {
    val trimmed = path.trim()
    if (trimmed.isEmpty()) return ""

    val endsWithSeparator = trimmed.last().isPathSeparator()
    val withoutTrailing = trimmed.trimEnd(SEARCH_FORWARD, SEARCH_BACKWARD)
    // 整串都是分隔符：这是根，原样返回它那一个字符
    if (withoutTrailing.isEmpty()) return trimmed.take(1)

    if (endsWithSeparator) {
        // 目录路径：最后一段就是"父文件夹"，直接取它（不能再去掉一层）
        val cut = withoutTrailing.indexOfLast { character -> character.isPathSeparator() }
        return if (cut < 0) withoutTrailing else withoutTrailing.substring(cut + 1)
    }

    // 文件路径：先丢掉文件名（最后一个分隔符之后），再取剩下部分的最后一段
    val lastSeparator = withoutTrailing.indexOfLast { character -> character.isPathSeparator() }
    if (lastSeparator < 0) return ""                       // 只有文件名，没有目录

    val parentPath = withoutTrailing.substring(0, lastSeparator)
    if (parentPath.isEmpty()) return ""                    // `/f.png`：父目录是根，根没有名字

    val parentSeparator = parentPath.indexOfLast { character -> character.isPathSeparator() }
    return if (parentSeparator < 0) parentPath else parentPath.substring(parentSeparator + 1)
}
