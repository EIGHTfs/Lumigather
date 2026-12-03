// 服务器地址的校验与归一化。纯函数、不依赖平台，所以这些规则可以直接被单测与真机共用。
//
// 为什么要归一化而不是"存用户输入的原样"：同一个服务器有太多种写法
// （尾部斜杠、大小写协议头、前后空格），原样存下来会让"看起来配了两次其实同一个地址"
// 变成两条不同配置，后面排查地址问题时永远对不上。
//
// 为什么必须在 UI 前置校验：地址一旦存进持久化，下次冷启动就会直接拿它去请求；
// 存进去一个非法值等于让用户在启动时看到"地址无效"却不知道是自己上次填错的。

package ui.screens.settings

/**
 * 一个地址拆成的四段（地址栏就是按这个结构编辑的）。
 *
 * [path] 不是给用户编辑的：它只在原地址形如 `http://host:8081/gallery` 时出现，
 * 用来把部署前缀原样带回去 —— 丢了它会让"之前能连上的地址"变成连不上。
 */
data class ParsedAddress(
    val scheme: String,
    val host: String,
    val port: String,
    val path: String,
)

object ServerAddressRules {

    const val SCHEME_HTTP = "http://"
    const val SCHEME_HTTPS = "https://"

    // 段与段之间的分隔
    private const val PORT_SEPARATOR = ':'
    private const val PORT_SEPARATOR_TEXT = ":"

    // 端口的合法范围与默认值（服务端默认监听 8081）
    const val PORT_DEFAULT = "8081"
    private const val PORT_MIN = 1
    private const val PORT_MAX = 65535

    // 空输入的提示：与"格式错误"分开，因为它们的操作不同（一个要填、一个要改）。
    const val MESSAGE_EMPTY = "请先填写服务器地址"

    // 主机名的问题：地址栏拆成三段后，用户不会再把协议写进主机框，
    // 所以这里不再提协议头，只说主机的判据（不能空、不能带空格/斜杠）
    const val MESSAGE_INVALID = "主机名不能为空，且不能包含空格或斜杠"

    // https 的环境说明：写成条件式（"默认未启用"而不是"没有 TLS"）——
    // 服务端将来反代加了证书，这句话仍然成立，不用回来改文案。
    // 它只是说明，不阻止保存：用户可能真的配了 TLS，客户端无权替他判断。
    const val HINT_HTTPS_DEFAULT_OFF = "本服务端默认未启用 https，若连不上请切回 http 或确认已配置 TLS"

    // 带路径的地址单独一条提示：它不是"格式不标准"，而是"能存下但一定连不上"，
    // 单独说清怎么改（只填主机和端口）比笼统说格式错更有用
    const val MESSAGE_PATH_NOT_ALLOWED = "地址里不要带路径（如 /gallery），只填主机和端口"

    // 端口单独一框，所以端口有自己的判据
    const val MESSAGE_PORT_INVALID = "端口需为 1-65535"

    private const val PATH_SEPARATOR = '/'
    private const val SPACE = ' '

    private const val IPV6_OPEN = '['
    private const val IPV6_CLOSE = ']'

    /**
     * 把用户输入变成可用的 baseUrl；非法返回 null。
     *
     * 归一化内容：去首尾空白 → 协议头小写 → 去尾部斜杠。
     * 保留内容：主机名后的子路径（服务端可能部署在 /lumigather 这类前缀下）。
     */
    fun normalize(raw: String): String? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null

        val lowerCased = trimmed.lowercase()
        val scheme = when {
            lowerCased.startsWith(SCHEME_HTTP) -> SCHEME_HTTP
            lowerCased.startsWith(SCHEME_HTTPS) -> SCHEME_HTTPS
            // 没有协议头一律拒绝：补一个默认协议会掩盖"用户以为填的是域名"这类误填。
            // 地址栏改成三段后协议由切换按钮提供，拼出来的永远带协议，所以这条只会拦住
            // 绕过界面直接写存储/单测里的裸主机名。
            else -> return null
        }

        val withoutScheme = trimmed.substring(scheme.length).trimEnd(PATH_SEPARATOR)
        if (withoutScheme.isEmpty()) return null
        if (withoutScheme.contains(SPACE)) return null

        // 主机段（不含路径）必须真的有主机：`http://:8081` 这种只有一个冒号也要拒，
        // 否则会存下一个没有主机名的地址（拼请求时变成 "http://:8081/api/status"，必然失败）
        val hostPart = if (withoutScheme.startsWith(IPV6_OPEN)) {
            // 方括号形式：括号里就是主机，冒号是 IPv6 自己的分隔符，不能当端口分隔符切
            withoutScheme.substringBefore(IPV6_CLOSE)
        } else {
            withoutScheme.substringBefore(PORT_SEPARATOR)
        }
        if (hostPart.isEmpty()) return null

        // 主机后面不允许再有路径：服务端路由全部挂在根（"/api" 前缀也是硬编码的），
        // 没有 basePath 概念。带路径的 baseUrl 会让每个请求变成 /gallery/api/... 而全部 404 ——
        // 那种地址能存下来但一定连不上，用户只能看到"离线"却找不到原因，所以在这里就拒掉。
        // 尾部斜杠已在上面 trimEnd 掉，走到这里还含 "/" 就是真路径。
        if (withoutScheme.contains(PATH_SEPARATOR)) return null

        return scheme + withoutScheme
    }

    /** 端口是否合法：纯数字且在 1-65535 之间（空、0、65536、含字母都算非法）。 */
    fun isPortValid(port: String): Boolean {
        if (port.isBlank()) return false
        if (!port.all { character -> character.isDigit() }) return false
        val value = port.toIntOrNull() ?: return false
        return value in PORT_MIN..PORT_MAX
    }

    /**
     * 把地址拆成四段；拆不出来返回 null。
     *
     * 这个函数**故意比 [normalize] 宽松**：带路径的地址它也能拆出 `path`，
     * 因为调用方需要区分"格式根本读不懂"和"读懂了但里面多了个路径"——
     * 后者要回填到界面上并提示用户改掉，而不是默默丢弃或覆盖。
     * 能不能保存仍然只由 [normalize] 决定。
     *
     * 拆不出来只有两种情况：没有协议头，或主机的方括号没闭合。
     * 调用方拿到 null 时应当**不要**用分段去覆盖原值 —— 否则会把一个能用的地址搞坏。
     *
     * IPv6 走方括号形式（`http://[::1]:8081`）：主机作为 `[::1]` 整段带着括号回填，
     * 拼回去时不再补括号，所以能原样往返。裸 IPv6（`http://::1`）无法与端口区分，不认。
     */
    fun parse(raw: String): ParsedAddress? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        val lowerCased = trimmed.lowercase()
        val scheme = when {
            lowerCased.startsWith(SCHEME_HTTP) -> SCHEME_HTTP
            lowerCased.startsWith(SCHEME_HTTPS) -> SCHEME_HTTPS
            else -> return null
        }
        val afterScheme = trimmed.substring(scheme.length)
        if (afterScheme.contains(SPACE)) return null

        val authority = afterScheme.substringBefore(PATH_SEPARATOR)
        // 尾部的斜杠不算路径（`http://host:8081/` 与 `http://host:8081` 是同一个地址）
        val rawPath = afterScheme.substringAfter(PATH_SEPARATOR, "").trimEnd(PATH_SEPARATOR)
        if (authority.isEmpty()) return null

        val host: String
        val port: String
        if (authority.startsWith(IPV6_OPEN)) {
            val closing = authority.indexOf(IPV6_CLOSE)
            if (closing <= 0) return null
            host = authority.substring(0, closing + 1)
            val rest = authority.substring(closing + 1)
            port = when {
                rest.isEmpty() -> ""
                rest.startsWith(PORT_SEPARATOR_TEXT) -> rest.substring(1)
                // `[::1]abc` 这种既不是端口也不合法的写法
                else -> return null
            }
        } else {
            host = authority.substringBefore(PORT_SEPARATOR)
            port = if (authority.contains(PORT_SEPARATOR)) {
                authority.substringAfter(PORT_SEPARATOR)
            } else {
                ""
            }
        }
        if (host.isEmpty()) return null

        return ParsedAddress(
            scheme = scheme,
            host = host,
            port = port,
            // 带上前导斜杠，与 normalize 的写法保持一致，拼回去时不用再判断
            path = if (rawPath.isEmpty()) "" else PATH_SEPARATOR + rawPath,
        )
    }

    /**
     * 把四段拼回完整地址。
     *
     * 端口留空就不写冒号（`http://host` 而不是 `http://host:`）。
     * 协议只认 http/https 两种，传别的按 http 处理 —— 协议由切换按钮提供，不会是第三种。
     */
    fun format(scheme: String, host: String, port: String, path: String): String {
        val normalizedScheme = if (scheme.trim().lowercase().startsWith("https")) {
            SCHEME_HTTPS
        } else {
            SCHEME_HTTP
        }
        val trimmedHost = host.trim()
        val trimmedPort = port.trim()
        val trimmedPath = path.trim().trimEnd(PATH_SEPARATOR)

        val authority = if (trimmedPort.isEmpty()) trimmedHost else trimmedHost + PORT_SEPARATOR_TEXT + trimmedPort
        val pathPart = when {
            trimmedPath.isEmpty() -> ""
            trimmedPath.startsWith(PATH_SEPARATOR) -> trimmedPath
            else -> PATH_SEPARATOR + trimmedPath
        }
        return normalizedScheme + authority + pathPart
    }

    // UI 直接拿来上屏的一句提示：空串给"请填写"，非法给格式要求。
    fun errorMessageFor(raw: String): String =
        if (raw.isBlank()) MESSAGE_EMPTY else MESSAGE_INVALID
}
