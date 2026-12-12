// 主题偏好持久化的 Android 实现（SharedPreferences）。
//
// 键名收成常量：它一带上"旧安装升级后还读得到"的兼容含义，散落成字面量容易在重构时被改掉。

package com.eightfs.lumigather.data

import android.content.Context
import android.content.SharedPreferences
import theme.ThemeMode
import ui.screens.settings.AndroidHostContext
import ui.screens.settings.SETTINGS_PREFERENCES_NAME

// 与服务器地址、登录态同文件（见 SETTINGS_PREFERENCES_NAME 的说明），键分开
private const val KEY_THEME_MODE = "theme_mode"

private class SharedPreferencesThemeModeStore(
    private val context: Context,
) : ThemeModeStore {

    private val preferences: SharedPreferences
        get() = context.getSharedPreferences(SETTINGS_PREFERENCES_NAME, Context.MODE_PRIVATE)

    override fun read(): ThemeMode = themeModeFromStorage(preferences.getString(KEY_THEME_MODE, ""))

    override fun write(mode: ThemeMode) {
        // 用 commit 而不是 apply：主题切换是用户点一次的确定性动作，
        // 要保证"点完立刻杀进程，下次启动仍是这个主题"。
        preferences.edit().putString(KEY_THEME_MODE, themeModeToStorage(mode)).commit()
    }

    override fun clear() {
        preferences.edit().remove(KEY_THEME_MODE).commit()
    }
}

// 宿主没装上下文时的兜底：值只活在内存里，重启即忘（表现为"又要重新选一次"）。
// 它存在只是为了不崩，正常路径永远走 SharedPreferences。
private object VolatileThemeModeStore : ThemeModeStore {
    private var stored: ThemeMode = ThemeMode.Light

    override fun read(): ThemeMode = stored

    override fun write(mode: ThemeMode) {
        stored = mode
    }

    override fun clear() {
        stored = ThemeMode.Light
    }
}

actual fun createThemeModeStore(): ThemeModeStore {
    val context = AndroidHostContext.current() ?: return VolatileThemeModeStore
    return SharedPreferencesThemeModeStore(context)
}
