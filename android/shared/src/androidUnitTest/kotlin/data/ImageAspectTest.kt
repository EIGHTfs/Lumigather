// 瀑布流卡片比例的测试。
//
// 这里最值得钉死的是**倒数关系**：服务端给 width/height，项目关心的是"高是宽的几倍"
// （用来判长条/超宽），而 Modifier.aspectRatio 要的是"宽/高"。
// 写反了不会崩，只会让所有图高矮颠倒 —— 长条图变矮、扁图变高，肉眼要盯很久才发现。
//
// 钳制区间 [0.6, 2.0] 与参考实现一致（长条封顶 2 倍宽、超宽保底 0.6 倍宽）。

package data

import com.eightfs.lumigather.data.MAX_HEIGHT_RATIO
import com.eightfs.lumigather.data.MIN_HEIGHT_RATIO
import com.eightfs.lumigather.data.imageAspectRatio
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

private const val DELTA = 0.0005f

class ImageAspectTest {

    @Test
    fun missingDimensionsFallBackToSquare() {
        assertEquals(1f, imageAspectRatio(null, null))
        assertEquals(1f, imageAspectRatio(1000, null))
        assertEquals(1f, imageAspectRatio(null, 1500))
    }

    @Test
    fun illegalDimensionsFallBackToSquare() {
        // 服务端对坏图给 null；但上游也可能塞 0 或负数进来（旧索引、脏数据）
        assertEquals(1f, imageAspectRatio(0, 100))
        assertEquals(1f, imageAspectRatio(100, 0))
        assertEquals(1f, imageAspectRatio(-100, 100))
        assertEquals(1f, imageAspectRatio(100, -100))
    }

    @Test
    fun normalPortraitImageUsesInverseRatio() {
        // 1000x1500：高是宽的 1.5 倍 → aspectRatio 应是 1/1.5 ≈ 0.667（宽比高小 = 竖图）
        assertEquals(1f / 1.5f, imageAspectRatio(1000, 1500), DELTA)
        // 反向核对：若写成 height/width，这里会得到 1.5，与下面长条图的值相同 —— 立刻暴露
        assertEquals(1.5f, imageAspectRatio(1500, 1000), DELTA, "横向图应得到大于 1 的宽高比")
    }

    @Test
    fun tallImageIsCappedAtTwoTimesWidth() {
        // 1000x5000：高是宽的 5 倍 → 被钳到 2.0 → aspectRatio = 0.5（高度 = 2 倍宽）
        assertEquals(0.5f, imageAspectRatio(1000, 5000), DELTA)
        assertEquals(1f / MAX_HEIGHT_RATIO, imageAspectRatio(1000, 5000), DELTA)
    }

    @Test
    fun wideImageIsFlooredAtPointSixTimesWidth() {
        // 5000x1000：高只有宽的 0.2 倍 → 被钳到 0.6 → aspectRatio ≈ 1.667
        assertEquals(1f / MIN_HEIGHT_RATIO, imageAspectRatio(5000, 1000), DELTA)
    }

    @Test
    fun boundaryRatiosAreIncluded() {
        // 恰好 0.6 与 2.0 都在区间内，不该被钳（coerceIn 是闭区间）
        assertEquals(1f / 0.6f, imageAspectRatio(1000, 600), DELTA)
        assertEquals(1f / 2.0f, imageAspectRatio(1000, 2000), DELTA)
        // 再超一点点就该被钳住
        assertEquals(1f / 0.6f, imageAspectRatio(1000, 599), DELTA)
        assertEquals(1f / 2.0f, imageAspectRatio(1000, 2001), DELTA)
    }

    @Test
    fun squareImageStaysSquare() {
        assertEquals(1f, imageAspectRatio(800, 800), DELTA)
    }

    @Test
    fun dimensionsAreParsedFromDirPage() {
        // 服务端给的是可选字段：有就读、缺失或 ≤0 一律 null（下游据此回落正方形）
        val page = com.eightfs.lumigather.data.parseDirPage(
            com.tencent.kuikly.core.nvi.serialization.json.JSONObject(
            """
            {"root":"/root","path":"","sig":1,"subdirs":[],"images":[
              {"name":"a.png","path":"/root/a.png","url":"/api/media?file=%2Froot%2Fa.png",
               "size":"1 KB","modified":"2024-01-01T00:00:00.000Z","width":320,"height":240},
              {"name":"b.png","path":"/root/b.png","url":"/api/media?file=%2Froot%2Fb.png",
               "size":"1 KB","modified":"2024-01-01T00:00:00.000Z"},
              {"name":"c.png","path":"/root/c.png","url":"/api/media?file=%2Froot%2Fc.png",
               "size":"1 KB","modified":"2024-01-01T00:00:00.000Z","width":0,"height":-5}
            ]}
            """.trimIndent(),
            ),
        )

        val images = page.images
        assertEquals(320, images[0].width)
        assertEquals(240, images[0].height)
        assertNull(images[1].width, "字段缺失应为 null")
        assertNull(images[1].height)
        assertNull(images[2].width, "≤0 应归一成 null")
        assertNull(images[2].height)
    }
}
