// 路径展示转换 + 右栏统计列的单测。
//
// `parentFolderName` 是这次唯一的新逻辑，边界多（尾斜杠、根、Windows 反斜杠、只有文件名），
// 所以逐条钉死。统计列则钉"三列顺序"与"尺寸列走 compact"——
// 后者决定了 `1920×1080` 会不会被拆成一大一小、以及会不会被单行截断。

package ui.blocks

import com.eightfs.lumigather.data.ImageItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ParentFolderNameTest {

    @Test
    fun takesLastDirectoryBeforeFileName() {
        assertEquals("c", parentFolderName("/a/b/c/f.png"))
    }

    @Test
    fun trailingSlashMeansThePathIsItselfAFolder() {
        // 尾斜杠表示"这就是目录"：此时最后一段就是父文件夹，不能再往上退一级
        assertEquals("c", parentFolderName("/a/b/c/"))
        assertEquals("c", parentFolderName("/a/b/c///"))
    }

    @Test
    fun fileWithoutSeparatorHasNoParent() {
        assertEquals("", parentFolderName("f.png"))
    }

    @Test
    fun fileDirectlyUnderRootHasNoParentName() {
        // `/f.png` 的父目录是根，根没有名字
        assertEquals("", parentFolderName("/f.png"))
    }

    @Test
    fun rootReturnsItself() {
        assertEquals("/", parentFolderName("/"))
        assertEquals("\\", parentFolderName("\\"))
    }

    @Test
    fun supportsWindowsBackslash() {
        assertEquals("y", parentFolderName("C:\\x\\y\\f.png"))
        assertEquals("y", parentFolderName("C:\\x\\y\\"))
    }

    @Test
    fun handlesRealWorldNamesWithChineseSpacesAndBrackets() {
        // 真实路径长这样：/volume6/Game.Patch N MOD/[miHoYo]/Honkai Impact 3 – 崩坏3/Mods/.Mods/x.png
        assertEquals(
            ".Mods",
            parentFolderName("/volume6/Game.Patch N MOD/[miHoYo]/Honkai Impact 3 – 崩坏3/Mods/.Mods/x.png"),
        )
        assertEquals(
            "(gamebanana)",
            parentFolderName("/root/Mods/.Mods/(gamebanana)/frame0.png"),
        )
    }

    @Test
    fun blankInputReturnsEmpty() {
        assertEquals("", parentFolderName(""))
        assertEquals("", parentFolderName("   "))
    }
}

class ImageDimensionTextTest {

    @Test
    fun formatsBothDimensions() {
        assertEquals("1920×1080", ImageItem(width = 1920, height = 1080).dimensionText)
        // 中间不写空格：三列均分后约 80dp，带空格的 11 个字符会被单行截断
    }

    @Test
    fun missingOrIllegalDimensionsRenderEmpty() {
        assertEquals("", ImageItem(width = null, height = 1080).dimensionText)
        assertEquals("", ImageItem(width = 1920, height = null).dimensionText)
        assertEquals("", ImageItem(width = 0, height = 0).dimensionText)
        assertEquals("", ImageItem(width = -1920, height = 1080).dimensionText)
    }
}

class DetailStatsTest {

    @Test
    fun returnsThreeColumnsInOrder() {
        val stats = statsOf(ImageItem(sizeText = "280.7 KB", width = 1920, height = 1080))

        assertEquals(3, stats.size, "统计区应为三列")
        assertEquals(listOf("大小", "格式", "尺寸"), stats.map { it.label })
        assertEquals("280.7 KB", stats[0].value)
    }

    @Test
    fun missingDimensionsShowPlaceholderNotBlank() {
        val stats = statsOf(ImageItem(sizeText = "1 KB"))

        assertEquals(3, stats.size, "缺尺寸时仍然是三列（结构稳定，只是值占位）")
        assertEquals("—", stats[2].value)
    }

    @Test
    fun onlyDimensionColumnIsCompact() {
        val stats = statsOf(ImageItem(sizeText = "1 KB", width = 1920, height = 1080))

        // 尺寸列走 compact：不拆「数字+单位」分级，且字号小一档（否则九个字符会被截断）
        assertTrue(stats[2].compact, "尺寸列必须 compact")
        assertTrue(!stats[0].compact && !stats[1].compact, "大小/格式仍走原有分级")
    }

    @Test
    fun blankSizeAndFormatFallBackToPlaceholder() {
        val stats = statsOf(ImageItem(width = 640, height = 480))
        assertEquals("—", stats[0].value)
        assertEquals("—", stats[1].value)
        assertEquals("640×480", stats[2].value)
    }
}
