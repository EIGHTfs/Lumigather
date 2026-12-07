// 网格里的"非图片"卡片：文件夹，以及目录层级用的面包屑条。
//
// 为什么单独成文件：这些卡片是"网格条目"这个抽象的具体形态之一，和图片卡片并列；
// 放在 HomeScreen 里会让那个文件同时承担"布局编排"和"卡片外观"两件事。
//
// 压缩包不在这里：包内图片由服务端 /api/zip/img 逐张给出、直接当普通图片摊进网格，
// 既没有"压缩包卡片"也没有"打开"这一步（见 ArchiveController.loadArchives）。
//
// 两条视觉约定：
//   - **宽度与图片卡片等宽**（跟着网格列宽走），但**高度由内容决定**。
//     早期版本也是 aspectRatio(1f) 的正方形，理由是"混排时行高一致"；
//     实测否决了它：三列下列宽约 190dp，文件夹卡就成了 190×190，中间一大片空白，
//     用户直接反馈"文件夹太大"。改成内容自适应后还有一个额外收益 ——
//     以后卡片里想多显示一行信息（尺寸/时间/子目录数）不用再动高度，它会自己长。
//   - 张数未知（count < 0）显示「目录」而不是「0 张」—— 后端未统计不等于没有图

package ui.screens.main

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import com.tencent.kuikly.compose.foundation.clickable
import com.tencent.kuikly.compose.foundation.layout.Arrangement
import com.tencent.kuikly.compose.foundation.layout.Column
import com.tencent.kuikly.compose.foundation.layout.Row
import com.tencent.kuikly.compose.foundation.layout.Spacer
import com.tencent.kuikly.compose.foundation.layout.fillMaxWidth
import com.tencent.kuikly.compose.foundation.layout.height
import com.tencent.kuikly.compose.foundation.layout.width
import ui.components.clickGestureModifier
import com.eightfs.lumigather.data.folderTimeText
import com.tencent.kuikly.compose.foundation.layout.padding
import com.tencent.kuikly.compose.foundation.lazy.LazyRow
import com.tencent.kuikly.compose.foundation.lazy.rememberLazyListState
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.text.style.TextOverflow
import theme.AppTheme
import ui.components.AppCard
import ui.components.AppPillButton
import ui.components.PillSize
import ui.components.PillVariant

/**
 * 文件夹卡片（三行：图标+名称 / 数量 / 时间）。
 *
 * count < 0 表示后端未统计（不是空目录），显示「目录」。
 * mtime <= 0 表示没拿到时间 → **时间行整行不渲染**（不显示 1970-01-01 这种假值）。
 */
@Composable
fun FolderCard(
    name: String,
    count: Int,
    mtime: Long,
    onClick: () -> Unit,
    // 长按打开右侧栏看这个文件夹的信息。不传就退化成纯点击（与改造前一致）
    onLongClick: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val timeText = folderTimeText(mtime)

    AppCard(
        // 宽度必须显式撑满：调用方通常不传 modifier，不写 fillMaxWidth 会塌成内容宽（比图片窄一截）。
        // 不设高度约束 —— AppCard 内部的 Column 没有 fillMaxSize，高度自然由内容决定。
        modifier = modifier
            .fillMaxWidth()
            // 用项目封装：有 onLongClick 时它才升级到 combinedClickable，
            // 免得每个调用点都去碰带 @ExperimentalFoundationApi 的原始 API
            .then(clickGestureModifier(onClick = onClick, onLongClick = onLongClick)),
        padding = metrics.spacingSm,
    ) {
        // 第一行：图标与名称同行（图标原来独占一行，白占一格高度）
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(text = GLYPH_FOLDER, color = colors.textSecondary, fontSize = metrics.fontSubtitle)
            Spacer(Modifier.width(metrics.spacingXs))
            // 长名称用单行省略（不做自动滚动）。
            // 自动滚动方案会在每张卡片里塞一个可滚动容器 + 一个自旋协程；
            // 一屏十几张卡片嵌套在网格（本身也是可滚动容器）里，滑动时会卡死 ——
            // 133 个文件夹的层级实测复现。滚动方案要用"不参与布局的位移"重做，见后续任务。
            Text(
                text = name,
                color = colors.textPrimary,
                fontSize = metrics.fontCaption,
                // 必须单行：折行会把「图标+名称」这一行撑成两行，图标就不在视觉中线上了。
                // 配 weight(1f) 才会被省略号截断 —— 只写 maxLines 而没有 weight，
                // 长名称会把卡片撑破（Text 在 Row 里拿不到剩余宽度就不是"溢出"而是"挤爆"）。
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
        }

        // 第二行：数量。原来是 weight(1f) 把张数推到底部（正方形卡片时代），
        // 高度改成内容自然后没有剩余空间可分配，weight 会塌成 0 → 用固定间距。
        Spacer(Modifier.height(metrics.spacingXs))
        Text(
            text = if (count >= 0) "$count 张" else UNKNOWN_COUNT_TEXT,
            color = colors.textFaint,
            fontSize = metrics.fontMicro,
        )

        // 第三行：时间。未知时间不渲染整行，也不留空行占位。
        if (timeText.isNotEmpty()) {
            Spacer(Modifier.height(metrics.spacingXs))
            Text(
                text = timeText,
                color = colors.textFaint,
                fontSize = metrics.fontMicro,
            )
        }
    }
}

/**
 * 面包屑条：任一段可点跳回（段号 = 层级深度，0 = 分类根）。
 *
 * 路径条本身**横向可滑、默认滚到最右**：目录层级可以有四五级，一进来要看到的是"我现在在哪"，
 * 而不是每次都从分类根开始看。层级不做省略/折叠 —— 用户随时能滑回最左看到分类根。
 *
 * 为什么用 LazyRow 而不是 Row + horizontalScroll：这个版本没有 `Modifier.horizontalScroll`
 * （Roll 2.17.0 未提供），能横向滚的只剩 Lazy 系；顶部分类 chip 行也是同一套写法。
 *
 * 「‹ 上级」独立在 LazyRow **外面**：它是导航动作，不是路径的一段，不该跟着路径一起滑走。
 *
 * 手势：本组件挂在网格区**上面**（与挂 `sidebarDragGesture` 的网格 Box 是兄弟节点），
 * 不在那个全屏拖动手势的覆盖范围里，所以横向滑动不会被侧栏手势吃掉（见 AppRoot 的注释）。
 */
@Composable
fun BreadcrumbBar(
    crumbs: List<String>,
    canGoUp: Boolean,
    onGoUp: () -> Unit,
    onCrumbClick: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val lastIndex = crumbs.lastIndex

    val listState = rememberLazyListState()
    // key 用 crumbs：只有层级真的变了（进目录 / 退上级 / 切分类）才滚，
    // 不要用无 key 的 LaunchedEffect —— 那样每次重组都会把用户手动滑到的位置拽回最右。
    LaunchedEffect(crumbs) {
        breadcrumbScrollTarget(crumbs)?.let { target -> listState.scrollToItem(target) }
    }

    Row(
        modifier = modifier.fillMaxWidth().padding(horizontal = metrics.spacingLg, vertical = metrics.spacingXs),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(metrics.spacingXs),
    ) {
        if (canGoUp) {
            AppPillButton(
                text = BACK_LABEL,
                onClick = onGoUp,
                variant = PillVariant.Ghost,
                size = PillSize.Compact,
            )
        }
        LazyRow(
            // weight(1f)：剩余宽度全给路径条，超出部分靠滑动看
            modifier = Modifier.weight(1f),
            state = listState,
            horizontalArrangement = Arrangement.spacedBy(metrics.spacingXs),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // 用带 count 的成员重载：网格/其它文件也导入了 items(list) 扩展，避免同名冲突
            items(count = crumbs.size) { index ->
                val label = crumbs[index]
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(metrics.spacingXs),
                ) {
                    // 分隔符跟条目放在同一个 item 里：否则最后一段后面会多出一个 "/"
                    if (index > 0) {
                        Text(text = CRUMB_SEPARATOR, color = colors.textFaint, fontSize = metrics.fontMicro)
                    }
                    Text(
                        text = label,
                        // 最后一段是"你现在在哪"，用正文色；前面的段是路径，弱化但仍可点
                        color = if (index == lastIndex) colors.textPrimary else colors.textSecondary,
                        fontSize = metrics.fontCaption,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.clickable { onCrumbClick(index) },
                    )
                }
            }
        }
    }
}

// 字形图标：本项目不引图标库，与左栏/分类行保持同一种线性字形风格
private const val GLYPH_FOLDER = "📁"
private const val UNKNOWN_COUNT_TEXT = "目录"
private const val BACK_LABEL = "‹ 上级"
private const val CRUMB_SEPARATOR = "/"

/**
 * 面包屑默认应该滚到哪一项；null = 不需要滚。
 *
 * 抽成纯函数是为了能测：这个项目没有 Compose UI 测试环境（无 compose test 依赖），
 * `LazyListState.firstVisibleItemIndex` 拿不到；把"该滚到第几项"这段决策单独钉住，
 * 至少保证规则本身不会退化（层级变化 → 滚到最后一项 = 当前所在层）。
 *
 * 只有一级时返回 0：滚到第 0 项等于回到起点，不产生任何位移，也不会报错。
 */
internal fun breadcrumbScrollTarget(crumbs: List<String>): Int? =
    if (crumbs.isEmpty()) null else crumbs.lastIndex
