// 排序栏组件：单文件通用件。
//
// 接入方式（拷到任何项目都能用）：
//   <script src="./sort-bar.js"></script>
//   <sort-bar label="排序" label-name="名称" label-count="数量" label-time="时间"
//             field="name" order="asc" count="4" count-label="个文件夹"></sort-bar>
//
// 想看效果：建一个只含 <script src="./sort-bar.js" data-demo></script> 的页面打开即可，
// 带 data-demo 时组件会自动插入一段演示（真实项目不要加这个属性）。
//
// 为什么是 .js 而不是 .html：浏览器不支持 <script src="xxx.html">（MIME 类型错误），
// 而运行时 fetch 拉 HTML 再注入 DOM 会绕过原生 Custom Elements 解析 —— 都不是正常接入方式。
//
// 三条设计约束：
// 1. 图标是内联 SVG sprite，且 sprite 必须在 shadow root 内部 ——
//    <use href="#id"> 只在同一 shadow root 内查找，放外面会静默不显示。
// 2. 颜色/间距/字号全部映射到全局令牌并带 fallback：嵌进主应用时继承主应用令牌跟随主题，
//    单独使用时用默认值，不依赖任何外部样式表。
// 3. 纯消费者：点击只派发 sort-change({field, order})，不取数据、不改自身属性。
//    排序方向与数据来源都由外层决定（当前是前端内存排序，见 src/sort/index.js）。
//
// 本文件是普通 <script>（非 module），顶层声明统一加 SORT_BAR_ 前缀避免污染宿主全局。

const SORT_BAR_TEMPLATE = document.createElement("template");
SORT_BAR_TEMPLATE.innerHTML = `
<style>
  :host {
    --sb-accent: var(--accent, #7c5cfc);
    --sb-card: var(--card, #1e1e28);
    --sb-border: var(--border, #2a2a38);
    --sb-text: var(--text, #e4e4ef);
    --sb-muted: var(--muted, #6e6e8a);
    --sb-radius: var(--radius, 12px);
    --sb-space-1: var(--space-1, 4px);
    --sb-space-2: var(--space-2, 8px);
    --sb-space-3: var(--space-3, 12px);
    --sb-font-sm: var(--font-sm, 12px);
    --sb-icon: var(--icon-size-sm, 15px);

    /* 只负责内部布局：外层 padding / margin-bottom 由宿主容器的 .sort-bar 提供，
       避免与容器样式叠加。flex:1 让组件占满外层 flex 容器的剩余宽度，
       否则内部 .count 的 margin-left:auto 只能在组件自身范围内生效，右侧计数不会贴右。 */
    display: flex; align-items: center; gap: var(--sb-space-2);
    flex: 1; min-width: 0;
    font-family: inherit;
  }
  :host([hidden]) { display: none; }

  .label { font-size: var(--sb-font-sm); color: var(--sb-muted); user-select: none; }
  .label:empty { display: none; }

  .group { display: inline-flex; gap: var(--sb-space-1); }

  .btn {
    display: inline-flex; align-items: center; gap: var(--sb-space-1);
    padding: var(--sb-space-1) var(--sb-space-3);
    background: var(--sb-card); color: var(--sb-text);
    border: 1px solid var(--sb-border); border-radius: var(--sb-radius);
    font-size: var(--sb-font-sm); font-family: inherit; cursor: pointer;
    transition: border-color .2s, background .2s, color .2s;
  }
  .btn:hover { border-color: var(--sb-accent); }
  .btn.active { background: var(--sb-accent); border-color: var(--sb-accent); color: #fff; }
  .btn:focus-visible { outline: 2px solid var(--sb-accent); outline-offset: 2px; }

  /* 箭头只在激活项显示；降序整体旋转 180° */
  .icon {
    width: var(--sb-icon); height: var(--sb-icon);
    fill: none; stroke: currentColor; stroke-width: 2.5;
    stroke-linecap: round; stroke-linejoin: round;
    pointer-events: none; opacity: 0;
    transition: transform .2s, opacity .2s;
  }
  .btn.active .icon { opacity: 1; }
  .btn.active[data-order="desc"] .icon { transform: rotate(180deg); }

  .count { margin-left: auto; font-size: var(--sb-font-sm); color: var(--sb-muted); }
  .count[hidden] { display: none; }
</style>

<svg aria-hidden="true" style="display:none">
  <symbol id="sb-arrow" viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></symbol>
</svg>

<span class="label" part="label"></span>
<div class="group">
  <button class="btn" type="button" data-field="name"></button>
  <button class="btn" type="button" data-field="count"></button>
  <button class="btn" type="button" data-field="time"></button>
</div>
<span class="count" part="count"></span>
`;

// 各字段的默认方向：沿用项目既有行为（名称升序、数量降序、时间降序）。
// 只用于「点未激活的字段」时给出初始方向；方向本身由外层通过 order 属性回传。
const SORT_BAR_DEFAULT_ORDER = { name: "asc", count: "desc", time: "desc" };
const SORT_BAR_LABEL_ATTR = { name: "label-name", count: "label-count", time: "label-time" };
const SORT_BAR_SVG_NS = "http://www.w3.org/2000/svg";

class SortBar extends HTMLElement {
  static get observedAttributes() {
    return ["label", "label-name", "label-count", "label-time", "field", "order", "count", "count-label"];
  }

  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.appendChild(SORT_BAR_TEMPLATE.content.cloneNode(true));

    this._labelEl = root.querySelector(".label");
    this._countEl = root.querySelector(".count");
    this._buttons = Array.from(root.querySelectorAll(".btn"));
    this._buttons.forEach((btn) => {
      btn.addEventListener("click", () => this._emit(btn.dataset.field));
    });
  }

  connectedCallback() { this._sync(); }
  attributeChangedCallback() { if (this.isConnected) this._sync(); }

  /** 点击意图：同字段翻转方向，换字段用该字段默认方向，然后交给外层 */
  _emit(field) {
    if (!Object.prototype.hasOwnProperty.call(SORT_BAR_DEFAULT_ORDER, field)) return;
    const activeField = this.getAttribute("field") || "name";
    const activeOrder = this.getAttribute("order") || SORT_BAR_DEFAULT_ORDER[activeField] || "asc";
    const next = field === activeField
      ? { field, order: activeOrder === "asc" ? "desc" : "asc" }
      : { field, order: SORT_BAR_DEFAULT_ORDER[field] || "asc" };
    this.dispatchEvent(new CustomEvent("sort-change", {
      bubbles: true,
      composed: true,
      detail: next,
    }));
  }

  /** 单个按钮：文案 + 箭头 + 激活态，全部由属性推导 */
  _renderButton(btn, activeField, activeOrder) {
    const field = btn.dataset.field;
    btn.textContent = this.getAttribute(SORT_BAR_LABEL_ATTR[field]) || field;

    // 每次都重建箭头：避免重复 sync 时叠出多个 svg
    const old = btn.querySelector(".icon");
    if (old) old.remove();
    const svg = document.createElementNS(SORT_BAR_SVG_NS, "svg");
    svg.setAttribute("class", "icon");
    const use = document.createElementNS(SORT_BAR_SVG_NS, "use");
    use.setAttribute("href", "#sb-arrow");
    svg.appendChild(use);
    btn.appendChild(svg);

    const isActive = field === activeField;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    if (isActive) btn.dataset.order = activeOrder;
    else delete btn.dataset.order;
  }

  /** 只读属性 → UI；组件不保存状态，所有状态由外层 attribute 驱动 */
  _sync() {
    const activeField = this.getAttribute("field") || "name";
    const activeOrder = this.getAttribute("order") || SORT_BAR_DEFAULT_ORDER[activeField] || "asc";

    this._labelEl.textContent = this.getAttribute("label") || "";
    this._buttons.forEach((btn) => this._renderButton(btn, activeField, activeOrder));

    const count = this.getAttribute("count");
    if (count === null) {
      this._countEl.hidden = true;
      return;
    }
    this._countEl.hidden = false;
    const unit = this.getAttribute("count-label") || "";
    this._countEl.textContent = unit ? `${count} ${unit}` : count;
  }
}

if (!customElements.get("sort-bar")) customElements.define("sort-bar", SortBar);

// ── 自检演示：仅在脚本标签带 data-demo 时生效（真实项目不要加，避免误插 DOM）──
// 用法：建一个只含 <script src="./sort-bar.js" data-demo></script> 的页面即可看效果。
const SORT_BAR_DEMO_DATA = [
  { name: "共鸣者", count: 23161, mtime: 1733e9 },
  { name: "UI", count: 1265, mtime: 1734e9 },
  { name: "(gamebanana)", count: 1271, mtime: 1732e9 },
  { name: "NPC", count: 45, mtime: 1735e9 },
];

// 字段名与数据属性不同名（对外 time，数据里是 mtime），必须走映射取值，
// 直接用 row[field] 会取到 undefined，排序静默失效。
const SORT_BAR_DEMO_ACCESSOR = {
  name: (row) => row.name,
  count: (row) => row.count,
  time: (row) => row.mtime,
};

const SORT_BAR_DEMO_SHELL = `
  <p style="font-size:15px;color:var(--muted,#6e6e8a);margin:0 0 16px">排序栏组件 · 自检演示</p>
  <div class="sort-bar" style="display:flex;align-items:center;gap:8px;padding:8px 4px;margin-bottom:14px">
    <sort-bar label="排序" label-name="名称" label-count="数量" label-time="时间"
              field="name" order="asc" count="4" count-label="个文件夹"></sort-bar>
  </div>
  <ul class="demo-list" style="list-style:none;margin:0;padding:0;border:1px solid var(--border,#2a2a38);border-radius:12px;overflow:hidden"></ul>
  <p style="font-size:12px;color:var(--muted,#6e6e8a);line-height:1.7;margin-top:16px">
    组件只派发 sort-change（composed: true），不取数据、不改自身属性。<br />
    排序由外层完成 —— 本仓库主应用走 src/sort/index.js 适配层，当前实现是内存排序。
  </p>`;

/** 按 spec 排序演示数据；文本字段用 collator（拼音序），数值字段必须数值相减 */
function sortBarDemoSort(spec) {
  const direction = spec.order === "desc" ? -1 : 1;
  const read = SORT_BAR_DEMO_ACCESSOR[spec.field] || SORT_BAR_DEMO_ACCESSOR.name;
  const isTextField = spec.field === "name";
  const collator = new Intl.Collator("zh-CN");
  return SORT_BAR_DEMO_DATA.slice().sort((a, b) => {
    const left = read(a);
    const right = read(b);
    let delta = isTextField
      ? collator.compare(String(left), String(right))
      : Number(left) - Number(right);
    delta = direction * delta;
    return delta !== 0 ? delta : collator.compare(a.name, b.name);
  });
}

function mountSortBarDemo() {
  const wrap = document.createElement("div");
  wrap.style.cssText = "max-width:640px;margin:32px auto;padding:0 24px;font-family:system-ui,-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;color:var(--text,#e4e4ef)";
  wrap.innerHTML = SORT_BAR_DEMO_SHELL;
  document.body.appendChild(wrap);

  const listEl = wrap.querySelector(".demo-list");
  const renderRows = (rows) => {
    listEl.innerHTML = rows.map((row) =>
      `<li style="display:flex;justify-content:space-between;padding:10px 14px;font-size:13px;border-bottom:1px solid var(--border,#2a2a38)">` +
      `<span>${row.name}</span>` +
      `<span style="color:var(--muted,#6e6e8a);font-variant-numeric:tabular-nums">${row.count} 张</span></li>`
    ).join("");
  };

  const bar = wrap.querySelector("sort-bar");
  bar.addEventListener("sort-change", (event) => {
    bar.setAttribute("field", event.detail.field);
    bar.setAttribute("order", event.detail.order);
    renderRows(sortBarDemoSort(event.detail));
  });
  renderRows(sortBarDemoSort({ field: "name", order: "asc" }));
}

if (document.currentScript && document.currentScript.hasAttribute("data-demo")) {
  mountSortBarDemo();
}
