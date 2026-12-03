// 目录位置记忆的本地持久化声明。
//
// 记的是「每个分类上次停在分类根下的哪一层」，与服务器地址、登录态用同一套
// interface + expect/actual 模式、同一个 SharedPreferences 文件
// （都是"本机设置"，分文件只会在清理/迁移时漏掉一处）。
//
// 为什么不把整棵目录树或历史栈一起存：用户要的只是"切回这个分类时还在原来那层"。
// 历史栈是会话态（刷新即该丢），存下来反而会出现"点了返回却跳到很久以前"的怪行为。
//
// key 的两级设计（照计划文档 §3.3）：
//   serverKey   —— 规范化后的 baseUrl。两台机器可能配了同一个 rootPath，但内容完全不同，
//                  不隔离就会"记住一个不存在的层级"。
//   categoryKey —— 分类的**绝对路径**而不是分类名。分类改名后记忆不该失效；
//                  而路径真的变了，本来也就该失效。

package com.eightfs.lumigather.data

interface DirMemoryStore {
    /**
     * 读某服务器下某分类上次停留的相对路径；没有记录返回空串（= 分类根）。
     *
     * 实现必须容错：记录损坏/格式不对一律当"没有记录"，不能抛给调用方。
     */
    fun readLastPath(serverKey: String, categoryRoot: String): String

    /**
     * 记一次位置。调用方按"用户导航次数"的频率调用，不需要节流。
     *
     * 写入失败对用户是"下次没记住"，属于可接受的降级，所以实现内部吞掉异常；
     * 调用方仍会再包一层 runCatching —— 存储是增强，不能因为它让导航崩。
     */
    fun writeLastPath(serverKey: String, categoryRoot: String, relativePath: String)

    /**
     * 读某服务器**上次看的分类**（返回分类根绝对路径）；没有记录返回 null。
     *
     * 与 [readLastPath] 分开存：那张表是「分类 → 路径」的二维结构，
     * 往里塞一个"最后看的分类"字段会破坏它的同质性（哪一条算特殊？）。
     */
    fun readActiveCategory(serverKey: String): String?

    /** 记"当前在看哪个分类"。启动恢复时会写回同一个值，无害且幂等。 */
    fun writeActiveCategory(serverKey: String, categoryRoot: String)

    /** 清掉某服务器的全部记录（含"最后看的分类"）。 */
    fun clearServer(serverKey: String)
}

// 平台实现由 androidMain 提供（SharedPreferences）。
expect fun createDirMemoryStore(): DirMemoryStore
