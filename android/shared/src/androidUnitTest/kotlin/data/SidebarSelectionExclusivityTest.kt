// 右侧栏"图片面板 / 文件夹面板"的互斥性测试。
//
// 侧栏靠 `selectedImage` 与 `selectedFolder` 谁非空来决定渲染哪块，
// 所以**同一时刻只能有一个非空**。写错的后果很直观：长按文件夹后，
// 侧栏还在显示上一次点开的图片。

package data

import com.eightfs.lumigather.data.ImageItem
import com.eightfs.lumigather.data.ImageRef
import ui.screens.state.GridEntry
import ui.screens.state.HomeUiState
import ui.screens.state.SidebarController
import ui.screens.state.StateChannel
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

private class FakeChannel(initial: HomeUiState = HomeUiState()) : StateChannel {
    override var state: HomeUiState = initial
    override fun mutate(transform: (HomeUiState) -> HomeUiState) {
        state = transform(state)
    }
}

private fun image(name: String = "a.jpg") = ImageItem(
    name = name,
    path = "/x/$name",
    relativeUrl = "/api/media?file=x",
    sizeText = "1 KB",
    modifiedIso = "",
    url = ImageRef.File("http://t/api/media?file=x"),
)

private fun folder(name: String = "sub1") = GridEntry.Folder(name = name, path = "alpha/$name", count = 3)

class SidebarSelectionExclusivityTest {

    @Test
    fun openingFolderClearsSelectedImage() {
        val channel = FakeChannel(HomeUiState(selectedImage = image(), rightSidebarOpen = true))
        SidebarController(channel).openFolder(folder())

        assertNotNull(channel.state.selectedFolder, "文件夹选择应被写入")
        assertNull(channel.state.selectedImage, "打开文件夹必须清掉图片，否则侧栏会按图片分支渲染")
        assertEquals(true, channel.state.rightSidebarOpen)
    }

    @Test
    fun openingImageClearsSelectedFolder() {
        val channel = FakeChannel(HomeUiState(selectedFolder = folder(), rightSidebarOpen = true))
        SidebarController(channel).openDetail(image())

        assertNotNull(channel.state.selectedImage)
        assertNull(channel.state.selectedFolder, "打开图片必须清掉文件夹选择（互斥的另一半）")
    }

    @Test
    fun bothSelectionsAreNeverNonNullAtOnce() {
        val channel = FakeChannel()
        val controller = SidebarController(channel)

        // 交替打开，每次都要维持"最多一个非空"
        repeat(3) {
            controller.openFolder(folder("f$it"))
            assertEquals(0, listOfNotNull(channel.state.selectedImage, channel.state.selectedFolder).size - 1)
            controller.openDetail(image("i$it.jpg"))
            assertEquals(0, listOfNotNull(channel.state.selectedImage, channel.state.selectedFolder).size - 1)
        }
    }

    @Test
    fun clearingSelectionDropsBothKinds() {
        val channel = FakeChannel(HomeUiState(selectedFolder = folder()))
        SidebarController(channel).clearSelectedImage()
        assertNull(channel.state.selectedFolder, "换服务器时文件夹同样失效")

        val channel2 = FakeChannel(HomeUiState(selectedImage = image(), selectedFolder = folder()))
        SidebarController(channel2).closeAndClearSelection()
        assertNull(channel2.state.selectedImage)
        assertNull(channel2.state.selectedFolder, "切分类要一次清干净，不留中间态")
    }
}
