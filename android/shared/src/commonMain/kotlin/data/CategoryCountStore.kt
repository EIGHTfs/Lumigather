// 分类张数的本地缓存：每次启动省掉一轮「每个分类一次 /api/images?limit=1」的探测。
//
// 为什么值得缓存：每个分类的张数都要服务端扫一次盘。实测 8 个分类串行 3.29s、
// 并发 3 约 2.96s —— 并发只快 10%，却让单个请求慢 3–7 倍（NAS 磁盘在打架）。
// 张数不是每次启动都会变，先显示上次的值、后台再刷新，用户不用等这一轮。
//
// 与 DirMemoryStore 同一套 interface + expect/actual 模式、同一个 SharedPreferences 文件：
// 都是「本机设置」，分文件只会在清理/迁移时漏掉一处。
//
// 缓存是增强不是真源：读不到、写不进都只是「这次没有旧数字可先显示」，不影响后续刷新。

package com.eightfs.lumigather.data

/**
 * 左栏条目的缓存键 —— 真实分类与虚拟视图（收藏 / 游客 / 搜索）用同一套键空间，
 * 所以张数缓存只有一套 API，不再分「分类张数」和「虚拟张数」两路。
 */
object SidebarEntryId {
    const val FAVORITES = "virtual:favorites"
    const val GUEST = "virtual:guest"
    const val SEARCH = "virtual:search"

    /** 真实分类：加前缀，避免与服务端来的分类名撞上虚拟键 */
    fun category(name: String): String = "cat:$name"
}

interface CategoryCountStore {
    /** 读某服务器下全部条目的张数（键见 [SidebarEntryId]）；没有记录返回空表。 */
    fun readCounts(serverKey: String): Map<String, Int>

    /** 合并写入：只覆盖给出键，其它键保持 —— 收藏/游客/分类各写各的不会互相冲掉。 */
    fun writeCounts(serverKey: String, counts: Map<String, Int>)

    /** 清掉某服务器的记录（换服务器或清缓存时用）。 */
    fun clearServer(serverKey: String)
}

expect fun createCategoryCountStore(): CategoryCountStore
