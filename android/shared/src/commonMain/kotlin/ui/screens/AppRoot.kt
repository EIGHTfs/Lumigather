// 三栏骨架的根：主界面常驻，两侧栏从边缘滑出，中间那层遮罩负责"点一下收起"。
// 未配置服务器地址时，这里直接渲染设置界面（此时三栏骨架不参与组合）。
//
// 为什么位移/缩放/模糊都集中在这一个文件：这三件事必须**同时**发生才像"被推开"——
// 主界面右移、缩小、背景模糊、遮罩变暗、侧栏滑入。分散到各页面里写，就会出现
// "侧栏动了主界面没动"这种半截效果。它们读到的是同一个进度值（0..1），所以天然同步。
//
// 版面分三层（自下而上）：主界面 → 遮罩 → 侧栏。侧栏在遮罩之上，所以侧栏本身不被压暗。

package ui.screens

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.withFrameNanos
import com.eightfs.lumigather.data.ApiClient
import com.eightfs.lumigather.data.AuthTokenStore
import com.eightfs.lumigather.data.HttpTransport
import com.eightfs.lumigather.data.createAuthTokenStore
import com.eightfs.lumigather.data.currentEpochMillis
import com.tencent.kuikly.compose.BackHandler
import com.tencent.kuikly.compose.ComposeContainer
import com.tencent.kuikly.compose.foundation.background
import com.tencent.kuikly.compose.foundation.clickable
import com.tencent.kuikly.compose.foundation.gestures.awaitEachGesture
import com.tencent.kuikly.compose.foundation.gestures.awaitFirstDown
import com.tencent.kuikly.compose.ui.input.pointer.positionChange
import com.tencent.kuikly.compose.foundation.layout.Box
import com.tencent.kuikly.compose.foundation.layout.BoxScope
import com.tencent.kuikly.compose.foundation.layout.fillMaxHeight
import com.tencent.kuikly.compose.foundation.layout.fillMaxSize
import com.tencent.kuikly.compose.foundation.layout.offset
import com.tencent.kuikly.compose.foundation.layout.width
import com.tencent.kuikly.compose.setContent
import com.tencent.kuikly.compose.ui.Alignment
import com.tencent.kuikly.compose.ui.Modifier
import com.tencent.kuikly.compose.ui.graphics.BlurEffect
import com.tencent.kuikly.compose.ui.graphics.Brush
import com.tencent.kuikly.compose.ui.graphics.graphicsLayer
import com.tencent.kuikly.compose.ui.input.pointer.pointerInput
import com.tencent.kuikly.core.annotations.Page
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.max
import theme.AppTheme
import com.eightfs.lumigather.data.createThemeModeStore
import com.eightfs.lumigather.data.themeModeFromStorage
import theme.LumigatherTheme
import theme.ThemeMode
import ui.screens.auth.LoginSheet
import ui.screens.download.ImageDownloader
import ui.screens.download.createImageDownloader
import ui.screens.main.HomeScreen
import ui.screens.settings.ServerAddressStore
import ui.screens.settings.MoreSettingsScreen
import ui.screens.settings.ServerSettingsScreen
import ui.screens.settings.createServerAddressStore
import ui.screens.sidebar.CategoryEditSheet
import ui.screens.sidebar.LeftSidebar
import ui.screens.sidebar.RightSidebar
import ui.screens.state.HomeStateHolder
import ui.screens.state.HomeUiState

// 页面名：:app 侧打开页面时用它（也是 KSP 生成的页面注册表里的键）。
// 公开而不是私有：宿主那边要引用同一个常量，两处各写一份字符串迟早会漂移，
// 而漂移的后果是"装上去只看到空白页"，很难一眼看出是拼写问题。
const val HOME_PAGE_NAME = "LumigatherHome"

/**
 * 传输层工厂的平台声明。
 *
 * commonMain 看不到 java.* 与 Android API，所以具体用哪个 HTTP 库只能由平台侧给。
 * 声明成 expect 而不是在页面里 `if (平台) ...`，好处是"缺实现"会变成编译错误而不是运行时空白。
 */
expect fun createDefaultHttpTransport(): HttpTransport

/**
 * 根组合：状态在设置态就画设置界面，否则画三栏骨架；登录弹层在两种状态下都能弹出来。
 *
 * @param clientFactory   按地址造 ApiClient（第二个参数是 401 回调）。改地址后需要换掉整个
 *                        ApiClient，所以传工厂而不是实例
 * @param addressStore    地址持久化入口（真机上是 SharedPreferences）
 * @param imageDownloader 存相册能力（真机上是 MediaStore 实现）。注入而不是页面自己 new，
 *                        是为了让"下载成功/失败"能在状态层被测到，不必真的往相册写文件
 * @param authTokenStore  会话 token 持久化入口（真机上与地址共用同一个 SharedPreferences 文件）
 * @param nowProvider     时钟（注入以便测试构造"token 已过期"）
 */
@Composable
fun AppRoot(
    clientFactory: (String, () -> Unit) -> ApiClient,
    addressStore: ServerAddressStore,
    imageDownloader: ImageDownloader,
    authTokenStore: AuthTokenStore,
    // 主题：here 只做搬运，状态与持久化在 setContent 那一层
    themeMode: ThemeMode,
    onThemeChange: (ThemeMode) -> Unit,
    modifier: Modifier = Modifier,
    nowProvider: () -> Long = { currentEpochMillis() },
    stateHolder: HomeStateHolder = remember(clientFactory, addressStore, imageDownloader, authTokenStore) {
        HomeStateHolder(clientFactory, addressStore, imageDownloader, authTokenStore, nowProvider)
    },
) {
    val scope = rememberCoroutineScope()

    // 读 state 的字段即订阅：任何 mutate 都会让下面重画
    val state = stateHolder.state

    // 设置界面内部的两级导航。放本地 remember 而不是塞进 HomeUiState：
    // 它只是"当前在看哪一页"，没有任何业务含义，也不该被状态层的启动链路重置
    var moreSettingsOpen by remember { mutableStateOf(false) }

    // 启动链路只跑一次：读地址 → 恢复登录态 →（没配就进设置态）分类 → 第一页 → 后台补张数
    LaunchedEffect(stateHolder) { stateHolder.bootstrap() }
    // 服务器自述单独起一条协程：信息性请求，不该挡住首屏的分类与图片加载
    LaunchedEffect(stateHolder) { stateHolder.refreshHostInfo() }

    // 设置界面整个关掉时把二级页复位：不然下次再进来会直接落在「更多设置」上
    LaunchedEffect(state.settingsOpen) {
        if (!state.settingsOpen) {
            moreSettingsOpen = false
        }
    }

    registerBackHandling(
        state = state,
        stateHolder = stateHolder,
        moreSettingsOpen = moreSettingsOpen,
        onCloseMoreSettings = { moreSettingsOpen = false },
    )

    if (state.settingsOpen) {
        // 二级页：外观与更新。返回键由 registerBackHandling 接管，先回一级页
        if (moreSettingsOpen) {
            MoreSettingsScreen(
                themeMode = themeMode,
                onThemeChange = onThemeChange,
                state = state,
                // 更新用 AppRoot 的作用域：二级页只是设置界面的一个分支，
                // 退回一级页不该把正在下载的任务一起取消
                onCheckUpdate = { scope.launch { stateHolder.checkUpdate() } },
                onDownloadUpdate = { scope.launch { stateHolder.downloadAndInstallUpdate() } },
                onCancelUpdate = stateHolder::cancelUpdate,
                onBack = { moreSettingsOpen = false },
                modifier = modifier,
            )
        } else {
        ServerSettingsScreen(
            state = state,
            onToggleScheme = stateHolder::toggleAddressScheme,
            onHostChange = stateHolder::updateAddressHost,
            onPortChange = stateHolder::updateAddressPort,
            onTestConnection = { scope.launch { stateHolder.testAddress() } },
            onSave = { scope.launch { stateHolder.saveAddress() } },
            onLogin = stateHolder::openLoginSheet,
            onLogout = { scope.launch { stateHolder.logout() } },
            onClose = stateHolder::closeSettings,
            onOpenMoreSettings = { moreSettingsOpen = true },
            // 改密：输入走同步更新，提交要用挂起（一次网络往返）
            onOpenChangePassword = stateHolder::openChangePasswordSheet,
            onOldPasswordChange = stateHolder::updateChangePasswordOld,
            onNewPasswordChange = stateHolder::updateChangePasswordNew,
            onConfirmPasswordChange = stateHolder::updateChangePasswordConfirm,
            onSubmitChangePassword = { scope.launch { stateHolder.submitChangePassword() } },
            onDismissChangePassword = stateHolder::closeChangePasswordSheet,
            modifier = modifier,
        )
        }
    } else {
        // 下载用 AppRoot 自己的作用域而不是 MainScaffold 的：下载是一次有副作用的写文件动作，
        // 半路被取消会留下未完成的相册条目。而 MainScaffold 会随"进设置界面"被移出组合，
        // 用它自己的作用域就等于把"用户点开设置"变成"取消下载"。
        MainScaffold(
            state = state,
            stateHolder = stateHolder,
            actionScope = scope,
            modifier = modifier,
        )
    }

    // 登录弹层放在两种界面**之外**：设置页的「登录」与详情页的「收藏」都会打开它，
    // 放进去任何一个分支里都会漏掉另一种入口。
    LoginSheet(
        visible = state.loginSheetOpen,
        password = state.loginPassword,
        rememberDevice = state.loginRemember,
        loginState = state.loginState,
        canSubmit = state.loginSubmittable,
        onPasswordChange = stateHolder::updateLoginPassword,
        onRememberChange = stateHolder::toggleLoginRemember,
        onSubmit = { scope.launch { stateHolder.submitLogin() } },
        onDismiss = stateHolder::closeLoginSheet,
        // 服务端没设密码时，弹层要告诉用户"空密码也能登"，否则会对着输入框猜该填什么
        noPasswordServer = state.auth.noPassword,
    )

    // 分类编辑弹层同样放在两套界面之外：它从主界面的左栏长按打开，
    // 但保存后要刷新分类列表，与设置页共享同一个状态层。
    val editingCategory = state.categories.firstOrNull { category -> category.name == state.categoryEditName }
    CategoryEditSheet(
        visible = state.categoryEditOpen,
        // 标题用"当前显示名"：改名前先让用户确认在改哪一个
        title = editingCategory?.label?.ifBlank { editingCategory.name }.orEmpty(),
        label = state.categoryEditLabel,
        selectedColor = state.categoryEditColor,
        state = state.categoryEditState,
        onLabelChange = stateHolder::updateCategoryEditLabel,
        onColorSelect = stateHolder::selectCategoryEditColor,
        onSave = { scope.launch { stateHolder.saveCategoryEdit() } },
        onDismiss = stateHolder::closeCategoryEdit,
    )
}

/**
 * 返回键分级处理。
 *
 * 规则：登录弹层开着 → 关弹层；设置界面（且已有旧配置）→ 退回主界面；侧栏开着 → 收起侧栏；
 * 在子目录里 → 返回上一级目录；都没有 → 什么都不注册。
 *
 * 为什么"没有就不注册"是硬要求：Kuikly 判断一次返回是否被消费，依据是页面返回回调列表是否非空
 * （Pager 收到 back 事件时先看 getBackPressHandler().backPressCallbackList，非空才回
 * consumed=1 并分发给我们）。常驻注册会让每次返回都被消费，用户就再也退不出应用。
 *
 * 顺序也是要求：弹层盖在最上面，返回就该先关它，而不是把底下的设置页退掉。
 * 目录上级排在侧栏之后：侧栏是叠加层，先关叠加层再退目录。
 */
@Composable
private fun registerBackHandling(
    state: HomeUiState,
    stateHolder: HomeStateHolder,
    moreSettingsOpen: Boolean,
    onCloseMoreSettings: () -> Unit,
) {
    // goUp 是 suspend（要发请求拉上一级），而 BackHandler 回调不是挂起上下文，所以借一个 scope。
    val actionScope = rememberCoroutineScope()
    when {
        state.loginSheetOpen -> BackHandler { stateHolder.closeLoginSheet() }
        // 二级页开着时先回一级页：直接退掉整个设置界面会让用户丢掉刚看到的层级
        state.settingsOpen && moreSettingsOpen -> BackHandler { onCloseMoreSettings() }
        state.settingsOpen && state.hasSavedAddress -> BackHandler { stateHolder.closeSettings() }
        state.settingsOpen -> Unit
        state.leftSidebarOpen || state.rightSidebarOpen -> BackHandler { stateHolder.closeSidebars() }
        // 在子目录里：返回上一级。缺了这一条，Kuikly 不注册回调 → 系统默认退出 App，
        // 用户点返回就直接回到桌面，而不是退回上级目录。
        state.canGoUp -> BackHandler { actionScope.launch { stateHolder.goUp() } }
        else -> Unit
    }
}

// 三栏骨架本体：主界面 + 遮罩 + 左右侧栏 + 左边缘手势。
//
// 拆成四个私有 composable 而不是一个长函数：主界面层、遮罩层、左右各一层，
// 每层只关心自己的动画进度。放在一起写会让"谁是第几层、谁盖谁"埋进 100 多行里，
// 改一处布局得先通读整段才能确认没盖错。
@Composable
private fun MainScaffold(
    state: HomeUiState,
    stateHolder: HomeStateHolder,
    actionScope: CoroutineScope,
    modifier: Modifier = Modifier,
) {
    val colors = AppTheme.colors
    val scope = rememberCoroutineScope()

    // 手势拖动中的实时进度；null 表示没有手指在拖，此时交给吸附动画。
    // 这两条状态是「跟手」的唯一开关：非 null 时 animatedProgress 直接返回它的值。
    var leftDragProgress by remember { mutableStateOf<Float?>(null) }
    var rightDragProgress by remember { mutableStateOf<Float?>(null) }

    // 两个侧栏各自的动画进度。左右用同一条曲线与时长，手感才一致。
    val leftProgress = animatedProgress(state.leftSidebarOpen, leftDragProgress)
    val rightProgress = animatedProgress(state.rightSidebarOpen, rightDragProgress)
    // 任一侧栏打开都要把主界面推开并压暗，所以取两者的较大值作为"整体打开程度"。
    val openProgress = if (leftProgress > rightProgress) leftProgress else rightProgress

    // 侧栏跟手拖动：挂在网格区而不是整屏。
    // 挂整屏会把顶部 chip 条（LazyRow）的横向滚动一起吃掉 —— 它滚不动，用户就选不了分类。
    val gridDragModifier = Modifier.sidebarDragGesture(
        enabled = !state.leftSidebarOpen && !state.rightSidebarOpen,
        onLeftProgress = { leftDragProgress = it },
        onRightProgress = { rightDragProgress = it },
        onCommitLeft = { stateHolder.openLeftSidebar() },
        onCommitRight = { stateHolder.openRightSidebar() },
        onDragFinished = {
            leftDragProgress = null
            rightDragProgress = null
        },
    )

    Box(
        modifier = modifier
            .fillMaxSize()
            // 页面背景用竖向渐变（顶部偏蓝、底部偏白），纯色会让整屏显得"糊成一片"。
            // 端点取自主题语义色，不在这里写死色值。
            .background(
                Brush.verticalGradient(
                    listOf(colors.backgroundGradientTop, colors.backgroundGradientBottom),
                ),
            ),
    ) {
        MainContentLayer(
            state = state,
            stateHolder = stateHolder,
            scope = scope,
            actionScope = actionScope,
            gridDragModifier = gridDragModifier,
            leftProgress = leftProgress,
            rightProgress = rightProgress,
            openProgress = openProgress,
        )
        // 遮罩：点它收起侧栏；透明度跟着进度走，滑出过程中不会有"突然变暗"。
        // 这一层只有几行，留在主函数里比再抽一个 composable 更好读（层级关系一眼可见）
        if (openProgress > 0f) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(colors.shadow.copy(alpha = HomeLayout.scrimMaxAlpha * openProgress))
                    .clickable(onClick = stateHolder::closeSidebars),
            )
        }
        SidebarLayers(
            state = state,
            stateHolder = stateHolder,
            scope = scope,
            actionScope = actionScope,
            leftProgress = leftProgress,
            rightProgress = rightProgress,
        )
    }
}

/** 第一层：主界面。位移方向由"哪一侧打开"决定：左栏开则右移，右栏开则左移。 */
@Composable
private fun MainContentLayer(
    state: HomeUiState,
    stateHolder: HomeStateHolder,
    scope: CoroutineScope,
    // 收藏这类"用户主动发起、不该被视图切换取消"的动作走 actionScope（与右侧栏收藏一致）
    actionScope: CoroutineScope,
    gridDragModifier: Modifier,
    leftProgress: Float,
    rightProgress: Float,
    openProgress: Float,
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            // 侧栏拖动**不挂在这一层**：这一层覆盖整个主界面，会把顶部 chip 条的横向滚动一起吃掉
            // （Kuikly 的 detectHorizontalDragGestures 用 awaitFirstDown(requireUnconsumed=false) +
            // consume()，子组件收不到事件）。改为下沉到 HomeScreen 的网格区。
            .graphicsLayer {
                val scale = 1f - HomeLayout.mainScaleDelta * openProgress
                scaleX = scale
                scaleY = scale
                translationX = (leftProgress - rightProgress) * HomeLayout.sidebarWidth.toPx()
                // 模糊只加在"背后的主界面"上：这一层自己糊了，看起来才是遮罩后面糊了。
                renderEffect = if (openProgress > 0f) {
                    val radius = HomeLayout.scrimBlurRadius.toPx() * openProgress
                    BlurEffect(radius, radius)
                } else {
                    null
                }
            },
    ) {
        HomeScreen(
            state = state,
            gridGestureModifier = gridDragModifier,
            onOpenLeftSidebar = stateHolder::openLeftSidebar,
            onSelectFilter = { filter -> scope.launch { stateHolder.selectFilter(filter) } },
            onOpenImage = stateHolder::openDetail,
            // 点按 = 切换 1×1 / 3×3（长按才走 openDetail 打开右边栏）
            onTogglePictureExpand = stateHolder::toggleEntryExpanded,
            onLoadMore = { scope.launch { stateHolder.loadMore() } },
            onRetry = { scope.launch { stateHolder.retry() } },
            onOpenSettings = stateHolder::openSettings,
            // 目录层级导航：进/退/跳回，三件事都走挂起（要拉目录与扫包）
            onEnterFolder = { name -> scope.launch { stateHolder.enterFolder(name) } },
            onGoUp = { scope.launch { stateHolder.goUp() } },
            onJumpToCrumb = { index -> scope.launch { stateHolder.jumpToCrumb(index) } },
            // 卡片收藏：用 actionScope（不随设置页/侧栏切换被取消）
            onToggleFavorite = { item -> actionScope.launch { stateHolder.toggleFavorite(item) } },
            // 排序栏：纯客户端排序，只更新状态
            onSortChange = stateHolder::setSortSpec,
            // 长按文件夹 → 右侧栏切到文件夹信息面板
            onFolderLongClick = { folder -> scope.launch { stateHolder.openFolder(folder) } },
            // 点搜索命中 → 跳到那个目录（挂起：要加载目标层）
            onOpenSearchHit = { hit -> scope.launch { stateHolder.openSearchHit(hit) } },
            // 折叠/展开分组：纯本地状态，不涉及加载
            onToggleGroupCollapsed = stateHolder::toggleGroupCollapsed,
        )
    }
}

/** 第三层左右：两个侧栏。进度 0 时各自移出一个栏宽，等于藏在屏幕外。 */
@Composable
private fun BoxScope.SidebarLayers(
    state: HomeUiState,
    stateHolder: HomeStateHolder,
    scope: CoroutineScope,
    actionScope: CoroutineScope,
    leftProgress: Float,
    rightProgress: Float,
) {
    if (leftProgress > 0f) {
        LeftSidebar(
            state = state,
            // 分类行与虚拟视图行共用同一个入口（筛选值只有一个）
            onSelectFilter = { filter -> scope.launch { stateHolder.selectFilter(filter) } },
            // 长按分类 → 编辑显示名/颜色（未登录时状态层会先弹登录，不开表单）
            onEditCategory = stateHolder::openCategoryEdit,
            onQueryChange = stateHolder::updateSearchQuery,
            onSubmitSearch = { scope.launch { stateHolder.submitSearch(state.searchQuery) } },
            // 左栏底部栏的设置按钮（动作由注册列表决定）
            onOpenSettings = stateHolder::openSettings,
            modifier = Modifier
                .align(Alignment.CenterStart)
                .width(HomeLayout.sidebarWidth)
                .fillMaxHeight()
                // Dp 只定义了「Dp * Float」，所以宽度写在前面，比例写在后面
                .offset(x = HomeLayout.sidebarWidth * (leftProgress - 1f)),
        )
    }

    // 镜像逻辑：进度 0 时整体右移一个栏宽
    if (rightProgress > 0f) {
        RightSidebar(
            state = state,
            onDownload = { actionScope.launch { stateHolder.downloadSelectedImage() } },
            // 收藏是真接口：走挂起方法，用 actionScope（不随设置页切换被取消）
            onFavorite = { actionScope.launch { stateHolder.toggleFavorite() } },
            onClose = stateHolder::closeSidebars,
            // 文件夹详情里的子目录：失败可重试、点条目跳转
            onRetrySubdirs = { scope.launch { stateHolder.retryFolderSubdirs() } },
            onOpenSubdir = { name -> scope.launch { stateHolder.openSubdir(name) } },
            modifier = Modifier
                .align(Alignment.CenterEnd)
                .width(HomeLayout.sidebarWidth)
                .fillMaxHeight()
                .offset(x = HomeLayout.sidebarWidth * (1f - rightProgress)),
        )
    }
}

/**
 * Kuikly 页面入口。
 *
 * 只做装配：造传输层与存储、把 clientFactory 交给根组合。这里不写布局，也不碰业务状态。
 * 服务端地址不经过宿主传入 —— 它由用户填写并持久化，宿主无权替用户决定。
 */
@Page(HOME_PAGE_NAME)
class LumigatherHomePage : ComposeContainer() {

    override fun willInit() {
        super.willInit()

        setContent {
            // 传输层全局共享一份：OkHttp 的连接池与线程池就是为共享设计的，
            // 改地址时只换 ApiClient，不重建传输层。
            val transport = remember { createDefaultHttpTransport() }
            val addressStore = remember { createServerAddressStore() }
            // 相册下载器同样只需一份：它内部持有自己的线程池与查重逻辑
            val imageDownloader = remember { createImageDownloader() }
            // 会话 token 存储：与地址同一个 SharedPreferences 文件，键分开
            val authTokenStore = remember { createAuthTokenStore() }
            // 工厂必须 remember：lambda 每次重组都是新对象，会让 stateHolder 跟着重建、
            // bootstrap 反复重跑（表现是首屏反复转圈）。
            // 第二个参数把 401 回调接到 ApiClient 上：凭证失效在数据层统一拦截一次，
            // 各调用点不必自己判 401。
            val clientFactory: (String, () -> Unit) -> ApiClient = remember(transport) {
                { address, onUnauthorized ->
                    ApiClient(address, transport, onUnauthorized = onUnauthorized)
                }
            }

            // 主题状态必须放在 LumigatherTheme **外面**：在它内部改状态不会触发主题重组，
            // 表现为"点了切换但界面不跟着变"。
            val themeModeStore = remember { createThemeModeStore() }
            var themeMode by remember { mutableStateOf(themeModeStore.read()) }

            LumigatherTheme(mode = themeMode) {
                AppRoot(
                    clientFactory = clientFactory,
                    addressStore = addressStore,
                    imageDownloader = imageDownloader,
                    authTokenStore = authTokenStore,
                    themeMode = themeMode,
                    // 即时生效 + 顺手落盘：不要"保存后生效"，用户点一下就该看到变化
                    onThemeChange = { mode ->
                        themeMode = mode
                        themeModeStore.write(mode)
                    },
                )
            }
        }
    }
}

// 侧栏滑入/滑出时长。220ms 属"能感知到滑动、又不拖沓"的区间（动画惯例 200~250ms）。
private const val SIDEBAR_ANIMATION_MS = 220f

// 松手吸附的分界：拖过栏宽的 1/3 就全开，否则回弹。
// 取 1/3 而不是 1/2：手指常常只拖一小段就想开，门限太高会让「拖了却没反应」的挫败感更强。
private const val SIDEBAR_COMMIT_FRACTION = 3f

// 帧时间戳是纳秒，进度按毫秒算，这里做一次单位换算。
private const val NANOS_PER_MILLI = 1_000_000f

/**
 * 自己实现的 0..1 进度动画（缓出）。
 *
 * 为什么不用 animateFloatAsState：Kuikly 的动画 API 在 `com.tencent.kuikly.compose.animation.core`
 * 包里，但本工程的 commonMain 编译期看不到该包（运行时构件里有、编译期元数据里没有），
 * 直接引用会编不过。用 `withFrameNanos` 逐帧插值只需要 compose runtime，行为等价：
 * 每帧写一次状态，读这个状态的组合会跟着重画。
 *
 * 只服务于侧栏位移：它是一个"从当前值走到目标值、到点即停"的一次性动画，
 * 不需要弹簧、不需要中途打断重定向。
 */
@Composable
private fun animatedProgress(open: Boolean, dragProgress: Float?): Float {
    val progress = remember { mutableStateOf(if (open) 1f else 0f) }

    LaunchedEffect(open, dragProgress) {
        // 拖动中：把手指当前位置同步进来，然后立刻返回，不跑吸附动画 ——
        // 这一段是「跟手」的关键，侧栏位置完全由手指决定。
        if (dragProgress != null) {
            progress.value = dragProgress
            return@LaunchedEffect
        }

        // 松手（dragProgress 变回 null）：从「手指松开时的位置」继续走到目标。
        // 因为上面已经把这个位置写进 progress，这里的 from 就是离开点，不会跳变。
        val from = progress.value
        val to = if (open) 1f else 0f
        if (from == to) return@LaunchedEffect

        var startedAtNanos = -1L
        var finished = false
        // 逐帧推进直到走满；LaunchedEffect 的 key 变化（用户又把侧栏关掉）会取消这次循环并重开，
        // 于是"滑到一半反向"也能平滑地从中途往回走。
        while (!finished) {
            withFrameNanos { frameTimeNanos ->
                if (startedAtNanos < 0L) startedAtNanos = frameTimeNanos
                val elapsedMs = (frameTimeNanos - startedAtNanos) / NANOS_PER_MILLI
                val fraction = (elapsedMs / SIDEBAR_ANIMATION_MS).coerceIn(0f, 1f)
                progress.value = from + (to - from) * easeOutCubic(fraction)
                finished = fraction >= 1f
            }
        }
    }

    return progress.value
}

// 缓出曲线：开头快、结尾慢，滑入时才有"被稳稳停住"的观感。
private fun easeOutCubic(progress: Float): Float {
    val remaining = 1f - progress
    return 1f - remaining * remaining * remaining
}

/**
 * 侧栏跟手拖动手势（挂在网格区，不挂整屏）。
 *
 * 为什么不挂整屏：Kuikly 的 detectHorizontalDragGestures 内部用
 * awaitFirstDown(requireUnconsumed = false) 并在 slop 通过后 consume() 事件，
 * 父层挂载会连子组件（顶部 chip 条 LazyRow）的横向滚动一起吃掉。
 * 下沉到网格区后，顶栏/chip 条/底部状态栏的横向交互都不受影响。
 *
 * 松手吸附的分界是栏宽的 1/3：拖过就全开，否则回弹。
 */
private fun Modifier.sidebarDragGesture(
    enabled: Boolean,
    onLeftProgress: (Float?) -> Unit,
    onRightProgress: (Float?) -> Unit,
    onCommitLeft: () -> Unit,
    onCommitRight: () -> Unit,
    onDragFinished: () -> Unit,
): Modifier = this.pointerInput(enabled) {
    // 侧栏已经开着时不接管：那时横向拖动应当交给侧栏内部（列表滚动等）。
    if (!enabled) return@pointerInput

    val sidebarWidthPx = HomeLayout.sidebarWidth.toPx()
    val touchSlop = viewConfiguration.touchSlop
    val commitDistance = sidebarWidthPx / SIDEBAR_COMMIT_FRACTION

    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false)
        var axis = DragAxis.Undecided
        var draggingSide = 0
        var totalDx = 0f
        var totalDy = 0f
        var accumulated = 0f

        while (true) {
            val event = awaitPointerEvent()
            val change = event.changes.firstOrNull { it.id == down.id } ?: break

            if (!change.pressed) {
                if (axis == DragAxis.Horizontal && draggingSide != 0) {
                    when {
                        draggingSide == 1 && accumulated > commitDistance -> onCommitLeft()
                        draggingSide == 2 && accumulated < -commitDistance -> onCommitRight()
                    }
                }
                onDragFinished()
                break
            }

            val delta = change.positionChange()
            totalDx += delta.x
            totalDy += delta.y

            if (axis == DragAxis.Undecided) {
                val decided = decideDragAxis(totalDx, totalDy, touchSlop)
                if (decided == DragAxis.Undecided) continue
                axis = decided
                if (axis == DragAxis.Vertical) {
                    // 上下为主：本次手势**一次都不 consume**，事件全部留给网格滚动。
                    // 之后哪怕横向位移变大也不再改判 —— 这就是"完全忽略左右向量"。
                    break
                }
                draggingSide = if (totalDx > 0f) 1 else 2
                accumulated = totalDx
                change.consume()
                reportDragProgress(draggingSide, accumulated, sidebarWidthPx, onLeftProgress, onRightProgress)
            } else {
                // 已锁定左右：持续 consume，网格收不到任何位移（含上下分量）
                change.consume()
                accumulated += delta.x
                reportDragProgress(draggingSide, accumulated, sidebarWidthPx, onLeftProgress, onRightProgress)
            }
        }
    }
}

/**
 * 本次手势的主方向。判定一次后全程不变，所以"斜向滑动"不会中途改判。
 */
internal enum class DragAxis { Undecided, Horizontal, Vertical }

/**
 * 按两轴累计位移决定本次手势归谁。
 *
 * 两轴取较大者，先够到 touchSlop 的那一轴胜出；**完全相等时判给上下** ——
 * 浏览图片是主行为，侧栏是辅助操作，不确定时优先保证滚动顺畅。
 *
 * 抽成纯函数是因为它只能靠这个方式验证：项目没有 Compose UI 测试环境，
 * 手势本身跑不起来，但"哪个方向胜出"这条决策必须被钉住。
 */
internal fun decideDragAxis(totalDx: Float, totalDy: Float, touchSlop: Float): DragAxis {
    val horizontal = abs(totalDx)
    val vertical = abs(totalDy)
    if (max(horizontal, vertical) < touchSlop) return DragAxis.Undecided
    return if (horizontal > vertical) DragAxis.Horizontal else DragAxis.Vertical
}

/** 把已拖距离换算成侧栏展开进度（0..1）并上报。 */
private fun reportDragProgress(
    draggingSide: Int,
    accumulated: Float,
    sidebarWidthPx: Float,
    onLeftProgress: (Float?) -> Unit,
    onRightProgress: (Float?) -> Unit,
) {
    if (draggingSide == 1) {
        onLeftProgress((accumulated / sidebarWidthPx).coerceIn(0f, 1f))
    } else if (draggingSide == 2) {
        onRightProgress((-accumulated / sidebarWidthPx).coerceIn(0f, 1f))
    }
}


