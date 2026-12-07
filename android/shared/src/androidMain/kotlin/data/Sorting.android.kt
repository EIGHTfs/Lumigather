// 名称比较器的 Android 实现：真正的拼音序。
//
// 用 `java.text.Collator`（China）而不是 `String.compareTo`：
// 后者是 UTF-16 码点序，「NPC」(U+004E) 会排在「共鸣者」(U+5171) 之前 —— 与中文用户直觉相反。
//
// **性能约束是硬要求，不是优化项**：
// `Collator.getInstance` 每次都要查 locale 数据并构造 collator，是重量级操作。
// 133 个文件夹的一次排序约 940 次比较 —— 若逐次比较都 `getInstance`，实测约 94ms；
// 而 `gridEntries` 是派生属性，界面重组时会重算，于是滑动时每帧一次 94ms 排序，
// 主线程直接被钉住（真机表现为滑动卡死）。
// 所以这里的契约是：**一次排序只调一次 `createNameComparator()`**，排序内部复用它。
//
// 也不能做成全局单例：Collator 有状态、非线程安全。
// "一次排序建一次、同线程顺序用"是安全与性能的交点。

package com.eightfs.lumigather.data

import java.text.Collator
import java.util.Locale

actual fun createNameComparator(): Comparator<String> {
    // 只在这里（每次排序的开头）取一次实例
    val collator = Collator.getInstance(Locale.CHINA)
    return Comparator { first, second -> collator.compare(first, second) }
}
