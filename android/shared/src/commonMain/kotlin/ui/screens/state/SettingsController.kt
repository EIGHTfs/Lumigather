// 设置子状态机：服务器地址的读写、连接测试、设置界面的进与出。
//
// 它管的是一个"线性流程"（填地址 → 测试 → 保存），但保存这一步有跨功能的副作用：
// 换服务器后旧 token 作废、旧分类与图片全要清掉、内容要整体重载。这些都不是设置该知道的事，
// 所以两个显式回调交给 facade 编排：
//   - [onAddressCommitted]（同步）：地址已落盘，请把其它子状态机里属于旧服务器的痕迹清掉；
//   - [onReloadRequired]（挂起）：清完了，请用新地址重新加载内容。
// 这样设置只知道"我做完了两件事要通知"，不知道谁在响应，依赖方向单向。

package ui.screens.state

import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.DirMemoryStore
import com.eightfs.lumigather.data.ApiResult
import ui.screens.settings.ServerAddressRules
import ui.screens.settings.ServerAddressStore

class SettingsController(
    private val channel: StateChannel,
    private val addressStore: ServerAddressStore,
    // 造临时 client 用（测连接不该污染正在显示的旧数据）
    private val clientFactory: (String, () -> Unit) -> ApiClient,
    // 临时 client 的 401 回调：连的可能是另一台服务器，凭证失效同样要清本地 token
    private val onUnauthorized: () -> Unit,
    private val onAddressCommitted: (String) -> Unit,
    private val onReloadRequired: suspend () -> Unit,
) {

    // 运行中打开设置：预填当前地址，方便用户只改端口这类小改动。
    // 侧栏的开合不在这里改 —— 那是侧栏子状态机的字段，由 facade 在调用本方法前后收栏。
    fun openSettings() {
        val savedAddress = addressStore.read()
        // 已存地址拆成三段回填；拆不出来（没有协议头/方括号不闭合）就留空让用户重填，
        // 但**不覆盖**原值 —— 原值仍在 addressDraft 里，用户不动它就不会被改坏
        val parsed = ServerAddressRules.parse(savedAddress)
        channel.mutate {
            it.copy(
                settingsOpen = true,
                addressDraft = savedAddress,
                addressScheme = parsed?.scheme ?: ServerAddressRules.SCHEME_HTTP,
                addressHost = parsed?.host.orEmpty(),
                // 原地址没写端口时给默认值：端口框需要一个可编辑的起点，而服务端默认就是 8081
                addressPort = parsed?.port?.takeIf { port -> port.isNotEmpty() }
                    ?: ServerAddressRules.PORT_DEFAULT,
                addressPath = parsed?.path.orEmpty(),
                // 历史里若存过带路径的地址（能存下但一定连不上）：先提示，用户改一下就好
                addressError = if (!parsed?.path.isNullOrEmpty()) {
                    ServerAddressRules.MESSAGE_PATH_NOT_ALLOWED
                } else {
                    null
                },
                testState = ConnectionTestState.Idle,
                hasSavedAddress = savedAddress.isNotBlank(),
            )
        }
    }

    /**
     * 直接给一整串地址（旧入口，测试也用它）。
     *
     * 现在界面上已经不用它了，但保留有两个理由：一是冷启动/外部注入时给的是完整地址；
     * 二是既有用例按"给地址 → 保存"的粒度断言行为，改成三段粒度反而会丢失覆盖。
     * 能拆就顺手把三段同步好，拆不出来就只留 draft —— 让保存链路的归一去报错。
     */
    fun updateAddressDraft(address: String) {
        val parsed = ServerAddressRules.parse(address)
        channel.mutate {
            if (parsed == null) {
                it.copy(addressDraft = address, addressError = null)
            } else {
                it.copy(
                    addressDraft = address,
                    addressScheme = parsed.scheme,
                    addressHost = parsed.host,
                    addressPort = parsed.port.ifEmpty { ServerAddressRules.PORT_DEFAULT },
                    addressPath = parsed.path,
                    addressError = null,
                )
            }
        }
    }

    // 三段里任何一段变了都走这里：重算完整地址写进 addressDraft（存储与校验链路不用改）
    fun updateAddressHost(host: String) = applyAddressParts(host = host)

    fun updateAddressPort(port: String) = applyAddressParts(port = port)

    // 点一下换协议：只改这一段，主机与端口原样保留
    fun toggleAddressScheme() = applyAddressParts(
        scheme = if (channel.state.addressScheme == ServerAddressRules.SCHEME_HTTPS) {
            ServerAddressRules.SCHEME_HTTP
        } else {
            ServerAddressRules.SCHEME_HTTPS
        },
    )

    private fun applyAddressParts(scheme: String? = null, host: String? = null, port: String? = null) {
        channel.mutate { current ->
            val nextScheme = scheme ?: current.addressScheme
            val nextHost = host ?: current.addressHost
            val nextPort = port ?: current.addressPort
            current.copy(
                addressScheme = nextScheme,
                addressHost = nextHost,
                addressPort = nextPort,
                // 用户一动就丢弃旧地址里的子路径：那条路径正是"连不上"的原因，留着会一直被拒
                addressPath = "",
                addressDraft = ServerAddressRules.format(nextScheme, nextHost, nextPort, ""),
                addressError = null,
            )
        }
    }

    /**
     * 只测试不保存：用户可能只是想确认"地址对不对"，没打算立刻切换。
     *
     * 用临时 ApiClient 而不是正式仓库：测试失败不该影响正在显示的旧数据。
     */
    suspend fun testAddress() {
        val draft = channel.state.addressDraft
        // 端口单独一框，所以先单独判它：把「端口填错」和「地址格式不对」分开说，用户才知道改哪个框
        if (!ServerAddressRules.isPortValid(channel.state.addressPort)) {
            channel.mutate {
                it.copy(
                    addressError = ServerAddressRules.MESSAGE_PORT_INVALID,
                    testState = ConnectionTestState.Idle,
                )
            }
            return
        }
        val normalized = ServerAddressRules.normalize(draft)
        if (normalized == null) {
            channel.mutate {
                it.copy(
                    addressError = ServerAddressRules.errorMessageFor(draft),
                    testState = ConnectionTestState.Idle,
                )
            }
            return
        }

        channel.mutate { it.copy(addressError = null, testState = ConnectionTestState.Testing) }
        val result = clientFactory(normalized, onUnauthorized).fetchStatus()
        channel.mutate { current ->
            current.copy(
                testState = when (result) {
                    is ApiResult.Ok -> ConnectionTestState.Success(result.value.version)
                    is ApiResult.Err -> ConnectionTestState.Failure(result.error.userMessage)
                },
            )
        }
    }

    /**
     * 保存并立即生效：校验 → 持久化 → 重载内容。
     *
     * "立即生效"是这个功能的重点：改完地址要求用户重启应用，等于把配置藏起来。
     */
    suspend fun saveAddress() {
        val draft = channel.state.addressDraft
        // 端口非法时归一也会通过（normalize 不判端口范围），所以这里必须先单独拦一次，
        // 否则会把一个连不上的端口存进去，用户之后只能看到"离线"
        if (!ServerAddressRules.isPortValid(channel.state.addressPort)) {
            channel.mutate { it.copy(addressError = ServerAddressRules.MESSAGE_PORT_INVALID) }
            return
        }
        val normalized = ServerAddressRules.normalize(draft)
        if (normalized == null) {
            channel.mutate { it.copy(addressError = ServerAddressRules.errorMessageFor(draft)) }
            return
        }

        // 先记下旧地址的 key：换服务器后旧服务器的目录记忆一律作废
        // （两台的路径体系完全不同，留着既占地方、也可能在同名 rootPath 上造成误解）
        // 换地址**不清**旧服务器的目录记忆：隔离靠 serverKey 已经成立（不同服务器各记一份），
        // 而用户切回旧地址时能直接停在上次的位置 —— 记忆只有几十条字符串，留着比清掉划算。
        // （原先这里调过 clearServer，理由写的是"占地方/同名 rootPath 误解"；前者量级可忽略，
        //   后者由 serverKey 隔离本身就挡住了。）
        addressStore.write(normalized)
        channel.mutate {
            it.copy(
                settingsOpen = false,
                hasSavedAddress = true,
                addressDraft = normalized,
                addressError = null,
                testState = ConnectionTestState.Idle,
            )
        }
        // 同步清理（旧 token / 旧分类 / 旧搜索词），再整体重载。
        // 两步之间没有挂起点，所以 UI 看不到"地址已换但还显示旧图"的中间态。
        onAddressCommitted(normalized)
        onReloadRequired()
    }

    // 从设置界面退回主界面。没配过地址时不允许退：退出去也没有内容可看。
    fun closeSettings() {
        if (!channel.state.hasSavedAddress) return
        channel.mutate {
            it.copy(settingsOpen = false, addressError = null, testState = ConnectionTestState.Idle)
        }
    }

    // 冷启动且没有可用地址：直接停在设置界面（这是唯一可做的事）
    fun enterSettingsMode(hasSavedAddress: Boolean) {
        channel.mutate {
            it.copy(
                isLoadingCategories = false,
                settingsOpen = true,
                addressDraft = "",
                addressError = null,
                testState = ConnectionTestState.Idle,
                hasSavedAddress = hasSavedAddress,
            )
        }
    }

    // 浏览子状态机成功拉到分类后告知"这台服务器现在可用了"，避免两个子状态机各写同一个字段
    fun markAddressSaved() {
        channel.mutate { it.copy(hasSavedAddress = true) }
    }
}
