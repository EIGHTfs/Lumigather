// 名称比较的 Android 实现：真正的拼音序。
//
// 用 `java.text.Collator`（China）而不是 `String.compareTo`：
// 后者是 UTF-16 码点序，「NPC」(U+004E) 会排在「共鸣者」(U+5171) 之前 —— 与中文用户直觉相反，
// 也与网页端 `Intl.Collator("zh-CN")` 的结果不一致。
//
// **注意 Collator 不是线程安全的**，且 `getInstance` 每次都返回新实例（内部有状态）。
// 所以这里每次比较都新建一份，**不缓存成全局单例** —— 缓存会让并发比较出现不可预测结果。
// 代价：一次排序几十个目录名，微秒级，可以忽略。

package com.eightfs.lumigather.data

import java.text.Collator
import java.util.Locale

actual fun compareNames(first: String, second: String): Int =
    Collator.getInstance(Locale.CHINA).compare(first, second)
