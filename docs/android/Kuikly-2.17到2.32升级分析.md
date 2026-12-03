# Kuikly 2.17.0 → 2.32.0 升级分析

分析区间：2.17.0（2026-04-22）→ 2.32.0（2026-11-16），共 22 个版本、301 条 PR。
面向对象：只做 Android 一端、UI 全部基于 Kuikly Compose API 的 Lumigather 客户端。

**一句话结论：暂不升级，保持 `2.17.0-2.1.21`；把 4 条具体能力/修复记成"触发条件"，等命中再升。**

理由是这份数据里最反常的一点：22 个版本 64 条 `feat` 中，对 Android-only 有实际增量的不到 6 条，而我们真正卡住的 4 个 API 缺口**一个都没补**（详见 2.4，证据是 2.32.0 发布构件里反查的类签名，不是靠 PR 标题推断）。

---

## 〇、证据与方法

判断"某个能力到底有没有"，都落到可复核的三类证据上，不靠 PR 标题猜：

| 证据类型 | 具体来源 |
|---|---|
| 发布构件（最权威，代表真正能 `implementation` 到的东西） | 从腾讯 maven 镜像拉取 `com.tencent.kuikly-open:{core,compose,core-render-android,core-annotations}-2.32.0-2.1.21`，对 AAR 内 `classes.jar` 做 `javap` 签名比对与符号扫描 |
| 源码 | GitHub `Tencent-TDS/KuiklyUI` 在 `2.32.0` 标签下的对应文件（`compose/src/commonMain/kotlin/...`），与本地 2.17 期 clone 的同名文件逐行对照 |
| 依赖与构建门槛 | 两个版本的 `.pom` 依赖清单、2.32.0 的 `build.2.1.21.gradle.kts` 与 `gradle/wrapper/gradle-wrapper.properties` |

构件可用性（升级的前置条件）：`core`、`compose`、`core-annotations`、`core-ksp`、`core-render-android`、`core-gradle-plugin` 六个坐标在 `2.32.0-2.1.21` 版本下**均存在**，即 Kotlin 2.1.21 仍在官方发布矩阵内，不需要连带升 Kotlin。

数据本身有两处需要先说明，否则会误读规模：

1. **64 条 `feat` 里有 3 条重复**：2.21.0 的 release notes 原样复制了 2.20.1 的三条（`web js split` / `android ksp entry get pageName` / `image colorMatrix`）。去重后实际为 **61 条**。第三节表格按 notes 原样保留 64 行，重复处已标注。
2. **约有 10 条 PR 用了非标准前缀**（`Bugfix/...`、`Feature/...`、`Feat/...`、中文编号 `1.增加...`、`[Bugfix]...`），没有被 `feat` 提取规则纳入。其中与我们相关的是 2.23.0 的「1.增加自定义封装侧边栏组件」，见 2.5 末尾的判定。

---

## 一、全部新增（64 条 feat）

按版本升序；「模块」取自 PR 标题前缀，无前缀记为`（无标注）`。

| # | 版本 | 模块 | 内容 |
|---|---|---|---|
| 1 | 2.18.0 | profiler | 为重排分析器补充触摸/滚动上下文事件 |
| 2 | 2.18.0 | miniApp | 新增 wx 组件与 API 包装 |
| 3 | 2.18.0 | （无标注） | macOS 支持 hover 态与光标变化 |
| 4 | 2.18.0 | android | ModalView 改为 Dialog 承载并支持全屏 |
| 5 | 2.19.0 | （无标注） | 新增 JS 分包（js split）代码 |
| 6 | 2.19.1 | perf | Canvas 指令批处理提升绘制性能 |
| 7 | 2.19.1 | compose | Compose DSL 支持 `movableContentOf` |
| 8 | 2.20.0 | ohos | ArkTS PagView 支持点击事件 |
| 9 | 2.20.0 | a11y | 新增 `testTag` 与面向移动端自动化的无障碍改进 |
| 10 | 2.20.0 | textfield | 输入长度限制策略支持 SPI |
| 11 | 2.20.1 | web | js split 支持多模块 |
| 12 | 2.20.1 | （无标注） | Android KSP 支持 entry 获取 pageName |
| 13 | 2.20.1 | （无标注） | 新增图片 colorMatrix（颜色矩阵）效果 |
| 14 | 2.21.0 | web | js split 支持多模块（与 #11 重复） |
| 15 | 2.21.0 | （无标注） | Android KSP 支持 entry 获取 pageName（与 #12 重复） |
| 16 | 2.21.0 | （无标注） | 新增图片 colorMatrix 效果（与 #13 重复） |
| 17 | 2.21.0 | ohos-input | ArkUI TextEditor 富文本输入支持 |
| 18 | 2.22.0 | （无标注） | iOS/OHOS 的 syncSendEvent 策略与 Android 对齐 |
| 19 | 2.22.0 | ohos | 文本编辑器运行时桥接与应用集成细化 |
| 20 | 2.22.0 | ohos | 文本编辑器支持选区颜色 |
| 21 | 2.22.0 | （无标注） | 回退 Android「嵌套滚动时避免 overscroll」(#1042) |
| 22 | 2.22.0 | （无标注） | Android `renderView` 暴露 getViewTag |
| 23 | 2.23.0 | （无标注） | Android 在 safeAreaInsets 变化时通知上层 |
| 24 | 2.23.0 | core | 富文本 Span 支持长按事件 |
| 25 | 2.23.0 | （无标注） | 富文本 SPAN 选区类型在 Android/iOS/OHOS 全面支持 |
| 26 | 2.23.0 | ohos | 关闭 text render v2，抑制高频日志 |
| 27 | 2.23.1 | demo | Compose 视频/蒙层横竖屏 Demo |
| 28 | 2.23.3 | ohos | capInsets 九宫格（OH_Drawing_Lattice） |
| 29 | 2.23.3 | compose | 支持按需开启 LazyList 预取（prefetch） |
| 30 | 2.23.3 | iOS | Compose 改由独立 context 线程驱动 |
| 31 | 2.25.0 | （无标注） | 同步 TextField emoji 输入与键盘焦点处理（来自 ComposeOnKuikly 上游） |
| 32 | 2.25.0 | （无标注） | 组件市场的地理性能（geo perf） |
| 33 | 2.26.0 | core | listView 新增 initContentOffset API |
| 34 | 2.26.0 | ohos | 新增鸿蒙无障碍支持 |
| 35 | 2.26.0 | demo | MyModule Demo 命名优化，补齐 iOS/Android module 实现 |
| 36 | 2.26.0 | animation | 新增按需开启的 Compose 原生属性动画 |
| 37 | 2.26.0 | （无标注） | Android TurboDisplay 预准备（pre-prepare） |
| 38 | 2.27.0 | compose | 新增 `KuiklyModulePages` 注解与 KSP 处理器支持 |
| 39 | 2.27.0 | ohos | `kSyncMainTaskWarnTimeout` 改为可配置的文件级静态变量 |
| 40 | 2.28.0 | （无标注） | 新增 InteropPerfTestPage 基准测试 Demo |
| 41 | 2.28.0 | ohos | 渲染扩展能力用编译期工厂隔离 |
| 42 | 2.28.0 | ohos | 用原生 vsync 替代 12ms 定时器驱动 Compose 帧调度（高刷支持） |
| 43 | 2.29.0 | ios | TurboDisplay 支持由自定义策略控制差分执行 |
| 44 | 2.29.0 | demo | 新增聊天气泡 Demo（左滑删除） |
| 45 | 2.29.0 | ios | iOS 27.1 支持预留区域与铰链状态 |
| 46 | 2.29.0 | text | 文本新增 justify 对齐模式 |
| 47 | 2.29.2 | docs | 更新 history 文章 |
| 48 | 2.29.2 | （无标注） | 更新 AI 文章 |
| 49 | 2.29.2 | a2ui | kuikly common 支持 a2ui |
| 50 | 2.30.0 | （无标注） | Network 模块新增 HTTP/SSE 流式请求支持 |
| 51 | 2.30.0 | ohos | 新增 KRJSON 字（word）的 LLDB formatter |
| 52 | 2.30.0 | scroller | iOS 26 滚动边缘效果属性（Scroller/List） |
| 53 | 2.30.0 | ohos | 支持全部文本选区类型 |
| 54 | 2.30.0 | ios | 新增 UINavigationBar / UIToolbar 组件 |
| 55 | 2.30.0 | ohos | 自定义状态栏回到顶部 |
| 56 | 2.31.0 | demo | 新增折叠屏自适应设置分栏 Demo |
| 57 | 2.31.0 | ohos | set 属性回调中暴露 instance id |
| 58 | 2.31.0 | ohos | 事件调度同步 |
| 59 | 2.31.0 | web | 补充 removeNotify 文档 |
| 60 | 2.31.0 | ohos | 鸿蒙折叠态映射为 `pageData.hingeStatus` |
| 61 | 2.32.0 | input | Input/TextArea 与 Compose 的 keyboardType 映射扩展 |
| 62 | 2.32.0 | compose | modifier 支持 `turboDisplayAutoUpdateEnable` 属性 |
| 63 | 2.32.0 | ohos | 支持 Kotlin 2.4.21 |
| 64 | 2.32.0 | compose | PathEffect 虚线降到 canvas 的 lineDash 指令 |

模块分布复核（与初始统计一致）：ohos 16、compose 5、demo 4、web 3、ios 3、core 2、零散单条（profiler/miniApp/android/a11y/textfield/animation/text/a2ui/scroller/input 各 1）、无标注 17。
其中 **32 条（ohos 16 + ios 3 + web 3 + miniApp/a2ui 等）与 Android-only 项目零关系**，占一半。

---

## 二、对「只做 Android 的我们」真正有用的

### 2.1 总览（按价值排序）

| 价值 | 条目 | 判断依据 |
|---|---|---|
| **A｜有实际增量、但我们目前不缺** | 2.20.0 `a11y: testTag + 移动端自动化改进`<br>2.23.3 `compose: LazyList 预取（opt-in）` | `testTag` 在 2.32.0 的 `core`（`Attr$StyleConst`）与 `core-render-android`（`KRCssConst`）中均存在；`LazyListPrefetchStrategy`、`prefetchScope` 在 `compose` 中存在。两者都是"给我们原本没有的手段"，但都不是当前阻塞项 |
| **B｜能用、属调优粒度** | 2.32.0 `compose: turboDisplayAutoUpdateEnable`<br>2.26.0 `animation: 原生属性动画（opt-in）`<br>2.20.1 `图片 colorMatrix`<br>2.32.0 `input: keyboardType 映射`<br>2.30.0 `Network: HTTP/SSE 流式` | `turboDisplayAutoUpdate` 常量在 `core` 的 `Attr$StyleConst` 存在；`ColorMatrix` 在 `core` 与 `core-render-android`（`KRImageView`）存在；`streamRequest` 在 `core` 的 `NetworkModule` 存在。都能用，但要么收益小（虚线、keyboardType），要么当前用不上（SSE、动画） |
| **C｜对我们无效** | 2.19.1 `movableContentOf`<br>2.27.0 `KuiklyModulePages + KSP`<br>2.32.0 `PathEffect 虚线 → lineDash`<br>2.26.0 `core: listView initContentOffset`<br>2.23.0 `富文本 Span 长按 / SPAN 选区`<br>2.19.1 `Canvas 批处理`<br>2.29.0 `text: justify 对齐` | `movableContentOf` 本就在 `compose` 传递依赖的 `androidx.compose.runtime:1.7.3` 里（2.17 与 2.32 的 runtime 依赖同为 1.7.3），Kuikly 构件内无该符号，增量≈0；我们单模块、不用 Kuikly DSL 的 ListView、不用富文本；`initContentOffset` 在 `core` 的 `ListAttr` 中，属 Kuikly DSL 能力，Compose 侧没有对应入口 |
| **无关** | ohos 16 / ios 3 / web 3 / miniApp / a2ui / macOS / demo 4 / docs 4 / 内存与折叠屏等 | 平台或产物类型不匹配 |

### 2.2 compose 模块 5 条逐条

| 版本 | 内容 | 我们能不能用 | 结论 |
|---|---|---|---|
| 2.19.1 | `movableContentOf` for Compose DSL | 能，但**现在就能**：`androidx.compose.runtime:1.7.3`（2.17 与 2.32 的传递依赖都是它）已提供该 API；Kuikly 的 `compose` 构件里扫不到该符号 | 无增量 |
| 2.23.3 | LazyList 预取（opt-in） | 能，`LazyListPrefetchStrategy` / `LazyListState.prefetchScope` 已进构件。对网格首屏与滚动边界有正面作用 | **有价值的候选** |
| 2.27.0 | `KuiklyModulePages` 注解 + KSP 处理器 | 单模块工程用不到（用途是多模块页面向主模块注册） | 无用 |
| 2.32.0 | `Modifier` 支持 `turboDisplayAutoUpdateEnable` | 能（`core` 的 `Attr$StyleConst` 有该常量）。TurboDisplay 复用页面前会预渲染，逐节点关闭其自动刷新可解决"局部高频刷新拖累整页" | 调优粒度，收益取决于是否开 TurboDisplay |
| 2.32.0 | PathEffect 虚线降到 canvas lineDash | 能（`core` 的 `CanvasContext` 与 render 的 `DrawStyle` 均有 lineDash）。我们只在画放大镜时用 Canvas | 收益可忽略 |

### 2.3 无模块标注的 17 条逐条

这 17 条最容易藏通用能力，逐条判定：

| 版本 | 内容 | 对 Android-only 的判断 |
|---|---|---|
| 2.18.0 | macOS hover 态与光标 | 无关 |
| 2.19.0 | js split 代码 | 无关（web/小程序分包） |
| 2.20.1 | Android KSP 支持 entry 取 pageName | 与我们现有 `@Page` + KSP 注册链路同类，属便利性增强，非能力缺口 |
| 2.20.1 | 图片 colorMatrix | 可用（灰度/去色/自定义矩阵），相册类界面有想象空间，当前无需求 |
| 2.21.0 | 同上两条（重复项） | 同上 |
| 2.22.0 | iOS/OHOS syncSendEvent 对齐 Android | 无关（我们是 Android，本就是基准） |
| 2.22.0 | **回退 Android「嵌套滚动时避免 overscroll」** | **要注意**：Android 侧滚动行为变化，我们的侧栏拖动 + 网格 + chip 条三段嵌套滚动会受影响（见 3.1） |
| 2.22.0 | Android `renderView` 暴露 getViewTag | 可用于原生视图调试/自动化取节点；与我们是否有原生混排有关，目前无痛点 |
| 2.23.0 | Android safeAreaInsets 变化时通知 | 有价值：刘海/键盘 insets 变化时布局能刷新。属"少一次踩坑"，非新能力 |
| 2.23.0 | 富文本 SPAN 选区支持 | 无关（不用富文本） |
| 2.25.0 | TextField emoji 输入与键盘焦点处理同步 | 有价值：我们登录弹层用 `BasicTextField`，emoji 输入与焦点竞态属偶发问题类 |
| 2.25.0 | 组件市场 geo perf | 无关（生态侧） |
| 2.26.0 | Android TurboDisplay pre-prepare | 与 62 条同族，属首屏预渲染优化，风险是内存/首帧抖动 |
| 2.28.0 | InteropPerfTestPage 基准 Demo | 无关（测量工具，Demo 侧） |
| 2.29.2 | 更新 AI 文章 | 无关（文档） |
| 2.30.0 | **Network 模块 HTTP/SSE 流式** | 能力真实存在（`NetworkModule.streamRequest`），但服务端当前是纯 REST，无流式需求 |

### 2.4 我们踩过的 5 个坑，2.32.0 补上了吗

结论先说：**4 个仍是缺口（一个都没补），第 5 个本来就不是缺口。**

| # | 坑 | 2.17.0 | 2.32.0 | 证据 |
|---|---|---|---|---|
| 1 | 无 `Modifier.horizontalScroll` | 无 | **仍无** | 2.32.0 的 `compose` AAR 中 `ScrollKt` 只导出 `rememberScrollState`；整个构件里出现该字符串的类只有 `CheckScrollableContainerConstraintsKt`（那是 Compose 上游"无限约束"报错文案，不是实现） |
| 2 | 无 `Modifier.verticalScroll` | 无 | **仍无** | 同上，同一文件同一结论（本地 2.17 源码里也只有 `private fun Modifier.scroll`，仅供 scroller 内部使用） |
| 3 | `ModalBottomSheet` 无 `shape` 参数 | 无 | **仍无** | 2.32.0 构件签名逐参对比：`visible, onDismissRequest, modifier, containerColor, contentColor, tonalElevation, scrimColor, dismissOnDrag, dismissThreshold, animationDurationMillis, content` —— 与 2.17 完全一致；`BottomSheetDefaults` 只有 `containerColor` / `scrimColor` |
| 4 | 拖拽无速度判据（只按距离） | 只按距离 | **仍只按距离** | 2.32.0 源码 `ModalBottomSheet.kt` 松手判定仍是 `dragOffset > sheetHeight * dismissThreshold`，无 velocity/fling 入参 |
| 5 | `combinedClickable` 可用 | 可用 | 可用（未变） | 我们 `ui/components/ClickGesture.kt` 已在用（带 `@ExperimentalFoundationApi`），2.32.0 未移除该 API |

这意味着两件事：

- 我们现在的两个 workaround（用 `modifier.clip(...)` 给弹层"假圆角"、把 `dismissThreshold` 调到 0.4 换手感）**升级后一行都不用改**，同时**拿不到任何改善**。
- 想彻底解决这 4 个缺口，指望升级 Kuikly 在当前时间点无效，只能继续绕（Lazy 系 / clip / 阈值调参）或自己包一层。

### 2.5 Android 相关的其它新增与修复

`feat(android)` 只有 1 条（上表 #4，Dialog 化 ModalView 并支持全屏）。需要说明：`KRModalView` 在 2.17 与 2.32 的 `core-render-android` 里都存在，本次只确认到"类还在"，**Dialog 承载的具体实现未能在类名/符号层面进一步验证**，因此这条的可用性按"存在但未实测"记录，不作为升级理由。

真正对我们有用的是 149 条 `fix`（9 条 `fix(android)`、27 条 `fix(compose)`）里的这几条，按与我们代码的交集排序：

| 版本 | 修复 | 与我们的交集 |
|---|---|---|
| 2.23.0 | `fix(compose): image error state not showing` | 直接影响 `ui/blocks/ImageCellBlock.kt` 的"无法加载"失败态（我们已用自绘占位兜底，属"上游修了我们可少写一层"） |
| 2.22.0 | `fix(compose): LazyGrid contentSize shrink` | 我们主网格用的就是 `LazyVerticalGrid`，内容尺寸抖动会表现为底部空白/回弹 |
| 2.30.0 | `fix: multi-level nested scroll penetration on Android/iOS` | 侧栏拖动 + 网格滚动 + chip 条三段嵌套，正是"多级嵌套滚动穿透"的典型场景 |
| 2.29.0 | `fix: preserve Android shadows beyond view bounds` / `fix: Surface shadowElevation 双重 dp→px` | 卡片与圆钮用了 `shadow(...)`，阴影被裁或偏大都会直接看出来 |
| 2.31.0 | `fix(android): stop recycling cached bitmaps in KRMemoryCacheModule.onDestroy`<br>`fix(android): destroy render layer after pageWillDestroy`<br>`fix(android): guard RenderScriptBlur after destroy` | 三条都是"页面销毁/重进"路径的崩溃与泄漏。我们有背景模糊（scrimBlurRadius）与图片缓存，属高危路径 |
| 2.22.0 | `fix(android): safeAreaInsets.bottom inflated by IME height` | 登录弹层的键盘避让 |
| 2.23.3 | `fix(compose): round viewportSize dp→px 修正底部 overscroll 回弹` | 列表底部回弹观感 |

非标准前缀条目里唯一与本项目相关的是 2.23.0「1.增加自定义封装侧边栏组件」：`core` 构件中 `Sidebar`/`SideBar`/`Drawer` 符号数为 **0**（2.17 与 2.32 都是 0），说明它落在 demo 层（示例页面），不是可复用的库组件。我们侧栏仍需自己实现。

---

## 三、升级风险

### 3.1 破坏性变更

在 301 条 PR 标题中搜 `breaking` / `deprecat` / `remove` / `revert`，**没有任何 BREAKING 声明**。但有 3 处属"行为变化"，升级后会改变现有手感的可能：

| 版本 | 变化 | 对我们的影响 |
|---|---|---|
| 2.22.0 | `feat: revert android avoid overscroll when nest scroll (#1042)` | Android 嵌套滚动的 overscroll 策略回到旧行为。我们的侧栏拖动与网格滚动交界处的手感可能变化，需要真机确认 |
| 2.23.0 | `fix(core): change TextAreaEvent.keyboardHeightChange isSync default to false` | 键盘高度事件由同步改异步。我们未直接用该事件（用 insets 布局），影响面小但需回归登录弹层 |
| 2.22.0 | `fix: Color.toString() 使用 toUInt()` | 只影响日志/调试输出（负数变无符号），不影响渲染 |

另有一处**依赖版本下调**值得记录（不是风险，反而是"更宽松"）：`core-render-android` 的 `recyclerview` 由 1.2.1 降到 1.1.0、`appcompat` 由 1.4.2 降到 1.2.0。Gradle 取最高版本，我们 app 侧声明的 `appcompat 1.3.1` / `core-ktx 1.7.0` 仍然生效，不会被迫升 androidx。

### 3.2 依赖与工具链门槛有没有提高

**没有提高。** 2.32.0 仓库里 `build.2.1.21.gradle.kts`（Kotlin 2.1.21 对应的构建脚本）声明的插件版本是：

- Kotlin `2.1.21`（与我们一致）
- AGP `7.4.2`（与我们一致）
- KSP `2.1.21-2.0.1`（与我们一致）
- `org.jetbrains.compose` `1.7.3`（我们没引入该插件，无影响）
- 上游 wrapper 仍是 Gradle `7.6.3`（我们用 8.11.1，比它高，不构成门槛）

传递依赖也没抬：`compose-android` 在两个版本都依赖 `androidx.compose.runtime:1.7.3`、`kotlin-stdlib:2.1.21`。也就是说 `compileSdk 34 / minSdk 24 / targetSdk 32` 这组配置不需要动。

唯一需要留意的是上游把 `jvmTargetValidationMode` 设成了 `WARNING`（放宽 Java/Kotlin target 校验），我们自己的工程已经显式对齐过 `jvmTarget = 1.8`，不受影响。

### 3.3 是否要分步升级

如果决定升，不建议 22 个版本一把到 2.32.0，而是按"每次都要真机冒烟"的原则分 4 段，每段的切分点是**行为变化出现的位置**：

| 阶段 | 目标版本 | 为什么切在这 |
|---|---|---|
| 1 | 2.19.1 | 只有 1 个功能版本（2.19.0）+ canvas 批处理，风险最低，先验证"换坐标就能跑" |
| 2 | 2.23.3 | 跨过 2.22.0 的 overscroll 行为回退，这一段的真机滚动回归最关键 |
| 3 | 2.26.0 | 拿到 LazyList 修复与 pre-prepare；确认网格滚动无回退 |
| 4 | 2.32.0 | 拿到 safeAreaInsets 可观察、渲染层销毁修复、turboDisplay 粒度 |

每段的动作完全一样：改 5 处坐标（`core` / `compose` / `core-annotations` / `core-ksp` / `core-render-android`）+ `core-gradle-plugin`，编译，装机冒烟（左栏/网格/右栏/底部弹层/登录/下载）。

---

## 四、结论与建议

### 4.1 结论：暂不升级

| 维度 | 判断 |
|---|---|
| 功能缺口 | 4 个真实缺口（滚动修饰符 ×2、弹层圆角、拖拽速度）在 2.32.0 **全部未补**，升级无法解决任何一条 |
| 新增能力 | 64 条 feat 中 Android-only 有实际增量的只有 2 条（`testTag` 自动化、LazyList prefetch），且都不是当前阻塞项 |
| 稳定性 | 真正的升级收益来自 fix：图片失败态、LazyGrid 尺寸、嵌套滚动穿透、阴影、销毁路径崩溃，共 7 条与我们代码有交集，但**都是"尚未遇到"或"已自建兜底"** |
| 风险 | 无 BREAKING、工具链门槛未提高、依赖反而更宽松；主要风险是 2.22.0 的 overscroll 行为回退需真机回归 |
| 时机 | 现在升级付出的是回归成本，换来的是 0 个功能缺口被填 + 少量未来可能用到的开关 |

### 4.2 建议动作（不升级也能做）

1. 把"何时该升"量化成触发条件，命中即升，不做预防性升级：
   - 需要**页面级自动化验证**（Appium/UiAutomator 靠 `testTag` 找节点）→ 目标 ≥ 2.20.0
   - 网格/长列表滚动卡顿，且已排除图片解码与布局因素 → 目标 ≥ 2.23.3（LazyList prefetch）
   - 出现**页面销毁/重进**相关崩溃或内存增长（模糊、图片缓存、渲染层）→ 目标 ≥ 2.31.0
   - 服务端改成推送/流式（例如图片列表增量推送）→ 目标 ≥ 2.30.0
   - 上游把 `horizontalScroll` / `verticalScroll` / `ModalBottomSheet(shape, 速度判据)` 任一项补上 → 立即安排升级
2. 当前工作区里两个 workaround 保持不动（`clip` 假圆角、`dismissThreshold = 0.4`），并在注释里注明"上游到 2.32.0 仍未提供 shape 与速度判据"，避免以后有人误以为升级就能删。
3. 顶部 chip 条与网格继续用 Lazy 系（`LazyRow` / `LazyVerticalGrid`），不引入对 `Modifier.*Scroll` 的期待。

### 4.3 若决定升级，工作量

| 项 | 预估 |
|---|---|
| 改坐标 | 6 处（5 个库坐标 + `core-gradle-plugin`），单点 5 分钟 |
| 编译与首次依赖下载 | 20~40 分钟（2.32.0 构件需重新下载，约 20~40MB） |
| 真机冒烟 | 0.5 天（三栏、弹层、登录、下载、图片失败态、嵌套滚动） |
| 观察期修复 | 预留 0.5 天处理 overscroll 手感与可能的 insets 变化 |
| 合计 | **约 1~1.5 人日**（一把升到 2.32.0）；分 4 段则约 1.5~2 人日 |

若同期还要落地 `testTag` 自动化验证（配合 Appium/UiAutomator 抓取组件树做界面断言），再加 1~2 人日，但那是独立需求，不构成升级理由。

---

## 附录 A：数据核对

| 项 | 值 |
|---|---|
| release notes 行数 | 445 行 / 301 条 PR |
| `feat`（标准前缀） | 65 行，其中 1 条为 `feat/ai_update`（非标准写法），纳入统计 64 条 |
| `fix` | 149 条（`fix(android)` 9 条、`fix(compose|Compose)` 27 条） |
| `perf` / `refactor` | 6 / 4 |
| 重复条目 | 3 条（2.20.1 与 2.21.0 三行重复），去重后 61 条 |
| 非标准前缀未纳入统计 | 约 10 条（`Bugfix/`×5、`Feature/`×1、`Feat/`×1、中文编号×2、`[Bugfix]`×1、无前缀中文×1） |

## 附录 B：64 条 feat 原文（与第一节一一对应，便于逐条核对）

第一节的「内容」列是中文改写，本附录保留 release notes 的原始描述，两者行号对应（`编号` 相同）。
格式：`编号 | 版本 | 模块 | 原文`。

```
 1 | 2.18.0 | profiler | add touch/scroll context events for recomposition analyzer
 2 | 2.18.0 | miniApp | add wx component and api wrapper
 3 | 2.18.0 | (无) | Macos support hover state with cursor change
 4 | 2.18.0 | android | implement Dialog-based ModalView with full-screen
 5 | 2.19.0 | (无) | add js split code (merge request !189)
 6 | 2.19.1 | perf | improve canvas performanance by batching commands
 7 | 2.19.1 | compose | support movableContentOf for Compose DSL
 8 | 2.20.0 | ohos | arkts PagView support click event
 9 | 2.20.0 | a11y | testTag and accessibility improvements for mobile automation
10 | 2.20.0 | textfield | support length limit strategy SPI
11 | 2.20.1 | web | js split support multi modules
12 | 2.20.1 | (无) | android ksp support entry get pageName
13 | 2.20.1 | (无) | add image colorMatrix effect implementation
14 | 2.21.0 | web | js split support multi modules
15 | 2.21.0 | (无) | android ksp support entry get pageName
16 | 2.21.0 | (无) | add image colorMatrix effect implementation
17 | 2.21.0 | ohos-input | add ArkUI TextEditor rich input support
18 | 2.22.0 | (无) | align iOS and OHOS syncSendEvent policy with Android
19 | 2.22.0 | ohos | refine text editor runtime bridge and app integration
20 | 2.22.0 | ohos | support selection color in text editor
21 | 2.22.0 | (无) | revert android avoid overscroll when nest scroll (#1042)
22 | 2.22.0 | (无) | Android renderView getViewTag
23 | 2.23.0 | (无) | Android notify safeareaInsets if changed
24 | 2.23.0 | core | support longPress event on rich-text Span
25 | 2.23.0 | (无) | support SPAN selection type for rich text across Android, iOS and OHOS
26 | 2.23.0 | ohos | disable text render v2 and prevent high frequent logs by …
27 | 2.23.1 | demo | Compose 视频/蒙层横竖屏 Demo
28 | 2.23.3 | ohos | capInsets 9-patch with OH_Drawing_Lattice
29 | 2.23.3 | compose | enable opt-in LazyList prefetch
30 | 2.23.3 | iOS | drive Compose on a dedicated context thread
31 | 2.25.0 | (无) | sync TextField emoji input keyboard focus handling from ComposeOnKuikly upstream
32 | 2.25.0 | (无) | geo perf for component market
33 | 2.26.0 | core | listView add initContentOffset API
34 | 2.26.0 | ohos | add ohos accessibility
35 | 2.26.0 | demo | MyModule Demo 命名优化，补齐 iOS/Android module 实现
36 | 2.26.0 | animation | add opt-in Compose native property animations
37 | 2.26.0 | (无) | Android turboDisplay  pre-prepare
38 | 2.27.0 | compose | add KuiklyModulePages annotation and KSP processor support for …
39 | 2.27.0 | ohos | 将 kSyncMainTaskWarnTimeout 改为可配置的文件级 static 变量
40 | 2.28.0 | (无) | add InteropPerfTestPage benchmark demo
41 | 2.28.0 | ohos | isolate render extras behind compile-time factories
42 | 2.28.0 | ohos | replace 12ms timer with native vsync to drive Compose frame dispatcher for high refresh rate support
43 | 2.29.0 | ios | TurboDisplay support diff executation controlled by custom
44 | 2.29.0 | demo | add chat bubble demo(左滑删除)
45 | 2.29.0 | ios | support reserved regions and hinge status on iOS 27.1
46 | 2.29.0 | text | add justify align mode
47 | 2.29.2 | docs | update history articles
48 | 2.29.2 | (无) | update ai article
49 | 2.29.2 | a2ui | kuikly common support for a2ui
50 | 2.30.0 | (无) | Add HTTP/SSE streaming request support in Network module
51 | 2.30.0 | ohos | add an LLDB formatter for KRJSON words
52 | 2.30.0 | scroller | add iOS 26 scroll edge effect attrs on Scroller/List
53 | 2.30.0 | ohos | support all text selection types
54 | 2.30.0 | ios | add UINavigationBar and UIToolbar Kuikly components
55 | 2.30.0 | ohos | implement custom status-bar back-to-top
56 | 2.31.0 | demo | add fold adaptive settings split demo
57 | 2.31.0 | ohos | Expose instance id in set property callback
58 | 2.31.0 | ohos | sync event scheduling
59 | 2.31.0 | web | add removeNotify doc
60 | 2.31.0 | ohos | 鸿蒙折叠态映射为 pageData.hingeStatus
61 | 2.32.0 | input | 扩展 Input/TextArea 与 Compose 的 keyboardType 映射
62 | 2.32.0 | compose | modifier support attr turboDisplayAutoUpdateEnable
63 | 2.32.0 | ohos | add support for  kotlin 2.4.21
64 | 2.32.0 | compose | lower PathEffect dashes to the canvas lineDash command
```

## 附录 C：证据清单（可复现）

| 结论 | 复现方式 |
|---|---|
| 2.32.0 无 `verticalScroll`/`horizontalScroll` | 拉取 `compose-android-2.32.0-2.1.21.aar` → `javap com.tencent.kuikly.compose.foundation.ScrollKt`（仅 `rememberScrollState`）；全包字符串扫描只命中 `CheckScrollableContainerConstraintsKt` |
| 2.32.0 `ModalBottomSheet` 无 shape、无速度 | 同一 AAR `javap com.tencent.kuikly.compose.material3.ModalBottomSheetKt`（参数表与 2.17 一致）；对比 GitHub `2.32.0` 标签下 `compose/src/commonMain/kotlin/com/tencent/kuikly/compose/material3/ModalBottomSheet.kt` 的松手判定 |
| `testTag` / `turboDisplay` / `lineDash` / `initContentOffset` / `ColorMatrix` 存在 | 各自的 AAR 内 `classes.jar` 按符号逐类扫描（命中类名与计数见正文） |
| LazyList prefetch 存在 | `compose` AAR 内 `LazyListPrefetchStrategy`、`LazyListState$prefetchScope$1` |
| SSE/流式存在 | `core` AAR 内 `NetworkModule$Companion` 含 `streamRequest` |
| 工具链门槛未提高 | `build.2.1.21.gradle.kts`（ref `2.32.0`）中的 Kotlin/AGP/KSP 版本；`gradle/wrapper/gradle-wrapper.properties` 为 Gradle 7.6.3 |
| 依赖下调 | 两个版本 `core-render-android` 的 `.pom` 对比（recyclerview 1.2.1→1.1.0、appcompat 1.4.2→1.2.0） |
