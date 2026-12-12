// 顶栏显示什么——由状态层注册，不由渲染层判断。
//
// 这个类型存在的意义就是"结构上杜绝分叉"：顶栏只收两个字符串，
// 它没有能力去读分类、收藏、游客、搜索各自的数据，也就不会出现
// "某个视图忘了给标题、回落到站点名"这类问题。

package ui.components

/**
 * @param title 第一行（必填）
 * @param subtitle 第二行；**null 表示整行不渲染**（连它上面的间距都不留）
 */
data class TopBarContent(
    val title: String,
    val subtitle: String? = null,
)
