// 服务器地址设置界面：首次启动的入口，也是运行中改地址的入口。
//
// 设计取舍：
// 1) 全屏而不是弹层 —— 未配置地址时这是唯一可做的事，弹层会让人以为"关掉就能进主界面"。
// 2) 内容用 LazyColumn —— Kuikly 2.17.0 没有 Modifier.verticalScroll（本项目实测过），
//    要能滚只能上 Lazy 系；键盘弹起时小屏也能滚到下面的按钮。
// 3) 输入用 BasicTextField —— Kuikly compose 的 material3 有 TextField，但它自带固定高度与
//    浮动标签，尺寸和本项目"胶囊输入框"的视觉不一致；BasicTextField 已在本工程侧栏搜索框用过。

package ui.screens.settings

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.text.KeyboardOptions
import com.tencent.kuikly.compose.ui.text.input.KeyboardType
import com.tencent.kuikly.compose.ui.text.input.ImeAction
import com.tencent.kuikly.compose.foundation.layout.Arrangement
import com.tencent.kuikly.compose.foundation.layout.Box
import com.tencent.kuikly.compose.foundation.layout.Column
import com.tencent.kuikly.compose.foundation.layout.PaddingValues
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxSize
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.foundation.layout.size
import com.tencent.kuikly.compose.foundation.layout.width
import com.tencent.kuikly.compose.foundation.lazy.LazyColumn
import com.tencent.kuikly.compose.foundation.shape.RoundedCornerShape
import com.tencent.kuikly.compose.foundation.text.BasicTextField
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.unit.Dp
import com.tencent.kuikly.compose.ui.unit.dp
import com.tencent.kuikly.compose.ui.draw.clip
import com.tencent.kuikly.compose.ui.graphics.SolidColor
import com.tencent.kuikly.compose.ui.text.TextStyle
import theme.AppTheme
import theme.Metrics
import ui.components.AppCard
import ui.components.AppDivider
import ui.components.AppGroupLabel
import ui.components.AppSettingsRow
import ui.components.AppTopBar
import ui.components.ChevronRightIcon
import ui.components.ServerIcon
import ui.components.SlidersIcon
import ui.components.UserIcon
import ui.components.AppPillButton
import ui.components.PillSize
import ui.components.PillVariant
import ui.screens.state.ConnectionTestState
import ui.screens.state.HomeUiState
import ui.screens.state.UpdateUiState

@Composable
fun ServerSettingsScreen(
    state: HomeUiState,
    // 地址栏三段：协议点一下切换、主机与端口各自输入
    onToggleScheme: () -> Unit,
    onHostChange: (String) -> Unit,
    onPortChange: (String) -> Unit,
    onTestConnection: () -> Unit,
    onSave: () -> Unit,
    onLogin: () -> Unit,
    onLogout: () -> Unit,
    onClose: () -> Unit,
    // 打开二级页「更多设置」（外观、更新都在那一页）
    onOpenMoreSettings: () -> Unit,
    // 改密码（认证域）：表单状态在状态层，这里只传动作
    onOpenChangePassword: () -> Unit,
    onOldPasswordChange: (String) -> Unit,
    onNewPasswordChange: (String) -> Unit,
    onConfirmPasswordChange: (String) -> Unit,
    onSubmitChangePassword: () -> Unit,
    onDismissChangePassword: () -> Unit,
    // 应用更新（走 GitHub Releases，不依赖登录态与服务器地址）
    // 外观：即时生效，不在设置页内部暂存
    modifier: Modifier = Modifier,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val isTesting = state.testState is ConnectionTestState.Testing

    Column(modifier = modifier.fillMaxSize().background(colors.background)) {
        // 顶栏固定在滚动区外：滚到哪都能直接退回主界面
        AppTopBar(title = "设置", onBack = onClose)

        LazyColumn(
            modifier = Modifier.fillMaxWidth().weight(1f),
            contentPadding = PaddingValues(
                start = metrics.spacingMd,
                end = metrics.spacingMd,
                bottom = metrics.spacingMd,
            ),
            verticalArrangement = Arrangement.spacedBy(metrics.spacingSm),
        ) {
            item { AppGroupLabel(text = "连接", topPadding = metrics.spacingXs) }
            item {
                AppCard(padding = 0.dp) {
                    AppSettingsRow(
                        title = "服务器地址",
                        value = connectionSummary(state),
                        leading = { ServerIcon(color = colors.textSecondary) },
                    )
                    AddressField(
                        scheme = state.addressScheme,
                        host = state.addressHost,
                        port = state.addressPort,
                        errorMessage = state.addressError,
                        schemeHint = state.addressSchemeHint,
                        onToggleScheme = onToggleScheme,
                        onHostChange = onHostChange,
                        onPortChange = onPortChange,
                    )
                    ConnectionStatusCard(state = state)
                }
            }

            // 账号块放在连接之后：先确认"连得上"，再谈"登录谁"
            item { AppGroupLabel(text = "账号") }
            item {
                AccountCard(
                    state = state,
                    onLogin = onLogin,
                    onLogout = onLogout,
                    onOpenChangePassword = onOpenChangePassword,
                )
            }

            item { AppGroupLabel(text = "更多") }
            item {
                AppCard(padding = 0.dp) {
                    AppSettingsRow(
                        title = "更多设置",
                        leading = { SlidersIcon(color = colors.textSecondary) },
                        trailing = { ChevronRightIcon(color = colors.textGhost) },
                        onClick = onOpenMoreSettings,
                    )
                }
            }

            item { SettingsHint() }
        }

        // 底部动作区固定在滚动区外：滚到页面中间时两个按钮仍然按得到
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = metrics.spacingMd)
                .padding(bottom = metrics.spacingMd),
            horizontalArrangement = Arrangement.spacedBy(metrics.spacingSm),
        ) {
            AppPillButton(
                text = if (isTesting) "连接中…" else "测试连接",
                onClick = onTestConnection,
                modifier = Modifier.weight(1f),
                variant = PillVariant.Secondary,
                enabled = !isTesting,
            )
            AppPillButton(
                text = "保存并进入",
                onClick = onSave,
                modifier = Modifier.weight(1f),
                // 主机为空或端口越界时直接禁用：这类输入归一也会通过（端口范围不在归一里），
                // 放它走到底只会存进一个连不上的地址
                enabled = !isTesting && state.addressSaveEnabled,
            )
        }
    }

    // 改密码弹层挂在页面根部（不在 LazyColumn 的 item 里）：
    // 弹层的显示与页面滚动互不影响，放进列表会随滚动被回收。
    ChangePasswordSheet(
        visible = state.changePasswordOpen,
        oldPassword = state.changePasswordOld,
        newPassword = state.changePasswordNew,
        confirmPassword = state.changePasswordConfirm,
        needsOldPassword = state.changePasswordNeedsOld,
        mismatch = state.changePasswordMismatch,
        state = state.changePasswordState,
        canSubmit = state.changePasswordSubmittable,
        onOldPasswordChange = onOldPasswordChange,
        onNewPasswordChange = onNewPasswordChange,
        onConfirmPasswordChange = onConfirmPasswordChange,
        onSubmit = onSubmitChangePassword,
        onDismiss = onDismissChangePassword,
    )
}

/**
 * 外观分区：浅色 / 深色两选一。
 *
 * 点一下立刻换肤（状态在主题入口那一层），没有"保存"步骤 —— 外观是可逆的即时选择，
 * 让它走一次保存流程只会让用户犹豫「我改了吗」。
 */
/**
 * 地址输入区。
 *
 * 有错误提示时**同时**保留输入框内容：用户多半是少打了个字符，
 * 清空重填比就地修改更麻烦。
 */
@Composable
private fun AddressField(
    scheme: String,
    host: String,
    port: String,
    errorMessage: String?,
    // 协议相关的环境说明（目前只有 https 那条）；为 null 时不占位
    schemeHint: String?,
    onToggleScheme: () -> Unit,
    onHostChange: (String) -> Unit,
    onPortChange: (String) -> Unit,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    // 输入区缩进到标题文字起始处（图标宽 + 间距）：与卡片内其它行的左边缘对齐，
    // 否则输入框会比上面的标题更靠左，看着像另一个层级的东西
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(
                start = metrics.sizeRowIcon + metrics.spacingSm,
                end = metrics.spacingMd,
                bottom = metrics.spacingSm,
            ),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(metrics.spacingXs),
        ) {
            // 协议只有两种，点一下换一个就够 —— 不值得为它开一个下拉菜单
            AppPillButton(
                text = scheme.removeSuffix(SCHEME_SUFFIX),
                onClick = onToggleScheme,
                variant = PillVariant.Secondary,
                size = PillSize.Compact,
            )
            // 主机占满剩余宽度：域名可能很长（sa6400.local、nas.lan.example.com）
            AddressSegment(
                value = host,
                placeholder = HOST_PLACEHOLDER,
                onValueChange = onHostChange,
                modifier = Modifier.weight(1f),
            )
            // 端口固定宽度：按「5 位数字 + 两侧内边距 + 光标余量」算出来，再宽就是挤占主机名
            AddressSegment(
                value = port,
                placeholder = ServerAddressRules.PORT_DEFAULT,
                onValueChange = onPortChange,
                modifier = Modifier.width(portFieldWidth(metrics)),
                numeric = true,
            )
        }

        if (errorMessage != null) {
            Spacer(modifier = Modifier.height(metrics.spacingXs))
            Text(text = errorMessage, color = colors.textSecondary, fontSize = metrics.fontMicro)
        }
        // 与错误提示同一套位置与字号，但字色更弱：它是"环境说明"而不是"这次填错了"，
        // 两者同时出现时（比如端口也填错）用户能一眼分出轻重
        if (schemeHint != null) {
            Spacer(modifier = Modifier.height(metrics.spacingXs))
            Text(text = schemeHint, color = colors.textFaint, fontSize = metrics.fontMicro)
        }
    }
}

/** 一段地址输入框（主机 / 端口共用）：胶囊底 + 占位提示，端口走数字键盘。 */
@Composable
private fun AddressSegment(
    value: String,
    placeholder: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    numeric: Boolean = false,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Box(
        modifier = modifier
            .clip(RoundedCornerShape(metrics.radiusPill))
            .background(colors.container)
            .padding(horizontal = metrics.spacingMd, vertical = metrics.spacingSm),
    ) {
        if (value.isEmpty()) {
            Text(text = placeholder, color = colors.textGhost, fontSize = metrics.fontSubtitle)
        }
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            textStyle = TextStyle(color = colors.textPrimary, fontSize = metrics.fontSubtitle),
            cursorBrush = SolidColor(colors.primary),
            keyboardOptions = KeyboardOptions(
                keyboardType = if (numeric) KeyboardType.Number else KeyboardType.Text,
                imeAction = ImeAction.Done,
            ),
        )
    }
}

/**
 * 连接状态卡：把"还没测 / 正在测 / 成功带版本号 / 失败带原因"四种情况说清楚。
 *
 * 成功与失败都不弹窗：设置页是一次性操作，留在页面上的结论比一闪而过的提示更有用。
 */
@Composable
private fun ConnectionStatusCard(state: HomeUiState) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    // 空闲态只是"引导话术"，不是连接结果：卡片底 + 圆点会给它功能块的重量，看着像能点的区块。
    // 改成左侧一道发丝竖线 + 弱色文字，明确"这是一句提示"；三种结果态仍留在卡片里（它们是要看结论的）。
    if (state.testState is ConnectionTestState.Idle) {
        ConnectionIdleHint(text = IDLE_MESSAGE)
        return
    }

    val (dotColor, message) = when (val testState = state.testState) {
        ConnectionTestState.Idle -> colors.textGhost to IDLE_MESSAGE
        ConnectionTestState.Testing -> colors.primary to TESTING_MESSAGE
        is ConnectionTestState.Success -> colors.primary to "连接成功 · 服务端版本 ${testState.version}"
        is ConnectionTestState.Failure -> colors.textSecondary to "连接失败：${testState.message}"
    }

    // 状态已经长在「连接」这张卡里，不再套第二层卡片 —— 套了会多出一圈边距，
    // 看起来像卡片里又贴了一张卡片
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(
                start = metrics.sizeRowIcon + metrics.spacingSm,
                end = metrics.spacingMd,
                bottom = metrics.spacingSm,
            ),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(metrics.sizeDot)
                .clip(RoundedCornerShape(metrics.radiusPill))
                .background(dotColor),
        )
        Spacer(modifier = Modifier.width(metrics.spacingSm))
        Text(text = message, color = colors.textSecondary, fontSize = metrics.fontSubtitle)
    }
}

/**
 * 空闲态提示：左侧发丝竖线 + 弱色文字，没有任何底色。
 *
 * 竖线高度取一档间距（16dp，正好是一行 13sp 文字的高度）：提示通常只有一行，
 * 线跟着文字走就够；用固定高度而不是撑满行高，是为了将来文案折成两行时线不会变成一根长条。
 */
@Composable
private fun ConnectionIdleHint(text: String) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(
                start = metrics.sizeRowIcon + metrics.spacingSm,
                end = metrics.spacingMd,
                bottom = metrics.spacingSm,
            ),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .width(metrics.thicknessRule)
                .height(metrics.spacingMd)
                .clip(RoundedCornerShape(metrics.radiusPill))
                .background(colors.rule),
        )
        Spacer(modifier = Modifier.width(metrics.spacingSm))
        Text(text = text, color = colors.textFaint, fontSize = metrics.fontSubtitle)
    }
}

// 底部说明：写清"地址只到端口，不要带页面路径以外的查询串"，并说明保存后的行为。
@Composable
private fun SettingsHint() {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Text(
        text = "保存后会立即用新地址重新加载分类，不需要重启应用。" +
            "只填主机和端口，不要带路径（例如 /gallery）：服务端没有子路径部署，" +
            "带路径的地址能存下但每个请求都会 404。",
        color = colors.textFaint,
        fontSize = metrics.fontMicro,
    )
}

private const val IDLE_MESSAGE = "填好地址后可以先点「测试连接」确认能通"

// 协议头在按钮上只显示协议名（http / https），"://" 是拼装时补的
private const val SCHEME_SUFFIX = "://"

// 主机框占位提示：把常见的两种形态都举出来（IP 与域名）
private const val HOST_PLACEHOLDER = "10.0.0.2 或 nas.local"

// 端口框宽度：按「5 位数字 + 两侧内边距 + 光标余量」算，而不是按"差不多"估。
// 上一版取 spacingLg × 2 = 48dp，扣掉两侧各 spacingMd(16dp) 的内边距后，正文区只剩 16dp ≈ 2 位数字，
// 默认值 8081 被裁得看不出前两位，看图的人把它读成了 308 —— 宽度不足会直接导致读错数值，不是好不好看。
// 算式：5 位数字在 13sp 下约 38dp + 两侧内边距 32dp + 光标手柄外溢约 6dp ≈ 76dp；
// 取 spacingLg × 3 + spacingSm = 84dp，留 8dp 余量：容得下 5 位，也不至于把主机名挤没。
internal fun portFieldWidth(metrics: Metrics): Dp =
    metrics.spacingLg * PORT_FIELD_WIDTH_UNITS + metrics.spacingSm

// 3 档大间距：见上面算式，84dp 是"5 位数字够用 + 余量"能凑出的最紧一档
private const val PORT_FIELD_WIDTH_UNITS = 3f
private const val TESTING_MESSAGE = "正在连接服务器…"

/**
 * 账号块：登录态摘要与账号相关动作。
 *
 * 有效期写"30 天内有效 / 3 天内有效"而不是精确时刻：那个时刻是客户端按服务端 TTL 推算的，
 * 显示成精确时间会让人以为它是权威值（真正的判定在服务端）。
 *
 * "服务端未设置密码"的提示留在块内：这条是安全性建议，应该在设置页一直看得到，
 * 不能放进登录弹层（弹层一关就没了）。
 */
@Composable
private fun AccountCard(
    state: HomeUiState,
    onLogin: () -> Unit,
    onLogout: () -> Unit,
    onOpenChangePassword: () -> Unit,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    // 分隔线缩进到标题文字起始处：与行内图标右边缘对齐，线不会顶到图标下面
    val dividerIndent = metrics.sizeRowIcon + metrics.spacingSm

    AppCard(padding = 0.dp) {
        AppSettingsRow(
            title = "登录状态",
            value = state.authSummary,
            leading = { UserIcon(color = colors.textSecondary) },
        )

        AppDivider(indent = dividerIndent)
        AppSettingsRow(
            title = if (state.auth.loggedIn) "修改密码" else "登录",
            trailing = { ChevronRightIcon(color = colors.textGhost) },
            // 改密入口只在登录后给：服务端 /api/change-password 需要鉴权
            // （未设密码的服务器要先"空密码登录"拿到 token，才能设置第一个密码）
            onClick = if (state.auth.loggedIn) onOpenChangePassword else onLogin,
        )

        if (state.auth.loggedIn) {
            AppDivider(indent = dividerIndent)
            AppSettingsRow(
                title = "退出登录",
                danger = true,
                onClick = onLogout,
            )
        }

        if (state.auth.noPassword) {
            Text(
                text = "这台服务器还没有设置访问密码，任何人都能直接进入，建议尽快在服务端设置",
                color = colors.textFaint,
                fontSize = metrics.fontMicro,
                modifier = Modifier.padding(
                    start = dividerIndent,
                    end = metrics.spacingMd,
                    bottom = metrics.spacingSm,
                ),
            )
        }
    }
}

/**
 * 「服务器地址」行右侧的状态摘要。
 *
 * 只说连没连上；具体失败原因在下面那一行展开 —— 摘要位置窄，塞长句会被挤成两行。
 */
private fun connectionSummary(state: HomeUiState): String = when (state.testState) {
    ConnectionTestState.Idle -> "未连接"
    ConnectionTestState.Testing -> "连接中…"
    is ConnectionTestState.Success -> "已连接"
    is ConnectionTestState.Failure -> "连接失败"
}
