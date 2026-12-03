// 目录位置记忆的 Android 实现（SharedPreferences）。
//
// 与服务器地址、登录态同文件（SETTINGS_PREFERENCES_NAME），只是键分开 ——
// 集中一处存"本机设置"，清理与迁移时就只有一个地方要看。
//
// 存储形状：{"<serverKey>": {"<categoryRoot>": "<relativePath>"}}
//   - 用 JSON 而不是每个 key 一条 Preference：条目是嵌套的（服务器 × 分类），
//     拼成 preference key 会引入分隔符转义问题（路径里本来就有 `/`）
//   - 用 apply 而不是 commit：导航动作很频繁（每次进退目录都可能写），
//     主线程阻塞没有意义；丢一次记忆的代价远小于卡一下
//
// 为什么整体重写而不是做增量：整表的量级是"服务器数 × 分类数"，几十条字符串，
// 整体序列化比维护增量 merge 更不容易出错。

package com.eightfs.lumigather.data

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject
import ui.screens.settings.AndroidHostContext
import ui.screens.settings.SETTINGS_PREFERENCES_NAME

// 一个键装整棵树：定下来就有"旧安装升级后还读得到"的兼容含义，所以收成常量
private const val KEY_DIR_MEMORY = "dir_memory_v1"
// 与上表分开：那个是「分类 → 路径」二维表，这个是「服务器 → 最后看的分类」一维表
private const val KEY_ACTIVE_CATEGORY = "active_category_v1"

private class SharedPreferencesDirMemoryStore(
    private val context: Context,
) : DirMemoryStore {

    private val preferences: SharedPreferences
        get() = context.getSharedPreferences(SETTINGS_PREFERENCES_NAME, Context.MODE_PRIVATE)

    override fun readLastPath(serverKey: String, categoryRoot: String): String {
        if (serverKey.isBlank() || categoryRoot.isBlank()) return ""
        return runCatching {
            val table = readTable()
            table.optJSONObject(serverKey)?.optString(categoryRoot, "").orEmpty()
        }.getOrDefault("")
    }

    override fun writeLastPath(serverKey: String, categoryRoot: String, relativePath: String) {
        if (serverKey.isBlank() || categoryRoot.isBlank()) return
        // 静默：写不进去只意味着"下次没记住"，不该影响这次导航
        runCatching {
            val table = readTable()
            val perServer = table.optJSONObject(serverKey) ?: JSONObject()
            perServer.put(categoryRoot, relativePath)
            table.put(serverKey, perServer)
            preferences.edit().putString(KEY_DIR_MEMORY, table.toString()).apply()
        }
    }

    override fun readActiveCategory(serverKey: String): String? {
        if (serverKey.isBlank()) return null
        return runCatching {
            val table = readActiveTable()
            table.optString(serverKey, "").takeIf { root -> root.isNotBlank() }
        }.getOrNull()
    }

    override fun writeActiveCategory(serverKey: String, categoryRoot: String) {
        if (serverKey.isBlank() || categoryRoot.isBlank()) return
        runCatching {
            val table = readActiveTable()
            table.put(serverKey, categoryRoot)
            preferences.edit().putString(KEY_ACTIVE_CATEGORY, table.toString()).apply()
        }
    }

    override fun clearServer(serverKey: String) {
        if (serverKey.isBlank()) return
        runCatching {
            val table = readTable()
            table.remove(serverKey)
            val active = readActiveTable()
            active.remove(serverKey)
            preferences.edit()
                .putString(KEY_DIR_MEMORY, table.toString())
                .putString(KEY_ACTIVE_CATEGORY, active.toString())
                .apply()
        }
    }

    // 读"最后看的分类"表：同样容错，坏数据当空表
    private fun readActiveTable(): JSONObject {
        val raw = preferences.getString(KEY_ACTIVE_CATEGORY, "").orEmpty()
        if (raw.isBlank()) return JSONObject()
        return runCatching { JSONObject(raw) }.getOrElse { JSONObject() }
    }

    // 读整张表：坏数据（不是合法 JSON）当作空表，不要让一次解析失败永久瘫痪记忆功能
    private fun readTable(): JSONObject {
        val raw = preferences.getString(KEY_DIR_MEMORY, "").orEmpty()
        if (raw.isBlank()) return JSONObject()
        return runCatching { JSONObject(raw) }.getOrElse { JSONObject() }
    }
}

actual fun createDirMemoryStore(): DirMemoryStore =
    SharedPreferencesDirMemoryStore(
        requireNotNull(AndroidHostContext.current()) {
            "AndroidHostContext 尚未安装（应在 MainActivity.onCreate 里先调用 install）"
        },
    )
