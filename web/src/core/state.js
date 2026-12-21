// @ts-check
/* 前端共享可变状态（唯一实例）。
 *
 * 为什么是「一个对象」而不是一堆 `export let`：模块之间共享的是**同一份可变状态**。
 * `export let` 在导入方是只读绑定，某个模块想改只能在自己模块内重新赋值 —— 那会断开
 * 与其他模块的共享（别处仍读到旧值）。所以统一导出**一个** state 对象，
 * 各模块读写 `state.xxx`，永远指向同一个引用。
 *
 * 字段归属：只放「被两个以上模块读写」的状态；单个模块自用的局部状态
 * （灯箱动画锁、拖拽起点、保存定时器、加载竞态号等）留在各自模块内部，避免共享面无限扩大。
 *
 * 依赖方向：本模块不 import 任何模块（依赖图最底层）。
 */

/** 受支持的语言码；localStorage 里的值只接受这两个，其余一律回落 zh-CN */
const SUPPORTED_LANGS = ["zh-CN", "en"];
const storedLang = localStorage.getItem("galleryLang");

export const state = {
  /* ── 语言 ── */
  lang: SUPPORTED_LANGS.includes(storedLang) ? storedLang : "zh-CN",
  i18n: {},                      // 当前语言字典（loadLang 填入）

  /* ── 品牌与标题（设置页 > 品牌链；品牌只做兜底） ── */
  galleryTitle: "",              // 设置页的标题（/api/lumigather → data.title）；空 = 没设过，回退品牌链
  favicon: "",                   // 由设置页决定：emoji 或图片 URL
  brand: {},                     // 品牌默认值（/api/lumigather → data.brand）：只兜底，绝不覆盖设置页的值

  /* ── 当前浏览位置 ── */
  activeFilter: "all",           // 选中的分类名，或 "all" / "favorites" / "guest" / "search"
  searchQuery: "",               // 当前搜索词（仅搜索视图显示用）
  searchResult: null,            // null=没搜过；有值=按仓库分段的目录条目 [{category, entries:[{k,dir,dirMtime,items}]}]
  activeDir: null,               // 当前配置根目录 path
  currentPath: "",               // 当前相对路径（相对根目录，""=根）
  sortBy: "name",                // "name" | "count" | "time"
  sortOrder: "asc",              // "asc" | "desc"；切换字段时由排序栏给出该字段默认方向

  /* ── 导航历史（顶部 < > 后退前进）─── */
  navHistory: [],                // 路径历史栈 [{activeDir, currentPath, activeFilter}, ...]
  navHistoryIdx: -1,             // 当前指针（-1=空栈）
  navHistorySuppress: false,     // 恢复历史时不 push（防循环）
  navRestoredFromMemory: false,  // 本层是否刚从"记忆路径"恢复（决定路径失效时能否自动回退）

  /* ── 收藏 ── */
  favoriteImages: [],            // [{src, name, title, cat, ...}]
  favoriteSrcs: new Set(),       // 收藏 src 集合（快速查找）
  authedUser: false,             // 是否登录（登录后才能点收藏）

  /* ── 登录态 ── */
  authed: false,                 // 当前会话已登录
  passwordSet: false,            // 服务端是否设置了访问密码

  /* ── 数据 ── */
  loading: false,
  layerLoaded: false,            // 本层数据是否已至少加载过一次（区分"还没加载"与"路径已失效"）
  categories: [],                // [{ name, label, color }]
  directories: [],               // [{ path, category }]
  apiImages: [],                 // 来自服务端文件系统
  userImages: [],                // 本地上传
  uploadedImages: [],            // 服务端 uploads/ 目录图片（游客上传，重启后仍可见）
  dirTreeByRoot: new Map(),      // 服务端子目录结构：root → Map(绝对 relPath → {name, relPath, count, mtime, hasSub})

  /* ── 灯箱 ── */
  lightboxIdx: -1,
  lbList: [],                    // 当前 lightbox 可浏览数组

  /* ── 折叠/展开（localStorage 持久化）─── */
  collapsedZips: new Set(),      // 手动收起的压缩包（key=zip路径）
  expandedGroups: new Set(),     // 手动展开的分组（默认折叠，key=分组名）
  collapsedTreeNodes: new Set(), // 手动折叠的侧边栏节点（key=rootPath|relPath）
};
