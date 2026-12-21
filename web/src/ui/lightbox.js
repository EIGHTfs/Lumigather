// @ts-check
/* 灯箱：打开/切换/关闭、三图轮播（含触摸拖拽）。
 *
 * 结构：容器里放三张图（当前/前/后），切换时整条 .lb-carousel 平移，靠 transitionend 换图后瞬移回位
 * （视觉无感）。拖拽直接平移同一个容器，所以前后图跟着一起动。
 *
 * 两个模块内部状态（不共享）：
 *   lbAnimating —— 动画锁，防止连点导致多次换图；
 *   lbDrag      —— 拖拽起点与"是否已移动"标记，用于区分点击与滑动。
 *
 * 依赖方向：lightbox → state / dom / util / i18n / favorites（不 import 渲染模块）。
 */
import { state } from "../core/state.js";
import { dom } from "../core/dom.js";
import { escapeHTML, icon } from "../core/util.js";
import { t } from "../core/i18n.js";
import { getPathFromSrc } from "../data/favorites.js";

let lbAnimating = false;
let lbDrag = null; // { startX, startY, moved }

export function openLightbox(idx, items) {
  state.lbList = items || [];
  state.lightboxIdx = idx;
  updateLightbox(state.lbList);
  dom.lightbox.classList.add("open");
  document.body.style.overflow = "hidden";
}

export function updateLightbox(items) {
  const total = items.length;
  const cur = items[Math.min(state.lightboxIdx, total - 1)];
  if (!cur) return;
  const prev = items[(state.lightboxIdx - 1 + total) % total];
  const next = items[(state.lightboxIdx + 1) % total];
  dom.lbImgCur.src = cur.src || "";
  dom.lbImgPrev.src = prev ? prev.src : "";
  dom.lbImgNext.src = next ? next.src : "";
  dom.lbCarousel.style.transform = "";   // 切换后重置轮播位置
  const title = cur.title || cur.name || "Untitled";
  const catMeta = state.categories.find(c => c.name === cur.cat);
  const dir = cur.dirName || cur.dir || "";
  // 收藏分类打开 → 下方描述显示来源路径
  const srcPath = (state.activeFilter === "favorites")
    ? (cur.path || getPathFromSrc(cur.src) || cur.root || "")
    : "";
  dom.lbInfo.innerHTML = `
    <div class="lb-title">${escapeHTML(title)}</div>
    <div class="lb-cat">${escapeHTML(dir)}${cur.size ? " · " + cur.size : ""} · ${escapeHTML(catMeta?.label || cur.cat || "")}</div>
    ${srcPath ? `<div class="lb-path icon-text">${icon("folder", { size: "sm" })} ${escapeHTML(srcPath)}</div>` : ""}`;
  // 更新收藏按钮状态
  const lbFav = document.getElementById("lbFav");
  if (lbFav) {
    const isFav = state.favoriteSrcs.has(cur.src);
    // 收藏状态：实心心 = 已收藏，描边心 = 未收藏（原来靠 ❤️/🩷 两个字符区分）
    lbFav.innerHTML = isFav ? icon("heart", { fill: true }) : icon("heart-o");
    lbFav.style.opacity = state.authedUser ? "1" : "0.5";
    lbFav.title = state.authedUser ? (isFav ? t("removeFav") || "取消收藏" : t("addFav") || "收藏") : (t("loginFirst") || "请先登录");
  }
}

export function closeLightbox() {
  dom.lightbox.classList.remove("open");
  document.body.style.overflow = "";
}

/** 轮播切换：先把容器平滑滑到目标位置 → transitionend 后换图 → 瞬移回原位（视觉无感） */
export function lbSlide(dir) {   // dir: 1=下一张(左滑), -1=上一张(右滑)
  if (!state.lbList.length || lbAnimating) return;
  lbAnimating = true;
  const slideW = (dom.lbImgCur.offsetWidth || Math.min(window.innerWidth * 0.7, 600)) + 40;  // 当前图宽 + gap 40px
  dom.lbCarousel.style.transition = "transform .32s cubic-bezier(.25,.8,.35,1)";
  dom.lbCarousel.style.transform = `translateX(${-dir * slideW}px)`;
  const done = () => {
    if (!lbAnimating) return;
    lbAnimating = false;
    dom.lbCarousel.style.transition = "none";          // 关闭过渡，瞬移回位
    state.lightboxIdx = (state.lightboxIdx + dir + state.lbList.length) % state.lbList.length;
    updateLightbox(state.lbList);                      // 换图 + transform 归零（视觉无感）
    setTimeout(() => { dom.lbCarousel.style.transition = ""; }, 50);
  };
  const onEnd = ev => { if (ev.propertyName === "transform") { dom.lbCarousel.removeEventListener("transitionend", onEnd); done(); } };
  dom.lbCarousel.addEventListener("transitionend", onEnd);
  setTimeout(done, 420);                               // 兜底：transitionend 万一不触发
}

export function lbPrev() { lbSlide(-1); }
export function lbNext() { lbSlide(1); }

// 三图轮播：拖动整个 .lb-carousel 容器（前后图一起动），松手超阈值切换、否则弹回
/** 拖拽是否已越过阈值（触摸事件里据此决定要不要 preventDefault 阻止页面滚动） */
export function isLbDragging() { return !!(lbDrag && lbDrag.moved); }

export function lbDragStart(x, y) {
  lbDrag = { startX: x, startY: y, moved: false };
  dom.lbCarousel.style.transition = "none";          // 拖动中禁用过渡，跟手
}

export function lbDragMove(x, y) {
  if (!lbDrag) return;
  const dx = x - lbDrag.startX;
  const dy = y - lbDrag.startY;
  if (Math.abs(dx) > 8 || Math.abs(dy) > 8) lbDrag.moved = true;
  if (lbDrag.moved && Math.abs(dx) > Math.abs(dy)) {
    dom.lbCarousel.style.transform = `translateX(${dx}px)`;
  }
}

export function lbDragEnd(x, y) {
  if (!lbDrag) return;
  const dx = x - lbDrag.startX;
  const moved = lbDrag.moved;
  lbDrag = null;
  if (moved && Math.abs(dx) > 80) {
    // 切换走 lbSlide：从当前拖动位置平滑滑到目标（transitionend 后换图）
    if (dx > 0) lbPrev(); else lbNext();
  } else {
    dom.lbCarousel.style.transition = "transform .3s ease";
    dom.lbCarousel.style.transform = "";                     // 弹回原位
    setTimeout(() => { dom.lbCarousel.style.transition = ""; }, 350);
  }
}
