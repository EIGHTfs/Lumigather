// 网格编排（两段式）的结构与性能测试。
//
// 结构约束（与排序键无关）：
//   段 1 = 所有文件夹，按 名称/数量/时间 排
//   段 2 = 所有图片，按「所属目录在段 1 中的位置」排；无归属目录的排段 2 末尾
// 图片的父目录就是当前目录本身、层级低于真子目录，所以段 1 恒在段 2 之前。
//
// 性能约束：必须 O(n + m log m)。先建「目录名 → 整理后下标」的 Map 再查表；
// 不能对每张图片遍历一遍目录列表（133 目录 × 2000 图就会明显卡）。

package data

import com.eightfs.lumigather.data.ImageItem
import com.eightfs.lumigather.data.ImageRef
import com.eightfs.lumigather.data.SortField
import com.eightfs.lumigather.data.SortOrder
import com.eightfs.lumigather.data.SortSpec
import com.eightfs.lumigather.data.arrangeEntries
import ui.screens.state.GridEntry
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private fun folder(name: String, count: Int = 1, mtime: Long = 1000L) =
    GridEntry.Folder(name = name, path = name, count = count, mtime = mtime)

private fun picture(name: String, ownerDir: String? = null) = GridEntry.Picture(
    item = ImageItem(
        name = name,
        path = "/x/$name",
        relativeUrl = "/api/media?file=$name",
        sizeText = "1 KB",
        modifiedIso = "",
        url = ImageRef.File("http://t/api/media?file=$name"),
    ),
    ownerDir = ownerDir,
)

private fun List<GridEntry>.kindSequence(): List<String> = map { entry ->
    when (entry) {
        is GridEntry.Folder -> "F"
        is GridEntry.Picture -> "P"
    }
}

private fun List<GridEntry>.folderNames(): List<String> =
    filterIsInstance<GridEntry.Folder>().map { it.name }

private fun List<GridEntry>.pictureNames(): List<String> =
    filterIsInstance<GridEntry.Picture>().map { it.item.name }

class ArrangementTest {

    @Test
    fun allFoldersComeBeforeAllPictures() {
        val entries = listOf(
            picture("p1", ownerDir = "b"),
            folder("a"),
            picture("p2"),
            folder("b"),
            picture("p3", ownerDir = "a"),
        )

        val arranged = arrangeEntries(entries, SortSpec(SortField.Name, SortOrder.Asc))

        assertEquals(
            listOf("F", "F", "P", "P", "P"),
            arranged.kindSequence(),
            "两段结构：文件夹段必须整体在图片段之前",
        )
    }

    @Test
    fun changingSortKeyReordersFolderSegmentButKeepsTwoSegments() {
        val entries = listOf(
            folder("a", count = 30, mtime = 100L),
            folder("b", count = 10, mtime = 300L),
            folder("c", count = 20, mtime = 200L),
            picture("p1", ownerDir = "a"),
            picture("p2", ownerDir = "b"),
        )

        val byName = arrangeEntries(entries, SortSpec(SortField.Name, SortOrder.Asc))
        val byCount = arrangeEntries(entries, SortSpec(SortField.Count, SortOrder.Desc))
        val byTime = arrangeEntries(entries, SortSpec(SortField.Time, SortOrder.Desc))

        assertEquals(listOf("a", "b", "c"), byName.folderNames())
        assertEquals(listOf("a", "c", "b"), byCount.folderNames(), "数量降序")
        assertEquals(listOf("b", "c", "a"), byTime.folderNames(), "时间降序（新的在前）")

        // 结构不变：任何排序键下都是"文件夹在前、图片在后"
        listOf(byName, byCount, byTime).forEach { arranged ->
            assertEquals(
                arranged.size,
                arranged.kindSequence().takeWhile { it == "F" }.size + arranged.count { it is GridEntry.Picture },
                "文件夹段必须连续且在最前",
            )
        }
    }

    @Test
    fun picturesFollowTheirOwnerFolderPosition() {
        val entries = listOf(
            folder("a"),
            folder("b"),
            picture("a-1", ownerDir = "a"),
            picture("a-2", ownerDir = "a"),
            picture("b-1", ownerDir = "b"),
        )

        // 名称升序：a 在前 → a 的图在 b 的图之前
        val ascending = arrangeEntries(entries, SortSpec(SortField.Name, SortOrder.Asc))
        assertEquals(listOf("a-1", "a-2", "b-1"), ascending.pictureNames())

        // 名称降序：b 在前 → b 的图跑到 a 的图之前；但**同目录内相对顺序不变**
        val descending = arrangeEntries(entries, SortSpec(SortField.Name, SortOrder.Desc))
        assertEquals(listOf("b-1", "a-1", "a-2"), descending.pictureNames())
    }

    @Test
    fun picturesWithoutOwnerGoToEndOfPictureSegment() {
        val entries = listOf(
            picture("loose-1"),
            folder("a"),
            picture("a-1", ownerDir = "a"),
            picture("loose-2"),
        )

        val arranged = arrangeEntries(entries, SortSpec(SortField.Name, SortOrder.Asc))

        assertEquals(listOf("a-1", "loose-1", "loose-2"), arranged.pictureNames())
    }

    @Test
    fun onlyPicturesKeepsOriginalOrder() {
        val entries = listOf(picture("p1"), picture("p2", ownerDir = "x"), picture("p3"))

        val arranged = arrangeEntries(entries, SortSpec(SortField.Time, SortOrder.Desc))

        assertEquals(listOf("p1", "p2", "p3"), arranged.pictureNames(), "没有文件夹时图片原样")
    }

    @Test
    fun emptyInputIsSafe() {
        assertEquals(emptyList(), arrangeEntries(emptyList(), SortSpec(SortField.Name, SortOrder.Asc)))
    }

    @Test
    fun arranging133FoldersWith2000PicturesIsUnder10ms() {
        val entries = buildList {
            repeat(133) { index -> add(folder("folder-$index")) }
            repeat(2000) { index -> add(picture("p-$index", ownerDir = "folder-${index % 133}")) }
        }
        val spec = SortSpec(SortField.Name, SortOrder.Asc)

        arrangeEntries(entries, spec)   // 预热

        val startNanos = System.nanoTime()
        val rounds = 5
        repeat(rounds) { arrangeEntries(entries, spec) }
        val averageMs = (System.nanoTime() - startNanos) / 1_000_000.0 / rounds

        assertTrue(averageMs < 10.0, "133 文件夹 + 2000 图片单次编排应 < 10ms，实际 ${averageMs}ms")
    }

    @Test
    fun arranging5000PicturesStaysLinear() {
        // 目录数固定 200，图片从 2000 增到 5000（2.5×）。
        // 若是 O(n×m) 会按 目录数×图片数 涨（2.5×），实测耗时接近线性增长；
        // 阈值 25ms 同时兜住"复杂度写错"和"常数太大"两种情况。
        val entries = buildList {
            repeat(200) { index -> add(folder("folder-$index")) }
            repeat(5000) { index -> add(picture("p-$index", ownerDir = "folder-${index % 200}")) }
        }
        val spec = SortSpec(SortField.Time, SortOrder.Desc)

        arrangeEntries(entries, spec)   // 预热

        val startNanos = System.nanoTime()
        val rounds = 3
        repeat(rounds) { arrangeEntries(entries, spec) }
        val averageMs = (System.nanoTime() - startNanos) / 1_000_000.0 / rounds

        assertTrue(averageMs < 25.0, "5000 张图片单次编排应 < 25ms，实际 ${averageMs}ms")
    }
}
