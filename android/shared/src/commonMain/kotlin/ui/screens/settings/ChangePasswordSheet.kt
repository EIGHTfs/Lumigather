// 修改密码弹层。
//
// 只做两件本地判断：**提交中不重复提交**、**两次新密码是否一致**（纯输入校验）。
// 新密码长度下限、旧密码是否正确一律由服务端裁决 —— 它返回什么文案就显示什么
// （`密码至少 4 位` / `旧密码错误`），这里不重复实现任何密码规则。
//
// 旧密码框只在"服务端已设过密码"时出现：判据来自 `/api/status` 的 needsSetup
// （服务端 `needsSetup: !c.passwordHash` 是唯一知道有没有 passwordHash 的地方），
// 客户端存在 AuthUiState.noPassword 里。首次设置密码时服务端不校验 oldPassword，
// 多一个输入框只会让人以为必须填旧密码。
//
// 成功提示留在弹层里（不自动关闭）：改密是低频且重要的动作，让用户自己确认"已修改"再关，
// 比闪一下就消失更可信。且改密**不会**让已签发的 token 失效（服务端会话表与 passwordHash 无关），
// 所以成功后也不需要强制重登。

package ui.screens.settings

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.layout.Arrangement
import com.tencent.kuikly.compose.foundation.layout.Box
import com.tencent.kuikly.compose.foundation.layout.Column
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.foundation.shape.RoundedCornerShape
import com.tencent.kuikly.compose.foundation.text.BasicTextField
import com.tencent.kuikly.compose.material3.ModalBottomSheet
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.draw.clip
import com.tencent.kuikly.compose.ui.graphics.SolidColor
import com.tencent.kuikly.compose.ui.text.TextStyle
import com.tencent.kuikly.compose.ui.text.input.PasswordVisualTransformation
import theme.AppTheme
import ui.components.AppPillButton
import ui.components.PillSize
import ui.components.PillVariant
import ui.screens.state.ChangePasswordUiState

@Composable
fun ChangePasswordSheet(
    visible: Boolean,
    oldPassword: String,
    newPassword: String,
    confirmPassword: String,
    needsOldPassword: Boolean,
    mismatch: Boolean,
    state: ChangePasswordUiState,
    canSubmit: Boolean,
    onOldPasswordChange: (String) -> Unit,
    onNewPasswordChange: (String) -> Unit,
    onConfirmPasswordChange: (String) -> Unit,
    onSubmit: () -> Unit,
    onDismiss: () -> Unit,
) {
    if (!visible) return

    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val isSubmitting = state is ChangePasswordUiState.Submitting

    ModalBottomSheet(
        visible = visible,
        onDismissRequest = onDismiss,
        containerColor = colors.surface,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = metrics.spacingLg)
                // 底部留白：没有它按钮会贴着屏幕边缘，手势条区域很难点准
                .padding(bottom = metrics.spacingLg),
            verticalArrangement = Arrangement.spacedBy(metrics.spacingMd),
        ) {
            Text(text = "修改密码", color = colors.textPrimary, fontSize = metrics.fontTitle)
            Text(
                // 不写"至少 4 位"这类规则：规则在服务端，客户端抄一遍迟早与它不一致。
                // 用户填错时服务端会把原文返回来，这里照原样显示。
                text = if (needsOldPassword) {
                    "需要先验证当前密码"
                } else {
                    "这台服务器还没有设置密码，这次输入会成为新的访问密码"
                },
                color = colors.textFaint,
                fontSize = metrics.fontCaption,
            )

            if (needsOldPassword) {
                PasswordField(
                    label = "当前密码",
                    value = oldPassword,
                    enabled = !isSubmitting && state !is ChangePasswordUiState.Done,
                    onValueChange = onOldPasswordChange,
                )
            }
            PasswordField(
                label = "新密码",
                value = newPassword,
                enabled = !isSubmitting && state !is ChangePasswordUiState.Done,
                onValueChange = onNewPasswordChange,
            )
            PasswordField(
                label = "确认新密码",
                value = confirmPassword,
                enabled = !isSubmitting && state !is ChangePasswordUiState.Done,
                onValueChange = onConfirmPasswordChange,
            )

            // 两次不一致：这是纯输入校验，本地就能判，不必往返一次
            if (mismatch) {
                StatusLine(text = "⚠ 两次输入的新密码不一致")
            }

            // 失败用服务端原文（如「旧密码错误」「密码至少 4 位」）
            when (state) {
                is ChangePasswordUiState.Failed -> StatusLine(text = "⚠ ${state.message}")
                ChangePasswordUiState.Done -> Text(
                    text = "密码已修改",
                    color = colors.textSecondary,
                    fontSize = metrics.fontMicro,
                )
                else -> Unit
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(metrics.spacingSm),
            ) {
                AppPillButton(
                    text = if (state is ChangePasswordUiState.Done) "完成" else "取消",
                    onClick = onDismiss,
                    modifier = Modifier.weight(1f),
                    variant = PillVariant.Ghost,
                    size = PillSize.Compact,
                )
                // 改完就只剩"关闭"一个动作，再摆一个禁用的"确定"只会让人以为还能再点
                if (state !is ChangePasswordUiState.Done) {
                    AppPillButton(
                        text = if (isSubmitting) "提交中…" else "确定",
                        onClick = onSubmit,
                        modifier = Modifier.weight(1f),
                        size = PillSize.Compact,
                        enabled = canSubmit,
                    )
                }
            }
        }
    }
}

/**
 * 一行密码输入：小标签 + 胶囊输入框 + 掩码。
 *
 * 用 BasicTextField 而不是 material3 的 TextField：后者自带固定高度与浮动标签，
 * 与整个工程"胶囊输入框"的视觉不一致（地址、搜索框都是这个写法）。
 */
@Composable
private fun PasswordField(
    label: String,
    value: String,
    enabled: Boolean,
    onValueChange: (String) -> Unit,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Column(modifier = Modifier.fillMaxWidth()) {
        Text(text = label, color = colors.textFaint, fontSize = metrics.fontMicro)
        Spacer(modifier = Modifier.height(metrics.spacingXs))
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(metrics.radiusSm))
                .background(colors.container)
                .padding(horizontal = metrics.spacingSm, vertical = metrics.spacingXs),
        ) {
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                modifier = Modifier.fillMaxWidth(),
                enabled = enabled,
                singleLine = true,
                textStyle = TextStyle(color = colors.textPrimary, fontSize = metrics.fontSubtitle),
                cursorBrush = SolidColor(colors.primary),
                // 密码必须掩码：这是输入法可见性与旁窥风险，不是"可选美化"
                visualTransformation = PasswordVisualTransformation(),
            )
        }
    }
}

// 一行状态提示（错误/校验）：项目色板没有红系语义色，用「⚠ + 主文字色」表达，
// 与登录弹层的失败提示同一写法
@Composable
private fun StatusLine(text: String) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Text(text = text, color = colors.textPrimary, fontSize = metrics.fontMicro)
}
