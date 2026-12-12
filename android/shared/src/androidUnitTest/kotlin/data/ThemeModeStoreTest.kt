// 主题偏好存储取值的测试。
//
// 重点是"脏值不能把启动搞崩"：这个值在启动最早期被读，读崩等于 App 起不来。

package data

import com.eightfs.lumigather.data.themeModeFromStorage
import com.eightfs.lumigather.data.themeModeToStorage
import theme.ThemeMode
import kotlin.test.Test
import kotlin.test.assertEquals

class ThemeModeStoreTest {

    @Test
    fun missingOrEmptyFallsBackToLight() {
        assertEquals(ThemeMode.Light, themeModeFromStorage(null))
        assertEquals(ThemeMode.Light, themeModeFromStorage(""))
        assertEquals(ThemeMode.Light, themeModeFromStorage("   "))
    }

    @Test
    fun knownValuesMapToTheirModes() {
        assertEquals(ThemeMode.Light, themeModeFromStorage("light"))
        assertEquals(ThemeMode.Dark, themeModeFromStorage("dark"))
    }

    @Test
    fun caseAndWhitespaceAreTolerated() {
        assertEquals(ThemeMode.Dark, themeModeFromStorage("DARK"))
        assertEquals(ThemeMode.Dark, themeModeFromStorage("  Dark  "))
    }

    @Test
    fun unknownValueFallsBackInsteadOfThrowing() {
        // 手工改过配置、旧版本写过别的值、或存储被写入随机内容时都不能崩
        assertEquals(ThemeMode.Light, themeModeFromStorage("sepia"))
        assertEquals(ThemeMode.Light, themeModeFromStorage("1"))
        assertEquals(ThemeMode.Light, themeModeFromStorage("{}"))
    }

    @Test
    fun encodeDecodeRoundTrips() {
        ThemeMode.entries.forEach { mode ->
            assertEquals(mode, themeModeFromStorage(themeModeToStorage(mode)))
        }
    }
}
