// 统计数值的「数字 + 单位」分级（纯函数，无 UI 依赖）。
//
// 要解决的问题：`256.0 KB` 如果整串用同一个字号，数字与单位一样重，阅读时抓不住重点。
// 分级后数字用大字号等宽渲染、单位缩到弱化小字跟在后面，数字成为视觉重心。
//
// 切分正则：^([0-9][0-9.,:]*)(\s*)([^0-9\s.,:+\-].*)$
// 三段含义：①数字（可含 . , : 便于千分位与时间 12:30）②作者写的空白 ③单位。
// 单位首字符被排除掉 数字/空白/`.` `,` `:` `+` `-`，因此：
//   - `68`、`3080` 没有单位段 → 整体当数字（返回 null）
//   - `0.2.1-rc.2` 的剩余段以 `-` 开头 → 整体当数字（版本号不能被劈成 "0.2.1" + "-rc.2"）
// 返回 null 的约定就是"整体用数字样式"，调用方不需要再判一次。
//
// 抽成纯函数而不是写在 composable 里：本项目没有 Compose UI 测试环境，
// 而这段正则的边界（版本号、纯数字、百分号）恰恰是最容易写错又最该钉住的地方。

package ui.blocks

/** 拆成两段：[number] 用大字号，[suffix] 用弱化的小字号（含作者原本的空格）。 */
data class StatParts(val number: String, val suffix: String)

// 与参考逐字对应（Kotlin 的 raw string 里 \s 不需要再转义一层）
private val NUMBER_THEN_UNIT = Regex("""^([0-9][0-9.,:]*)(\s*)([^0-9\s.,:+\-].*)$""")

/**
 * 把 `256.0 KB` 拆成 (`256.0`, ` KB`)；返回 null 表示"整体当数字用"：
 * `68`（纯数字）、`JPG`（没有数字开头）、`0.2.1-rc.2`（版本号）、空串。
 *
 * 先 trim 再匹配，但**保留原文里的空格**写进 suffix：`1.2 GB` 与 `85%` 的空白不同，
 * 自己补一个空格会让两种写法看起来一样，反而失真。
 */
fun splitStatValue(value: String): StatParts? {
    val trimmed = value.trim()
    if (trimmed.isEmpty()) return null

    val match = NUMBER_THEN_UNIT.find(trimmed) ?: return null
    val number = match.groupValues[1]
    val spacing = match.groupValues[2]
    val unit = match.groupValues[3]
    // 正则已保证 number / unit 非空，这里只做防御：空数字不算拆成功
    if (number.isEmpty() || unit.isEmpty()) return null
    return StatParts(number = number, suffix = spacing + unit)
}
