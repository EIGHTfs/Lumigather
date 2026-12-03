// 分类编辑子状态机：改「显示名 + 颜色」。
//
// 范围刻意很小 —— 只做现有分类的编辑：不做新增、不做删除、不动目录映射。
// `name` 是 `directories[].category` 的锚点，**永远不改**；用户能改的只有 label 与 color。
//
// 客户端零业务判断：分类名长度、颜色格式这类规则一条都不写（服务端目前也不校验，
// 那就更不该由客户端编一套）。这里只有一条展示逻辑：**显示名留空就回退到 name**，
// 因为空标题在左栏里就是一行看不见的东西。
//
// 保存语义：`POST /api/lumigather` 对 categories 是**整体替换**，所以提交的是
// "整份分类列表 + 只改目标项"，而不是单条增量 —— 否则其余分类会从配置里消失。

package ui.screens.state

import com.eightfs.lumigather.data.ApiError
import com.eightfs.lumigather.data.ApiResult
import com.eightfs.lumigather.data.CategoryView
import com.eightfs.lumigather.data.LumigatherRepository

/** 分类编辑表单的局部状态；失败只在这里显示，不写全局提示槽。 */
sealed class CategoryEditUiState {
    data object Idle : CategoryEditUiState()
    data object Submitting : CategoryEditUiState()
    data object Done : CategoryEditUiState()
    data class Failed(val message: String) : CategoryEditUiState()
}

class CategoryEditController(
    private val channel: StateChannel,
    private val repositoryProvider: () -> LumigatherRepository?,
    private val tokenProvider: () -> String,
    // 保存成功后让左栏立即反映新名字/新颜色（重新拉一次分类列表）
    private val onSaved: suspend () -> Unit,
) {

    /**
     * 打开某个分类的编辑表单，预填当前显示名与颜色。
     *
     * 预填的是 `label.ifBlank { name }`：与左栏显示保持一致，用户看到什么就改什么。
     */
    fun open(category: CategoryView) {
        channel.mutate {
            it.copy(
                categoryEditOpen = true,
                categoryEditName = category.name,
                categoryEditLabel = category.label.ifBlank { category.name },
                categoryEditColor = category.color,
                categoryEditState = CategoryEditUiState.Idle,
            )
        }
    }

    fun close() {
        channel.mutate {
            it.copy(
                categoryEditOpen = false,
                categoryEditName = "",
                categoryEditLabel = "",
                categoryEditColor = "",
                categoryEditState = CategoryEditUiState.Idle,
            )
        }
    }

    // 改输入就清掉上次的失败提示：用户已经在改了，还挂着旧错误会以为没生效
    fun updateLabel(label: String) {
        channel.mutate { it.copy(categoryEditLabel = label, categoryEditState = CategoryEditUiState.Idle) }
    }

    fun selectColor(color: String) {
        channel.mutate { it.copy(categoryEditColor = color, categoryEditState = CategoryEditUiState.Idle) }
    }

    /**
     * 保存。
     *
     * 提交的是**整份分类列表**：服务端对 categories 是整体替换，
     * 只传被改的那一项会让其余分类从配置里消失。
     */
    suspend fun save() {
        val current = channel.state
        if (current.categoryEditState is CategoryEditUiState.Submitting) return
        val activeRepository = repositoryProvider()
            ?: run {
                channel.mutate { it.copy(categoryEditState = CategoryEditUiState.Failed(NO_SERVER_MESSAGE)) }
                return
            }

        val targetName = current.categoryEditName
        if (targetName.isEmpty()) return
        // 展示逻辑：留空就是"用内部标识当显示名"，不留一个空标题在左栏里
        val nextLabel = current.categoryEditLabel.trim().ifBlank { targetName }
        val nextColor = current.categoryEditColor

        val updated = current.categories.map { category ->
            if (category.name == targetName) {
                // name 原样保留：它是 directories[].category 的锚点
                category.copy(label = nextLabel, color = nextColor)
            } else {
                category
            }
        }

        channel.mutate { it.copy(categoryEditState = CategoryEditUiState.Submitting) }
        when (val result = activeRepository.saveSiteCategories(updated, tokenProvider())) {
            is ApiResult.Ok -> {
                channel.mutate {
                    it.copy(
                        categoryEditState = CategoryEditUiState.Done,
                        // 左栏先用本地草稿即时生效，不必等网络回来再变（下面还会再拉一次做权威对齐）
                        categories = updated,
                    )
                }
                onSaved()
            }

            is ApiResult.Err -> channel.mutate {
                it.copy(categoryEditState = CategoryEditUiState.Failed(categoryEditFailureMessage(result.error)))
            }
        }
    }
}

// 服务端给了中文 error 就直接用（如权限类文案），拿不到才退回数据层的 userMessage
private fun categoryEditFailureMessage(error: ApiError): String {
    if (error is ApiError.Http && error.serverMessage.isNotBlank()) return error.serverMessage
    return error.userMessage
}

private const val NO_SERVER_MESSAGE = "还没有可用的服务器，请先配置地址"
