// 渲染块切分的结构测试。

package data

import com.eightfs.lumigather.data.GridBlock
import com.eightfs.lumigather.data.ImageItem
import com.eightfs.lumigather.data.ImageRef
import com.eightfs.lumigather.data.buildGridBlocks
import ui.screens.state.GridEntry
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private fun folder(name: String) = GridEntry.Folder(name = name, path = name, count = 1, mtime = 1000L, hasSub = true)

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

private fun List<GridBlock>.describe(): List<String> = map { block ->
    when (block) {
        is GridBlock.FolderBlock -> "F:${block.folder.name}"
        is GridBlock.GroupBlock -> "G:${block.ownerDir}(${block.pictures.size})"
        is GridBlock.LooseBlock -> "L(${block.pictures.size})"
    }
}

class GridBlocksTest {

    @Test
    fun foldersComeFirstThenGroupsThenLoosePictures() {
        val entries = listOf(
            folder("f1"),
            folder("f2"),
            picture("a1", ownerDir = "leaf-a"),
            picture("a2", ownerDir = "leaf-a"),
            picture("b1", ownerDir = "leaf-b"),
            picture("loose1"),
        )

        assertEquals(
            listOf("F:f1", "F:f2", "G:leaf-a(2)", "G:leaf-b(1)", "L(1)"),
            buildGridBlocks(entries).describe(),
        )
    }

    @Test
    fun consecutivePicturesWithSameOwnerFormOneGroup() {
        val entries = listOf(
            picture("a1", ownerDir = "leaf"),
            picture("a2", ownerDir = "leaf"),
            picture("a3", ownerDir = "leaf"),
        )

        val blocks = buildGridBlocks(entries)

        assertEquals(1, blocks.size, "同一归属的连续图片应合成一个组")
        assertEquals("G:leaf(3)", blocks.describe().single())
    }

    @Test
    fun ownerSwitchStartsNewGroup() {
        val entries = listOf(
            picture("a1", ownerDir = "leaf-a"),
            picture("b1", ownerDir = "leaf-b"),
            picture("a2", ownerDir = "leaf-a"),
        )

        // 切块阶段"归属切换即切组"：同一目录出现两次就要产出两个组，不能被合并成一组的 2 张。
        // （排序会把同名组排到一起，所以不能再用"输出顺序"来断言，改用组的数量与每组张数。）
        val groups = buildGridBlocks(entries).filterIsInstance<GridBlock.GroupBlock>()
        assertEquals(
            2,
            groups.count { it.ownerDir == "leaf-a" },
            "归属切换即切组：leaf-a 应产出两个组，即使后来又回到同一目录",
        )
        assertEquals(
            listOf(1, 1),
            groups.filter { it.ownerDir == "leaf-a" }.map { it.pictures.size },
            "两个 leaf-a 组各只有 1 张，不能合并成一组 2 张",
        )
    }

    @Test
    fun loosePicturesAreMergedIntoOneTailBlockWithoutHeader() {
        val entries = listOf(
            picture("loose1"),
            folder("f1"),
            picture("loose2"),
            picture("a1", ownerDir = "leaf"),
        )

        val blocks = buildGridBlocks(entries)

        assertEquals(
            listOf("F:f1", "G:leaf(1)", "L(2)"),
            blocks.describe(),
            "散落的直放图并成一块、排在最后（不带头）",
        )
    }

    @Test
    fun foldersStayFrontEvenIfInputIsShuffled() {
        val entries = listOf(
            picture("a1", ownerDir = "leaf"),
            folder("f1"),
        )

        assertEquals(
            listOf("F:f1", "G:leaf(1)"),
            buildGridBlocks(entries).describe(),
            "即使输入乱序，文件夹段也恒在最前",
        )
    }

    @Test
    fun emptyAndSingleInputsAreSafe() {
        assertTrue(buildGridBlocks(emptyList()).isEmpty())

        val onlyFolder = buildGridBlocks(listOf(folder("f1")))
        assertEquals(listOf("F:f1"), onlyFolder.describe())

        val onlyLoose = buildGridBlocks(listOf(picture("p1")))
        assertEquals(listOf("L(1)"), onlyLoose.describe(), "只有直放图时不产生分组头")
    }
}
