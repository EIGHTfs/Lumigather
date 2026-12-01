// 数值分级（splitStatValue）的边界测试。
//
// 切分规则见 StatValue.kt 顶部注释（数字段 + 空白 + 单位段，单位不得以 -/+ 开头）。
// 这里钉住最容易写错的几类输入：纯数字不能被拆成空单位、版本号与日期不能被劈开、
// 无单位的字母串整体当数字、作者的空白要原样保留。

package ui.blocks

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class StatValueTest {

    @Test
    fun numberWithUnitIsSplitKeepingOriginalSpacing() {
        val parts = splitStatValue("256.0 KB")
        assertEquals("256.0", parts?.number)
        // 原串里有一个空格，suffix 必须把它带上（自己补空格会让 `85%` 与 `85 %` 看起来一样）
        assertEquals(" KB", parts?.suffix)
    }

    @Test
    fun largerUnitKeepsItsSpace() {
        val parts = splitStatValue("1.2 GB")
        assertEquals("1.2", parts?.number)
        assertEquals(" GB", parts?.suffix)
    }

    @Test
    fun percentageWithoutSpaceStaysCompact() {
        val parts = splitStatValue("85%")
        assertEquals("85", parts?.number)
        assertEquals("%", parts?.suffix)
    }

    @Test
    fun pureNumberIsNotSplit() {
        // `68` 没有单位段 → 整体当数字（返回 null）
        assertNull(splitStatValue("68"))
        assertNull(splitStatValue("3080"))
    }

    @Test
    fun lettersOnlyIsNotSplit() {
        // `JPG` 不以数字开头 → 整体当数字样式；
        // 分类名同理（`崩坏3` 末尾虽有数字，但首字符不是数字，不拆）
        assertNull(splitStatValue("JPG"))
        assertNull(splitStatValue("崩坏3"))
    }

    @Test
    fun versionLikeStringIsNotSplit() {
        // 版本号不能被劈成 "0.2.1" + "-rc.2"：剩余段以 `-` 开头，正则不匹配
        assertNull(splitStatValue("0.2.1-rc.2"))
        // 日期同理（`-` 开头），整体当一个值显示，不会出现半个日期变大字
        assertNull(splitStatValue("2026-11-28"))
    }

    @Test
    fun blankInputIsNotSplit() {
        assertNull(splitStatValue(""))
        assertNull(splitStatValue("   "))
    }

    @Test
    fun surroundingWhitespaceIsTrimmedBeforeMatch() {
        val parts = splitStatValue("  12 分钟  ")
        assertEquals("12", parts?.number)
        assertEquals(" 分钟", parts?.suffix)
    }

    @Test
    fun thousandsSeparatorIsPartOfNumber() {
        // 参考的字符集含 `,`：千分位数字要整体当数字，不能被拆成 "1" + ",234 张"
        val parts = splitStatValue("1,234 张")
        assertEquals("1,234", parts?.number)
        assertEquals(" 张", parts?.suffix)
    }
}
