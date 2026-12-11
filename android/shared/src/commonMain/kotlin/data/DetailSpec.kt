// 右边栏详情的声明式描述。
//
// 面板该显示什么由数据决定：`DetailScaffold` 只按顺序渲染"存在的区"，
// 不知道也不该知道这是文件夹还是图片 —— 所以它里面没有任何类型判断。
//
// 文件夹没有底部操作，不是"判断出是文件夹所以不画"，而是它的 spec 里 `actions` 就是 null。

package com.eightfs.lumigather.data

import ui.blocks.parentFolderName
import ui.blocks.statsOf
import ui.screens.state.GridEntry

/** 一列指标（大数字 + 小标签）。[compact] 用于"整体小一档"的列（如 1920×1080 这种双维度值）。 */
data class DetailMetric(
    val value: String,
    val label: String,
    val compact: Boolean = false,
)

/** 一行字段（左标签 + 右值）。 */
data class DetailField(val label: String, val value: String)

/** 一个子目录条目。[countText] 直接用后端给的张数，不估算。 */
data class DetailSubdir(val name: String, val countText: String)

/** 子目录区的三态。 */
sealed interface SubdirState {
    data object Loading : SubdirState
    data object Loaded : SubdirState
    data class Failed(val message: String) : SubdirState
}

/** 子目录区。[items] 为空且状态是 Loaded 时表示"确实没有子目录"。 */
data class DetailSubdirs(
    val items: List<DetailSubdir>,
    val state: SubdirState,
) {
    /** 区标题右侧的数量：加载中/失败时没有确定值，返回 null 让调用方不画。 */
    val totalCountOrNull: Int? get() = if (state is SubdirState.Loaded) items.size else null
}

/** 图片预览区。 */
data class DetailPreview(val imageUrl: String, val caption: String)

/** 底部操作区。 */
data class DetailActions(
    val downloadEnabled: Boolean,
    val favoriteEnabled: Boolean,
    val isFavorite: Boolean,
    val onDownload: (() -> Unit)? = null,
    val onToggleFavorite: (() -> Unit)? = null,
    val onClose: (() -> Unit)? = null,
)

/**
 * 一屏详情的完整描述。
 *
 * **每区都是"空则不渲染"**：null 或空列表表示这一区不存在，而不是"存在但隐藏"。
 */
data class DetailSpec(
    val title: String,
    val subtitle: String? = null,
    val metrics: List<DetailMetric> = emptyList(),
    val fields: List<DetailField> = emptyList(),
    val subdirs: DetailSubdirs? = null,
    val preview: DetailPreview? = null,
    val actions: DetailActions? = null,
)

/** 图片详情的 spec。字段组合与既有图片面板保持一致（视觉零回归）。 */
fun imageDetailSpec(
    image: ImageItem,
    subtitle: String?,
    previewUrl: String,
    previewCaption: String,
    isFavorite: Boolean,
    onDownload: (() -> Unit)? = null,
    onToggleFavorite: (() -> Unit)? = null,
    onClose: (() -> Unit)? = null,
): DetailSpec = DetailSpec(
    title = image.name,
    subtitle = subtitle,
    metrics = statsOf(image).map { DetailMetric(value = it.value, label = it.label, compact = it.compact) },
    fields = listOf(DetailField(label = "路径", value = parentFolderName(image.path).ifBlank { "—" })),
    subdirs = null,
    preview = DetailPreview(imageUrl = previewUrl, caption = previewCaption),
    actions = DetailActions(
        downloadEnabled = previewUrl.isNotEmpty(),
        favoriteEnabled = true,
        isFavorite = isFavorite,
        onDownload = onDownload,
        onToggleFavorite = onToggleFavorite,
        onClose = onClose,
    ),
)

/**
 * 文件夹详情的 spec。
 *
 * 字段行只放「名称」「路径」两项：张数在 metrics、子文件夹在 metrics、修改时间在 subtitle，
 * 那三项若重复出现在字段区，同一屏就会看到两次。
 * `actions` 与 `preview` 恒为 null：文件夹没有下载/收藏语义，也没有预览图。
 */
fun folderDetailSpec(
    folder: GridEntry.Folder,
    categoryName: String,
    subdirs: DetailSubdirs? = null,
): DetailSpec {
    val timeText = folderTimeText(folder.mtime)
    val subtitle = when {
        categoryName.isEmpty() -> timeText.ifEmpty { null }
        timeText.isEmpty() -> categoryName
        else -> "$categoryName · $timeText"
    }

    return DetailSpec(
        title = folder.name,
        subtitle = subtitle,
        metrics = listOf(
            // 张数是"含所有后代"的总数：标签写「张图片」，文案细节交给 folderImageCountText 的语义
            DetailMetric(
                value = if (folder.count >= 0) folder.count.toString() else "—",
                label = "张图片",
            ),
            DetailMetric(value = folderSubFoldersText(folder.hasSub), label = "子文件夹"),
        ),
        // 字段区只放"没被挪到别处"的两项：
        // 张数 → metrics[0]，子文件夹 → metrics[1]，修改时间 → subtitle。
        // 所以不能沿用"一次性列出全部字段"的旧做法（那份会给出 5 行），否则那三项会同屏出现两次。
        // 文案常量仍然复用 FolderInfoLabels，不重复定义。
        fields = buildList {
            add(DetailField(label = FolderInfoLabels.NAME, value = folder.name))
            if (folder.path.isNotBlank()) {
                add(DetailField(label = FolderInfoLabels.PATH, value = folder.path))
            }
        },
        subdirs = subdirs,
        preview = null,
        // 文件夹没有底部操作 —— 数据里就没有这一区，不是靠判断去掉
        actions = null,
    )
}
