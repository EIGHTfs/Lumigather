// 搜索输入框组件（通用件）。本项目主应用**不接入**它 —— 这里只是把「搜索输入」这套交互收敛成一个可复用单文件。
//
// 用法（任何页面两行）：
//   <script src="./components/search-bar.js"></script>
//   <search-bar placeholder="搜索…"></search-bar>
//   document.querySelector("search-bar").addEventListener("search-change", e => console.log(e.detail.query));
//
// 职责边界（很重要）：只负责「输入框 + 防抖 + 派发事件」。
//   **不做搜索**：不 fetch、不读业务数据、不渲染结果。结果怎么展示（例如按分类分组）完全由宿主决定
//   —— 这样它才能被任何项目直接拿走用。
//
// 四条约定（与 sort-bar.js / password-settings.js 一致）：
// 1. 单文件 .js + 独立预览页（../dev/search-bar-preview.html）；模板字符串在本文件内，顶层声明统一加
//    SEARCH_BAR_ 前缀避免污染宿主全局；不使用 IIFE 包整个组件（审计会把 IIFE 算成一个超长函数）。
// 2. 颜色/圆角/间距/字号/过渡全部映射到 CSS 变量并带 fallback：宿主定义了同名令牌就跟随宿主主题，
//    单独打开也能看。规则里不出现裸色值、不出现裸 px。
// 3. **零响应式**：不写媒体查询。宽度与收起/展开由宿主（容器宽度、::part）决定
//    —— Shadow DOM 里的媒体查询按视口算、不按容器算，组件嵌在抽屉里会误判。
// 4. i18n 三层渐进：text-* 属性 → window.__SEARCH_BAR_I18N__(key) 钩子 → 内置 zh/en 默认。

/** 防抖默认 200ms 的理由：低于 ~150ms 等于几乎每个键都重建一次，宿主接住事件后做重活会很卡；
 *  高于 ~300ms 输入停顿感明显。200ms 是「打字停顿」与「响应及时」的常见折中值。宿主可用 debounce 属性改。 */
const SEARCH_BAR_DEFAULT_DEBOUNCE_MS = 200;

const SEARCH_BAR_DEFAULT_TEXT = {
  zh: { placeholder: "搜索…", clear: "清除", label: "搜索" },
  en: { placeholder: "Search…", clear: "Clear", label: "Search" }
};

// 文案键 → 覆盖用的属性名（① 层）
const SEARCH_BAR_ATTRS = {
  placeholder: "text-placeholder",
  clear: "text-clear",
  label: "text-label"
};

const SEARCH_BAR_TEMPLATE = document.createElement("template");
SEARCH_BAR_TEMPLATE.innerHTML = `
<style>
  /* 令牌：语义令牌带 fallback（宿主给了就用宿主的），尺寸令牌是组件自有（--sbar- 前缀，不与 --sb- 冲突） */
  :host {
    --sbar-accent: var(--accent, #7c5cfc);
    --sbar-card: var(--card, #1e1e28);
    --sbar-border: var(--border, #2a2a38);
    --sbar-text: var(--text, #e4e4ef);
    --sbar-muted: var(--muted, #6e6e8a);
    --sbar-radius: var(--radius, 12px);
    --sbar-radius-sm: 8px;
    --sbar-border-w: 1px;
    --sbar-focus-w: 2px;
    --sbar-focus-offset: 2px;
    --sbar-height: 32px;
    --sbar-pad-x: 10px;
    --sbar-gap: 6px;
    --sbar-icon-size: 15px;
    --sbar-icon-stroke: 2;
    --sbar-font: 13px;
    --sbar-line-height: 1.4;
    --sbar-placeholder-opacity: .7;
    --sbar-transition: var(--transition, .2s);

    display: inline-block;
    font-family: inherit;
    color: var(--sbar-text);
  }
  :host([hidden]) { display: none; }
  *, *::before, *::after { box-sizing: border-box; }

  /* 结构：图标 + 输入框 + 清除按钮；宽度铺满宿主给的容器（不自己定宽、不做响应式） */
  .wrap {
    display: flex;
    align-items: center;
    gap: var(--sbar-gap);
    width: 100%;
    min-width: 0;
    height: var(--sbar-height);
    padding: 0 var(--sbar-pad-x);
    background: var(--sbar-card);
    border: var(--sbar-border-w) solid var(--sbar-border);
    border-radius: var(--sbar-radius-sm);
    transition: border-color var(--sbar-transition), background var(--sbar-transition);
  }
  .wrap:focus-within {
    border-color: var(--sbar-accent);
    background: color-mix(in srgb, var(--sbar-accent) 8%, var(--sbar-card));
  }

  .icon {
    width: var(--sbar-icon-size);
    height: var(--sbar-icon-size);
    flex: 0 0 auto;
    fill: none;
    stroke: currentColor;
    stroke-width: var(--sbar-icon-stroke);
    stroke-linecap: round;
    stroke-linejoin: round;
    color: var(--sbar-muted);
    pointer-events: none;
  }
  .icon-sprite { position: absolute; width: 0; height: 0; overflow: hidden; }

  input {
    flex: 1 1 auto;
    min-width: 0;
    height: 100%;
    padding: 0;
    background: none;
    border: none;
    outline: none;
    color: var(--sbar-text);
    font: var(--sbar-font)/var(--sbar-line-height) inherit;
  }
  input::placeholder { color: var(--sbar-muted); opacity: var(--sbar-placeholder-opacity); }

  .clear {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--sbar-icon-size);
    height: var(--sbar-icon-size);
    padding: 0;
    background: none;
    border: none;
    border-radius: var(--sbar-radius);
    color: var(--sbar-muted);
    cursor: pointer;
    transition: color var(--sbar-transition);
  }
  .clear:hover { color: var(--sbar-text); }
  .clear:focus-visible {
    outline: var(--sbar-focus-w) solid var(--sbar-accent);
    outline-offset: var(--sbar-focus-offset);
  }
  .clear[hidden] { display: none; }
</style>

<svg class="icon-sprite" aria-hidden="true" focusable="false" width="0" height="0">
  <symbol id="sbar-i-search" viewBox="0 0 24 24">
    <path d="M10.7 4.4a6.3 6.3 0 1 0 4.4 10.8l4.2 4.2"/><path d="M15.4 15.4l4.2 4.2"/>
  </symbol>
  <symbol id="sbar-i-close" viewBox="0 0 24 24">
    <path d="M7.2 7.2l9.6 9.6"/><path d="M16.8 7.2l-9.6 9.6"/>
  </symbol>
</svg>

<div class="wrap" part="wrap">
  <svg class="icon" aria-hidden="true" focusable="false"><use href="#sbar-i-search"></use></svg>
  <input type="text" part="input" inputmode="search" autocomplete="off" spellcheck="false" />
  <button class="clear" type="button" part="clear" hidden>
    <svg class="icon" aria-hidden="true" focusable="false"><use href="#sbar-i-close"></use></svg>
  </button>
</div>
`;

/** i18n 三层解析：text-* 属性 > 宿主钩子 > 内置 zh/en 默认 */
function searchBarResolveText(host, key) {
  const attr = SEARCH_BAR_ATTRS[key];
  if (attr) {
    const value = host.getAttribute(attr);
    if (value) return value;
  }
  if (typeof window.__SEARCH_BAR_I18N__ === "function") {
    const custom = window.__SEARCH_BAR_I18N__(key);
    if (custom) return custom;
  }
  const raw = host.getAttribute("lang") || document.documentElement.lang || "zh";
  const lang = String(raw).toLowerCase().startsWith("en") ? "en" : "zh";
  const table = SEARCH_BAR_DEFAULT_TEXT[lang] || SEARCH_BAR_DEFAULT_TEXT.zh;
  return table[key] != null ? table[key] : key;
}

class SearchBar extends HTMLElement {
  // debounce：防抖毫秒（默认 200）；placeholder：占位文案（等价于 text-placeholder，保留更直观的写法）
  static get observedAttributes() { return ["placeholder", "text-placeholder", "text-clear", "text-label", "lang"]; }

  constructor() {
    super();
    this._root = this.attachShadow({ mode: "open" });
    this._root.appendChild(SEARCH_BAR_TEMPLATE.content.cloneNode(true));
    this._input = this._root.querySelector("input");
    this._clearBtn = this._root.querySelector(".clear");
    this._timer = null;
    this._mounted = false;
  }

  get debounceMs() {
    // 注意：不能直接 Number(getAttribute(...)) —— 属性缺省时是 null，Number(null) = 0 会被当成「0ms 无防抖」。
    // 缺省/空串 → 用默认值；给了非数字或负数 → 也退回默认值（宁可有防抖，不要每个键都派发）。
    const raw = this.getAttribute("debounce");
    if (raw == null || raw === "") return SEARCH_BAR_DEFAULT_DEBOUNCE_MS;
    const ms = Number(raw);
    return Number.isFinite(ms) && ms >= 0 ? ms : SEARCH_BAR_DEFAULT_DEBOUNCE_MS;
  }

  /** 当前输入内容（宿主可直接读，不必等事件） */
  get value() { return this._input ? this._input.value : ""; }

  connectedCallback() {
    if (this._mounted) return;          // 幂等：断开再插入不重复绑定
    this._mounted = true;
    this._renderTexts();
    this._syncClearButton();
    this._input.addEventListener("input", () => {
      this._syncClearButton();
      this._schedule();
    });
    this._input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        this.clear();                   // Esc 清空并立刻派发空 query
      }
    });
    this._clearBtn.addEventListener("click", () => {
      this.clear();
      this._input.focus();
    });
  }

  disconnectedCallback() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
  }

  attributeChangedCallback() {
    if (!this.isConnected) return;
    this._renderTexts();
  }

  /** 清空输入并立刻派发一次空 query（不等防抖） */
  clear() {
    if (!this._input) return;
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    this._input.value = "";
    this._syncClearButton();
    this._emit("");
  }

  /** 程序化设置内容（不派发事件；需要通知宿主时再调 flush()） */
  setValue(next) {
    if (!this._input) return;
    this._input.value = next == null ? "" : String(next);
    this._syncClearButton();
  }

  /** 公开方法：宿主改了 i18n 钩子/文案属性后叫它重渲染（与 sort-bar/password-settings 同名的 refresh 语义） */
  refresh() {
    if (!this.isConnected) return;
    this._renderTexts();
  }

  /** 立刻派发当前内容（跳过防抖等待） */
  flush() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    this._emit(this.value);
  }

  _schedule() {
    if (this._timer) clearTimeout(this._timer);
    const delay = this.debounceMs;
    if (delay === 0) { this._emit(this.value); return; }
    this._timer = setTimeout(() => {
      this._timer = null;
      this._emit(this.value);
    }, delay);
  }

  _emit(query) {
    // composed 才能穿出 shadow 边界被宿主 addEventListener 收到；bubbles 让外层的委托写法也能用
    this.dispatchEvent(new CustomEvent("search-change", {
      bubbles: true,
      composed: true,
      detail: { query }
    }));
  }

  _syncClearButton() {
    if (!this._clearBtn) return;
    this._clearBtn.hidden = !this._input.value;
  }

  _renderTexts() {
    const placeholder = this.getAttribute("placeholder") || searchBarResolveText(this, "placeholder");
    this._input.setAttribute("placeholder", placeholder);
    const label = searchBarResolveText(this, "label");
    this._input.setAttribute("aria-label", label);
    this._clearBtn.setAttribute("aria-label", searchBarResolveText(this, "clear"));
    this._clearBtn.setAttribute("title", searchBarResolveText(this, "clear"));
    this._root.querySelector(".wrap").setAttribute("role", "search");
    this._root.querySelector(".wrap").setAttribute("aria-label", label);
  }
}

// 重复注册守卫：同一页两次 <script src> 或热重载时不要再 define（会抛 NotSupportedError）
if (!customElements.get("search-bar")) {
  customElements.define("search-bar", SearchBar);
}
