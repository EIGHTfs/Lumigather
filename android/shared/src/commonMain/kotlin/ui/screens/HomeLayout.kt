// 页面级布局常量：三栏骨架里所有「有名字但没有语义槽位」的尺寸集中在这里。
//
// 为什么要单独一个文件：T2 的 Metrics 覆盖的是「组件与区块」的通用尺寸（间距/圆角/字号/控件高度），
// 而三栏骨架需要的几个数是**页面独有**的（侧栏多宽、主界面缩到多少、遮罩多深、模糊半径多大）。
// 它们既不能塞进 Metrics（那层是通用语义，不该知道"侧栏"这种东西），也不该散落在各页面里
// ——散落之后就会变成「左栏 286、右栏 300」这种没人敢动的漂移。
//
// 唯一例外说明：sidebarWidth 的 286 与主界面 0.94 都来自界面规范给定的交互参数，
// 不是这里拍脑袋定的；将来要调只改这两处，页面代码不用动。

package ui.screens

import com.tencent.kuikly.compose.ui.unit.Dp
import com.tencent.kuikly.compose.ui.unit.dp

object HomeLayout {

    // 内侧栏宽度。规范给定的位移量：主界面右移的距离与侧栏宽度一致，视觉上才像"被推开"。
    val sidebarWidth: Dp = 286.dp

    // 侧栏打开时主界面的缩放比例（规范：缩到 94%）。
    const val mainScaleWhenOpen: Float = 0.94f

    // 主界面缩小的幅度，由上面那个比例推出，避免页面里再手算一次 1 - 0.94。
    const val mainScaleDelta: Float = 1f - mainScaleWhenOpen

    // 遮罩最大不透明度。取 0.35：能压暗背景、又不至于让用户看不清"主界面还在那儿"。
    const val scrimMaxAlpha: Float = 0.35f

    // 侧栏打开时的背景模糊半径。轻微即可，过大会让整屏变糊、掉帧明显。
    val scrimBlurRadius: Dp = 8.dp

    // ── 网格列数：按可用宽度自适应 ──
    //
    // 为什么不是固定 3 列：360dp 手机竖屏下三列每格只有 ~104dp，缩略图太小；
    // 而平板/横屏三列正合适。所以按宽度算，且**不给用户手选列数的开关**（多一个设置项不值得）。
    //
    // 为什么不用改好的 `StaggeredGridCells.Adaptive(minSize)`：
    // 它的公式是 `count = (availableSize + spacing) / (minSize + spacing)`，
    // 单一 minSize 无法同时满足「360dp→2 列、600dp→3 列、800dp→3 列」这三条 —— 数学上互相矛盾。
    // 所以自己算再 clamp 上限。

    // ── 文字自动滚动（长名称循环滚动）──
    //
    // 速度取 20–30 dp/s 的中值：再慢读起来像卡住，再快眼睛跟不上中文。
    const val AUTO_SCROLL_SPEED_DP_PER_SECOND: Float = 24f

    // 滚到末尾后停留约 1 秒再跳回开头：留出"读完末尾几个字"的时间，又不至于让人等。
    const val AUTO_SCROLL_STAY_MS: Long = 1000L

    // 每帧步长基于 60fps：16ms 一帧时 24dp/s ≈ 0.384dp/帧，视觉上是连续滑动而不是跳格。
    const val AUTO_SCROLL_FRAME_MS: Long = 16L

    // 用户手动滑动后让路一小段时间，避免手指还没离开就自动继续
    const val AUTO_SCROLL_USER_PAUSE_MS: Long = 600L

    /** 单卡目标宽度。200dp × 2 = 400dp（360dp 手机向下取整得 2 列）；200dp × 3 = 600dp 起得 3 列。 */
    const val TARGET_CELL_WIDTH_DP: Float = 200f

    /** 下限 2 列：单列在手机上每格近 360dp，一屏只能看两张左右，太浪费。 */
    const val MIN_GRID_COLUMNS: Int = 2

    /** 上限 3 列：平板/横屏实测三列视觉合适，再宽会切得太碎。 */
    const val MAX_GRID_COLUMNS: Int = 3

    /**
     * 给定可用宽度（dp）应该分几列。
     *
     * 抽成纯函数而不是写在 Composable 里：列数规则是本功能的唯一逻辑，必须能被单测钉住。
     *
     * 跳变点（`toInt()` 是向零取整）：
     *   < 400dp → (0,1] → clamp 到 **2**
     *   400–599.9dp → 2.x → **2**
     *   ≥ 600dp → ≥3 → clamp 到 **3**
     * 也就是说 **2→3 的跳变在 600dp**，不是 500dp（500/200=2.5 仍取 2）。
     */
    fun columnsForWidth(widthDp: Float): Int {
        if (widthDp <= 0f) return MIN_GRID_COLUMNS   // 防御：宽度没测出来时按最小值，别返回 0 列
        return (widthDp / TARGET_CELL_WIDTH_DP).toInt().coerceIn(MIN_GRID_COLUMNS, MAX_GRID_COLUMNS)
    }

    // 起手判定区宽度：手指落在这条带内才算「边缘滑动」。
    // 从 20dp 提到 64dp 的原因：一条 20dp 的缝要求手指精确落点，真机上成功率很低；
    // 而且手势竞技场在手势开始就定胜负，事后补救无效 —— 所以起手区必须够宽，
    // 但又不能占满全屏（否则会和网格的横向手势抢）。64dp 约等于拇指宽度。
    val edgeSwipeWidth: Dp = 64.dp

    // 横向拖动累计超过这个距离才真正开栏，避免指尖轻微抖动就误开。
    val edgeDragThreshold: Dp = 24.dp

    // 右侧详情栏里大图预览的高度。给固定高度而不是比例：栏内还有信息区要占位。
    val previewHeight: Dp = 220.dp

    // 列表位移动画时长（毫秒）。
    // 放大某张图时它是瞬间换 span、不支持动画，而其它 item 靠 animateItem 让位 ——
    // 默认弹簧约 300ms 太软，过渡中会和分组头叠在一起。收到 150ms 后重叠窗口短到看不出。
    const val ANIMATE_PLACEMENT_MS: Int = 150

    // 网格四周留白不在这里定义：它等于 metrics.spacingLg（16），
    // 复用一个已有语义比再声明一个同值常量更不容易漂移。

    // 图标按钮里用的字形。没有图标资源，用等宽符号代替，避免为几个图标引入图标库。
    const val iconMenu: String = "☰"
    const val iconRefresh: String = "⟳"
    const val iconSettings: String = "⚙"
    const val iconServer: String = "🖥"
}
