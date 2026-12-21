// @ts-check
/* 收藏：列表装载、src 规范化、角标就地更新、增删收藏。
 *
 * 关键约束（都是踩过的坑，改这里之前先读）：
 * 1) 收藏 src 统一成**相对** /api/... 路径 —— 存完整 URL（含端口）会在重启或换端口后裂图。
 * 2) 增删收藏后**不能**整体重渲染画廊：重渲染会清空并重建全部卡片，画廊滚动位置被重置到顶部
 *    （表现为「点开图片 → 点收藏 → 图片跳回顶部」）。所以只就地增删 ❤️ 角标 + 刷新导航计数，
 *    只有「收藏」视图本身需要重建（该视图的图片列表随收藏变化）。
 * 3) 登录态判定必须用 apiAuthStatus()：框架 /status 返回的是 needsAuth 而非 authed，
 *    直接取 auth.authed 恒为 undefined ⇒ 已设密码且已登录时仍被判成游客。
 *
 * 依赖方向：favorites → state / toast / i18n / hooks（不 import 任何渲染模块）。
 */
import { state } from "../core/state.js";
import { icon } from "../core/util.js";
import { showNotification } from "../core/toast.js";
import { t } from "../core/i18n.js";
import { requestRebuild } from "../core/hooks.js";
import { renderNavBtns } from "../ui/nav.js";

// 规范化收藏 src：完整 URL（含端口）→ 相对 /api/... 路径
export function normalizeFavSrc(src) {
  if (!src) return src;
  // 已经是相对路径 → 直接用
  if (!/^https?:\/\//i.test(src)) return src;
  try {
    const u = new URL(src);
    // 完整 URL → 只保留 pathname+search（同源后相对路径即可）
    return u.pathname + u.search;
  } catch (_) { return src; }
}

// 从 src 提取完整文件路径：/api/media?file=<urlencoded绝对路径> 或完整URL
// 历史收藏只存了 root（根目录）没存 path，完整路径藏在 src 的 file 参数里，需要解析补全
export function getPathFromSrc(src) {
  if (!src) return "";
  try {
    let file = src;
    // 若为完整 URL（http://host/api/media?file=...），取 pathname+search
    if (/^https?:\/\//i.test(src)) {
      const u = new URL(src);
      file = u.pathname + u.search;
    }
    const m = file.match(/[?&]file=([^&]+)/);
    if (!m) return "";
    const decoded = decodeURIComponent(m[1]);
    // 只保留绝对路径部分（若含主机前缀则去掉）
    return decoded;
  } catch (_) { return ""; }
}

export async function loadFavorites() {
  try {
    const [favs, auth] = await Promise.all([
      window.API.apiGet('/favorites'),
      window.API.apiAuthStatus()
    ]);
    // 规范化 src（兼容历史数据里的完整 URL）
    state.favoriteImages = (Array.isArray(favs) ? favs : []).map(f => ({ ...f, src: normalizeFavSrc(f.src) }));
    state.favoriteSrcs = new Set(state.favoriteImages.map(f => f.src));
    state.authedUser = auth.needsSetup === true ? true : auth.authed === true;
  } catch (_) { state.favoriteImages = []; state.favoriteSrcs = new Set(); }
}

/** 收藏状态就地更新：只增删匹配 src 的卡片 ❤️ 角标，不重建画廊 DOM
 *  @returns {number} 实际改动过的卡片数
 */
export function updateFavoriteMarks(p, src) {
  const on = state.favoriteSrcs.has(src);
  const targets = [p && p.src, src].filter(Boolean);
  let touched = 0;
  document.querySelectorAll("#gallery .card img").forEach((img) => {
    const s = img.getAttribute("src");
    if (!s || targets.indexOf(s) === -1) return;
    const card = img.closest(".card");
    if (!card) return;
    const mark = card.querySelector(".card-fav");
    if (on && !mark) {
      const span = document.createElement("span");
      span.className = "card-fav";
      span.innerHTML = icon("heart", { fill: true });
      card.appendChild(span);
      touched++;
    } else if (!on && mark) {
      mark.remove();
      touched++;
    }
  });
  return touched;
}

export async function toggleFavorite(p) {
  if (!state.authedUser) { showNotification(t("loginFirst") || "请先登录", "warn"); return; }
  const src = normalizeFavSrc(p.src);
  if (!src) return;
  if (state.favoriteSrcs.has(src)) {
    // 移除收藏
    await window.API.apiDelete('/favorites', { src });
    state.favoriteSrcs.delete(src);
    state.favoriteImages = state.favoriteImages.filter(f => f.src !== src);
  } else {
    // 添加收藏：存相对 src + 来源路径，lightbox 里能显示图片来源
    const item = {
      src, name: p.name, title: p.title || p.name, cat: p.cat,
      dir: p.parentDir || p.dir, size: p.size,
      root: p.rootPath || state.activeDir,
      path: p.path || "",   // 绝对路径（lightbox 显示用）
      // 尺寸（宽×高）：详情页要显示；服务端没拿到会自己读文件头兜底，
      // 但客户端带上更省一次 IO（Android 端消费同一份收藏记录）
      width: Number(p.width) > 0 ? Number(p.width) : null,
      height: Number(p.height) > 0 ? Number(p.height) : null,
    };
    await window.API.apiPost('/favorites', item);
    state.favoriteSrcs.add(src);
    state.favoriteImages.push({ ...item, src });
  }
  // 就地更新 ❤️ 角标 + 导航计数；**不**整体重渲染画廊（否则滚动位置回顶部）
  updateFavoriteMarks(p, src);
  renderNavBtns();
  // 仅「收藏」视图需要整体重渲染：该视图的图片列表本身随收藏变化（其余视图内容不变）
  if (state.activeFilter === "favorites") requestRebuild();
}
