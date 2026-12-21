// @ts-check
/* 视图层收尾：渲染产物的后处理 + 视图偏好的持久化。
 *
 * 为什么这两类东西单独成模块：它们不属于任何业务域（既不是导航、也不是数据、也不是设置），
 * 却是「渲染结果」这一层的东西 —— 谁渲染都得用，放在任何业务模块里都会让别的模块反向依赖它。
 *
 * applyImageRowWrap：整体重建画廊的**最后一步**后处理。放在这里而不是卡片构造里，是因为图片行
 *   有多个生成点（叶子文件夹 / 分组 / 当前文件夹 / 压缩包分组…），统一后处理才能一次覆盖全部，
 *   且不改动任何卡片尺寸语义（只把一行切成多行）。
 * loadCollapsed / saveCollapsed：折叠偏好（压缩包收起 / 分组展开 / 侧栏节点折叠）的读写。
 *   三个集合的键名固定，改键名等于让所有老用户的偏好失效。
 *
 * 依赖方向：view → state（无其他模块依赖，任何模块都可安全引用）。
 */
import { state } from "../core/state.js";

/* ─── 折叠偏好持久化 ─── */
const ZIPS_KEY = "galleryCollapsedZips";
const GROUPS_KEY = "galleryExpandedGroups";
const TREENODES_KEY = "galleryCollapsedTreeNodes";

export function loadCollapsed() {
  try {
    const z = JSON.parse(localStorage.getItem(ZIPS_KEY) || '[]');
    if (Array.isArray(z)) state.collapsedZips = new Set(z);
    const g = JSON.parse(localStorage.getItem(GROUPS_KEY) || '[]');
    if (Array.isArray(g)) state.expandedGroups = new Set(g);
    const tn = JSON.parse(localStorage.getItem(TREENODES_KEY) || '[]');
    if (Array.isArray(tn)) state.collapsedTreeNodes = new Set(tn);
  } catch (_) {}
}

export function saveCollapsed() {
  try {
    localStorage.setItem(ZIPS_KEY, JSON.stringify([...state.collapsedZips]));
    localStorage.setItem(GROUPS_KEY, JSON.stringify([...state.expandedGroups]));
    localStorage.setItem(TREENODES_KEY, JSON.stringify([...state.collapsedTreeNodes]));
  } catch (_) {}
}

/* dsh-skip-func-length：既有渲染主流程，拆分易引入显示回归，待独立重构 */
/** 每行图片数量：把每个图片行容器 `.dir-grid` 的子卡片按 N 张切块，包进 `.dir-rows`（竖向多行）。
 *  N 由服务端下发（.env LUMIGATHER_IMAGES_PER_ROW），前端不硬编码；不足一行时原样不动（保持单行横滚）。 */
export function applyImageRowWrap(perRow) {
  const n = Number(perRow) > 0 ? Math.floor(Number(perRow)) : 20;
  const grids = Array.from(document.querySelectorAll("#gallery .dir-grid"));
  for (const gridEl of grids) {
    const kids = Array.from(gridEl.children);
    if (kids.length <= n) continue;              // 不足一行：保持原样（单行横滚）
    const wrap = document.createElement("div");
    wrap.className = "dir-rows";
    for (let i = 0; i < kids.length; i += n) {
      const row = document.createElement("div");
      row.className = "dir-grid";
      for (const k of kids.slice(i, i + n)) row.appendChild(k);
      wrap.appendChild(row);
    }
    gridEl.parentNode.replaceChild(wrap, gridEl);
  }
}
