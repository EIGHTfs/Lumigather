// 文件夹信息面板的"字段 → 显示行"测试（纯函数）。
//
// 覆盖的都是"少一行/多一行/措辞错"会让人误判的点：
//   · 张数是**含所有后代**的总数，文案必须说清，否则用户以为是直属图片数
//   · 相对路径为空（当前层是根）时**整行不显示**，不能显示空串或 "/"
//   · 时间未知（mtime <= 0）时整行不显示，不能出现 1970-01-01
//   · hasSub 只表示有无，不能编出数量

package data

import com.eightfs.lumigather.data.FolderInfoLabels
import com.eightfs.lumigather.data.folderImageCountText
import com.eightfs.lumigather.data.folderInfoRows
import com.eightfs.lumigather.data.folderSubFoldersText
import ui.screens.state.GridEntry
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

private fun folder(
    name: String = "sub1",
    path: String = "alpha/sub1",
    count: Int = 12,
    hasSub: Boolean = false,
    mtime: Long = 1_758_000_000_000L,
) = GridEntry.Folder(name = name, path = path, count = count, mtime = mtime, hasSub = hasSub)

private fun labels(rows: List<com.eightfs.lumigather.data.InfoRow>) = rows.map { it.label }

class FolderInfoRowsTest {

    @Test
    fun fullFolderShowsAllFiveRowsWithRelativePath() {
        val rows = folderInfoRows(folder())

        assertEquals(
            listOf(
                FolderInfoLabels.NAME,
                FolderInfoLabels.PATH,
                FolderInfoLabels.IMAGE_COUNT,
                FolderInfoLabels.SUB_FOLDERS,
                FolderInfoLabels.MODIFIED,
            ),
            labels(rows),
        )
        // 路径只显示相对路径：不能出现绝对路径前缀
        val pathValue = rows.first { it.label == FolderInfoLabels.PATH }.value
        assertEquals("alpha/sub1", pathValue)
        assertFalse(pathValue.startsWith("/"), "不应显示绝对路径")
        assertFalse(pathValue.contains("volume"), "不应带上挂载前缀")
    }

    @Test
    fun rootLevelHidesPathRow() {
        val rows = folderInfoRows(folder(name = "根", path = ""))

        assertFalse(
            labels(rows).contains(FolderInfoLabels.PATH),
            "relPath 为空（当前层就是根）时整行不显示，不能显示空串或「/」",
        )
        assertTrue(labels(rows).contains(FolderInfoLabels.NAME), "其余行照常")
    }

    @Test
    fun unknownTimeHidesTimeRow() {
        assertFalse(labels(folderInfoRows(folder(mtime = 0L))).contains(FolderInfoLabels.MODIFIED))
        assertFalse(labels(folderInfoRows(folder(mtime = -1L))).contains(FolderInfoLabels.MODIFIED))
        assertTrue(labels(folderInfoRows(folder(mtime = 1_758_000_000_000L))).contains(FolderInfoLabels.MODIFIED))
    }

    @Test
    fun imageCountSaysItIncludesSubFolders() {
        assertEquals("含子文件夹共 12 张", folderImageCountText(12))
        assertEquals("含子文件夹共 1 张", folderImageCountText(1))
        assertEquals("没有图片", folderImageCountText(0))
        assertEquals("未知（未统计）", folderImageCountText(-1))
    }

    @Test
    fun subFoldersTextHasNoFakeCount() {
        assertEquals("有", folderSubFoldersText(true))
        assertEquals("无", folderSubFoldersText(false))
        // 后端没给数量，任何带数字的文案都是编的
        assertFalse(folderSubFoldersText(true).any { it.isDigit() })
    }

    @Test
    fun countAndHasSubReachTheRows() {
        val rows = folderInfoRows(folder(count = 37, hasSub = true))
        assertEquals("含子文件夹共 37 张", rows.first { it.label == FolderInfoLabels.IMAGE_COUNT }.value)
        assertEquals("有", rows.first { it.label == FolderInfoLabels.SUB_FOLDERS }.value)
    }
}
