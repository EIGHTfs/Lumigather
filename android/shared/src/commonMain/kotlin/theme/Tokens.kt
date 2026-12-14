package theme

import com.tencent.kuikly.compose.ui.graphics.Color
import com.tencent.kuikly.compose.ui.unit.Dp
import com.tencent.kuikly.compose.ui.unit.TextUnit
import com.tencent.kuikly.compose.ui.unit.dp
import com.tencent.kuikly.compose.ui.unit.sp

/**
 * 原始令牌层：只回答「这个值是多少」，不回答「它用在哪里」。
 *
 * 整层都是 internal：不进入本库对外公开的类型，只有 theme 包内的 Colors/Metrics 引用它。
 * 客观说明——Kotlin 的 internal 是「模块内可见」，同模块的 ui/ 技术上仍能引用到 RawColors，
 * 那属于违规用法，靠这条约定和代码审查把关；对外（其它模块）确实拿不到。
 *
 * 色值唯一来源：docs/android/安卓端界面设计规范.md 第 1.1 节（数值取自参考项目实际定义，不是目测）。
 * 尺寸唯一来源：同一文档 1.2 / 1.3 / 1.4 节。
 */

// 十六进制字面量在 Kotlin 里默认是 Long，而 Color(Long) 走的是「打包色值」重载，
// 传 Long 会被当成 colorspace 位图解析成错色；必须 .toInt() 命中 Color(Int) 的 ARGB 重载。
internal object RawColors {

    // 背景 8 档：冷调浅蓝灰，从最浅到最深，用来在无边框的前提下靠色块分层
    val mistTop = Color(0xFFEBF1FE.toInt())
    val mistBottom = Color(0xFFF6F7FC.toInt())
    val mist = Color(0xFFF0F4FD.toInt())
    val mistLowest = Color(0xFFFBFCFF.toInt())
    val mistLow = Color(0xFFF6F9FE.toInt())
    val mistContainer = Color(0xFFEEF1F9.toInt())
    val mistHigh = Color(0xFFE7EBF4.toInt())
    val mistHighest = Color(0xFFDFE4EE.toInt())

    // 文字 4 档：规范明确「不要自己加第五级」，层级靠这四档 + 字号共同表达
    val ink = Color(0xFF1E232E.toInt())
    val inkMuted = Color(0xFF4F5562.toInt())
    val inkFaint = Color(0xFF646974.toInt())
    val inkGhost = Color(0xFFA1A5AC.toInt())

    // 分隔与阴影：rule 用于极少数必须分隔处，shadow 是投影底色（透明度由 ShadowAlpha 统一给）
    val ruleLight = Color(0xFFDCE0E8.toInt())
    val shadowInk = Color(0xFF0B152D.toInt())

    // 主色种子：蓝紫，浅色主题直接用，暗色主题提亮后使用
    val accentSeed = Color(0xFF4B67B4.toInt())

    // 危险动作（退出登录、删除这类不可撤销的操作）：暗红。
    // 不用纯红 —— 纯红在浅蓝灰底上刺眼，且读起来像「出错了」；暗一档才读成「请慎重」
    val dangerSeed = Color(0xFFB4483F.toInt())

    // 暗色（night 夜）三基色：规范只给了顶/底/基准三档，其余层级由这三档混出
    val nightTop = Color(0xFF1D222C.toInt())
    val nightBottom = Color(0xFF1B1C23.toInt())
    val nightBase = Color(0xFF1C1F28.toInt())
}

/**
 * 透明度令牌。阴影、暗色分层、次级文字都靠这些比例表达，
 * 分散写在调用点会出现「同一个层次在不同页面深浅不一」。
 */
internal object RawAlpha {
    /** 浅色投影：足够看出悬浮，又不至于在浅底上发灰 */
    const val ShadowOnLight = 0.12f

    /** 暗色投影：深底上要更重才看得出层次 */
    const val ShadowOnDark = 0.45f

    /** 暗色里「比 surface 高一级」的底色：在 nightTop 上叠一点点最浅色 */
    const val DarkLiftSurface = 0.06f

    /** 暗色里容器的提亮幅度（搜索框、未选中胶囊这一级） */
    const val DarkLiftContainer = 0.10f

    /** 暗色分隔线：比容器更亮一点，才能在深底上看出来 */
    const val DarkLiftRule = 0.16f

    /** 暗色主色提亮比例：种子色直接铺在深底上对比不足 */
    const val DarkLiftPrimary = 0.18f

    // 暗色危险色提亮比例：暗红压在 night 底上几乎看不出是红，要比主色提得更多才认得出
    const val DarkLiftDanger = 0.32f

    /** 暗色文字降级三档的比例下限，依次对应 secondary / faint / ghost */
    const val DarkTextSecondary = 0.22f
    const val DarkTextFaint = 0.40f
    const val DarkTextGhost = 0.58f
}

/** 间距：严格 8pt grid，规范只允许 8 / 12 / 16 / 24 这四个值 */
internal object RawSpacing {
    val xs: Dp = 8.dp
    val sm: Dp = 12.dp
    val md: Dp = 16.dp
    val lg: Dp = 24.dp
}

/**
 * 圆角：规范只允许 8 / 10 / 16 / 20 / 全圆。
 * 全圆取 999（而不是 99）：屏幕再高也超不过这个值，效果等价于「高度的一半」，且不用关心控件尺寸。
 */
internal object RawRadius {
    val control: Dp = 10.dp

    // 分类色标（11 见方的小方块）：圆角要明显小于边长的一半，
    // 才能读成"方块"而不是"圆点"—— 这正是它与圆点标记的区别所在
    val swatch: Dp = 4.dp
    val card: Dp = 16.dp
    val panel: Dp = 20.dp

    // 底部弹层：比面板再大一级。弹层是从屏幕底边整幅升起的浮层，
    // 顶角用面板的 20 会看着像"贴底的普通卡片"，撑不起它的层级
    val sheet: Dp = 28.dp
    val pill: Dp = 999.dp
}

/** 字号：规范只允许 11 / 12 / 13 / 15 / 18 / 22 */
internal object RawFontSize {
    val micro: TextUnit = 11.sp
    val caption: TextUnit = 12.sp
    val subtitle: TextUnit = 13.sp
    val body: TextUnit = 15.sp
    val title: TextUnit = 18.sp
    val display: TextUnit = 22.sp
}

/**
 * 控件自身尺寸：与间距/圆角不同，它描述「这个控件多大」而不是「彼此隔多远」。
 *
 * 这些值曾经散在组件里（42.dp / 1.dp 之类），改一次要翻多个文件；
 * 收进令牌层后，控件尺寸与配色一样只有一处来源。
 * 依据：设计规范 1.5 节（可点区域、圆形按钮形态）+ 2.x 节各页面骨架里标注的尺寸。
 */
internal object RawSize {
    /** 圆形图标按钮边长：略小于 44 触屏下限，靠外圈留白补足可点范围 */
    // 触屏最小可点区 44dp（设计规范第 6 条硬要求），不是视觉审美值
    val iconButton: Dp = 44.dp

    /** 胶囊三档高度：34 紧凑（列表内）/ 40 常规 / 52 首屏主按钮 */
    val pillCompact: Dp = 34.dp
    val pillRegular: Dp = 40.dp
    val pillLarge: Dp = 52.dp

    /** 分隔与描边：1dp 是高分屏下不会消失的最薄一档 */
    val hairline: Dp = 1.dp

    /** 选中态圆点 */
    val selectedDot: Dp = 6.dp

    // 分类色标的边长：比圆点大一圈，才撑得起"方块"这个形状
    val swatch: Dp = 11.dp

    // 张数胶囊：固定宽高才能让每行右侧竖着看是一条直线。
    // 宽度按最长内容反推：6 字符千分位（"72,651"）在 12sp 下约 42dp，加左右各 6dp 内衬约 54dp，
    // 留 2dp 余量到 56dp —— 同时能容纳 7 字符（"1,234,567"）不换行。
    val countBadgeWidth: Dp = 56.dp

    // 高度 22dp：比行内 12sp 文字行高略高，形成胶囊形状，又不至于把行撑高。
    val countBadgeHeight: Dp = 22.dp

    // 行内线性图标方框边长：与 13sp 正文视觉等高，放大镜、箭头这类细线图标都用它。
    val inlineIcon: Dp = 16.dp

    /** 投影：静止 2、浮起面板 6 */
    val elevationResting: Dp = 2.dp
    val elevationRaised: Dp = 6.dp

    // 设置行标准高度：一行一件事 + 44dp 可点区，56 是两者的折中
    val row: Dp = 56.dp

    // 设置行左侧图标方框：比 inlineIcon(16) 大一圈，撑得起「一行一件事」的视觉重量
    val rowIcon: Dp = 20.dp

    // 分段控件单项高度：比 chip 紧凑档(34) 略高，让二选一的选中块看着更实在
    val segment: Dp = 36.dp

    // 分段容器内缩：选中块四周留一圈容器底色，才有「浮起」而不是「整块换色」
    val segmentInset: Dp = 2.dp
}
