// 侧栏子状态机：左右侧栏的开合、当前选中的图片、左栏搜索词。
//
// 它是这次拆分里最简单的一块（没有网络、没有异步），先拆它能把"状态通道 + 显式回调"
// 这套模式跑通：后面的下载、设置、登录都照同一形状搬。
//
// 唯一的外部依赖是回调 [onDetailOpened]：用户从网格点开一张图时，详情区的下载结果
// 必须一并清掉（否则新图会顶着上一张的"已保存到相册"），但下载状态不归这里管，
// 所以只能"通知"，不能伸手去改。

package ui.screens.state

import com.eightfs.lumigather.data.ImageItem

class SidebarController(
    private val channel: StateChannel,
    private val onDetailOpened: () -> Unit = {},
) {

    fun openLeftSidebar() {
        channel.mutate { it.copy(leftSidebarOpen = true, rightSidebarOpen = false) }
    }

    // 手势开右栏：不指定图片。右栏自己会处理 selectedImage == null 的空态，
    // 所以从右侧边缘滑出时看到的是「提示去点图片」而不是空白面板。
    fun openRightSidebar() {
        channel.mutate { it.copy(rightSidebarOpen = true, leftSidebarOpen = false) }
    }

    /**
     * 长按文件夹：打开右侧栏显示**文件夹自己的信息**（不是图片面板）。
     *
     * 与 [openDetail] 互斥：必须清掉 `selectedImage`，否则侧栏会优先走图片分支，
     * 用户看到的还是上一张图片。
     */
    fun openFolder(folder: GridEntry.Folder) {
        channel.mutate {
            it.copy(
                rightSidebarOpen = true,
                selectedFolder = folder,
                selectedImage = null,
                leftSidebarOpen = false,
                // 换文件夹先清掉上一份子目录：否则新面板会先闪一下上一个文件夹的列表
                selectedFolderSubdirs = null,
            )
        }
    }

    fun openDetail(image: ImageItem) {
        channel.mutate {
            it.copy(
                rightSidebarOpen = true,
                selectedImage = image,
                // 与文件夹面板互斥：打开图片时清掉文件夹选择，否则侧栏会按旧文件夹渲染
                selectedFolder = null,
                leftSidebarOpen = false,
            )
        }
        // 通知出去：让下载子状态机把上一张的结果清掉
        onDetailOpened()
    }

    fun closeSidebars() {
        // 关面板就丢子目录：下次打开别的文件夹不该先看到这份
        channel.mutate {
            it.copy(leftSidebarOpen = false, rightSidebarOpen = false, selectedFolderSubdirs = null)
        }
    }

    // 只收左栏：用户又点了一次"当前分类"，只是想关掉分类列表，右侧详情不该跟着消失
    fun closeLeftSidebar() {
        channel.mutate { it.copy(leftSidebarOpen = false) }
    }

    // 只清选中图片、不动开合状态：换服务器时旧图必须失效，但侧栏的开合不该被这次清理顺手改掉
    fun clearSelectedImage() {
        // 文件夹选择与图片一样按服务器失效（同一台服务器切走了，旧文件夹也不再有意义）
        channel.mutate { it.copy(selectedImage = null, selectedFolder = null, selectedFolderSubdirs = null) }
    }

    /**
     * 切换分类时由浏览子状态机间接触发：关掉两侧栏并清掉选中项。
     *
     * 保留成"一次写三条字段"而不是拆成三次调用，是为了和拆分前的行为逐字一致
     * （中间不留"侧栏已关但旧图还在高亮"的中间态）。
     */
    fun closeAndClearSelection() {
        channel.mutate {
            it.copy(
                leftSidebarOpen = false,
                rightSidebarOpen = false,
                selectedImage = null,
                selectedFolder = null,
                selectedFolderSubdirs = null,
            )
        }
    }

    fun updateSearchQuery(query: String) {
        channel.mutate { it.copy(searchQuery = query) }
    }

    // 换服务器后连搜索词一起清：它属于"上一台服务器的浏览痕迹"
    fun resetSearch() {
        channel.mutate { it.copy(searchQuery = "") }
    }
}
