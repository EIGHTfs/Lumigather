// 主界面：顶栏 + 横向分类条 + 图片网格 + 底部固定状态栏。
//
// 这个文件只做编排：拿状态、摆组件、把用户操作转成回调。它不认识任何色值/字号/圆角，
// 也不知道数据从哪来（那是 state/ 与 data/ 的事），更不知道侧栏怎么滑动（那是 AppRoot 的事）。

package ui.screens.main

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import com.eightfs.lumigather.data.ArchiveEntry
import com.eightfs.lumigather.data.ImageItem
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.layout.Arrangement
import com.tencent.kuikly.compose.foundation.layout.Box
import com.tencent.kuikly.compose.foundation.layout.BoxWithConstraints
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
import com.tencent.kuikly.compose.foundation.lazy.LazyRow
import com.tencent.kuikly.compose.foundation.lazy.staggeredgrid.StaggeredGridCells
import com.tencent.kuikly.compose.foundation.lazy.staggeredgrid.StaggeredGridItemSpan
import com.tencent.kuikly.compose.foundation.layout.aspectRatio
import com.eightfs.lumigather.data.SortSpec
import ui.components.GroupHeader
import ui.components.SortBar
import com.eightfs.lumigather.data.SearchHit
import com.eightfs.lumigather.data.displayName
import com.eightfs.lumigather.data.GridBlock
import com.eightfs.lumigather.data.buildGridBlocks
import com.eightfs.lumigather.data.MergeMode
import com.eightfs.lumigather.data.imageAspectRatio
import com.tencent.kuikly.compose.foundation.lazy.staggeredgrid.LazyVerticalStaggeredGrid
import com.tencent.kuikly.compose.foundation.shape.RoundedCornerShape
import com.tencent.kuikly.compose.material3.Text
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.draw.clip
import com.tencent.kuikly.compose.ui.text.style.TextOverflow
import theme.AppTheme
import ui.blocks.ImageCellBlock
import ui.blocks.colorFromHex
import ui.components.AppChip
import ui.components.AppEmpty
import ui.components.AppError
import ui.components.AppIconButton
import ui.components.AppLoading
import ui.screens.HomeLayout
import ui.screens.state.GridEntry
import ui.screens.state.HomeUiState
import ui.screens.state.ContentFilter
import com.tencent.kuikly.compose.animation.core.tween
import com.tencent.kuikly.compose.ui.zIndex
import ui.components.categoryImageCountText
import com.eightfs.lumigather.data.CountState
import com.tencent.kuikly.compose.ui.text.font.FontWeight
import com.tencent.kuikly.compose.ui.text.style.TextAlign
import ui.components.ServerIcon
import ui.components.SettingsIcon
import com.tencent.kuikly.compose.ui.unit.dp
import com.tencent.kuikly.compose.ui.draw.shadow
import ui.components.buildBottomStatusLine

@Composable
fun HomeScreen(
    state: HomeUiState,
    onOpenLeftSidebar: () -> Unit,
    onSelectFilter: (ContentFilter) -> Unit,
    onOpenImage: (ImageItem) -> Unit,
    // 点按图片 = 在 1×1 与 3×3 之间切换（长按才是打开右边栏，走 onOpenImage）
    onTogglePictureExpand: (String) -> Unit,
    onLoadMore: () -> Unit,
    onRetry: () -> Unit,
    onOpenSettings: () -> Unit,
    // 目录层级导航：进子文件夹 / 返回上级 / 面包屑跳回
    onEnterFolder: (String) -> Unit,
    onGoUp: () -> Unit,
    onJumpToCrumb: (Int) -> Unit,
    // 卡片右下角的收藏按钮（压缩包合成 GIF 没有 relativeUrl，不给回调 = 不显示按钮）
    onToggleFavorite: (ImageItem) -> Unit,
    // 排序栏（纯消费者：只有回调，状态在 HomeUiState.sortSpec）
    onSortChange: (SortSpec) -> Unit,
    // 长按文件夹 → 右侧栏显示文件夹信息
    onFolderLongClick: (GridEntry.Folder) -> Unit,
    // 点搜索命中 → 跳到那个目录
    onOpenSearchHit: (SearchHit) -> Unit,
    // 折叠/展开一个分组
    onToggleGroupCollapsed: (String) -> Unit,
    modifier: Modifier = Modifier,
    // 侧栏拖动由 AppRoot 构造后传进来，挂到网格区（避免抢顶部 chip 条的横向滚动）
    gridGestureModifier: Modifier = Modifier,
) {
    val colors = AppTheme.colors

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(colors.background),
    ) {
        TopBar(
            state = state,
            onOpenLeftSidebar = onOpenLeftSidebar,
            onRetry = onRetry,
            onOpenSettings = onOpenSettings,
        )
        CategoryChipsRow(state = state, onSelectFilter = onSelectFilter)

        // 目录层级：面包屑。只在分类视图出现（收藏/游客没有层级概念）
        if (state.isCategoryFilter) {
            if (state.breadcrumbs.isNotEmpty()) {
                BreadcrumbBar(
                    crumbs = state.breadcrumbs,
                    canGoUp = state.canGoUp,
                    onGoUp = onGoUp,
                    onCrumbClick = onJumpToCrumb,
                )
            }
        }

        // 排序栏：分类视图下，只要本层有"可排序单位"就显示。
        // 可排序单位有两种：真文件夹（卡片）与叶子目录分组（组头 + 组内图）。
        // 只判文件夹会让"纯分组层"整条排序栏消失 —— 那种层恰恰最需要排序。
        val folderEntries = remember(
            state.filter,
            state.dirEntries,
            state.sortSpec,
            state.archiveImages,
            state.favoriteImages,
            state.guestImages,
        ) {
            state.gridEntries.filterIsInstance<GridEntry.Folder>()
        }
        val hasGroupedPictures = remember(
            state.filter,
            state.dirEntries,
            state.sortSpec,
            state.archiveImages,
            state.favoriteImages,
            state.guestImages,
        ) {
            state.gridEntries.any { it is GridEntry.Picture && it.ownerDir != null }
        }
        if (state.isCategoryFilter && (folderEntries.isNotEmpty() || hasGroupedPictures)) {
            SortBar(
                field = state.sortSpec.field,
                order = state.sortSpec.order,
                folderCount = folderEntries.size,
                onSortChange = onSortChange,
            )
        }

        // weight(1f)：网格吃掉顶栏与底栏之外的全部高度，翻页与滚动都在这块里发生
        Box(modifier = Modifier.weight(1f).fillMaxWidth().then(gridGestureModifier)) {
            HomeContent(
                state = state,
                onOpenImage = onOpenImage,
                onTogglePictureExpand = onTogglePictureExpand,
                onLoadMore = onLoadMore,
                onRetry = onRetry,
                onEnterFolder = onEnterFolder,
                onGoUp = onGoUp,
                onJumpToCrumb = onJumpToCrumb,
                onToggleFavorite = onToggleFavorite,
                onSortChange = onSortChange,
                onFolderLongClick = onFolderLongClick,
                onOpenSearchHit = onOpenSearchHit,
                onToggleGroupCollapsed = onToggleGroupCollapsed,
            )
        }

        BottomStatusBar(state = state, onOpenSettings = onOpenSettings)
    }
}

/**
 * 顶栏：左 ☰ 开分类栏，中间胶囊显示站点名与连接状态，右 ⟳ 重试整条链路。
 *
 * 中间用「胶囊」而不是普通标题：它同时承载标题与在线状态，圆角底让这块信息在浅底上立起来，
 * 与设计稿顶栏一致。
 */
@Composable
private fun TopBar(
    state: HomeUiState,
    onOpenLeftSidebar: () -> Unit,
    onRetry: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = metrics.spacingLg, vertical = metrics.spacingSm),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(metrics.spacingXs),
    ) {
        AppIconButton(onClick = onOpenLeftSidebar) {
            Text(text = HomeLayout.iconMenu, color = colors.textPrimary, fontSize = metrics.fontTitle)
        }

        TitleCapsule(
            title = state.topBarContent.title,
            subtitle = state.topBarContent.subtitle,
            modifier = Modifier.weight(1f),
        )

        AppIconButton(onClick = onRetry) {
            Text(text = HomeLayout.iconRefresh, color = colors.textPrimary, fontSize = metrics.fontBody)
        }

        // 设置入口：换服务器地址用。放在顶栏最右，与"重试"相邻但不混同 ——
        // 重试是"再试一次当前配置"，设置是"我要换一个服务器"，两者的失败场景完全不同。
        AppIconButton(onClick = onOpenSettings) {
            SettingsIcon(color = colors.textPrimary)
        }
    }
}

// 胶囊标题：主标题一行 + 「状态点 + 状态/版本」一行。
@Composable
private fun TitleCapsule(title: String, subtitle: String?, modifier: Modifier = Modifier) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    Column(
        modifier = modifier
            .clip(RoundedCornerShape(metrics.radiusPill))
            .background(colors.surface)
            .padding(horizontal = metrics.spacingMd, vertical = metrics.spacingXs),
        // 标题居中：胶囊是一个"居中标识牌"，内容靠左会让胶囊左右白边不对称
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = title,
            color = colors.textPrimary,
            fontSize = metrics.fontTitle,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
        )

        // 副标题为空时整行不渲染：连间距都不留，否则胶囊会多出一条空白带
        val subtitleText = subtitle.orEmpty()
        if (subtitleText.isNotEmpty()) {
            Spacer(modifier = Modifier.height(metrics.spacingXs))
            Text(
                text = subtitleText,
                color = colors.textFaint,
                fontSize = metrics.fontMicro,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
            )
        }
    }
}

/**
 * 横向分类条：不用打开侧栏就能连点着换分类。
 *
 * 用 LazyRow 而不是 Row：分类可能被用户配到十几二十个，一次性组合全部会拖慢首屏；
 * 而且这个版本没有 Modifier.horizontalScroll（Roll 2.17.0 未提供），能滚的只剩 Lazy 系。
 */
@Composable
private fun CategoryChipsRow(
    state: HomeUiState,
    onSelectFilter: (ContentFilter) -> Unit,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    if (state.categories.isEmpty()) return

    LazyRow(
        modifier = Modifier.fillMaxWidth(),
        contentPadding = PaddingValues(horizontal = metrics.spacingLg),
        horizontalArrangement = Arrangement.spacedBy(metrics.spacingSm),
    ) {
        // 用带 count 的成员重载而不是 items(list) 扩展：网格那边也导入了同名扩展，避免同名冲突
        items(count = state.categories.size) { index ->
            val category = state.categories[index]
            AppChip(
                label = category.label.ifBlank { category.name },
                selected = state.filter == ContentFilter.Category(category.name),
                dotColor = colorFromHex(category.color, colors.primary),
                onClick = { onSelectFilter(ContentFilter.Category(category.name)) },
            )
        }
    }
}

// 内容区四态：分类拉不到 / 分类加载中 / 图片页出错 / 图片页加载中 / 空 / 正常网格。
@Composable
private fun HomeContent(
    state: HomeUiState,
    onOpenImage: (ImageItem) -> Unit,
    // 点按图片 = 在 1×1 与 3×3 之间切换（长按才是打开右边栏，走 onOpenImage）
    onTogglePictureExpand: (String) -> Unit,
    onLoadMore: () -> Unit,
    onRetry: () -> Unit,
    onEnterFolder: (String) -> Unit,
    onGoUp: () -> Unit,
    onJumpToCrumb: (Int) -> Unit,
    onToggleFavorite: (ImageItem) -> Unit,
    onSortChange: (SortSpec) -> Unit,
    onFolderLongClick: (GridEntry.Folder) -> Unit,
    onOpenSearchHit: (SearchHit) -> Unit,
    onToggleGroupCollapsed: (String) -> Unit,
) {
    val categoryError = state.categoryError
    val pageError = state.pageError

    // 网格条目是派生值（排序 + 拼接），一次求值要重排整层目录：
    // 133 个文件夹时单次排序是毫秒级成本，而 Composable 每次重组都会读它 ——
    // 不缓存就等于每帧排一次序（本层曾因此滑动卡死）。
    // key 覆盖**全部依赖**：换层 / 换排序 / 切视图 / 压缩包与收藏或游客图变化；
    // 漏一个就会读到旧列表（宁可多算也别缓存错）。
    val gridEntries = remember(
        state.filter,
        state.dirEntries,
        state.sortSpec,
        state.archiveImages,
        state.favoriteImages,
        state.guestImages,
    ) {
        state.gridEntries
    }

    // 收藏/游客视图没有"分类"概念，分类加载态与分类错误只对 All 视图有意义
    val showCategoryStates = state.isCategoryFilter

    when {
        showCategoryStates && categoryError != null -> AppError(
            modifier = Modifier.fillMaxSize(),
            title = "无法加载分类",
            hint = categoryError.userMessage,
            onRetry = onRetry,
        )

        showCategoryStates && state.isLoadingCategories -> AppLoading(modifier = Modifier.fillMaxSize())

        pageError != null -> AppError(
            modifier = Modifier.fillMaxSize(),
            title = "图片加载失败",
            hint = pageError.userMessage,
            onRetry = onRetry,
        )

        // 搜索视图必须排在这些"内容是否为空"的判断之前：
        // 它不走 gridEntries（那里面没有搜索结果），否则会被 isContentEmpty 当成空目录拦下来
        state.filter == ContentFilter.Search -> SearchResultGrid(
            state = state,
            onOpenHit = onOpenSearchHit,
        )

        // 三视图共用一个加载态出口：画面一致，数据来源不同
        state.gridLoading -> AppLoading(modifier = Modifier.fillMaxSize())

        // 只有"图片与压缩包都空"才算空目录：分类下常有只有包没有图的情况，内容其实在下面
        state.isContentEmpty -> AppEmpty(
            modifier = Modifier.fillMaxSize(),
            title = state.gridEmptyTitle,
            hint = state.gridEmptyHint,
        )

        else -> ImageGrid(
            state = state,
            gridEntries = gridEntries,
            onToggleFavorite = onToggleFavorite,
            onOpenImage = onOpenImage,
            onTogglePictureExpand = onTogglePictureExpand,
            onLoadMore = onLoadMore,
            onEnterFolder = onEnterFolder,
            onFolderLongClick = onFolderLongClick,
            onToggleGroupCollapsed = onToggleGroupCollapsed,
        )
    }
}

@Composable
private fun ImageGrid(
    state: HomeUiState,
    // 由 HomeContent 缓存后传进来：网格条目是派生值（排序 + 拼接），
    // 每个 Composable 各自读一次 `state.gridEntries` 就等于每帧排好几次序
    gridEntries: List<GridEntry>,
    onOpenImage: (ImageItem) -> Unit,
    onTogglePictureExpand: (String) -> Unit,
    onLoadMore: () -> Unit,
    onEnterFolder: (String) -> Unit,
    onToggleFavorite: (ImageItem) -> Unit,
    onFolderLongClick: (GridEntry.Folder) -> Unit,
    onToggleGroupCollapsed: (String) -> Unit,
) {
    val metrics = AppTheme.metrics

    // 等宽不等高：每个条目按原图比例给高度，列宽仍由 Fixed(n) 等分。
    // 用 staggered grid 而不是普通 grid：普通 grid 的行高由同一行最高的那个决定，
    // 短图下方会留出大片空白（正是改动前的正方形布局在做的事）。
    // 列数按可用宽度算（手机 2 列 / 平板横屏 3 列）。
    // 用 BoxWithConstraints 而不是 remember 一次：约束变化（旋转屏、分屏、折叠屏展开）时它会重组，
    // 列数跟着重算 —— 否则只在首次组合时算一次，转屏后会一直用错列数。
    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val columns = HomeLayout.columnsForWidth(maxWidth.value)
        // 渲染块：文件夹块 / 叶子目录分组块（头 + 组内图）/ 直放图块。
        // 分组是"按块渲染"而不是把不同父目录的图平铺混排 —— 后者正是"排序无法按文件夹归组"的根源。
        // 排序键必须一起进 remember 的 key：分组顺序依赖 spec，漏掉它会导致换排序后分组不动。
        // 虚拟视图（收藏 / 游客）传 null —— 它们没有排序控件，顺序应由数据源决定，
        // 再按默认键重排会打乱"收藏按实属分类聚合"的既有顺序。
        val blocks = remember(gridEntries, state.sortSpec, state.filter) {
            val isCategoryView = state.filter is ContentFilter.Category
            buildGridBlocks(
                gridEntries,
                // 分类视图才有排序控件；虚拟视图（收藏/游客）保持数据源顺序
                if (isCategoryView) state.sortSpec else null,
                // 分类视图靠"连续才合并"保住层级顺序；收藏里同一分类可能不连续，必须全量分桶
                if (isCategoryView) MergeMode.Contiguous else MergeMode.ByKey,
            )
        }
        LazyVerticalStaggeredGrid(
            columns = StaggeredGridCells.Fixed(columns),
            modifier = Modifier.fillMaxSize(),
        // 四周留白用通用间距语义（16），不另立页面常量
        contentPadding = PaddingValues(metrics.spacingLg),
        // 注意：staggered grid 没有 verticalArrangement，纵向间距是单独的参数
        verticalItemSpacing = metrics.spacingXs,
        horizontalArrangement = Arrangement.spacedBy(metrics.spacingXs),
    ) {
        // 网格条目三分支：图 / 文件夹 / 压缩包。渲染侧只按类型分发，
        // 不需要知道内容来自 /api/dir、收藏列表还是包内 —— 这正是 GridEntry 抽象的价值
        // span 按条目算：放大的那张跨满整行（3 列），配合 aspectRatio(1f) 宽 3 列即高 3 行
        // 图片段两处（分组块内、直放图块）渲染方式相同，抽成局部函数复用；
        // 它在 content lambda 里定义，所以仍能调用网格 DSL 的 items() —— 不引入任何嵌套滚动容器。
        val renderPictures: (List<GridEntry.Picture>) -> Unit = { pictures ->
            items(
                count = pictures.size,
                // 折叠/展开时列表会整体位移，必须有稳定 key 动画才认得出"同一张图"；
                // 没有 key 时 Kuikly 用下标当 key，收起后每张图都被当成新 item。
                key = { index -> pictures[index].item.url.key },
                span = { index ->
                    if (state.isExpanded(pictures[index].item.url.key)) {
                        StaggeredGridItemSpan.FullLine
                    } else {
                        StaggeredGridItemSpan.SingleLane
                    }
                },
            ) { index ->
                val entry = pictures[index]
                val entryKey = entry.item.url.key
                ImageCellBlock(
                    imageUrl = entry.item.url.loadableUrl,
                    name = entry.item.name,
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(imageAspectRatio(entry.item.width, entry.item.height))
                        // 放大态压在最上层：它的 span 是瞬间切换的，让位动画还在跑时
                        // 不置顶就会被分组头之类的相邻内容盖住
                        .then(if (state.isExpanded(entryKey)) Modifier.zIndex(EXPANDED_ITEM_Z_INDEX) else Modifier)
                        // 位移用固定的短时长，不用默认弹簧：弹簧尾巴长，与瞬间换 span 叠在一起会露出重叠
                        .animateItem(
                            placementSpec = tween(durationMillis = HomeLayout.ANIMATE_PLACEMENT_MS),
                        ),
                    highlighted = state.isExpanded(entryKey),
                    onClick = { onTogglePictureExpand(entryKey) },
                    onLongClick = { onOpenImage(entry.item) },
                    isFavorite = entry.item.relativeUrl.isNotEmpty() &&
                        entry.item.relativeUrl in state.favoriteSrcs,
                    // 压缩包合成 GIF 没有 relativeUrl，收藏接口认不出来 —— 干脆不显示按钮
                    onToggleFavorite = if (entry.item.relativeUrl.isNotEmpty()) {
                        { onToggleFavorite(entry.item) }
                    } else {
                        null
                    },
                )
            }
        }

        blocks.forEach { block ->
            when (block) {
                is GridBlock.FolderBlock -> item(span = StaggeredGridItemSpan.SingleLane) {
                    FolderCard(
                        name = block.folder.name,
                        count = block.folder.count,
                        mtime = block.folder.mtime,
                        onLongClick = { onFolderLongClick(block.folder) },
                        onClick = { onEnterFolder(block.folder.name) },
                    )
                }

                is GridBlock.GroupBlock -> {
                    val collapsed = block.ownerDir in state.collapsedGroups
                    // 分组头占满整行（span），单层瀑布流 + span 即可，不要再套滚动容器
                    item(
                        key = "group:${block.ownerDir}",
                        span = StaggeredGridItemSpan.FullLine,
                    ) {
                        GroupHeader(
                            modifier = Modifier.animateItem(
                                placementSpec = tween(durationMillis = HomeLayout.ANIMATE_PLACEMENT_MS),
                            ),
                            title = block.ownerDir,
                            // 折叠时这一条是组的唯一可见部分，张数与时间必须照常给出
                            pictureCount = block.pictures.size,
                            mtime = block.mtime,
                            collapsed = collapsed,
                            onToggle = { onToggleGroupCollapsed(block.ownerDir) },
                        )
                    }
                    // 折叠 = 只保留分组头
                    if (!collapsed) renderPictures(block.pictures)
                }

                is GridBlock.LooseBlock -> renderPictures(block.pictures)
            }
        }

        // 尾部一：分页哨兵（占满整行），只有分类视图有分页
        if (state.isCategoryFilter && (state.hasMore || state.isLoadingMore)) {
            item(span = StaggeredGridItemSpan.FullLine) {
                LoadMoreFooter(
                    isLoadingMore = state.isLoadingMore,
                    loadedCount = state.loadedCount,
                    onLoadMore = onLoadMore,
                )
            }
        }

    }
    }
}

/**
 * 触底加载的哨兵。
 *
 * 为什么要"哨兵"而不是监听滚动位置：滚动位置要靠 layoutInfo 推算"是否到底"，
 * 而哨兵是声明式的 —— 它被组合出来就说明尾部进入（或即将进入）视口，直接请求下一页。
 * 用 loadedCount 当 key：新一页装进来后 key 变了，哨兵若仍在视口内就再要一页（继续往下滚时自然续拉）；
 * 一旦新内容把它顶出视口，它就被回收，LaunchedEffect 随之取消，不会在后台无限拉页。
 */
@Composable
private fun LoadMoreFooter(
    isLoadingMore: Boolean,
    loadedCount: Int,
    onLoadMore: () -> Unit,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics

    LaunchedEffect(loadedCount) {
        if (!isLoadingMore) onLoadMore()
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = metrics.spacingMd),
        contentAlignment = Alignment.Center,
    ) {
        if (isLoadingMore) {
            AppLoading(message = "正在加载更多")
        } else {
            Text(text = "继续下滑加载更多", color = colors.textGhost, fontSize = metrics.fontCaption)
        }
    }
}

/**
 * 底部动作的类型。
 *
 * **声明式**：底部栏只遍历注册过的动作列表来画按钮，不写死"这里要一个设置按钮"。
 * 将来要加动作，改三处即可 —— 这个枚举、下面的注册列表、以及 [BottomBarActionButton] 的 when 分支，
 * 布局代码一行不用动。
 */
private enum class BottomBarActionKind { Settings }

// 已注册的底部动作。**没有"更多操作"**：没有需求就不放进列表。
private val REGISTERED_BOTTOM_BAR_ACTIONS: List<BottomBarActionKind> = listOf(BottomBarActionKind.Settings)

// 底部浮动栏的尺寸（只服务这一个组件，不进通用令牌：14 / 10 与现有间距刻度不齐，
// 塞进 spacing 会让"所有间距取同一刻度"这条约定失效）
private val BOTTOM_BAR_HEIGHT = 64.dp
private val BOTTOM_BAR_PADDING_START = 14.dp
private val BOTTOM_BAR_PADDING_END = 12.dp
private val BOTTOM_BAR_ELEMENT_GAP = 10.dp
private val BOTTOM_BAR_BADGE_SIZE = 34.dp
private val BOTTOM_BAR_SHADOW_ELEVATION = 6.dp

// 底部栏：服务器方块 + 主机名 / 在线状态 · 延迟 + 已注册的动作按钮。
// 永远可见，不随网格滚动。
@Composable
private fun BottomStatusBar(
    state: HomeUiState,
    onOpenSettings: () -> Unit,
) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    val shape = RoundedCornerShape(metrics.radiusLg)

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = metrics.spacingMd)
            // 圆角在阴影之前：阴影要跟着同一个形状投
            .shadow(
                elevation = BOTTOM_BAR_SHADOW_ELEVATION,
                shape = shape,
                ambientColor = colors.shadow,
                spotColor = colors.shadow,
            )
            .clip(shape)
            .background(colors.surface)
            .height(BOTTOM_BAR_HEIGHT)
            .padding(
                start = BOTTOM_BAR_PADDING_START,
                end = BOTTOM_BAR_PADDING_END,
            ),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(BOTTOM_BAR_ELEMENT_GAP),
    ) {
        // 服务器方块：给"这台机器"一个视觉锚点，尺寸与图标按钮同档
        Box(
            modifier = Modifier
                .size(BOTTOM_BAR_BADGE_SIZE)
                .clip(RoundedCornerShape(metrics.radiusSm))
                .background(colors.backgroundAlt),
            contentAlignment = Alignment.Center,
        ) {
            ServerIcon(color = colors.textSecondary)
        }

        Column(modifier = Modifier.weight(1f)) {
            // 主机名拿不到就整行不渲染：不写 unknown 之类的占位
            val host = state.hostInfo
            if (host != null && host.hasHostname) {
                Text(
                    text = host.hostname,
                    color = colors.textPrimary,
                    fontSize = metrics.fontCaption,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(modifier = Modifier.height(metrics.spacingXs))
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                StatusDot(online = state.online)
                Spacer(modifier = Modifier.width(metrics.spacingXs))
                Text(
                    text = buildStatusLine(state),
                    color = colors.textFaint,
                    fontSize = metrics.fontMicro,
                    maxLines = 1,
                )
            }
        }

        REGISTERED_BOTTOM_BAR_ACTIONS.forEach { kind ->
            BottomBarActionButton(
                kind = kind,
                onOpenSettings = onOpenSettings,
            )
        }
    }
}

/** 单个底部动作按钮。加新动作时只需在这里补一个分支。 */
@Composable
private fun BottomBarActionButton(
    kind: BottomBarActionKind,
    onOpenSettings: () -> Unit,
) {
    val colors = AppTheme.colors
    when (kind) {
        BottomBarActionKind.Settings -> AppIconButton(onClick = onOpenSettings) {
            SettingsIcon(color = colors.textSecondary)
        }
    }
}

// 状态点：在线用主色，离线用 ghost 色。形状用 radiusPill 画成圆，避免再引入 CircleShape。
@Composable
private fun StatusDot(online: Boolean) {
    val colors = AppTheme.colors
    val metrics = AppTheme.metrics
    Box(
        modifier = Modifier
            .size(metrics.sizeDot)
            .clip(RoundedCornerShape(metrics.radiusPill))
            .background(if (online) colors.primary else colors.textGhost),
    )
}

// 状态行文案由 ui/components/BottomBarStatus.kt 提供（可单测）：三条降级都在那里。
private fun buildStatusLine(state: HomeUiState): String =
    buildBottomStatusLine(
        online = state.online,
        statusText = state.statusText,
        latencyMs = state.latencyMs,
    )

// 站点标题兜底。正常情况后端一定给 title，这里只是防止加载中显示空白胶囊。
// 放大态的层级：只要比同屏其它 item 高即可，不参与跨屏级层叠
private const val EXPANDED_ITEM_Z_INDEX = 1f

private const val DEFAULT_TITLE = "拾光集"

// 在线时的连接文案：比「在线」更贴合"能取到数据"这件事
private const val CONNECTED_TEXT = "已连接"

// 未放大的条目占 1 格；放大时跨满整行（列数按可用宽度自适应，见 HomeLayout.columnsForWidth）

/**
 * 搜索结果网格。
 *
 * 复用文件夹卡（目录名 + 张数 + 修改时间）：搜索命中的就是"目录"，与浏览时的文件夹是同一类东西。
 * 不显示排序栏 —— 搜索结果是后端按相关度给的顺序，客户端不重排。
 */
@Composable
private fun SearchResultGrid(state: HomeUiState, onOpenHit: (SearchHit) -> Unit) {
    val hits = state.searchResult.orEmpty()
    val metrics = AppTheme.metrics

    when {
        state.isSearching -> AppEmpty(
            modifier = Modifier.fillMaxSize(),
            title = "正在搜索…",
            hint = "稍等一下",
        )

        hits.isEmpty() -> AppEmpty(
            modifier = Modifier.fillMaxSize(),
            title = "没有匹配的目录",
            hint = state.searchError ?: "换个关键词试试",
        )

        else -> LazyVerticalStaggeredGrid(
            columns = StaggeredGridCells.Fixed(HomeLayout.MIN_GRID_COLUMNS),
            modifier = Modifier.fillMaxSize(),
            verticalItemSpacing = metrics.spacingXs,
            horizontalArrangement = Arrangement.spacedBy(metrics.spacingXs),
            contentPadding = PaddingValues(metrics.spacingLg),
        ) {
            items(hits.size) { index ->
                val hit = hits[index]
                FolderCard(
                    name = hit.displayName(),
                    count = hit.imageCount,
                    mtime = hit.dirMtime,
                    onClick = { onOpenHit(hit) },
                )
            }
        }
    }
}
