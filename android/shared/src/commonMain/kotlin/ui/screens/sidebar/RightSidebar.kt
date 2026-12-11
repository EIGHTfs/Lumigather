// 右侧详情栏：文件信息（hero）+ 大图预览 + 底部图标栏。
//
// 数据只有一个 [ImageItem]，由页面在选择图片时塞进状态；这里不发请求、不做分页，
// 也不管自己是"从右边滑进来"的（位移在 AppRoot）。
//
// 这一版重排的理由：
//   - 原来顶部有一个「详情」标题栏，而真正的文件名在底部单独飘一行 —— 标题位浪费了，
//     用户第一眼拿不到"这是哪个文件"。现在标题就是文件名（在 [DetailInfoBlock] 里）
//   - 原来「信息 / 操作」两个页签，操作页只有一个下载按钮，占掉整个页签却大半是空白；
//     页签里那个下载与底部大胶囊还重复。现在**没有页签**，操作只在底部图标栏
//   - 底部原来三个等宽大胶囊（下载/收藏/关闭）抢视觉；现在主操作（下载）保留文字胶囊，
//     收藏与关闭改成图标按钮 —— 与"一主两辅"的操作层级一致
//
// 顺序按 hero 语义：先回答"这是什么文件"（文件名 + 分类·修改时间 + 大小/格式），再看大图。

package ui.screens.sidebar

import androidx.compose.runtime.Composable
import com.eightfs.lumigather.data.ImageItem
import com.tencent.kuikly.compose.coil3.rememberAsyncImagePainter
import com.tencent.kuikly.compose.foundation.Image
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.layout.Arrangement
import com.tencent.kuikly.compose.foundation.layout.Column
import com.tencent.kuikly.compose.foundation.layout.PaddingValues
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.width
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxSize
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.foundation.lazy.LazyColumn
import com.tencent.kuikly.compose.foundation.shape.RoundedCornerShape
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.draw.clip
import com.tencent.kuikly.compose.ui.draw.drawBehind
import com.tencent.kuikly.compose.ui.geometry.Offset
import com.tencent.kuikly.compose.ui.layout.ContentScale
import com.tencent.kuikly.compose.ui.unit.dp
import theme.AppTheme
import ui.blocks.DetailPrimaryButton
import ui.blocks.DetailIconButton
import ui.components.HeartIcon
import ui.components.CloseIcon
import com.tencent.kuikly.compose.foundation.layout.heightIn
import com.tencent.kuikly.compose.foundation.layout.Box
import ui.blocks.DetailScaffold
import ui.blocks.subtitleOf
import com.eightfs.lumigather.data.imageDetailSpec
import ui.blocks.DetailInfoBlock
import com.eightfs.lumigather.data.folderDetailSpec
import ui.screens.state.GridEntry
import ui.components.AppEmpty
import ui.components.AppIconButton
import ui.components.AppPillButton
import ui.components.PillSize
import ui.screens.HomeLayout
import ui.screens.state.DownloadUiState
import ui.screens.state.HomeUiState

@Composable
fun RightSidebar(
    state: HomeUiState,
    onDownload: () -> Unit,
    onFavorite: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    onRetrySubdirs: (() -> Unit)? = null,
    onOpenSubdir: ((String) -> Unit)? = null,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val image = state.selectedImage

    // 与左侧栏镜像：面板从右侧滑入，所以只有左侧两角圆、右侧贴边。
    val shape = RoundedCornerShape(
        topStart = metrics.radiusLg,
        topEnd = 0.dp,
        bottomEnd = 0.dp,
        bottomStart = metrics.radiusLg,
    )

    Column(
        modifier = modifier
            .fillMaxSize()
            .clip(shape)
            .background(colors.surface)
            // 与左栏镜像：只在贴着内容的一侧（内侧左缘）描一条发丝线，另一侧贴屏幕边缘不描。
            .drawBehind {
                val strokeWidth = metrics.thicknessRule.toPx()
                val edgeX = strokeWidth / 2f
                drawLine(
                    color = colors.rule,
                    start = Offset(edgeX, 0f),
                    end = Offset(edgeX, size.height),
                    strokeWidth = strokeWidth,
                )
            }
            .padding(horizontal = metrics.spacingSm, vertical = metrics.spacingMd),
        verticalArrangement = Arrangement.spacedBy(metrics.spacingMd),
    ) {
        // 文件夹面板先判：selectedFolder 与 selectedImage 互斥（状态层保证），
        // 谁非空就渲染谁。图片面板那一整块因此可以一行不改地留在下面。
        val folder = state.selectedFolder
        if (folder != null) {
            // 与图片共用同一个骨架：差异全部来自 spec（文件夹的 actions/preview 是 null）
            DetailScaffold(
                spec = folderDetailSpec(
                    folder = folder,
                    categoryName = state.selectedCategoryView?.label.orEmpty(),
                    // null = 没声明（无子目录/未开始加载）→ 整区不渲染
                    subdirs = state.selectedFolderSubdirs,
                ),
                modifier = Modifier.fillMaxSize(),
                onRetrySubdirs = onRetrySubdirs,
                onOpenSubdir = onOpenSubdir,
            )
            return@Column
        }

        if (image == null) {
            AppEmpty(
                modifier = Modifier.fillMaxSize(),
                title = "还没有选中图片",
                hint = "点网格里的任意一张，或长按文件夹看它的信息",
            )
            return@Column
        }

        // 图片详情用 Column 而不是 LazyColumn：它的内容（标题+指标+字段+一张预览）一屏能放下，
        // 之前套 LazyColumn 反而让"内容没超出也能拖动"，手感与该面板的固定布局不符。
        Column(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(metrics.spacingMd),
        ) {
            // 骨架只吃 spec：标题/副标题/指标/字段；预览与底栏由宿主渲染
            DetailScaffold(
                spec = imageDetailSpec(
                    image = image,
                    // 副标题走与改造前同一个格式化函数，保证「分类 · 日期」的拼接一模一样
                    subtitle = subtitleOf(
                        categoryName = state.selectedCategoryView?.label.orEmpty(),
                        modifiedDate = image.modifiedDateText,
                    ).ifEmpty { null },
                    previewUrl = image.url.loadableUrl,
                    previewCaption = image.dimensionText,
                    isFavorite = false,
                ),
            )
            // 预览吃掉剩余高度，但不撑过一档上限：短图不会被拉大，长图也不会把下面挤没
            PreviewImage(image = image, modifier = Modifier.weight(1f))
        }

        ActionStatusLine(state = state)

        BottomActionBar(
            isDownloading = state.downloadState is DownloadUiState.Downloading,
            isFavorite = state.isCurrentImageFavorite,
            isFavoriteMutating = state.isFavoriteMutating,
            onDownload = onDownload,
            onFavorite = onFavorite,
            onClose = onClose,
        )
    }
}

/**
 * 大图预览：等比完整显示（Fit 而不是 Crop）。
 *
 * 详情页的目的是"看清楚这张图"，裁切会让人误判构图；缩略图才用 Crop。
 * 高度给一档上限而不是撑满剩余空间：下面还有信息区，图无限长会把它们挤没。
 *
 * 底色用 `surface`（与栏底同色）而不是 `container`：Fit 缩放必然在长短边留白，
 * 换成与栏底同色后那圈留白在视觉上消失，等于把白边收紧，而不用猜图片宽高。
 */
@Composable
private fun PreviewImage(image: ImageItem, modifier: Modifier = Modifier) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val shape = RoundedCornerShape(metrics.radiusMd)

    // 圆角必须加在**外层容器**上：Kuikly 的 Image 在底层自己绘制，不参与 Compose 的 clip，
    // 直接给 Image 加 clip 会得到一个直角图片（这个坑实测过）。
    Box(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(max = HomeLayout.previewHeight)
            .clip(shape)
            .background(colors.surface),
    ) {
        Image(
            painter = rememberAsyncImagePainter(model = image.url.loadableUrl),
            contentDescription = image.name,
            contentScale = ContentScale.Fit,
            modifier = Modifier.fillMaxSize(),
        )
    }
}

/**
 * 动作结果提示：下载进度/结果，或收藏动作的说明。
 *
 * 一行就够，不做 Toast 也不做弹窗：这类结果用户看完就走，弹窗还得再点一次关闭；
 * 而失败原因（网络/权限/存储）必须留在屏幕上，用户才有机会照着去处理。
 */
@Composable
private fun ActionStatusLine(state: HomeUiState) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    val message = when (val downloadState = state.downloadState) {
        DownloadUiState.Idle -> state.actionHint
        DownloadUiState.Downloading -> "正在保存到相册…"
        is DownloadUiState.Done -> downloadState.message
        is DownloadUiState.Failed -> downloadState.message
    }
    if (message.isNullOrBlank()) return

    // 进行中用更弱的字色，把注意力留给图片本身；结果用次要色，保证能读到
    val color = if (state.downloadState is DownloadUiState.Downloading) colors.textFaint else colors.textSecondary
    Text(
        text = message,
        color = color,
        fontSize = metrics.fontMicro,
        modifier = Modifier.fillMaxWidth().padding(horizontal = metrics.spacingXs),
    )
}

/**
 * 底部操作栏：一主两辅。
 *
 * 下载是主操作，保留文字胶囊（占满剩余宽度、实心主色）；收藏与关闭是常态动作，
 * 收成图标按钮各占一个圆形热区（44dp，满足触屏最小可点区）。
 *
 * 图标不引库：项目禁止新增依赖，用 Canvas 画路径——下载在胶囊里已有文字、无需图标；
 * 收藏用心形（实心/空心区分状态）、关闭用叉，两者与网格角标、左栏共用同一份矢量实现。
 *
 * 下载中把文案改"保存中…"并禁用：这是防重复点击的第一道闸，
 * 与状态层的"下载中直接返回"是两道独立的闸（按钮被绕过时状态层仍能挡住）。
 */
@Composable
private fun BottomActionBar(
    isDownloading: Boolean,
    isFavorite: Boolean,
    isFavoriteMutating: Boolean,
    onDownload: () -> Unit,
    onFavorite: () -> Unit,
    onClose: () -> Unit,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = metrics.spacingXs),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(metrics.spacingXs),
    ) {
        DetailPrimaryButton(
            text = if (isDownloading) "保存中…" else "下载",
            onClick = onDownload,
            modifier = Modifier.weight(1f),
            enabled = !isDownloading,
        )
        DetailIconButton(
            onClick = onFavorite,
            // 收藏处理中禁用：避免连点产生两个相反的增删请求
            enabled = !isFavoriteMutating,
        ) {
            // 已收藏用主色实心，未收藏用次要色空心：状态靠填充而非颜色单独表达
            HeartIcon(
                filled = isFavorite,
                color = if (isFavorite) colors.primary else colors.textSecondary,
            )
        }
        DetailIconButton(onClick = onClose) {
            CloseIcon(color = colors.textSecondary)
        }
    }
}

/// 标签列固定宽度：让右值左边缘对齐成一列，扫读时不用来回找。
private val FOLDER_INFO_LABEL_WIDTH = 64.dp

