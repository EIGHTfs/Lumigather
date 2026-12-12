# 安卓端 UI 重设计：需求与现状核实

> 功能已基本完成，本阶段只做 UI 设计。本文记录**要改什么、现状是什么、还差什么决策**，供上下文丢失后接手。
> 参考对象：`/volume3/DeepSeekHarness/lumigather-android-ui.html`（早期三栏布局原型，37KB）
> **边界：只改下面列出的项，没列出的不动。不是照抄原型。**

---

## 零、原型与现状的关键差异（先说结论）

原型的**配色与圆角令牌和现在完全一致** —— `theme/Tokens.kt` 就是从它来的：

```
--mist-top:#EBF1FE  --mist:#F0F4FD  --mist-lowest:#FBFCFF  --mist-container:#EEF1F9
--ink:#1E232E  --ink-muted:#4F5562  --ink-faint:#646974  --ink-ghost:#A1A5AC
--rule:#DCE0E8  --accent:#4B67B4
--r-pill:999px  --r-lg:20px  --r-md:16px  --r-sm:10px
```

**所以"原型更好看"不是配色问题，是布局与细节问题。** 下面逐条列。

---

## 一、分类前的颜色标记

| | 原型 | 安卓端现状 |
|---|---|---|
| 形态 | **圆角小方块**（`.swatch` 11×11，`border-radius:4px`） | **小圆点** |

**要改**：安卓端的分类色标记改成圆角小方块（11×11，圆角 4dp）。

**位置**：`ui/screens/sidebar/LeftSidebar.kt` 的分类项、`ui/screens/main/HomeScreen.kt` 的 chips。

---

## 二、底部状态栏

原型（`.bottombar`，高 64，圆角 20，`--mist-lowest` 底 + 上浮阴影）：

```
[🖥 34×34 圆角10]  SA6400                    [⋯] [⚙]
                   在线 · 43ms
```

- 远端图标（显示器形状）
- **主机名**
- **连接延迟**（43ms）
- 在线圆点（6×6 绿色）
- 右侧两个圆形按钮：**更多操作**、**设置**

安卓端现状：只有 `🖥 拾光集 · 在线 · v1.2.0`，**没有主机名、没有延迟、没有两个按钮**。

**要做**：

1. 底部栏改成上述结构
2. **主机名需要服务端新增能力** —— 计划引入 `sys-id` 包获取本机主机名（**待确认**，见第六节）

---

## 三、去掉左栏右上角的关闭按钮

原型和安卓端**都有**这个 `✕`（左栏标题右侧）。

**要改**：去掉。点遮罩就能关，这个按钮多余。

**位置**：`ui/screens/sidebar/LeftSidebar.kt` 的 `sb-top` 区域（`sb-title` 旁边那个 `CloseIcon`）。

---

## 四、中间预览区顶部标题

| | 内容 |
|---|---|
| 原型 `.pilltitle` | **当前仓库名**（16px 700）+ **N 张 · 已连接**（11px） |
| 安卓端现状 | **站点名（拾光集）** + 在线 + 仓库名 |

**要改**：标题改成「仓库名」，副标题改成「N 张」。

**位置**：`ui/screens/main/HomeScreen.kt` 的顶栏 `PillTitle` 部分。

---

## 五、仓库选中色

| | 选中态 |
|---|---|
| 原型 | **深色**（`background: var(--ink)` = #1E232E，白字） |
| 安卓端 | **蓝色**（accent #4B67B4） |

**结论：保留安卓端的蓝色**（原型那个深色是原型的做法，不改）。

**顺带核实**：安卓端**主题切换能力已经存在**但没入口 —— `theme/Theme.kt:17`：

```kotlin
enum class ThemeMode(val colors: Colors) {
    Light(Colors.Light),
    Dark(Colors.Dark),
}
```

两套颜色都齐（`Colors.Light` / `Colors.Dark`），但**没有任何 UI 入口**，默认 Light。

**待确认**：这轮要不要放入口（设置页加「浅色/深色」开关）。

---

## 六、文件夹与压缩包图标（改动最大的一块）

### 现状

- 安卓端用**字形 emoji** `📁`（`GroupHeader`、`FolderCard` 等处）
- 网页端用 **SVG**，且**正好三个**（`web/index.html`）：

| id | 行 | 用途 |
|---|---|---|
| `i-folder` | `:28` | 普通文件夹（闭合） |
| `i-folder-open` | `:29` | 打开的文件夹 |
| `i-archive` | `:41` | 压缩包 |

三个都是标准 `<path d="...">` 数据，**可以直接搬到安卓用 Canvas `drawPath` 绘制**（`Path` 与 `drawPath` 已确认存在于 Kuikly）。

### 要改的映射

| 场景 | 用哪个图标 |
|---|---|
| 普通文件夹卡片 | `i-folder` |
| **可折叠/展开的分组胶囊**（`GroupHeader`） | `i-folder-open` |
| **压缩包胶囊** | `i-archive` |

### 压缩包识别的真实机制（网页端）

**不靠前端猜扩展名，靠服务端扫描**：

```
服务端 GET /zip/scan?dir=<绝对路径>
   ↓ 扫该目录下的 .zip / .7z / .rar
   ↓ 返回 { zips: [{name, path, images[], gifUrl}] }
前端 scanZipsInDir(absDir)（web/src/data.js:262，同目录在途去重）
   ↓ 过滤掉 images 为空的
   ↓ 渲染成独立分组 zip-group：折叠箭头 + archive 图标 + 包名 + N 张
```

### 安卓端现状：刻意不区分压缩包

```kotlin
// ui/screens/state/HomeUiState.kt:205-206
// 不做"打开压缩包"这层概念：/api/zip/scan 只扫当前层，包内图直接进网格即可
val archiveImages: List<ImageItem> = emptyList()   // 恒空
```

**所以安卓端根本没有"压缩包"这个显示概念**，包内图直接混进网格。

**待确认**：要让安卓端显示压缩包分组（带 `i-archive` 图标），等于**新增一块渲染逻辑 + 接 `/zip/scan`**，确认要做吗。

---

## 七、待确认的三件事

| # | 问题 | 选项 |
|---|---|---|
| 1 | **主题切换入口** | A. 设置页加「浅色/深色」开关（能力已有，只缺 UI）<br>B. 这轮不做 |
| 2 | **压缩包分组** | A. 接入 `/zip/scan`，显示成独立分组（对齐网页端）<br>B. 不做，维持"包内图混进网格" |
| 3 | **主机名获取** | A. 服务端引入 `sys-id` 包<br>B. 从请求 Host 头推断（零依赖，但拿到的是访问地址而非本机名）<br>C. 先不显示主机名 |

---

## 八、顺带发现的死代码（待清理）

| 位置 | 内容 | 判据 |
|---|---|---|
| `web/src/data.js:24` + `:281` | `ZIP_EXT_RE = /\.(zip\|7z\|rar)$/i` —— 只定义 + export，**全仓无使用**（`main.js:16` 只 import 未调用） | `grep "ZIP_EXT_RE"` 只命中定义、export、import 三行 |

---

## 九、参考文件位置

| 文件 | 用途 |
|---|---|
| `/volume3/DeepSeekHarness/lumigather-android-ui.html` | 早期三栏原型（**只参考不照抄**） |
| `web/index.html:28/29/41` | 三个 SVG 图标的 path 数据 |
| `web/src/data.js:262` | `scanZipsInDir` 实现 |
| `web/src/main.js:611` | 压缩包分组的渲染（`zip-group` 结构） |
| `android/.../theme/Theme.kt:17` | `ThemeMode` 枚举（Light / Dark，无入口） |
| `android/.../ui/screens/sidebar/LeftSidebar.kt` | 左栏（分类色点、关闭按钮） |
| `android/.../ui/screens/main/HomeScreen.kt` | 顶栏标题、chips |
| `android/.../ui/components/GroupHeader.kt` | 分组胶囊（`📁` 字形 → 改 `i-folder-open`） |

---

## 修改记录

| 日期 | 事件 |
|---|---|
| 2026-12-12 | 初版：逐条记录 UI 重设计需求、现状核实、三个待确认点、死代码发现 |
