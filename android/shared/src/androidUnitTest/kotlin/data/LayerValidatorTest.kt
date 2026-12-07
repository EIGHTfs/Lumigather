// 层校验框架与首批四条校验器的测试。

package data

import com.eightfs.lumigather.data.FolderCountValidator
import com.eightfs.lumigather.data.FolderPathValidator
import com.eightfs.lumigather.data.FolderTimeValidator
import com.eightfs.lumigather.data.ImageItem
import com.eightfs.lumigather.data.ImageRef
import com.eightfs.lumigather.data.LayerSnapshot
import com.eightfs.lumigather.data.LayerValidator
import com.eightfs.lumigather.data.LayerValidators
import com.eightfs.lumigather.data.PictureOwnerValidator
import com.eightfs.lumigather.data.ValidationIssue
import com.eightfs.lumigather.data.ValidationSeverity
import ui.screens.state.GridEntry
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private fun folder(
    name: String = "folder-a",
    path: String = "folder-a",
    count: Int = 1,
    hasSub: Boolean = false,
    mtime: Long = 1000L,
) = GridEntry.Folder(name = name, path = path, count = count, mtime = mtime, hasSub = hasSub)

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

private fun snapshot(vararg entries: GridEntry) = LayerSnapshot(
    entries = entries.toList(),
    categoryName = "分类甲",
    relativePath = "",
    rootPath = "/root/x",
)

class LayerValidatorTest {

    @Test
    fun registeringNewValidatorRequiresNoCallerChange() {
        // 核心判据：新增一项只改注册表，调用方永远是 LayerValidators.run(snapshot) 这一句
        val before = LayerValidators.run(snapshot(folder())).size
        val added = LayerValidator { _ ->
            listOf(ValidationIssue("test-only", ValidationSeverity.Warn, "来自新增校验器"))
        }

        LayerValidators.register("test-only", added)
        try {
            val issues = LayerValidators.run(snapshot(folder()))
            assertEquals(before + 1, issues.size, "注册表里多一项，run 的结果就多一条")
            assertTrue(issues.any { it.validator == "test-only" })
        } finally {
            LayerValidators.unregister("test-only")
        }
    }

    @Test
    fun firstBatchIsRegistered() {
        val names = LayerValidators.registeredNames()
        listOf(
            FolderTimeValidator.name,
            FolderCountValidator.name,
            FolderPathValidator.name,
            PictureOwnerValidator.name,
        ).forEach { assertTrue(it in names, "首批校验器应在注册表里：$it") }
    }

    @Test
    fun oneThrowingValidatorDoesNotBreakOthers() {
        val broken = LayerValidator { _ -> error("故意的") }
        val healthy = LayerValidator { _ ->
            listOf(ValidationIssue("healthy", ValidationSeverity.Warn, "我还在"))
        }

        LayerValidators.register("broken", broken)
        LayerValidators.register("healthy", healthy)
        try {
            val issues = LayerValidators.run(snapshot(folder(mtime = 0L)))

            assertTrue(issues.any { it.validator == "healthy" }, "其它校验器必须照常产出")
            val errorIssue = issues.firstOrNull { it.validator == "broken" }
            assertEquals(ValidationSeverity.Error, errorIssue?.severity, "抛异常的校验器折成 Error")
            assertTrue(errorIssue?.message?.contains("故意的") == true, "错误信息里带上异常原文")
        } finally {
            LayerValidators.unregister("broken")
            LayerValidators.unregister("healthy")
        }
    }

    @Test
    fun folderTimeValidatorFlagsZeroMtime() {
        val issues = FolderTimeValidator.validate(snapshot(folder("ok", mtime = 1000L), folder("bad", mtime = 0L)))
        assertEquals(1, issues.size)
        assertTrue(issues.single().message.contains("bad"))
    }

    @Test
    fun folderCountValidatorFlagsUnknownAndContradiction() {
        val issues = FolderCountValidator.validate(
            snapshot(
                folder("ok", count = 5, hasSub = true),
                folder("unknown", count = -1),
                folder("contradiction", count = 0, hasSub = true),
            ),
        )
        assertEquals(2, issues.size, "未知张数与「有子目录却 0 张」各一条")
        assertTrue(issues.any { it.message.contains("unknown") })
        assertTrue(issues.any { it.message.contains("contradiction") })
    }

    @Test
    fun folderPathValidatorFlagsEmptyPath() {
        val issues = FolderPathValidator.validate(snapshot(folder("ok", path = "a/b"), folder("bad", path = "")))
        assertEquals(1, issues.size)
        assertTrue(issues.single().message.contains("bad"))
    }

    @Test
    fun pictureOwnerValidatorAggregatesUnmatchedOwners() {
        val issues = PictureOwnerValidator.validate(
            snapshot(
                folder("matched", hasSub = true),
                picture("p1", ownerDir = "matched"),      // 有对应卡片
                picture("p2", ownerDir = "flattened"),    // 摊平目录：本层没有卡片
                picture("p3", ownerDir = "flattened"),
                picture("p4", ownerDir = null),           // 本层直放图：不参与
            ),
        )

        assertEquals(1, issues.size, "同类问题聚合成一条，不逐张刷屏")
        assertTrue(issues.single().message.contains("2 张图"), "只统计归属目录没有卡片的那些")
    }

    @Test
    fun pictureOwnerValidatorStaysQuietForNormalCases() {
        val issues = PictureOwnerValidator.validate(
            snapshot(
                folder("matched", hasSub = true),
                picture("p1", ownerDir = "matched"),
                picture("p2", ownerDir = null),
            ),
        )
        assertTrue(issues.isEmpty(), "没有摊平图时不该报")
    }
}
