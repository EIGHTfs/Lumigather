package theme

import com.tencent.kuikly.compose.ui.unit.Dp
import com.tencent.kuikly.compose.ui.unit.TextUnit

/**
 * 尺寸的语义层：组件只从这里取值，不再出现裸字面量。
 *
 * 为什么还要一层（Tokens 已有原始值）：原始值是「8 / 16 / 20」这种数量，
 * 而组件关心的是「组件内边距 / 区块间距 / 卡片圆角」这种角色。中间这层让
 * 「同一角色统一调整」成为可能——例如觉得卡片圆角太大，只改 radiusMd 的映射，
 * 全工程卡片一起变，不会漏掉某个页面手写的 16.dp。
 *
 * @property spacingXs 组件内边距（最小档）
 * @property spacingSm 组件间距
 * @property spacingMd 区块间距（下限）
 * @property spacingLg 区块间距（上限）/ 页面左右留白
 * @property radiusSm 小控件（图标按钮内衬、缩略图）
 * @property radiusMd 卡片、列表项选中态
 * @property radiusLg 大容器外缘（左右侧栏、底部浮动栏）——比卡片更大一级，撑起"整块面板"的层级
 * @property radiusSheet 底部弹层的顶角（只圆上面两角）
 * @property radiusPill 胶囊按钮、筛选 chip、圆形按钮
 * @property fontMicro 元信息与字段级提示：张数 / 时间 / 尺寸 / 文件夹数；输入框下方的错误与状态行
 * @property fontCaption 主体文字与页面级提示：目录名 / 区块标题 / 表单标签 / "排序"等行首标签；空态说明、加载提示
 * @property fontSubtitle 次要文字、列表副标题
 * @property fontBody 正文基准
 * @property fontTitle 列表项标题、区块标题
 * @property fontDisplay 页面大标题
 * @property sizeIconButton 圆形图标按钮边长
 * @property heightPillCompact 胶囊按钮紧凑高度（列表内操作）
 * @property heightPillRegular 胶囊按钮常规高度（页面内主操作）
 * @property heightPillLarge 胶囊按钮大高度（首屏唯一主按钮）
 * @property thicknessRule 分隔线与描边厚度
 * @property sizeDot 圆点直径（分类色标、选中态标记共用：两处都是「一个纯色小圆」，同值才不打架）
 * @property widthCountBadge 张数胶囊固定宽度（等宽是为了右侧竖看对齐）
 * @property heightCountBadge 张数胶囊高度
 * @property sizeInlineIcon 行内线性图标方框边长
 * @property elevationResting 静止元素投影高度（卡片、圆形按钮）
 * @property elevationRaised 浮起面板投影高度（底部浮层、侧栏）
 * @property heightRow 设置行标准高度（图标 + 标题 + 右侧值这一行）
 * @property sizeRowIcon 设置行左侧图标方框边长
 * @property heightSegment 分段控件单项高度（二选一：浅色 / 深色）
 */
data class Metrics(
    val spacingXs: Dp = RawSpacing.xs,
    val spacingSm: Dp = RawSpacing.sm,
    val spacingMd: Dp = RawSpacing.md,
    val spacingLg: Dp = RawSpacing.lg,
    val radiusSm: Dp = RawRadius.control,
    val radiusMd: Dp = RawRadius.card,
    val radiusLg: Dp = RawRadius.panel,
    val radiusSheet: Dp = RawRadius.sheet,
    val radiusPill: Dp = RawRadius.pill,
    val fontMicro: TextUnit = RawFontSize.micro,
    val fontCaption: TextUnit = RawFontSize.caption,
    val fontSubtitle: TextUnit = RawFontSize.subtitle,
    val fontBody: TextUnit = RawFontSize.body,
    val fontTitle: TextUnit = RawFontSize.title,
    val fontDisplay: TextUnit = RawFontSize.display,
    val sizeIconButton: Dp = RawSize.iconButton,
    val heightPillCompact: Dp = RawSize.pillCompact,
    val heightPillRegular: Dp = RawSize.pillRegular,
    val heightPillLarge: Dp = RawSize.pillLarge,
    val thicknessRule: Dp = RawSize.hairline,
    val sizeDot: Dp = RawSize.selectedDot,

    /** 分类色标边长（左侧小方块）。 */
    val sizeSwatch: Dp = RawSize.swatch,

    /** 分类色标圆角。 */
    val radiusSwatch: Dp = RawRadius.swatch,
    val widthCountBadge: Dp = RawSize.countBadgeWidth,
    val heightCountBadge: Dp = RawSize.countBadgeHeight,
    val sizeInlineIcon: Dp = RawSize.inlineIcon,
    val elevationResting: Dp = RawSize.elevationResting,
    val elevationRaised: Dp = RawSize.elevationRaised,

    /** 设置行标准高度。 */
    val heightRow: Dp = RawSize.row,

    /** 设置行左侧图标方框边长。 */
    val sizeRowIcon: Dp = RawSize.rowIcon,

    /** 分段控件单项高度。 */
    val heightSegment: Dp = RawSize.segment,

    /** 分段容器内缩：选中块与容器边之间留的缝。 */
    val sizeSegmentInset: Dp = RawSize.segmentInset,
) {
    companion object {
        /**
         * 目前间距/圆角/字号不随主题变化（暗色只换色不换尺寸），
         * 仍然走 CompositionLocal：将来需要「大字模式」时只换这个实例即可，组件不用改。
         */
        val Default = Metrics()
    }
}
