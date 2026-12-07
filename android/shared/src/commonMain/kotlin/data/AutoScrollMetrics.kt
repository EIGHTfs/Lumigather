// 文字自动滚动的度量规则（纯函数，可单测）。
//
// 为什么要抽出来：滚动效果本身没有设备验不了，但"该不该滚 / 每帧走多远 / 什么时候算走到头"
// 这些判断是确定的，能钉在单测里 —— 这是这部分唯一可验证的核心。

package com.eightfs.lumigather.data

/** 每帧应该滚多远（dp）。速度 × 帧时长，单位换算成 dp。 */
fun autoScrollStepDp(speedDpPerSecond: Float, frameIntervalMs: Long): Float =
    if (speedDpPerSecond <= 0f || frameIntervalMs <= 0L) 0f
    else speedDpPerSecond * frameIntervalMs / 1000f

/**
 * 内容是否溢出容器（溢出才需要滚；不溢出就老老实实停着，别让它自己晃）。
 *
 * 用 `>` 而不是 `>=`：正好等宽时没有任何位移空间，滚起来只会露出空白。
 * 加容差是因为宽度是浮点测量值，刚好差 0.3dp 不应该判成"要滚"。
 */
fun overflowsContainer(contentWidthDp: Float, containerWidthDp: Float, toleranceDp: Float = 0.5f): Boolean =
    contentWidthDp - containerWidthDp > toleranceDp

/** 是否已经滚到内容末尾（该准备跳回开头了）。 */
fun hasReachedScrollEnd(scrolledDp: Float, overflowDp: Float, toleranceDp: Float = 0.5f): Boolean =
    scrolledDp >= overflowDp - toleranceDp

/**
 * 自动滚动此刻是否应该**让路**给用户。
 *
 * 用户正在手动滑（`isScrollInProgress`）时自动滚动必须暂停，否则两个驱动源会互相抢位移，
 * 表现为"手指在滑、内容自己在往回跑"。文本变了 / 功能关掉时也不该跑。
 */
fun shouldPauseAutoScroll(isUserScrolling: Boolean, hasContent: Boolean, enabled: Boolean): Boolean =
    !enabled || !hasContent || isUserScrolling

/**
 * 懒加载列表是否已经完成首次测量。
 *
 * `LazyListState.layoutInfo` 在首帧用的是初始值（`LazyListState.kt` 里的 `totalItemsCount = 0`），
 * 那时 `canScrollForward` 同样是 `false` —— **和"真的滚到底"无法区分**。
 * 分不清的后果：进页面先空转一个 STAY 周期（真机表现是"第一秒不滚"）。
 *
 * 判据用 `totalItemsCount == 0` 而不是别的信号：
 *   - 它只在"还没有任何条目参与布局"时为 0，一旦测量完成就 ≥ 条目数（本组件恒为 1）
 *   - `canScrollForward` 两种情形都是 false，不能用
 *   - 这正是 `LazyListState` 自己判断索引越界时用的同一个量
 */
fun isLayoutMeasured(totalItemsCount: Int): Boolean = totalItemsCount > 0
