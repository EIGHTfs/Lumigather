// 左栏的一行 —— 真实分类与虚拟视图（收藏 / 游客 / 搜索）共用同一个模型、同一套渲染、同一套缓存键。
//
// 为什么要统一：以前真实分类有 imageCount + CountState，虚拟视图只有列表长度，
// 加「首屏张数缓存」时只改了分类那一路，虚拟视图被漏掉。统一成一种条目后，
// 给分类加字段/状态/缓存，虚拟视图自动跟着有。
//
// 没统一的只有「内容区」（收藏要按分类分组、搜索不渲染网格）：那些是真实需求差异，不在这里管。

package ui.screens.state

import com.eightfs.lumigather.data.CountState

/** 条目的左侧图标：色标（真实分类）或矢量/字形图标（虚拟视图）。 */
sealed interface SidebarLeading {
    /** 真实分类的色标：色值来自服务端分类配置 */
    data class Swatch(val color: String) : SidebarLeading

    /** 收藏：心形矢量 */
    data object Heart : SidebarLeading

    /** 游客上传：云朵字形 */
    data object Guest : SidebarLeading

    /** 搜索：放大镜字形 */
    data object Search : SidebarLeading
}

/**
 * 左栏条目。
 *
 * @property id 缓存键（见 [SidebarEntryId]），也是渲染列表的稳定 key
 * @property count 张数；真实分类来自统计，虚拟视图来自已加载列表长度（或首屏缓存）
 * @property countState 张数状态。虚拟视图的张数来自列表本身，恒为 READY
 * @property selected 是否是当前选中项
 * @property leading 左侧图标种类
 * @property filter 点击后切到的筛选值
 * @property editable 是否可长按改名（只有真实分类可以）
 */
data class SidebarEntry(
    val id: String,
    val label: String,
    val count: Int,
    val countState: CountState,
    val selected: Boolean,
    val leading: SidebarLeading,
    val filter: ContentFilter,
    val editable: Boolean = false,
)
