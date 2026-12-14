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

/** 收藏 / 游客上传：虚拟分类的两把钥匙，和真实分类名分开存，避免重名 */
const val VIRTUAL_COUNT_FAVORITES = "favorites"
const val VIRTUAL_COUNT_GUEST = "guest"

interface CategoryCountStore {
    /** 读某服务器下各分类的张数；没有记录返回空表。 */
    fun readCounts(serverKey: String): Map<String, Int>

    /** 记一整批张数（整体替换该服务器的表）。 */
    fun writeCounts(serverKey: String, counts: Map<String, Int>)

    /** 读虚拟分类（收藏 / 游客）上次的张数；没有记录返回空表。 */
    fun readVirtualCounts(serverKey: String): Map<String, Int>

    /** 记一个虚拟分类的张数（键用 VIRTUAL_COUNT_*）。 */
    fun writeVirtualCount(serverKey: String, key: String, count: Int)

    /** 清掉某服务器的记录（换服务器或清缓存时用）。 */
    fun clearServer(serverKey: String)
}

expect fun createCategoryCountStore(): CategoryCountStore
