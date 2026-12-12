// 分类图片数的展示文案。
//
// 关键约束：**没统计出来就不报数字**。`UNKNOWN` 时给「— 张」而不是「0 张」——
// 后者会让用户以为这个分类真的没有图，而实际上是还没统计过。

package ui.components

import com.eightfs.lumigather.data.CountState

// 未统计/统计失败时的占位：破折号而不是 0
private const val UNKNOWN_COUNT_TEXT = "— 张"
private const val LOADING_COUNT_TEXT = "统计中"
private const val FAILED_COUNT_TEXT = "统计失败"

/**
 * 顶栏与分类行共用的张数文案。
 *
 * @param imageCount 服务端给的图片总数（`CountState.READY` 时才有意义）
 */
internal fun categoryImageCountText(imageCount: Int, countState: CountState): String {
    return when (countState) {
        CountState.UNKNOWN -> UNKNOWN_COUNT_TEXT
        CountState.LOADING -> LOADING_COUNT_TEXT
        CountState.FAILED -> FAILED_COUNT_TEXT
        // 就算状态是 READY，值也可能被服务端写成负数（异常数据），同样不硬报数字
        CountState.READY -> if (imageCount >= 0) "${formatCountThousands(imageCount)} 张" else UNKNOWN_COUNT_TEXT
    }
}

/**
 * 顶栏副标题用的张数文案：**未获取就不显示**（返回 null），而不是显示「— 张」。
 *
 * 与 [categoryImageCountText] 的区别是失败语义：分类行里"统计失败"是个有用的状态提示，
 * 而顶栏只有两行位置，放一个"统计失败"会占掉本该显示数量的地方，不如整行不显示。
 */
internal fun countSubtitle(imageCount: Int, countState: CountState): String? {
    return when (countState) {
        CountState.UNKNOWN, CountState.FAILED -> null
        CountState.LOADING -> LOADING_COUNT_TEXT
        CountState.READY -> if (imageCount >= 0) "${formatCountThousands(imageCount)} 张" else null
    }
}
