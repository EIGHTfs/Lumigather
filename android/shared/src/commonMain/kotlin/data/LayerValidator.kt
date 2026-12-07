// 层数据校验：可注册扩展的校验框架。
//
// 调用方永远只有一句 `LayerValidators.run(snapshot)` —— 新增校验项只改本文件的注册表，
// 不动调用方（`loadCurrentDir`）。
//
// 校验**不阻塞渲染**：报错也照常显示内容，只写日志/上报，不改显示、不弹提示。

package com.eightfs.lumigather.data

import ui.screens.state.GridEntry

/** 一层数据的校验快照。只带该层相关的东西，不传整个界面状态。 */
data class LayerSnapshot(
    val entries: List<GridEntry>,
    val categoryName: String,
    val relativePath: String,
    val rootPath: String,
)

enum class ValidationSeverity { Warn, Error }

data class ValidationIssue(
    val validator: String,
    val severity: ValidationSeverity,
    val message: String,
)

fun interface LayerValidator {
    fun validate(snapshot: LayerSnapshot): List<ValidationIssue>
}

object LayerValidators {

    private val registry = LinkedHashMap<String, LayerValidator>()

    // 首批校验项。新增一项只需在下面加一行 register(...)。
    init {
        register(FolderTimeValidator.name, FolderTimeValidator)
        register(FolderCountValidator.name, FolderCountValidator)
        register(FolderPathValidator.name, FolderPathValidator)
        register(PictureOwnerValidator.name, PictureOwnerValidator)
        register(LayerConsistencyValidator.name, LayerConsistencyValidator)
    }

    fun register(name: String, validator: LayerValidator) {
        registry[name] = validator
    }

    fun unregister(name: String) {
        registry.remove(name)
    }

    fun registeredNames(): List<String> = registry.keys.toList()

    /**
     * 跑全部校验器。
     *
     * 单个校验器抛异常只折成一条 Error，不影响其它校验器 —— 校验本身不该因为
     * 某个扩展写崩了就把整批结果丢掉。
     */
    fun run(snapshot: LayerSnapshot): List<ValidationIssue> {
        val issues = ArrayList<ValidationIssue>(registry.size)
        for ((name, validator) in registry) {
            val produced = try {
                validator.validate(snapshot)
            } catch (throwable: Throwable) {
                listOf(
                    ValidationIssue(
                        validator = name,
                        severity = ValidationSeverity.Error,
                        message = "校验器抛异常：${throwable.message ?: throwable::class.simpleName}",
                    ),
                )
            }
            issues.addAll(produced)
        }
        return issues
    }
}

private fun List<GridEntry>.folders(): List<GridEntry.Folder> =
    filterIsInstance<GridEntry.Folder>()

private fun List<GridEntry>.pictures(): List<GridEntry.Picture> =
    filterIsInstance<GridEntry.Picture>()

/** 文件夹没有修改时间（界面那一行会被省略）。 */
object FolderTimeValidator : LayerValidator {
    const val name = "folder-time"

    override fun validate(snapshot: LayerSnapshot): List<ValidationIssue> =
        snapshot.entries.folders()
            .filter { it.mtime <= 0L }
            .map {
                ValidationIssue(name, ValidationSeverity.Warn, "文件夹「${it.name}」没有修改时间")
            }
}

/** 张数未知，或与"有没有子目录"自相矛盾。 */
object FolderCountValidator : LayerValidator {
    const val name = "folder-count"

    override fun validate(snapshot: LayerSnapshot): List<ValidationIssue> {
        val issues = ArrayList<ValidationIssue>()
        for (folder in snapshot.entries.folders()) {
            if (folder.count < 0) {
                issues.add(ValidationIssue(name, ValidationSeverity.Warn, "文件夹「${folder.name}」张数未知"))
            }
            // hasSub 为真却报 0 张：要么统计没跑完，要么 count 语义被改过
            if (folder.hasSub && folder.count == 0) {
                issues.add(
                    ValidationIssue(
                        name,
                        ValidationSeverity.Warn,
                        "文件夹「${folder.name}」声明有子目录却是 0 张",
                    ),
                )
            }
        }
        return issues
    }
}

/** 文件夹的相对路径为空（面板「路径」那一行会被省略，且返回上级无法定位）。 */
object FolderPathValidator : LayerValidator {
    const val name = "folder-path"

    override fun validate(snapshot: LayerSnapshot): List<ValidationIssue> =
        snapshot.entries.folders()
            .filter { it.path.isEmpty() }
            .map {
                ValidationIssue(name, ValidationSeverity.Warn, "文件夹「${it.name}」没有相对路径")
            }
}

/**
 * 图片声明了归属目录，但本层没有任何同名文件夹卡片。
 *
 * 正常形态下这确实会发生：无子目录的叶子目录会被摊平成图片、不产生卡片，于是它的图
 * `ownerDir` 指向一个本层"看不见"的目录。这类图在排序时无法跟随所属目录归组 ——
 * 这里只把它记成一条聚合告警用于观测，不逐张刷屏。
 */
object PictureOwnerValidator : LayerValidator {
    const val name = "picture-owner"

    override fun validate(snapshot: LayerSnapshot): List<ValidationIssue> {
        val folderNames = snapshot.entries.folders().mapTo(HashSet()) { it.name }
        val unmatched = snapshot.entries.pictures().count { picture ->
            picture.ownerDir != null && picture.ownerDir !in folderNames
        }
        if (unmatched == 0) return emptyList()
        return listOf(
            ValidationIssue(
                name,
                ValidationSeverity.Warn,
                "$unmatched 张图的归属目录在本层没有卡片（摊平目录的正常形态，排序时无法归组）",
            ),
        )
    }
}

/**
 * 层错配：条目不属于当前层。
 *
 * 触发场景：缓存或状态错配导致显示了别层的条目（界面上表现为"这一层显示的是上一层/别的目录的内容"）。
 * 肉眼一看就不对，但除了手动刷新没别的办法恢复 —— 报成 Error 让自动重载兜住它。
 *
 * 判据用"路径前缀"：文件夹的 relPath 必须以当前层路径开头；
 * 图片用绝对 path 里是否包含 "/当前层/"。两者都为空时不判（无信息，不能当错）。
 */
object LayerConsistencyValidator : LayerValidator {
    const val name = "layer-consistency"

    override fun validate(snapshot: LayerSnapshot): List<ValidationIssue> {
        val relativePath = snapshot.relativePath
        // 根层没有前缀可校验
        if (relativePath.isEmpty()) return emptyList()
        val folderPrefix = "$relativePath/"
        val pictureMarker = "/$relativePath/"

        val mismatched = snapshot.entries.count { entry ->
            when (entry) {
                is GridEntry.Folder ->
                    entry.path.isNotEmpty() && !entry.path.startsWith(folderPrefix)
                is GridEntry.Picture -> {
                    val path = entry.item.path
                    path.isNotEmpty() && !path.contains(pictureMarker)
                }
            }
        }
        if (mismatched == 0) return emptyList()
        return listOf(
            ValidationIssue(
                name,
                ValidationSeverity.Error,
                "$mismatched 个条目不属于当前层 $relativePath",
            ),
        )
    }
}
