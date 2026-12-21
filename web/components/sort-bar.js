// 排序栏组件：单文件通用件。
//
// 接入方式（拷到任何项目都能用）：
//   <script src="./components/sort-bar.js"></script>
//   <sort-bar label="排序" label-name="名称" label-count="数量" label-time="时间"
//             field="name" order="asc" count="4" count-label="个文件夹"></sort-bar>
//
// 想看效果：打开../dev/sort-bar-preview.html（它才是使用方示例，含演示数据）。
// 本文件只有组件本身，不含任何演示数据或演示逻辑。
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
    --sb-transition: var(--transition, .2s);
    /* 整体是否换行**由宿主决定**：桌面保持 nowrap，窄屏宿主改成 wrap。
       组件自己不做屏幕尺寸判断 —— Shadow DOM 里的媒体查询是按「视口」算、不是按「容器」算，
       组件嵌在侧栏/抽屉里（容器 372、视口 1440）时根本不会命中，判断权必须交给最了解上下文的那一层。
       所以本文件里一条媒体查询都没有（验收 grep 去掉空格后应为 0）。 */
    --sb-wrap: nowrap;

    /* 只负责内部布局：外层 padding / margin-bottom 由宿主容器的 .sort-bar 提供，
       避免与容器样式叠加。flex:1 让组件占满外层 flex 容器的剩余宽度，
       否则内部 .count 的 margin-left:auto 只能在组件自身范围内生效，右侧计数不会贴右。 */
    display: flex; flex-wrap: var(--sb-wrap); align-items: center; gap: var(--sb-space-2);
    flex: 1; min-width: 0;
    font-family: inherit;
  }
  :host([hidden]) { display: none; }

  .label { font-size: var(--sb-font-sm); color: var(--sb-muted); user-select: none; }
  .label:empty { display: none; }

  .group { display: inline-flex; gap: var(--sb-space-1); }

  .btn {
    white-space: nowrap;   /* 按钮文字不内折：组件自身品质，不是响应式判断 */
    display: inline-flex; align-items: center; gap: var(--sb-space-1);
    padding: var(--sb-space-1) var(--sb-space-3);
    background: var(--sb-card); color: var(--sb-text);
    border: 1px solid var(--sb-border); border-radius: var(--sb-radius);
    font-size: var(--sb-font-sm); font-family: inherit; cursor: pointer;
    transition: border-color var(--sb-transition), background var(--sb-transition), color var(--sb-transition);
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
    transition: transform var(--sb-transition), opacity var(--sb-transition);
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
<div class="group" part="group">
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
