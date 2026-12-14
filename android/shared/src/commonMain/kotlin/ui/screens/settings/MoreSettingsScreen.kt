// 更多设置（二级页）：只放低频项 —— 外观与更新。
//
// 为什么单独成页而不是塞在设置一级页底部：主题设一次基本不再动，更新只在需要时查，
// 它们跟「连哪台服务器」「登录的是谁」不在同一个使用频率上。混在一页会让每次进设置
// 都要先扫过一串不常改的项。

package ui.screens.settings

import androidx.compose.runtime.Composable
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.layout.Arrangement
import com.tencent.kuikly.compose.foundation.layout.Column
import com.tencent.kuikly.compose.foundation.layout.PaddingValues
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxSize
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.foundation.lazy.LazyColumn
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.unit.dp
import theme.AppTheme
import theme.ThemeMode
import ui.components.AppCard
import ui.components.AppDivider
import ui.components.AppGroupLabel
import ui.components.AppPillButton
import ui.components.AppSegmented
import ui.components.AppSettingsRow
import ui.components.AppTopBar
import ui.components.ChevronRightIcon
import ui.components.PillVariant
import ui.components.RefreshIcon
import ui.components.ThemeIcon
import ui.screens.state.HomeUiState
import ui.screens.state.UpdateUiState

/**
 * 更多设置：外观（主题）与关于（应用更新）。
 *
 * @param onBack 返回设置一级页。二级页没有底部动作按钮 —— 这里的每一项都是即时生效的，
 *   不需要「保存」这一步
 */
@Composable
fun MoreSettingsScreen(
    themeMode: ThemeMode,
    onThemeChange: (ThemeMode) -> Unit,
    state: HomeUiState,
    onCheckUpdate: () -> Unit,
    onDownloadUpdate: () -> Unit,
    onCancelUpdate: () -> Unit,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val currentVersion = state.localVersionName.ifEmpty { "未知" }

    Column(modifier = modifier.fillMaxSize().background(colors.background)) {
        AppTopBar(title = "更多设置", onBack = onBack)

        LazyColumn(
            modifier = Modifier.fillMaxWidth().weight(1f),
            contentPadding = PaddingValues(
                start = metrics.spacingMd,
                end = metrics.spacingMd,
                bottom = metrics.spacingLg,
            ),
            verticalArrangement = Arrangement.spacedBy(metrics.spacingSm),
        ) {
            item { AppGroupLabel(text = "外观", topPadding = metrics.spacingXs) }
            item {
                AppCard(padding = 0.dp) {
                    AppSettingsRow(
                        title = "主题",
                        leading = { ThemeIcon(color = colors.textSecondary) },
                        trailing = {
                            AppSegmented(
                                options = listOf("浅色", "深色"),
                                selectedIndex = if (themeMode == ThemeMode.Light) 0 else 1,
                                onSelect = { index ->
                                    onThemeChange(if (index == 0) ThemeMode.Light else ThemeMode.Dark)
                                },
                            )
                        },
                    )
                }
            }

            item { AppGroupLabel(text = "关于") }
            item {
                AppCard(padding = 0.dp) {
                    AppSettingsRow(
                        title = "应用更新",
                        value = "当前版本 $currentVersion",
                        leading = { RefreshIcon(color = colors.textSecondary) },
                    )
                    AppDivider(indent = metrics.sizeRowIcon + metrics.spacingSm)
                    AppSettingsRow(
                        title = "检查更新",
                        leading = null,
                        trailing = { ChevronRightIcon(color = colors.textGhost) },
                        onClick = onCheckUpdate,
                    )
                    // 更新过程的各种状态（检查中 / 有新版本 / 下载中 / 失败）内联在这一块里：
                    // 不占全局提示槽，免得盖掉「登录已过期」这类与当前操作直接相关的提示。
                    // 必须用 Column 不能用 Box：状态块会返回「文字 + 间距 + 按钮」多个子元素，
                    // Box 会把它们叠在同一位置画出来（按钮压在文字上）。
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = metrics.spacingMd)
                            .padding(bottom = metrics.spacingSm),
                    ) {
                        UpdateStatusBlock(
                            update = state.update,
                            currentVersion = currentVersion,
                            onCheckUpdate = onCheckUpdate,
                            onDownloadUpdate = onDownloadUpdate,
                            onCancelUpdate = onCancelUpdate,
                        )
                    }
                }
            }
        }
    }
}

// 状态分发：每种状态一块小组件，避免一个函数里塞八种分支
@Composable
private fun UpdateStatusBlock(
    update: UpdateUiState,
    currentVersion: String,
    onCheckUpdate: () -> Unit,
    onDownloadUpdate: () -> Unit,
    onCancelUpdate: () -> Unit,
) {
    when (update) {
        UpdateUiState.Idle -> AppPillButton(
            text = "检查更新",
            onClick = onCheckUpdate,
            variant = PillVariant.Secondary,
        )

        UpdateUiState.Checking -> AppPillButton(
            text = "检查中…",
            onClick = onCheckUpdate,
            variant = PillVariant.Secondary,
            enabled = false,
        )

        is UpdateUiState.Available -> UpdateAvailableBlock(update, onDownloadUpdate)
        is UpdateUiState.Downloading -> UpdateDownloadingBlock(update, onCancelUpdate)
        UpdateUiState.Latest -> UpdateStatusText("已是最新版本 $currentVersion")
        UpdateUiState.InstallStarted -> UpdateStatusText("已调起系统安装界面，请在系统提示里确认安装")
        is UpdateUiState.NeedPermission -> UpdatePermissionBlock(update.appLabel, onDownloadUpdate)
        is UpdateUiState.Failed -> UpdateFailedBlock(update.message, onCheckUpdate)
    }
}

// 有新版本：版本号 + 体积 + 更新说明 + 下载按钮
@Composable
private fun UpdateAvailableBlock(update: UpdateUiState.Available, onDownloadUpdate: () -> Unit) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val release = update.release

    Text(
        text = "新版本 ${release.versionName}",
        color = colors.textPrimary,
        fontSize = metrics.fontSubtitle,
    )
    if (release.sizeBytes > 0) {
        Text(
            text = "体积 ${formatBytes(release.sizeBytes)}",
            color = colors.textFaint,
            fontSize = metrics.fontMicro,
        )
    }
    if (release.releaseNotes.isNotEmpty()) {
        Spacer(Modifier.fillMaxWidth().height(metrics.spacingXs))
        Text(
            text = release.releaseNotes,
            color = colors.textSecondary,
            fontSize = metrics.fontMicro,
        )
    }
    Spacer(Modifier.fillMaxWidth().height(metrics.spacingSm))
    AppPillButton(text = "下载并安装", onClick = onDownloadUpdate)
}

// 下载中：进度文案 + 取消（取消回到可再次下载，不报错）
@Composable
private fun UpdateDownloadingBlock(
    update: UpdateUiState.Downloading,
    onCancelUpdate: () -> Unit,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Text(
        text = "正在下载 ${formatProgress(update.downloadedBytes, update.totalBytes)}",
        color = colors.textPrimary,
        fontSize = metrics.fontCaption,
    )
    Spacer(Modifier.fillMaxWidth().height(metrics.spacingSm))
    AppPillButton(text = "取消", onClick = onCancelUpdate, variant = PillVariant.Ghost)
}

// 需授权：把"接下来做什么"写清楚，用户才知道去系统设置里开哪一项
@Composable
private fun UpdatePermissionBlock(appLabel: String, onDownloadUpdate: () -> Unit) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Text(
        text = "请先允许「$appLabel」安装未知应用，然后回到这里重新点一次「下载并安装」",
        color = colors.textPrimary,
        fontSize = metrics.fontCaption,
    )
    Spacer(Modifier.fillMaxWidth().height(metrics.spacingSm))
    AppPillButton(text = "重新下载并安装", onClick = onDownloadUpdate)
}

// 失败：内联原因 + 重试（不弹 toast、不占用全局提示槽）
@Composable
private fun UpdateFailedBlock(message: String, onCheckUpdate: () -> Unit) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Text(text = message, color = colors.textPrimary, fontSize = metrics.fontCaption)
    Spacer(Modifier.fillMaxWidth().height(metrics.spacingSm))
    AppPillButton(text = "重试", onClick = onCheckUpdate, variant = PillVariant.Secondary)
}

// 纯文本状态（已最新 / 已调起安装）共用一行
@Composable
private fun UpdateStatusText(text: String) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Text(text = text, color = colors.textSecondary, fontSize = metrics.fontCaption)
}

// 下载进度文案：总大小未知时只报已下载，不显示百分比（避免出现 3% 才发现总量是猜的）
private fun formatProgress(downloadedBytes: Long, totalBytes: Long): String {
    if (totalBytes <= 0L) return formatBytes(downloadedBytes)
    val percent = (downloadedBytes * PERCENT_SCALE / totalBytes).toInt()
    return "$percent%（${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}）"
}

// 字节数转可读文本：更新包是 MB 级，KB/MB 两档足够
private fun formatBytes(bytes: Long): String {
    if (bytes < 0L) return "未知大小"
    val kilobytes = bytes / BYTES_PER_KB
    if (kilobytes < BYTES_PER_KB) return "${bytes / BYTES_PER_KB} KB"
    val tenthsOfMegabyte = bytes * TEN / (BYTES_PER_KB * BYTES_PER_KB)
    return "${tenthsOfMegabyte / TEN}.${tenthsOfMegabyte % TEN} MB"
}

private const val PERCENT_SCALE = 100L
private const val BYTES_PER_KB = 1024L
private const val TEN = 10L
