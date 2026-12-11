// 详情 spec 的纯数据测试。
//
// 核心判据是"声明式"：文件夹默认没有底部操作，不是靠判断去掉；
// 给它塞上 actions，它就应该有 —— 骨架只认数据。

package data

import com.eightfs.lumigather.data.DetailField
import com.eightfs.lumigather.data.DetailActions
import com.eightfs.lumigather.data.DetailSubdir
import com.eightfs.lumigather.data.DetailSubdirs
import com.eightfs.lumigather.data.ImageItem
import com.eightfs.lumigather.data.ImageRef
import com.eightfs.lumigather.data.SubdirState
import com.eightfs.lumigather.data.folderSubdirCountText
import com.eightfs.lumigather.data.folderDetailSpec
import com.eightfs.lumigather.data.imageDetailSpec
import ui.screens.state.GridEntry
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun image(
    name: String = "a.jpg",
    path: String = "/root/alpha/sub/a.jpg",
    width: Int? = 532,
    height: Int? = 931,
) = ImageItem(
    name = name,
    path = path,
    relativeUrl = "/api/media?file=x",
    sizeText = "53.6 KB",
    modifiedIso = "2023-12-23T10:00:00.000Z",
    url = ImageRef.File("http://t/api/media?file=x"),
    width = width,
    height = height,
)

private fun folder(
    name: String = "sub",
    path: String = "alpha/sub",
    count: Int = 871,
    hasSub: Boolean = true,
    mtime: Long = 1_760_000_000_000L,
) = GridEntry.Folder(name = name, path = path, count = count, mtime = mtime, hasSub = hasSub)

class DetailSpecTest {

    @Test
    fun imageSpecHasThreeMetricsOneFieldPreviewAndActions() {
        val spec = imageDetailSpec(
            image = image(),
            subtitle = "分类甲 · 2023-12-23",
            previewUrl = "http://t/api/media?file=x",
            previewCaption = "532 × 931",
            isFavorite = false,
        )

        assertEquals("a.jpg", spec.title)
        assertEquals("分类甲 · 2023-12-23", spec.subtitle)
        assertEquals(3, spec.metrics.size, "大小 / 格式 / 尺寸")
        assertEquals(listOf("大小", "格式", "尺寸"), spec.metrics.map { it.label })
        assertTrue(spec.metrics.last().compact, "尺寸列整体小一档")
        assertEquals(1, spec.fields.size, "图片只有路径一行")
        assertEquals("路径", spec.fields.single().label)
        assertEquals("sub", spec.fields.single().value, "路径取父目录名")
        assertNull(spec.subdirs, "图片没有子目录区")
        assertNotNull(spec.preview)
        assertNotNull(spec.actions, "图片有底部操作")
    }

    @Test
    fun folderSpecHasTwoMetricsFieldsButNoActionsOrPreview() {
        val spec = folderDetailSpec(folder = folder(), categoryName = "分类甲")

        assertEquals("sub", spec.title)
        assertEquals(2, spec.metrics.size, "张图片 / 子文件夹")
        assertEquals("871", spec.metrics[0].value)
        assertEquals("张图片", spec.metrics[0].label)
        assertEquals("有", spec.metrics[1].value)
        assertEquals("子文件夹", spec.metrics[1].label)

        assertEquals(listOf("名称", "路径"), spec.fields.map { it.label }, "字段区只有这两项，其余在 metrics/subtitle")

        // 核心：不是"判断出是文件夹所以不画"，而是数据里就没有
        assertNull(spec.actions, "文件夹默认没有底部操作")
        assertNull(spec.preview, "文件夹没有预览区")
        assertNull(spec.subdirs, "未请求子目录时该区不存在")
    }

    @Test
    fun folderFieldsDoNotRepeatMetricsOrSubtitle() {
        // 张数在 metrics[0]、子文件夹在 metrics[1]、时间在 subtitle；
        // 这三项若还留在 fields 里，B3 一渲染就会同屏出现两次
        val spec = folderDetailSpec(folder = folder(), categoryName = "分类甲")

        assertEquals(2, spec.fields.size, "字段区恰好 2 项：名称、路径")
        val labels = spec.fields.map { it.label }
        assertEquals(listOf("名称", "路径"), labels)

        assertTrue("图片" !in labels, "张数已挪到 metrics，不能重复出现")
        assertTrue("子文件夹" !in labels, "子文件夹已挪到 metrics，不能重复出现")
        assertTrue("修改时间" !in labels, "时间已挪到 subtitle，不能重复出现")
    }

    @Test
    fun folderWithoutPathShowsOnlyNameField() {
        // relPath 为空（当前层就是根）时路径行省掉，不留空值
        val spec = folderDetailSpec(folder = folder(path = ""), categoryName = "分类甲")

        assertEquals(listOf("名称"), spec.fields.map { it.label })
    }

    @Test
    fun folderSpecWithActionsInjectedWouldRenderThem() {
        // 骨架只看数据：给文件夹塞上 actions，它就应当有底栏
        val withActions = folderDetailSpec(folder = folder(), categoryName = "分类甲").copy(
            actions = DetailActions(downloadEnabled = true, favoriteEnabled = true, isFavorite = false),
        )

        assertNotNull(withActions.actions, "数据驱动：有 actions 就该渲染底栏")
        assertTrue(withActions.actions!!.downloadEnabled)
    }

    @Test
    fun unknownTimeKeepsSubtitleWithoutTime() {
        val spec = folderDetailSpec(folder = folder(mtime = 0L), categoryName = "分类甲")

        assertEquals("分类甲", spec.subtitle, "时间未知时不拖一个空分隔符")
        assertTrue(spec.fields.none { it.label == "修改时间" }, "时间在 subtitle，字段区不该再有这一行")
    }

    @Test
    fun unknownCountAndHasSubMapToExpectedMetrics() {
        val spec = folderDetailSpec(folder = folder(count = -1, hasSub = false), categoryName = "分类甲")

        assertEquals("—", spec.metrics[0].value, "张数未知不编数字")
        assertEquals("无", spec.metrics[1].value)
    }

    @Test
    fun subdirsAreaCarriesThreeStates() {
        val loading = DetailSubdirs(emptyList(), SubdirState.Loading)
        assertNull(loading.totalCountOrNull, "加载中没有确定数量")

        val failed = DetailSubdirs(emptyList(), SubdirState.Failed("网络错误"))
        assertNull(failed.totalCountOrNull, "失败时也不报数量")

        val loaded = DetailSubdirs(
            listOf(DetailSubdir("NPC", "12 张"), DetailSubdir("其他", "5 张")),
            SubdirState.Loaded,
        )
        assertEquals(2, loaded.totalCountOrNull)

        val withSubdirs = folderDetailSpec(folder = folder(), categoryName = "分类甲", subdirs = loaded)
        assertEquals(2, withSubdirs.subdirs?.items?.size)
    }

    @Test
    fun fieldShapeIsPlainLabelValue() {
        // 字段形状与改造前的信息行一一对应（同样的标签与取值规则）
        val fields: List<DetailField> = folderDetailSpec(folder = folder(), categoryName = "分类甲").fields

        assertEquals("sub", fields.first { it.label == "名称" }.value)
        assertEquals("alpha/sub", fields.first { it.label == "路径" }.value, "路径用相对路径")
    }

    @Test
    fun subdirCountTextNeverInventsANumber() {
        // 子目录行的计数文案：后端给了 count 就显示张数，没给（负数）就说"目录"。
        // 关键是负数分支不能变成 "0 张" 或 "-1 张" —— 那是在编一个后端没给的数量。
        assertEquals("12 张", folderSubdirCountText(12))
        assertEquals("0 张", folderSubdirCountText(0))
        assertEquals("目录", folderSubdirCountText(-1))
    }
}
