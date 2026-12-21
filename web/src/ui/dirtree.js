// @ts-check
/* 侧边栏目录树：把服务端下发的子目录事实组装成树并渲染。
 *
 * 目录事实的唯一来源是服务端（state.dirTreeByRoot，由 /api/images?recursive=true 的 dirs 字段合并而来），
 * 前端只做展示编排，不自己扫目录。
 *
 * 展开规则（关键约束）：已展开的节点点击 = 折叠且**不导航**；未展开的节点点击 = 展开**并导航**。
 * 展开条件 = (当前节点或它的祖先) 且未被手动折叠 —— 手动折叠过的节点不会被"当前路径"重新撑开，
 * 否则用户永远折不起来。
 *
 * 依赖方向：dirtree → state / dom / util / i18n（不 import 渲染入口，避免循环）。
 */
import { state } from "../core/state.js";
import { dom } from "../core/dom.js";
import { escapeHTML, icon } from "../core/util.js";
import { t } from "../core/i18n.js";

/** 把某个根目录下的 relPath 集合组装成树：root → children(Map) → ... */
export function buildDirTreeFor(rootPath) {
  const root = { name: rootPath.split("/").pop() || rootPath, relPath: "", children: new Map() };
  const tree = state.dirTreeByRoot.get(rootPath);
  if (!tree) return root;
  for (const rel of tree.keys()) {
    let node = root;
    let acc = "";
    for (const part of rel.split("/")) {
      acc = acc ? acc + "/" + part : part;
      if (!node.children.has(part)) node.children.set(part, { name: part, relPath: acc, children: new Map() });
      node = node.children.get(part);
    }
  }
  return root;
}

export function renderDirTree() {
  if (!state.categories.length) { dom.dirTree.innerHTML = ""; return; }
  let html = `<li class="dir-item ${state.activeDir === null ? "active" : ""}"
      data-root="all"><span class="dir-icon">${icon("diamond", { fill: true })}</span><span>${escapeHTML(t("all"))}</span></li>`;

  // Group configured roots by category
  const catOrder = {};
  state.categories.forEach((c, i) => catOrder[c.name] = i);
  const grouped = {};
  state.directories.forEach(d => {
    const cat = catOrder[d.category] !== undefined ? d.category : (state.categories[0]?.name || "all");
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push(d);
  });

  const activeRoot = state.activeDir;
  const activePath = state.currentPath;

  state.categories.forEach(c => {
    const dirs = grouped[c.name] || [];
    if (!dirs.length) return;
    html += `<li class="dir-group">
      <span class="dir-group-label" style="color:${c.color}">
        <span class="dot" style="background:${c.color}"></span>${escapeHTML(c.label)}
      </span>
      <ul>`;
    dirs.forEach(d => {
      const name = d.path.split("/").pop() || d.path;
      const isActiveRoot = activeRoot === d.path;
      // 高亮当前激活的文件夹节点
      const cls = (activeRoot === d.path && !state.currentPath) ? "active" : "";
      html += `<li class="dir-item ${cls}" data-root="${escapeHTML(d.path)}" data-path="">
        <span class="dir-icon">${icon(isActiveRoot ? "folder-open" : "folder")}</span><span title="${escapeHTML(d.path)}">${escapeHTML(name)}</span>
      </li>`;
      // 若当前就在这个根目录内，展开它的子目录树
      if (isActiveRoot) {
        const tree = buildDirTreeFor(d.path);
        html += renderTreeChildren(tree, activePath, 1, d.path);
      }
    });
    html += `</ul></li>`;
  });
  dom.dirTree.innerHTML = html;
}

/** 递归渲染子节点：已展开=点击折叠不导航；未展开=点击展开并导航 */
export function renderTreeChildren(parentNode, activePath, depth, rootPath) {
  let html = "";
  parentNode.children.forEach(child => {
    const active = activePath === child.relPath;
    const isAncestor = !!activePath && (activePath === child.relPath || activePath.startsWith(child.relPath + "/"));
    const nodeKey = rootPath + "|" + child.relPath;
    const manuallyCollapsed = state.collapsedTreeNodes.has(nodeKey);
    const expanded = (active || isAncestor) && !manuallyCollapsed;
    const hasKids = child.children.size > 0;
    // 有子节点：同一枚 caret 按展开状态旋转（展开=向下，折叠=向右）；无子节点：文件夹图标。
    // 同时把 hasKids 落到 data 属性上 —— 点击处理要读它决定「折叠还是导航」，
    // 不能再像以前那样靠比较图标字符（图标换成 SVG 后 textContent 里没有字形了）。
    const glyph = hasKids
      ? icon("caret", { size: "sm", rotate: expanded ? "down" : "right", fill: true })
      : icon("folder", { size: "sm" });
    html += `<li class="dir-item ${active ? "active" : ""} ${manuallyCollapsed ? "collapsed" : ""}" data-root="${escapeHTML(rootPath)}" data-path="${escapeHTML(child.relPath)}" data-node-key="${escapeHTML(nodeKey)}" data-has-kids="${hasKids ? "1" : "0"}" style="padding-left:${30 + depth * 16}px">
      <span class="dir-icon">${glyph}</span><span title="${escapeHTML(child.relPath)}">${escapeHTML(child.name)}</span>
    </li>`;
    if (expanded && hasKids) html += renderTreeChildren(child, activePath, depth + 1, rootPath);
  });
  return html;
}
