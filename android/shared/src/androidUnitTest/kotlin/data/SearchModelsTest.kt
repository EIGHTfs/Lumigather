// 搜索结果解析与分类反推的测试。

package data

import com.eightfs.lumigather.data.CategoryView
import com.eightfs.lumigather.data.displayName
import com.eightfs.lumigather.data.parseSearchNdjson
import com.eightfs.lumigather.data.relativePath
import com.eightfs.lumigather.data.resolveCategoryOfDir
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private fun category(name: String, rootPath: String) = CategoryView(
    name = name,
    label = name,
    color = "#000000",
    rootPath = rootPath,
    imageCount = 0,
)

private val CATEGORIES = listOf(
    category("分类甲", "/root/alpha"),
    category("分类乙", "/root/alpha/nested"),
)

class SearchModelsTest {

    @Test
    fun resolvesCategoryByLongestRootPrefix() {
        // 两个根互为父子：取最长，否则内层目录会被归到外层分类
        assertEquals("分类乙", resolveCategoryOfDir("/root/alpha/nested/x", CATEGORIES))
        assertEquals("分类甲", resolveCategoryOfDir("/root/alpha/y", CATEGORIES))
        assertEquals("分类甲", resolveCategoryOfDir("/root/alpha", CATEGORIES))
        assertEquals("", resolveCategoryOfDir("/elsewhere/z", CATEGORIES))
    }

    @Test
    fun prefixMustLandOnSeparator() {
        // /root/alpha 不能把 /root/alpha2 也算成自己的
        assertEquals("", resolveCategoryOfDir("/root/alpha2/x", CATEGORIES))
    }

    @Test
    fun parsesNdjsonLinesIntoHits() {
        val ndjson = """
            {"k":"a/b","dir":"/root/alpha/a/b","dirMtime":1700000000000,"items":[{"n":1},{"n":2}]}
            {"k":"c","dir":"/root/alpha/nested/c","dirMtime":1700000001000,"items":[{"n":3}]}
        """.trimIndent()

        val hits = parseSearchNdjson(ndjson, CATEGORIES)

        assertEquals(2, hits.size)
        assertEquals("分类甲", hits[0].category)
        assertEquals(2, hits[0].imageCount)
        assertEquals(1_700_000_000_000L, hits[0].dirMtime)
        assertEquals("分类乙", hits[1].category)
        assertEquals(1, hits[1].imageCount)
    }

    @Test
    fun brokenLineIsSkippedInsteadOfFailingWholeSearch() {
        val ndjson = """
            {"dir":"/root/alpha/good","items":[]}
            这不是 json
            {"dir":"/root/alpha/also-good","items":[{"n":1}]}
            {"items":[]}
        """.trimIndent()

        val hits = parseSearchNdjson(ndjson, CATEGORIES)

        assertEquals(2, hits.size, "坏行与缺 dir 的行跳过，其余保留")
        assertEquals(listOf("/root/alpha/good", "/root/alpha/also-good"), hits.map { it.dir })
    }

    @Test
    fun blankInputGivesEmptyList() {
        assertTrue(parseSearchNdjson("", CATEGORIES).isEmpty())
        assertTrue(parseSearchNdjson("   \n \n", CATEGORIES).isEmpty())
    }

    @Test
    fun displayNameAndRelativePathAreUsableInCards() {
        val hit = parseSearchNdjson(
            """{"dir":"/root/alpha/nested/c","items":[{"n":1}]}""",
            CATEGORIES,
        ).single()

        assertEquals("c", hit.displayName(), "卡片标题取末段")
        // 该目录归属「分类乙」（根 /root/alpha/nested），所以相对路径就是 c
        assertEquals("c", hit.relativePath(CATEGORIES))
    }
}
