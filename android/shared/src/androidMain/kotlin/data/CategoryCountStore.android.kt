// 分类张数缓存的 Android 实现（SharedPreferences）。
//
// 与服务器地址、登录态、目录记忆同文件（SETTINGS_PREFERENCES_NAME），只是键分开 ——
// 集中一处存「本机设置」，清理与迁移时就只有一个地方要看。
//
// 存储形状：{"<serverKey>": {"<categoryName>": <count>}}
//   - 用 JSON 而不是每个 key 一条 Preference：条目是嵌套的（服务器 × 分类），
//     拼成 preference key 会引入分隔符转义问题
//   - 用 apply 而不是 commit：写缓存是后台行为，不值得阻塞主线程
//
// 为什么整表重写而不是增量：量级是「服务器数 × 分类数」，几十个整数，整体序列化更不容易出错。

package com.eightfs.lumigather.data

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject
import ui.screens.settings.AndroidHostContext
import ui.screens.settings.SETTINGS_PREFERENCES_NAME

private const val KEY_CATEGORY_COUNTS = "category_counts_v1"
private const val KEY_VIRTUAL_COUNTS = "virtual_counts_v1"

private class SharedPreferencesCategoryCountStore(
    private val context: Context,
) : CategoryCountStore {

    private val preferences: SharedPreferences
        get() = context.getSharedPreferences(SETTINGS_PREFERENCES_NAME, Context.MODE_PRIVATE)

    override fun readCounts(serverKey: String): Map<String, Int> {
        if (serverKey.isBlank()) return emptyMap()
        return runCatching {
            val table = readTable(KEY_CATEGORY_COUNTS)
            val perServer = table.optJSONObject(serverKey) ?: return emptyMap()
            val result = mutableMapOf<String, Int>()
            perServer.keys().forEach { name ->
                // 负数当作坏数据丢掉：张数不可能是负的
                val count = perServer.optInt(name, -1)
                if (count >= 0) result[name] = count
            }
            result
        }.getOrDefault(emptyMap())
    }

    override fun writeCounts(serverKey: String, counts: Map<String, Int>) {
        if (serverKey.isBlank() || counts.isEmpty()) return
        // 静默：写不进去只意味着「下次启动没有旧数字可先显示」，不该影响这次刷新
        runCatching {
            val table = readTable(KEY_CATEGORY_COUNTS)
            val perServer = JSONObject()
            counts.forEach { (name, count) -> perServer.put(name, count) }
            table.put(serverKey, perServer)
            preferences.edit().putString(KEY_CATEGORY_COUNTS, table.toString()).apply()
        }
    }

    override fun readVirtualCounts(serverKey: String): Map<String, Int> {
        if (serverKey.isBlank()) return emptyMap()
        return runCatching {
            val perServer = readTable(KEY_VIRTUAL_COUNTS).optJSONObject(serverKey) ?: return emptyMap()
            val result = mutableMapOf<String, Int>()
            perServer.keys().forEach { key ->
                val count = perServer.optInt(key, -1)
                if (count >= 0) result[key] = count
            }
            result
        }.getOrDefault(emptyMap())
    }

    override fun writeVirtualCount(serverKey: String, key: String, count: Int) {
        if (serverKey.isBlank() || count < 0) return
        runCatching {
            val table = readTable(KEY_VIRTUAL_COUNTS)
            // 只改这一个键，另一个留着：收藏与游客是两个独立列表
            val perServer = table.optJSONObject(serverKey) ?: JSONObject()
            perServer.put(key, count)
            table.put(serverKey, perServer)
            preferences.edit().putString(KEY_VIRTUAL_COUNTS, table.toString()).apply()
        }
    }

    override fun clearServer(serverKey: String) {
        if (serverKey.isBlank()) return
        runCatching {
            val table = readTable(KEY_CATEGORY_COUNTS)
            table.remove(serverKey)
            val virtualTable = readTable(KEY_VIRTUAL_COUNTS)
            virtualTable.remove(serverKey)
            preferences.edit()
                .putString(KEY_CATEGORY_COUNTS, table.toString())
                .putString(KEY_VIRTUAL_COUNTS, virtualTable.toString())
                .apply()
        }
    }

    // 读整张表：坏数据（不是合法 JSON）当作空表，不要让一次解析失败永久瘫痪缓存
    private fun readTable(preferenceKey: String): JSONObject {
        val raw = preferences.getString(preferenceKey, "").orEmpty()
        if (raw.isBlank()) return JSONObject()
        return runCatching { JSONObject(raw) }.getOrElse { JSONObject() }
    }
}

actual fun createCategoryCountStore(): CategoryCountStore =
    SharedPreferencesCategoryCountStore(
        requireNotNull(AndroidHostContext.current()) {
            "AndroidHostContext 尚未安装（应在 MainActivity.onCreate 里先调用 install）"
        },
    )
