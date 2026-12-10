// 分组折叠状态的纯逻辑。
//
// 用不可变集合 + 返回新集合：折叠状态会被状态层整体替换，原地改会让比较失效。

package com.eightfs.lumigather.data

/**
 * 切换某个分组的折叠状态。
 *
 * 幂等性来自"重复切换回到原状态"：同一个 key 连切两次应回到原来的集合。
 * 空 key 不做任何事 —— 它不指向任何分组，加进去只会在集合里留一个永远匹配不到的项。
 */
fun toggleCollapsedGroup(current: Set<String>, groupKey: String): Set<String> {
    if (groupKey.isEmpty()) return current
    return if (groupKey in current) current - groupKey else current + groupKey
}
