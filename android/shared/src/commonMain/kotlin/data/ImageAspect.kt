// 卡片宽高比：把服务端给的像素尺寸换成 Modifier.aspectRatio 要的值。
//
// 这里最容易写反的一处：服务端给的是**原图** width/height，而这个项目关心的比例是
// "高度是宽度的几倍"（heightOverWidth），用来判断长条/超宽；但 Modifier.aspectRatio(x)
// 的参数是 **width / height**。两者互为倒数，所以最后要 1 / clamped。
//
// 钳制区间 [0.6, 2.0] 不是随手取的：
//   - 不封顶：长条漫画（比如 1000x8000）会让一张图占满整屏，瀑布流变成"一屏一张"
//   - 不保底：超宽图（比如 5000x600）会缩成一条缝，看不见内容
// 所以按"高是宽的 0.6 倍 ~ 2 倍"截断，超出部分由图片自身的 ContentScale.Crop 承担。

package com.eightfs.lumigather.data

/** 最矮：高度只有宽度的 0.6 倍（超宽图的保底）。 */
const val MIN_HEIGHT_RATIO = 0.6f

/** 最高：高度是宽度的 2 倍（长条图的封顶）。 */
const val MAX_HEIGHT_RATIO = 2.0f

/**
 * 卡片宽高比（width / height），直接喂给 `Modifier.aspectRatio`。
 *
 * 尺寸缺失或非法（null / 0 / 负数）时回落到 1f：与改动前的正方形完全一致，
 * 这样服务端没给尺寸的图（坏图、不支持的格式）不会在瀑布流里塌成一条线。
 */
fun imageAspectRatio(width: Int?, height: Int?): Float {
    if (width == null || height == null || width <= 0 || height <= 0) return 1f
    val heightOverWidth = height.toFloat() / width.toFloat()
    val clamped = heightOverWidth.coerceIn(MIN_HEIGHT_RATIO, MAX_HEIGHT_RATIO)
    // 倒数：服务端语义是"高/宽"，aspectRatio 要"宽/高"
    return 1f / clamped
}
