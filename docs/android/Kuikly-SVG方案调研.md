# Kuikly 项目里用 SVG 的可行方案调研

> 本文所有结论都标注了**证据等级**：
> - **【实测】** 本机跑过命令 / 编译过，有原始输出
> - **【源码】** 读过 Kuikly 或本项目的实现代码
> - **【未验证】** 只有文档或推断，没实测过
>
> 调研基线：Kuikly `2.17.0-2.1.21`（命名空间 `com.tencent.kuikly.compose.*`），
> 项目只配 Android 目标，`shared/build.gradle.kts` 的 `jvmTarget = "1.8"`。

## 一句话结论

**没有一个现成的 SVG 库能直接用**。JetBrains 的 compose 资源库与 Kuikly 是两套互不兼容的 Compose 运行时
（`Painter` 类型都不同），第三方 `vekt` 在 Maven Central 上不存在；`assets://` 那条路卡在本项目的
`BitmapFactory` 解码器上。**当前最省事的路径是「编译期把 SVG 路径转成 Kotlin 常量」——也就是手绘，
只是把"人工抄坐标"换成"脚本生成"。**

---

## 方案 1：Canvas 手绘（现状）

**证据等级：【实测】**（已在用）

已实现的图标：`HeartIcon`、`CloseIcon`、折叠箭头、`FolderIcon` / `FolderOpenIcon` / `ArchiveIcon`。

| 维度 | 评价 |
|---|---|
| 依赖 | **零**（项目 `dependencies` 里没有第三方 UI 库，这是硬约束） |
| 跨端一致性 | 高：纯 `Path` 绘制，与字体、ROM 无关 |
| 新增图标的成本 | 手工把 SVG 路径转成 Kotlin（见附录的圆弧转换法） |
| 代价 | 每个图标要写一份坐标常量；SVG 有复杂特性（渐变/裁剪/transform）时不好手写 |

**适用**：图标数量少（当前 6 个）、形状简单、需要零依赖。

---

## 方案 2：`io.aimei:vekt-kuikly`

**证据等级：【实测】—— 包不存在，方案不成立**

```
$ curl -o /dev/null -w "%{http_code}" https://repo1.maven.org/maven2/io/aimei/vekt-kuikly/maven-metadata.xml
404
$ curl -o /dev/null -w "%{http_code}" https://repo1.maven.org/maven2/io/aimei/
404                                    ← 整个 groupId 都不存在
$ curl -o /dev/null -w "%{http_code}" \
    https://repo1.maven.org/maven2/io/aimei/vekt-kuikly/0.1.0/vekt-kuikly-0.1.0.pom
404
```

**结论**：Maven Central 上没有 `io.aimei` 这个 groupId，`vekt-kuikly:0.1.0` 无法解析。
若它存在于 JitPack 或作者私有仓库，需要先拿到确切的 repository 地址并实测拉取 —— **在此之前不能作为方案**。

---

## 方案 3：JetBrains 官方 `org.jetbrains.compose.*` 的 SVG 资源支持

**证据等级：【实测】—— 能拉包，但类型不兼容、且会让整个模块编译不过**

### 3.1 artifact 名字要先纠正

Maven Central 上没有 `org/jetbrains/compose/svg`（404）。JetBrains Compose 的 SVG 支持在**资源库**里：

```
$ curl -o /dev/null -w "%{http_code}" \
    https://repo1.maven.org/maven2/org/jetbrains/compose/components/components-resources/maven-metadata.xml
200        ← 存在，最新 1.13.0
```

它的 POM 依赖（实测读取）：

```
org.jetbrains.compose.runtime:runtime:1.13.0
org.jetbrains.compose.foundation:foundation:1.13.0
org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0
```

**注意 groupId 是 `org.jetbrains.compose`，而本项目的 Compose 来自 `com.tencent.kuikly.compose`。**
这不是版本差异，是**两套独立实现**。

### 3.2 实测：加依赖后编译，直接失败

临时把 `implementation("org.jetbrains.compose.components:components-resources:1.13.0")` 加进
`shared/build.gradle.kts`，并写一个探针文件：

```kotlin
Image(painter = painterResource("icon.svg"), contentDescription = null)
```

编译输出（原样摘录）：

```
e: SvgProbe.kt:12:21 Cannot access class 'Painter'.
   Check your module classpath for missing or conflicting dependencies.
e: SvgProbe.kt:12:21 Argument type mismatch: actual type is
   'androidx.compose.ui.graphics.painter.Painter',
   but 'com.tencent.kuikly.compose.ui.graphics.painter.Painter' was expected.
e: SvgProbe.kt:12:37 Argument type mismatch:
   actual type is 'String', but 'DrawableResource' was expected.
```

外加**一整批**项目自身代码的编译错误：

```
e: theme/Theme.kt:36:61 Cannot inline bytecode built with JVM target 11
   into bytecode that is being built with JVM target 1.8.
e: ui/screens/AppRoot.kt:103:36 （同上，二十余处）
```

### 3.3 为什么不行

1. **`Painter` 是两个不同的类**：JetBrains 的返回 `androidx.compose.ui.graphics.painter.Painter`，
   Kuikly 的 `Image` 要 `com.tencent.kuikly.compose.ui.graphics.painter.Painter`。**没有隐式转换，也无法桥接**
   —— 一个是 Skia 后端，一个是 Kuikly 自己的渲染层。
2. **JVM target 冲突**：那个库是用 JVM 11 目标编译的，本项目是 1.8 → 连项目原有代码都编译不过。
   就算把 `jvmTarget` 调到 11（改动面很大且影响打包），第 1 条仍然无解。
3. `painterResource` 的参数是编译期生成的 `DrawableResource`，不是字符串路径 —— 还要引入 JetBrains 的
   Compose 资源 Gradle 插件，那是第三层侵入。

**结论**：**在 Kuikly 项目里直接使用 JetBrains Compose 的 SVG 支持，走不通。**
（除非哪天 Kuikly 官方把资源 API 对齐到 JetBrains 那套，或提供 `Painter` 适配层。）

---

## 方案 4：Kuikly 原生资源加载（`assets://` / `ImageUri.pageAssets`）

**证据等级：API 【源码】；能否解码 SVG【源码 + 平台事实】，渲染结果【未验证】**

### 4.1 API 确实存在

```kotlin
// core/src/commonMain/kotlin/com/tencent/kuikly/core/base/attr/IImageAttr.kt:144
fun pageAssets(path: String): ImageUri
```

```kotlin
// core-render-android/.../adapter/IKRImageAdapter.kt:93
const val SCHEME_ASSETS = "assets://"
```

Kuikly 的 demo 里用法（实测 grep 到的）：

```kotlin
src(ImageUri.pageAssets("home_verify.webp"))
src(ImageUri.pageAssets("ic_home_forward.png"))
```

**注意 demo 里的都是 `.webp` / `.png`，没有一个 SVG。**

### 4.2 卡点：本项目的图片解码器不支持 SVG

```
// app/src/main/java/.../LumigatherImageAdapter.kt:9（注释原文）
// 本项目只需要"把 URL 变成 Bitmap"，用系统自带的 HttpURLConnection + BitmapFactory 就够
```

它用的是 `BitmapFactory` + `ImageDecoder`。而 Android 平台的这两个解码器**只认
png / jpg / gif / webp / bmp，不认 SVG** —— SVG 在 Android 上要么走 `VectorDrawable`（编译期转换的 XML），
要么用第三方解析库（AndroidSVG / svg-android）先转 Bitmap。

所以「把 `.svg` 放进 assets 用 `assets://` 加载」这条路，**要么换 adapter 实现并新增 SVG 解析依赖，
要么把 SVG 预先转成 VectorDrawable / PNG** —— 前者违反零依赖，后者是构建期转换（见方案 5）。

> 另外：`compose` 包里 `grep -i svg` **零命中**，说明 Kuikly 的 Compose 层没有任何 SVG 概念。

---

## 方案 5：编译期把 SVG 转成 Kotlin `Path` 代码

**证据等级：【实测】—— 已经手工做过，可脚本化**

T103 的 `FolderIcons.kt` 就是这个方案的实例：把网页端的 24×24 stroke 图标路径抄成 Kotlin 常量，
用 `Path` + `cubicTo` 绘制。**三个图标全部编译通过、已交付**。

| 维度 | 评价 |
|---|---|
| 依赖 | **零** |
| 跨端一致性 | 高（纯路径绘制） |
| 自动化空间 | 大：写个脚本解析 SVG 的 `d` 属性 → 生成 Kotlin 常量，不用人手抄 |
| 局限 | 只支持**静态单色 stroke/fill 图标**；渐变、滤镜、`transform`、文字要单独处理 |

**推荐作为主路线**：当前图标都是单色线性风格，正好落在它能覆盖的范围里。
脚本化之后，"新增一个图标"= 跑一次脚本 + 一次 review，不需要再手算坐标。

---

## 附录：SVG 路径 → Kuikly `Path` 的转换要点

这是方案 1 / 5 都要用到的核心技巧，T103 已经踩过一遍：

### 指令对应关系

| SVG | Kuikly/Kotlin | 说明 |
|---|---|---|
| `M x y` / `m dx dy` | `moveTo(x, y)` | 注意大写是绝对、小写是相对 |
| `L x y` / `l dx dy` | `lineTo(x, y)` | |
| `H x` / `h dx` | `lineTo(x, currentY)` | 水平线要自己补另一个坐标 |
| `V y` / `v dy` | `lineTo(currentX, y)` | 同上 |
| `C` / `S` | `cubicTo(...)` | `S` 是上一段控制点的镜像，要记账 |
| `Q` / `T` | `quadraticBezierTo(...)` | |
| `Z` / `z` | `close()` | |
| **`A` / `a`** | **没有直接对应** | 见下 |

### 圆弧 `a` 是最麻烦的一条

SVG 的 `a rx ry rotation large-arc-flag sweep-flag dx dy` 给的是「**端点 + 半径 + 两个标志位**」，
而 Kuikly 的 `arcTo` 是「**圆心 + 角度**」。两者语义不通，必须换算。

T103 采用**三次贝塞尔近似**（只处理 90° 圆角就够用）：

```
控制点相对圆心的方向偏移 = 半径 × 0.5523    // 标准圆弧近似的常用系数
cubicTo(起点沿切线偏移 r×k, 终点沿切线偏移 r×k, 终点)
```

例：r=2、从 (3.5, 8) 绕到 (5.5, 6)（圆心 (5.5, 8)）
→ 控制点 `(3.5, 8 - 2×0.5523)` 与 `(5.5 - 2×0.5523, 6)`。

24 单位坐标系下误差远小于一个像素。**超过 90° 的弧要拆成多段**（每段 ≤90° 再各自近似）。

### 归一化绘制

```kotlin
val unit = 实际边长 / VIEWBOX_SIZE          // 24
strokeWidth = STROKE_IN_VIEWBOX * unit      // 2 × unit
```

所有坐标乘 `unit`，这样同一份路径在任何尺寸下比例一致。描边用 `StrokeCap.Round` 收转角缺口。

---

## 推荐

| 场景 | 选择 |
|---|---|
| **当前状态（图标少、单色线性）** | **方案 1 / 5：Canvas 手绘 + 脚本生成坐标** |
| 图标数量涨到几十个、形状复杂（渐变/多色） | 先评估方案 5 的脚本能覆盖多少；覆盖不了的再考虑引入 SVG 解析库（要破零依赖，需单独决策） |
| 需要运行时加载用户自定义 SVG | 才真正需要 SVG 解析器，此时连 `BitmapFactory` 那条路都要改 |
| `vekt`（方案 2） | **不可用**（Maven Central 无此包） |
| JetBrains 资源库（方案 3） | **不可用**（Painter 类型不兼容 + JVM target 冲突） |

## 复核清单（将来重新评估时先跑这几条）

```bash
# 1. 第三方 SVG 包是否真的可解析
curl -o /dev/null -w "%{http_code}\n" https://repo1.maven.org/maven2/<group-path>/<artifact>/maven-metadata.xml

# 2. JetBrains 资源库版本是否变化（若 Kuikly 哪天对齐了它们的 Painter 才有意义）
curl -s https://repo1.maven.org/maven2/org/jetbrains/compose/components/components-resources/maven-metadata.xml | tail -5

# 3. Kuikly 是否新增了 SVG 支持
grep -rni "svg" <kuikly-checkout>/compose/src/commonMain/ | head

# 4. 本项目解码器是否已换成支持 SVG 的实现
grep -rn "BitmapFactory\|ImageDecoder\|SVG" android/app/src/main/java/**/LumigatherImageAdapter.kt
```
