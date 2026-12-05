// 收藏条目的尺寸链路测试。
//
// 背景：服务端 `/api/favorites` 会在读列表时按本地文件补 `width`/`height`
// （收藏 json 本身不存这两个字段）。但客户端从来没解析过它们，于是：
//   · 收藏网格的卡片拿不到比例 → 退化成正方形（其他分类是等宽不等高）
//   · 详情页「尺寸」永远是占位符
// 这两条用例把「解析 → 模型 → 派生文案」这条链路钉住。

package data

import com.eightfs.lumigather.data.FavoriteEntry
import com.eightfs.lumigather.data.ImageRef
import com.eightfs.lumigather.data.parseFavoriteEntry
import com.eightfs.lumigather.data.parseUploadedEntry
import com.eightfs.lumigather.data.toImageItem
import com.tencent.kuikly.core.nvi.serialization.json.JSONObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class FavoriteDimensionsTest {

    @Test
    fun parsesDimensionsFromFavoriteResponse() {
        val json = JSONObject(
            """
            {"src":"/api/media?file=%2Fa.jpg","name":"a.jpg","size":"1 KB",
             "width":2027,"height":722,"addedAt":1788258277823}
            """.trimIndent(),
        )

        val entry = parseFavoriteEntry(json)

        assertEquals(2027, entry.width)
        assertEquals(722, entry.height)
    }

    @Test
    fun missingOrIllegalDimensionsAreNull() {
        // 老收藏记录、压缩包内图（服务端不解包所以不给尺寸）、坏数据 → 都该是 null
        val missing = parseFavoriteEntry(JSONObject("""{"src":"/a","name":"a"}"""))
        assertNull(missing.width)
        assertNull(missing.height)

        val illegal = parseFavoriteEntry(JSONObject("""{"src":"/a","name":"b","width":0,"height":-5}"""))
        assertNull(illegal.width, "≤0 一律归一成 null，与图片条目同一判据")
        assertNull(illegal.height)
    }

    @Test
    fun uploadedEntryCarriesDimensions() {
        // 上传图与收藏同一套链路：服务端补字段 → 客户端解析 → 带进 ImageItem
        val json = JSONObject(
            """
            {"id":"u1","src":"/api/media?file=%2Fuploads%2Fa.png","url":"/api/media?file=%2Fuploads%2Fa.png",
             "name":"a.png","width":320,"height":240}
            """.trimIndent(),
        )

        val entry = parseUploadedEntry(json)
        assertEquals(320, entry.width)
        assertEquals(240, entry.height)

        val item = entry.toImageItem(ImageRef.File("http://server.test/api/media?file=%2Fuploads%2Fa.png"))
        assertEquals("320×240", item.dimensionText)
        // 地址来自服务端，客户端不自己拼 /uploads/
        assertEquals("/api/media?file=%2Fuploads%2Fa.png", item.relativeUrl)
    }

    @Test
    fun favoriteImageItemCarriesDimensions() {
        val item = FavoriteEntry(
            src = "/api/media?file=%2Fa.jpg",
            name = "a.jpg",
            size = "403.2 KB",
            width = 2027,
            height = 722,
        ).toImageItem(ImageRef.File("http://server.test/api/media?file=%2Fa.jpg"))

        // 网格靠这两个值算宽高比（等宽不等高），详情页靠 dimensionText 显示尺寸
        assertEquals(2027, item.width)
        assertEquals(722, item.height)
        assertEquals("2027×722", item.dimensionText)
    }
}
