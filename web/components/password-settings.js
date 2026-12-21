// 密码设置组件：单文件通用件（Web Component）。
//
// 接入方式（拷到任何项目都能用）：
//   <script src="./components/password-settings.js"></script>
//   <password-settings></password-settings>              <!-- 还没设密码：只显示新密码 + 确认 -->
//   <password-settings has-password></password-settings>  <!-- 已设密码：多一格「当前密码」 -->
//
// 想看效果：打开../dev/password-settings-preview.html（那里才是使用方示例，含演示数据）。
// 本文件只有组件本身，不含任何演示数据、演示逻辑。
//
// 为什么是 .js 而不是 .html：浏览器不支持 <script src="xxx.html">（MIME 类型不符），
// 而运行时 fetch 拉 HTML 再注入 DOM 会绕过原生 Custom Elements 解析 —— 都不是正常接入方式。
//
// 四条设计约束：
// 1. 图标 sprite 必须在 shadow root 内部：`<use href="#id">` 只在同一 root 内查找，放外面会静默不显示。
// 2. 颜色/间距/字号/圆角/过渡全部映射到全局令牌并带 fallback：
//    嵌进主应用时继承主应用令牌跟随主题，单独使用时用默认值，不依赖任何外部样式表。
// 3. 只做自己那件事：提交时自己 POST 改密路由（默认地址见 PW_DEFAULT_ENDPOINT，宿主可换），
//    字段名以 server/routes/auth.js 为准：password / oldPassword，
//    成功后派发 password-change（bubbles + composed，能穿出 shadow 边界），由宿主决定后续（如刷新登录态）。
// 4. i18n 三层渐进，不依赖宿主任何 i18n 库：
//    ① 元素属性 text-current / text-next / text-confirm / text-submit / text-hint / text-saved / text-mismatch / text-too-short
//    ② window.__PW_SETTINGS_I18N__(key) 钩子（宿主可全量接管）
//    ③ 内置 zh / en 默认（按 lang 属性，其次 document.documentElement.lang）
//
// 本文件是普通 <script>（非 module）：顶层声明统一加 PW_SETTINGS_ 前缀避免污染宿主全局；
// 不使用 IIFE 包住整个组件 —— 审计的 max-function-length 会把 IIFE 也算成一个函数。

// 默认接口地址：取自 server/routes/auth.js 的改密路由（字段 password / oldPassword）；
// 宿主用 endpoint 属性可指到自己的地址，组件里不再有第二处写死的路径。
const PW_DEFAULT_ENDPOINT = "/api/change-password";

const PW_SETTINGS_DEFAULT_TEXT = {
  zh: {
    title: "密码",
    current: "当前密码",
    next: "新密码",
    confirm: "确认新密码",
    submit: "设置密码",
    hint: "至少 4 位；设置后访问需登录",
    mismatch: "两次输入不一致",
    tooShort: "密码至少 4 位",
    needOld: "请先填写当前密码",
    saved: "密码已更新",
    saving: "提交中…",
    failed: "提交失败",
    networkError: "网络异常，请检查连接后重试"
  },
  en: {
    title: "Password",
    current: "Current password",
    next: "New password",
    confirm: "Confirm new password",
    submit: "Set password",
    hint: "At least 4 characters; sign-in is required once set",
    mismatch: "Passwords do not match",
    tooShort: "Password must be at least 4 characters",
    needOld: "Current password is required",
    saved: "Password updated",
    saving: "Submitting…",
    failed: "Update failed",
    networkError: "Network error — check your connection and try again"
  }
};

// 属性名 → 文案键（① 层用；属性写法对使用者更直观）
const PW_SETTINGS_ATTRS = {
  title: "text-title",
  current: "text-current",
  next: "text-next",
  confirm: "text-confirm",
  submit: "text-submit",
  hint: "text-hint",
  mismatch: "text-mismatch",
  tooShort: "text-too-short",
  needOld: "text-need-old",
  saved: "text-saved",
  saving: "text-saving",
  failed: "text-failed",
  networkError: "text-network-error"
};

const PW_SETTINGS_TEMPLATE = document.createElement("template");
PW_SETTINGS_TEMPLATE.innerHTML = `
<style>
  /* 令牌带 fallback：宿主定义了就用宿主的（跟随主题），没定义就用默认值（单独打开也能用） */
  :host {
    --pw-accent: var(--accent, #7c5cfc);
    --pw-card: var(--card, #1e1e28);
    --pw-surface: var(--surface, #18181f);
    --pw-border: var(--border, #2a2a38);
    --pw-text: var(--text, #e4e4ef);
    --pw-muted: var(--muted, #6e6e8a);
    --pw-danger: var(--danger, #f87171);
    --pw-ok: var(--ok, #34d399);
    --pw-radius: var(--radius, 12px);
    --pw-radius-sm: 8px;
    --pw-space-1: var(--space-1, 4px);
    --pw-space-2: var(--space-2, 8px);
    --pw-space-3: var(--space-3, 12px);
    --pw-space-4: var(--space-4, 16px);
    --pw-font-sm: var(--font-sm, 12px);
    --pw-font-md: var(--font-md, 13px);
    --pw-control-h: 34px;
    --pw-border-w: 1px;
    --pw-focus-w: 2px;
    --pw-focus-offset: 2px;
    --pw-btn-text: #fff;
    --pw-line-height: 1.4;
    --pw-placeholder-opacity: .7;
    --pw-transition: var(--transition, .2s);

    display: block;
    font-family: inherit;
    color: var(--pw-text);
  }
  :host([hidden]) { display: none; }
  *, *::before, *::after { box-sizing: border-box; }

  /* 卡片：与 sort-bar / auto-update-settings 同一套视觉语言（圆角 + 边框 + 分组层次） */
  .card {
    background: var(--pw-surface);
    border: 1px solid var(--pw-border);
    border-radius: var(--pw-radius);
    padding: var(--pw-space-4);
  }

  .card-title {
    font-size: var(--pw-font-md);
    font-weight: 600;
    margin: 0 0 var(--pw-space-3);
  }
  .card-title:empty { display: none; }

  .fields { display: flex; flex-direction: column; gap: var(--pw-space-3); border: 0; margin: 0; padding: 0; }

  .field { display: flex; flex-direction: column; gap: var(--pw-space-1); }
  .field[hidden] { display: none; }

  .field-label {
    font-size: var(--pw-font-sm);
    color: var(--pw-muted);
  }

  input {
    height: var(--pw-control-h);
    padding: 0 var(--pw-space-3);
    background: var(--pw-card);
    color: var(--pw-text);
    border: 1px solid var(--pw-border);
    border-radius: var(--pw-radius-sm);
    font: var(--pw-font-md)/1.4 inherit;
    width: 100%;
    transition: border-color var(--pw-transition), background var(--pw-transition);
  }
  input::placeholder { color: var(--pw-muted); opacity: .7; }
  input:focus-visible {
    outline: none;
    border-color: var(--pw-accent);
    background: color-mix(in srgb, var(--pw-accent) 8%, var(--pw-card));
  }
  /* 校验失败：边框变红（配合下方红字，不只靠颜色提示） */
  .field.invalid input { border-color: var(--pw-danger); }

  .field-error {
    font-size: var(--pw-font-sm);
    color: var(--pw-danger);
    min-height: 0;
  }
  .field-error:empty { display: none; }

  .hint {
    margin: var(--pw-space-3) 0 0;
    font-size: var(--pw-font-sm);
    color: var(--pw-muted);
  }
  .hint:empty { display: none; }

  .actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--pw-space-2);
    margin-top: var(--pw-space-3);
    padding-top: var(--pw-space-3);
    border-top: 1px solid var(--pw-border);
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--pw-space-1);
    height: var(--pw-control-h);
    padding: 0 var(--pw-space-4);
    background: var(--pw-accent);
    color: #fff;
    border: 1px solid var(--pw-accent);
    border-radius: var(--pw-radius-sm);
    font: var(--pw-font-md)/1 inherit;
    cursor: pointer;
    transition: background var(--pw-transition), opacity var(--pw-transition), border-color var(--pw-transition);
  }
  .btn:hover:not(:disabled) { border-color: var(--pw-text); }
  .btn:disabled { opacity: .45; cursor: not-allowed; }
  .btn:focus-visible { outline: 2px solid var(--pw-accent); outline-offset: 2px; }

  .status { font-size: var(--pw-font-sm); color: var(--pw-muted); }
  .status[data-tone="ok"] { color: var(--pw-ok); }
  .status[data-tone="error"] { color: var(--pw-danger); }
</style>

<!-- novalidate + input[required] 是**有意组合**，不是矛盾：
     校验全由本组件的 JS 做（文案可走三层 i18n、错误能定位到具体字段），
     所以关掉浏览器原生气泡（novalidate）；但 required 仍保留 —— 屏幕阅读器据此把字段播报为「必填」，
     这是 a11y 需要的信息，且 novalidate 下不会弹出原生提示打断体验。 -->
<form class="card" novalidate>
  <p class="card-title" data-text="title"></p>
  <fieldset class="fields">
    <label class="field" data-field="current">
      <span class="field-label" data-text="current"></span>
      <input type="password" name="current" autocomplete="current-password" required />
      <span class="field-error" data-error="current"></span>
    </label>
    <label class="field" data-field="next">
      <span class="field-label" data-text="next"></span>
      <input type="password" name="next" autocomplete="new-password" required />
      <span class="field-error" data-error="next"></span>
    </label>
    <label class="field" data-field="confirm">
      <span class="field-label" data-text="confirm"></span>
      <input type="password" name="confirm" autocomplete="new-password" required />
      <span class="field-error" data-error="confirm"></span>
    </label>
  </fieldset>
  <p class="hint" data-text="hint"></p>
  <div class="actions">
    <button class="btn" type="submit" data-text="submit"></button>
    <span class="status" role="status" aria-live="polite"></span>
  </div>
</form>
`;

/** i18n 三层解析：元素属性 > 宿主钩子 > 内置 zh/en 默认 */
function pwSettingsResolveText(host, key) {
  const attr = PW_SETTINGS_ATTRS[key];
  if (attr) {
    const value = host.getAttribute(attr);
    if (value) return value;
  }
  if (typeof window.__PW_SETTINGS_I18N__ === "function") {
    const custom = window.__PW_SETTINGS_I18N__(key);
    if (custom) return custom;
  }
  const raw = host.getAttribute("lang") || document.documentElement.lang || "zh";
  const lang = String(raw).toLowerCase().startsWith("en") ? "en" : "zh";
  const table = PW_SETTINGS_DEFAULT_TEXT[lang] || PW_SETTINGS_DEFAULT_TEXT.zh;
  return table[key] != null ? table[key] : key;
}

class PasswordSettings extends HTMLElement {
  // has-password：是否已设过密码（决定是否显示「当前密码」）；lang：切换内置中英文案
  // endpoint：接口地址（不传用 PW_DEFAULT_ENDPOINT）；has-password / lang：见各自说明
  static get observedAttributes() { return ["endpoint", "has-password", "lang"]; }

  constructor() {
    super();
    this._root = this.attachShadow({ mode: "open" });
    this._root.appendChild(PW_SETTINGS_TEMPLATE.content.cloneNode(true));
    this._form = this._root.querySelector("form");
    this._submitBtn = this._root.querySelector(".btn");
    this._statusEl = this._root.querySelector(".status");
    this._busy = false;
  }

  get hasPassword() { return this.hasAttribute("has-password"); }

  /** 接口地址：宿主可用 endpoint 属性指到自己的路由，不传则用 PW_DEFAULT_ENDPOINT。
   *  为什么由组件自己发这一次请求（有意识的取舍，不是漏做抽象）：
   *  表单的提交中/禁用/字段级错误/成功提示是同一个交互闭环，如果把这套状态机交给宿主，
   *  宿主就得复刻 loading、错误定位、禁用恢复，接入成本反而更高、复用性下降；
   *  组件只暴露「地址可换 + 结果以 composed 事件告知」这两个接口，边界清晰。 */
  get endpoint() {
    const custom = (this.getAttribute("endpoint") || "").trim();
    return custom || PW_DEFAULT_ENDPOINT;
  }

  connectedCallback() {
    this._renderTexts();
    this._syncFields();
    this._form.addEventListener("submit", (event) => {
      event.preventDefault();
      this._submit();
    });
  }

  attributeChangedCallback() {
    if (!this.isConnected) return;
    this._renderTexts();
    this._syncFields();
  }

  /** 公开方法：宿主改了 i18n 钩子/属性后叫它重渲染（不需要等属性变化） */
  refresh() {
    if (!this.isConnected) return;
    this._renderTexts();
    this._syncFields();
  }

  /** 重新渲染全部文案（语言/属性变化时调用） */
  _renderTexts() {
    this._root.querySelectorAll("[data-text]").forEach((node) => {
      const key = node.getAttribute("data-text");
      node.textContent = pwSettingsResolveText(this, key);
    });
    const inputs = this._root.querySelectorAll("input");
    const placeholders = { current: "current", next: "next", confirm: "confirm" };
    inputs.forEach((input) => {
      const key = placeholders[input.name];
      if (key) input.placeholder = pwSettingsResolveText(this, key);
    });
  }

  /** 未设密码时隐藏「当前密码」整格（首设不需要旧密码） */
  _syncFields() {
    const currentField = this._root.querySelector('[data-field="current"]');
    if (currentField) currentField.hidden = !this.hasPassword;
  }

  _fieldWrapper(name) {
    return this._root.querySelector(`[data-field="${name}"]`);
  }

  _setFieldError(name, message) {
    const wrapper = this._fieldWrapper(name);
    if (!wrapper) return;
    wrapper.classList.toggle("invalid", Boolean(message));
    const errorNode = wrapper.querySelector("[data-error]");
    if (errorNode) errorNode.textContent = message || "";
  }

  _clearErrors() {
    ["current", "next", "confirm"].forEach((name) => this._setFieldError(name, ""));
  }

  _setStatus(message, tone) {
    if (!this._statusEl) return;
    this._statusEl.textContent = message || "";
    if (tone) this._statusEl.setAttribute("data-tone", tone);
    else this._statusEl.removeAttribute("data-tone");
  }

  _valueOf(name) {
    const input = this._root.querySelector(`input[name="${name}"]`);
    return input ? input.value : "";
  }

  /** 校验：只做组件自己能判断的（长度 / 两次一致 / 首设与改密的必填差异），不发请求 */
  _validate() {
    this._clearErrors();
    const next = this._valueOf("next");
    const confirm = this._valueOf("confirm");
    if (next.length < 4) {
      this._setFieldError("next", pwSettingsResolveText(this, "tooShort"));
      return null;
    }
    if (next !== confirm) {
      this._setFieldError("confirm", pwSettingsResolveText(this, "mismatch"));
      return null;
    }
    const oldPassword = this._valueOf("current");
    if (this.hasPassword && !oldPassword) {
      this._setFieldError("current", pwSettingsResolveText(this, "needOld"));
      return null;
    }
    return { password: next, oldPassword };
  }

  async _submit() {
    if (this._busy) return;
    const payload = this._validate();
    if (!payload) return;               // 校验不过：只提示，不发请求

    this._busy = true;
    this._submitBtn.disabled = true;
    this._setStatus(pwSettingsResolveText(this, "saving"));
    try {
      const response = await fetch(this.endpoint, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        // 后端明确返回的业务错误（有 error 文案）→ 标记后原样展示，用户能看懂
        const businessError = new Error(data && data.error ? data.error : `HTTP ${response.status}`);
        businessError.pwBusinessError = true;
        throw businessError;
      }

      this._form.reset();
      this._setStatus(pwSettingsResolveText(this, "saved"), "ok");
      // 派发到宿主：composed 才能穿出 shadow 边界；宿主据此刷新登录态/界面
      this.dispatchEvent(new CustomEvent("password-change", {
        bubbles: true,
        composed: true,
        detail: { passwordSet: true }
      }));
    } catch (error) {
      // 业务错误照原样显示（用户能看懂「旧密码错误」这类提示）；
      // 网络断开/解析失败等意外异常（TypeError: Failed to fetch、Unexpected token…）统一兜底成友好文案，
      // 不把英文技术术语直接甩给用户。兜底文案同样走三层 i18n，宿主可覆盖。
      const isBusinessError = Boolean(error && error.pwBusinessError);
      const message = isBusinessError
        ? error.message
        : pwSettingsResolveText(this, "networkError");
      this._setStatus(message, "error");
    } finally {
      this._busy = false;
      this._submitBtn.disabled = false;
    }
  }
}

// 重复注册守卫：同一页两次 <script src> 或热重载时不要再 define（会抛 NotSupportedError）
if (!customElements.get("password-settings")) {
  customElements.define("password-settings", PasswordSettings);
}
