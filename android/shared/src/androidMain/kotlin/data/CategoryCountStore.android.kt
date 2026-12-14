// 张数缓存的 Android 实现（SharedPreferences）。
//
// 与服务器地址、登录态、目录记忆同文件（SETTINGS_PREFERENCES_NAME），只是键分开 ——
// 集中一处存「本机设置」，清理与迁移时就只有一个地方要看。
//
// 存储形状：{"<serverKey>": {"<entryId>": <count>}}
//   - entryId 见 SidebarEntryId：真实分类与虚拟视图（收藏/游客）共用同一套键空间
//   - 用 JSON 而不是每个 key 一条 Preference：条目是嵌套的（服务器 × 条目），
//     拼成 preference key 会引入分隔符转义问题
//   - 用 apply 而不是 commit：写缓存是后台行为，不值得阻塞主线程
//
// 写入是合并（merge）：只覆盖给出的键，同一服务器下其它条目的缓存保留。

package com.eightfs.lumigather.data

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject
import ui.screens.settings.AndroidHostContext
import ui.screens.settings.SETTINGS_PREFERENCES_NAME

private const val KEY_SIDEBAR_COUNTS = "sidebar_counts_v1"

private class SharedPreferencesCategoryCountStore(
    private val context: Context,
) : CategoryCountStore {

    private val preferences: SharedPreferences
        get() = context.getSharedPreferences(SETTINGS_PREFERENCES_NAME, Context.MODE_PRIVATE)

    override fun readCounts(serverKey: String): Map<String, Int> {
        if (serverKey.isBlank()) return emptyMap()
        return runCatching {
            val table = readTable()
            val perServer = table.optJSONObject(serverKey) ?: return emptyMap()
            val result = mutableMapOf<String, Int>()
            perServer.keys().forEach { id ->
                // 负数当作坏数据丢掉：张数不可能是负的
                val count = perServer.optInt(id, -1)
                if (count >= 0) result[id] = count
            }
            result
        }.getOrDefault(emptyMap())
    }

    override fun writeCounts(serverKey: String, counts: Map<String, Int>) {
        if (serverKey.isBlank() || counts.isEmpty()) return
        // 静默：写不进去只意味着「下次启动没有旧数字可先显示」，不该影响这次刷新
        runCatching {
            val table = readTable()
            // 合并而不是整表替换：收藏/游客/分类各写各的，不能互相冲掉
            val perServer = table.optJSONObject(serverKey) ?: JSONObject()
            counts.forEach { (id, count) -> if (count >= 0) perServer.put(id, count) }
            table.put(serverKey, perServer)
            preferences.edit().putString(KEY_SIDEBAR_COUNTS, table.toString()).apply()
        }
    }

    override fun clearServer(serverKey: String) {
        if (serverKey.isBlank()) return
        runCatching {
            val table = readTable()
            table.remove(serverKey)
            preferences.edit().putString(KEY_SIDEBAR_COUNTS, table.toString()).apply()
        }
    }

    // 读整张表：坏数据（不是合法 JSON）当作空表，不要让一次解析失败永久瘫痪缓存
    private fun readTable(): JSONObject {
        val raw = preferences.getString(KEY_SIDEBAR_COUNTS, "").orEmpty()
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
