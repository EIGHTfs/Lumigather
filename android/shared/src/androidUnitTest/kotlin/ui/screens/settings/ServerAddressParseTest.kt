// 服务器地址拆段/拼回的测试。
//
// 这几条守的是「已存地址不能因为改界面而失效」：地址栏改成了协议+主机+端口三段，
// 打开设置页时要把旧地址（存的是完整 URL）原样拆开回填，改完再拼回去必须还是同一个地址。
// 所以最硬的一条是往返一致：format(parse(x)) == normalize(x)。

package ui.screens.settings

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ServerAddressParseTest {

    @Test
    fun parsesHostWithPort() {
        val parsed = ServerAddressRules.parse("http://10.10.10.64:8081")
        assertEquals(ServerAddressRules.SCHEME_HTTP, parsed?.scheme)
        assertEquals("10.10.10.64", parsed?.host)
        assertEquals("8081", parsed?.port)
        assertEquals("", parsed?.path)
    }

    @Test
    fun parsesHostWithoutPort() {
        val parsed = ServerAddressRules.parse("http://sa6400.local")
        assertEquals("sa6400.local", parsed?.host)
        assertEquals("", parsed?.port, "没有端口时留空，拼回去也不会出现多余的冒号")
    }

    @Test
    fun detectsSubPathSoItCanBeRejected() {
        // 服务端路由全挂根、没有 basePath：带路径的地址能存下但每个请求都会 404，
        // 所以界面要能"认出"它（拆出 path）并提示用户改掉，而不是默默接受。
        val parsed = ServerAddressRules.parse("http://host:8081/gallery")
        assertEquals("host", parsed?.host)
        assertEquals("8081", parsed?.port)
        assertEquals("/gallery", parsed?.path)
    }

    @Test
    fun normalizeRejectsSubPath() {
        assertNull(
            ServerAddressRules.normalize("http://host:8081/gallery"),
            "带路径的地址一律拒绝保存：它一定连不上，且用户很难自己定位原因",
        )
        // 尾部斜杠不是路径，仍然合法
        assertEquals("http://host:8081", ServerAddressRules.normalize("http://host:8081/"))
    }

    @Test
    fun trailingSlashBecomesEmptyPath() {
        val parsed = ServerAddressRules.parse("http://host:8081/")
        assertEquals("", parsed?.path)
    }

    @Test
    fun parsesHttpsScheme() {
        val parsed = ServerAddressRules.parse("https://host")
        assertEquals(ServerAddressRules.SCHEME_HTTPS, parsed?.scheme)
    }

    @Test
    fun lowercasesSchemeButKeepsHostCase() {
        val parsed = ServerAddressRules.parse("HTTP://MyHost.local:8081")
        assertEquals(ServerAddressRules.SCHEME_HTTP, parsed?.scheme, "协议头要归一成小写")
        assertEquals("MyHost.local", parsed?.host, "主机名的大小写属于用户输入，不该被改写")
    }

    @Test
    fun rejectsEmptyAndSchemeLessInput() {
        assertNull(ServerAddressRules.parse(""))
        assertNull(ServerAddressRules.parse("   "))
        // 没有协议头仍按非法处理（这条归一规则不因界面改三段而放宽）
        assertNull(ServerAddressRules.parse("10.10.10.64:8081"))
        assertNull(ServerAddressRules.parse("sa6400.local"))
    }

    @Test
    fun parsesBracketedIpv6WithPort() {
        // 方括号形式可以把"哪段是端口"讲清楚，所以支持；
        // 主机整段带着括号回填，拼回去不再补括号，往返一致
        val parsed = ServerAddressRules.parse("http://[::1]:8081")
        assertEquals("[::1]", parsed?.host)
        assertEquals("8081", parsed?.port)
        assertEquals("http://[::1]:8081", ServerAddressRules.format("http://", "[::1]", "8081", ""))
    }

    @Test
    fun roundTripMatchesNormalize() {
        // 对任何**合法**地址（不含路径），拼回来的结果必须与归一化结果完全一致。
        // 带路径的地址不在其中：normalize 现在直接拒绝它（见 normalizeRejectsSubPath）
        val cases = listOf(
            "http://10.10.10.64:8081",
            "http://sa6400.local",
            "https://host",
            "HTTP://MyHost.local:8081",
            "http://host:8081/",
            "http://[::1]:8081",
            "  http://host:8081  ",
        )
        cases.forEach { raw ->
            val parsed = ServerAddressRules.parse(raw)
            val expected = ServerAddressRules.normalize(raw)
            assertTrue(parsed != null && expected != null, "应能解析：$raw")
            assertEquals(
                expected,
                ServerAddressRules.format(parsed!!.scheme, parsed.host, parsed.port, parsed.path),
                "往返不一致：$raw",
            )
        }
    }

    @Test
    fun formatOmitsColonWhenPortBlank() {
        assertEquals("http://host", ServerAddressRules.format("http://", "host", "", ""))
        assertEquals("http://host/gallery", ServerAddressRules.format("http://", "host", "", "/gallery"))
    }

    @Test
    fun formatNormalizesSchemeInput() {
        // 切换按钮只会给 http/https，但拼装函数自己也要收口，不能拼出第三种协议
        assertEquals("https://host", ServerAddressRules.format("HTTPS://", "host", "", ""))
        assertEquals("http://host", ServerAddressRules.format("ftp", "host", "", ""))
    }

    @Test
    fun portValidation() {
        assertFalse(ServerAddressRules.isPortValid(""), "空端口不算合法（要填）")
        assertFalse(ServerAddressRules.isPortValid("0"), "0 不是可用端口")
        assertTrue(ServerAddressRules.isPortValid("1"))
        assertTrue(ServerAddressRules.isPortValid("8081"))
        assertTrue(ServerAddressRules.isPortValid("65535"), "上界包含")
        assertFalse(ServerAddressRules.isPortValid("65536"), "上界之上不合法")
        assertFalse(ServerAddressRules.isPortValid("80a"), "含字母不合法")
        assertFalse(ServerAddressRules.isPortValid(" 80"), "带空格不合法")
    }

    @Test
    fun composedAddressPassesNormalize() {
        // 三段拼出来的地址必须能通过既有归一（保存链路依赖它）
        val composed = ServerAddressRules.format("http://", "10.10.10.64", "8081", "")
        assertEquals("http://10.10.10.64:8081", composed)
        assertEquals(composed, ServerAddressRules.normalize(composed))
    }
}
