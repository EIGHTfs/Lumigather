// 主题偏好的本地持久化声明。
//
// 与服务器地址、登录态用同一套 expect/actual 模式、同一个 SharedPreferences 文件：
// 它们都是"本机设置"，分文件只会在清理/迁移时漏掉一处。

package com.eightfs.lumigather.data

import theme.ThemeMode

interface ThemeModeStore {
    /** 读出偏好的主题模式。没存过或存了脏值都返回浅色。 */
    fun read(): ThemeMode

    fun write(mode: ThemeMode)

    /** 调试菜单用：清掉偏好，回到默认浅色。 */
    fun clear()
}

/**
 * 存储值 → 主题模式。
 *
 * **非法值一律回落浅色，不抛错**：这个值在启动最早期就会被读，读崩等于整个 App 起不来。
 * 大小写与首尾空白都容忍，避免早期版本写过 "Dark" 之类变体。
 */
fun themeModeFromStorage(raw: String?): ThemeMode {
    return when (raw?.trim()?.lowercase()) {
        THEME_MODE_STORAGE_DARK -> ThemeMode.Dark
        else -> ThemeMode.Light
    }
}

/** 主题模式 → 存储值。 */
fun themeModeToStorage(mode: ThemeMode): String {
    return when (mode) {
        ThemeMode.Dark -> THEME_MODE_STORAGE_DARK
        ThemeMode.Light -> THEME_MODE_STORAGE_LIGHT
    }
}

// 存的是语义化字符串而不是序号：将来枚举加成员、调顺序都不会把老用户的偏好读成别的模式。
private const val THEME_MODE_STORAGE_LIGHT = "light"
private const val THEME_MODE_STORAGE_DARK = "dark"

// 平台实现由 androidMain 提供（SharedPreferences）。
expect fun createThemeModeStore(): ThemeModeStore
