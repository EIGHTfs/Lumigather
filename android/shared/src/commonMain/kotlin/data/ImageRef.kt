// 图片的"身份"：它到底是什么、从哪来。
//
// 为什么不用一个 URL 字符串：网格、详情、下载、放大态判重都要认同一张图，而"同一张图"
// 在不同来源下判据并不一样 —— 服务端普通文件认地址、压缩包内图认"包 + 条目"
// （同一个包内可能有两张图地址长得像）、本机图认 contentUri（根本没有 http 地址）。
// 用一个字符串表达这些，只能靠"地址恰好不同"来区分，来源一多就会撞。
//
// 现在的三个来源：
//   File    —— 服务端普通文件，/api/media?file=...
//   Archive —— 服务端压缩包内图，/api/zip/img?path=...&file=...
//   Local   —— 本机图片（本轮不产生，先把位置留出来，避免以后再改一次全链路）

package com.eightfs.lumigather.data

sealed interface ImageRef {

    /**
     * 服务端侧：都要走 HTTP。
     *
     * 压缩包内图也归在这里（而不是和 Local 并列）：它和普通文件是同一侧 ——
     * 图从服务端的 /api/zip/img 取、列表靠 /api/zip/scan 扫，
     * 本机相册既不会有扫描结果、也不会有包内图。
     */
    sealed interface Server : ImageRef {
        /** 可直接加载的地址（由仓库层/状态层拼好）。 */
        val url: String
    }

    /** 服务端普通文件。 */
    data class File(override val url: String) : Server

    /**
     * 服务端压缩包内图。
     *
     * [url] 仍然带着：拼 `/api/zip/img?path=...&file=...` 的规则属于数据层，
     * 不该下沉到图片适配器 —— 适配器只认 [loadableUrl]，不需要知道包内图的地址怎么拼。
     *
     * [zipPath]/[entry] 单独留着：判重与"这张图来自哪个包"的展示都要它们，
     * 而这两件事都不能靠 url 反推（url 里是编码后的查询串）。
     */
    data class Archive(
        val zipPath: String,
        val entry: String,
        override val url: String,
    ) : Server

    /** 本机图片：/api 一概不参与。 */
    data class Local(val contentUri: String) : ImageRef

    /** 交给图片适配器的地址：服务端两类给 url，本机给 contentUri。 */
    val loadableUrl: String
        get() = when (this) {
            is Server -> url
            is Local -> contentUri
        }

    /**
     * 唯一键：用来判"是不是同一张图"（放大态、选中态、收藏去重都靠它）。
     *
     * - [File] 用地址：服务端同一文件只有一个地址
     * - [Archive] 用「包路径::包内条目」：同一个包内不同条目、不同包内同名条目都必须区分开；
     *   直接拿 url 也能区分，但 url 是编码后的查询串，跨编码规则变化时不稳定
     * - [Local] 用 contentUri
     */
    val key: String
        get() = when (this) {
            is File -> url
            is Archive -> zipPath + KEY_SEPARATOR + entry
            is Local -> contentUri
        }

    companion object {
        // 压缩包键的分隔符：包路径里不会出现这个组合，条目名也不会
        private const val KEY_SEPARATOR = "::"
    }
}
