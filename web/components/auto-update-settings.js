// 自动更新设置组件：单文件通用件。
//
// 接入方式：
//   <script src="./components/auto-update-settings.js"></script>
//   <auto-update-settings base-path="/api/auto-update"></auto-update-settings>
//
// 为什么是 .js 而不是 .html：浏览器不支持 <script src="xxx.html">（MIME 类型错误），
// 而运行时 fetch 拉 HTML 再注入 DOM 会绕过原生 Custom Elements 解析 —— 都不是正常接入方式。
//
// 设计约束：
// 1. 图标是内联 SVG sprite，且 sprite 必须在 shadow root 内部（<use> 只认同一 root 内的 id）。
// 2. 颜色/间距/字号映射到全局令牌并带 fallback：嵌进宿主跟随主题，单独使用用默认值。
// 3. 纯消费者：只调接口拿状态、只派发事件，不做业务判定。
// 4. 公开 refresh()：主应用在登录成功 / 登出后调用，让组件立刻切到真实配置，
//    而不是停在首帧的「需要登录」状态直到用户刷新整页。
//
// 本文件是普通 <script>（非 module），顶层声明统一加 AU_ 前缀避免污染宿主全局。

const AU_TEMPLATE = document.createElement("template");
AU_TEMPLATE.innerHTML = `
  <style>
    /* ─── 令牌（Shadow DOM 版）───
       :host 上把「宿主可能提供的语义令牌」映射成 --au-* 自有名：
         var(--accent, #7c5cfc) 表示：宿主定义了 --accent 就用宿主的，没定义就用组件默认值。
       语义令牌与 web/styles/base.css + themes/dark.css 同名同值，改动需同步。 */
    :host {
      --au-bg: var(--bg, #0e0e12);
      --au-surface: var(--surface, #18181f);
      --au-card: var(--card, #1e1e28);
      --au-border: var(--border, #2a2a38);
      --au-text: var(--text, #e4e4ef);
      --au-muted: var(--muted, #6e6e8a);
      --au-accent: var(--accent, #7c5cfc);
      --au-accent2: var(--accent2, #c084fc);
      --au-ok: var(--ok, #34d399);
      --au-warn: var(--warn, #fbbf24);
      --au-danger: var(--danger, #f87171);
      --au-radius: var(--radius, 12px);

      /* 组件自有尺寸/间距（不与宿主同名，宿主想覆盖可写 --au-*） */
      --au-radius-sm: 8px;
      --au-sp-1: 4px;
      --au-sp-2: 8px;
      --au-sp-3: 12px;
      --au-sp-4: 16px;
      --au-sp-5: 20px;
      --au-sp-6: 24px;
      --au-icon-size: 18px;
      --au-icon-size-sm: 15px;
      --au-icon-stroke: 2;
      --au-font: 13px;
      --au-font-sm: 12px;
      --au-font-lg: 15px;
      --au-line-height: 1.55;
      --au-border-w: 1px;
      --au-border-w-strong: 2px;
      --au-radius-pill: 999px;
      --au-switch-w: 44px;
      --au-switch-h: 24px;
      --au-switch-knob: 18px;
      --au-switch-gap: 2px;
      --au-switch-shift: 20px;
      --au-control-h: 32px;
      --au-input-w: 120px;
      --au-dot-size: 16px;
      --au-dot-sm: 6px;
      --au-dot-ring: 4px;
      --au-focus-ring: 2px;
      --au-focus-offset: 2px;
      --au-focus-offset-sm: 1px;
      --au-transition: .18s;

      display: block;
      color: var(--au-text);
      font: var(--au-font)/var(--au-line-height) "Segoe UI", system-ui, -apple-system, sans-serif;
    }
    :host([hidden]) { display: none; }
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    /* ─── 图标：sprite 在本 shadow root 内；颜色只走 currentColor，尺寸只走变量 ─── */
    .icon-sprite { position: absolute; width: 0; height: 0; overflow: hidden; }
    .icon {
      width: var(--au-icon-size); height: var(--au-icon-size);
      flex: 0 0 auto; display: inline-block; vertical-align: -.125em;
      fill: none; stroke: currentColor;
      stroke-width: var(--au-icon-stroke); stroke-linecap: round; stroke-linejoin: round;
      pointer-events: none;
    }
    .icon--sm { width: var(--au-icon-size-sm); height: var(--au-icon-size-sm); }

    /* ─── 卡片与分区 ─── */
    .settings-section {
      background: var(--au-surface); border: var(--au-border-w) solid var(--au-border);
      border-radius: var(--au-radius); padding: var(--au-sp-5);
    }
    .section-header { display: flex; align-items: center; gap: var(--au-sp-3); margin-bottom: var(--au-sp-4); }
    .section-icon { color: var(--au-accent2); display: inline-flex; }
    .section-title { flex: 1; min-width: 0; }
    .section-title h3 { font-size: var(--au-font-lg); font-weight: 600; }
    .section-title p { color: var(--au-muted); font-size: var(--au-font-sm); }
    .badge {
      display: inline-flex; align-items: center; gap: var(--au-sp-1);
      padding: var(--au-sp-1) var(--au-sp-3); border-radius: var(--au-radius-pill);
      border: var(--au-border-w) solid var(--au-border); color: var(--au-muted); font-size: var(--au-font-sm);
    }
    .badge[data-on="1"] { color: var(--au-ok); border-color: color-mix(in srgb, var(--au-ok) 45%, var(--au-border)); }
    .badge-dot { width: var(--au-dot-sm); height: var(--au-dot-sm); border-radius: 50%; background: currentColor; }

    .settings-section.is-off .mode-list,
    .settings-section.is-off .interval-field { opacity: .5; }
    .field[hidden] { display: none; }

    .settings-hint { color: var(--au-muted); font-size: var(--au-font-sm); margin-bottom: var(--au-sp-5); }
    .settings-hint code { color: var(--au-accent2); }

    /* ─── 总开关 ─── */
    .toggle-row {
      display: flex; align-items: center; gap: var(--au-sp-4);
      padding: var(--au-sp-4) 0; border-top: var(--au-border-w) solid var(--au-border);
    }
    .toggle-text { flex: 1; display: flex; flex-direction: column; gap: var(--au-sp-1); }
    .toggle-title { font-weight: 600; }
    .toggle-sub { color: var(--au-muted); font-size: var(--au-font-sm); }
    .switch {
      position: relative; width: var(--au-switch-w); height: var(--au-switch-h); flex: 0 0 auto;
      border-radius: var(--au-radius-pill); border: var(--au-border-w) solid var(--au-border); background: var(--au-card);
      cursor: pointer; transition: background var(--au-transition), border-color var(--au-transition);
    }
    .switch::after {
      content: ""; position: absolute; top: var(--au-switch-gap); left: var(--au-switch-gap);
      width: var(--au-switch-knob); height: var(--au-switch-knob); border-radius: 50%; background: var(--au-muted);
      transition: transform var(--au-transition), background var(--au-transition);
    }
    .switch[aria-checked="true"] { background: var(--au-accent); border-color: var(--au-accent); }
    .switch[aria-checked="true"]::after { transform: translateX(var(--au-switch-shift)); background: var(--au-text); }
    .switch:focus-visible { outline: var(--au-focus-ring) solid var(--au-accent); outline-offset: var(--au-focus-offset); }

    /* ─── 模式卡片单选 ─── */
    .field { padding: var(--au-sp-4) 0; border-top: var(--au-border-w) solid var(--au-border); }
    .field-label { font-weight: 600; margin-bottom: var(--au-sp-3); }
    .field-hint { color: var(--au-muted); font-size: var(--au-font-sm); margin-top: var(--au-sp-2); }
    .mode-list { display: flex; flex-direction: column; gap: var(--au-sp-2); }
    .mode-card {
      display: flex; align-items: flex-start; gap: var(--au-sp-3);
      padding: var(--au-sp-3); border: var(--au-border-w) solid var(--au-border); border-radius: var(--au-radius-sm);
      background: var(--au-card); cursor: pointer;
      transition: border-color var(--au-transition), background var(--au-transition);
    }
    .mode-card:hover { border-color: var(--au-accent2); }
    .mode-card:has(input:checked) { border-color: var(--au-accent); background: color-mix(in srgb, var(--au-accent) 12%, var(--au-card)); }
    .mode-card input { position: absolute; opacity: 0; pointer-events: none; }
    .mode-dot {
      width: var(--au-dot-size); height: var(--au-dot-size); border-radius: 50%;
      border: var(--au-border-w-strong) solid var(--au-muted);
      flex: 0 0 auto; margin-top: var(--au-switch-gap);
    }
    .mode-card:has(input:checked) .mode-dot { border-color: var(--au-accent); box-shadow: inset 0 0 0 var(--au-dot-ring) var(--au-accent); }
    .mode-card:has(input:focus-visible) { outline: var(--au-focus-ring) solid var(--au-accent); outline-offset: var(--au-focus-offset); }
    .mode-text { display: flex; flex-direction: column; gap: var(--au-sp-1); }
    .mode-name { display: inline-flex; align-items: center; gap: var(--au-sp-2); font-weight: 600; }
    .tag {
      font-size: var(--au-font-sm); font-weight: 400; color: var(--au-accent2);
      border: var(--au-border-w) solid color-mix(in srgb, var(--au-accent2) 40%, var(--au-border));
      border-radius: var(--au-radius-pill); padding: 0 var(--au-sp-2);
    }
    .mode-desc { color: var(--au-muted); font-size: var(--au-font-sm); }
    .mode-desc code { color: var(--au-accent2); }

    .interval-wrap { display: inline-flex; align-items: center; gap: var(--au-sp-2); }
    input[type="number"] {
      width: var(--au-input-w); height: var(--au-control-h); padding: 0 var(--au-sp-3);
      background: var(--au-card); color: var(--au-text);
      border: var(--au-border-w) solid var(--au-border); border-radius: var(--au-radius-sm);
      font: var(--au-font)/1 inherit;
    }
    input[type="number"]:focus-visible { outline: var(--au-focus-ring) solid var(--au-accent); outline-offset: var(--au-focus-offset-sm); }
    .unit { color: var(--au-muted); font-size: var(--au-font-sm); }

    /* ─── 操作区与状态 ─── */
    .actions {
      display: flex; align-items: center; flex-wrap: wrap; gap: var(--au-sp-2);
      padding-top: var(--au-sp-4); border-top: var(--au-border-w) solid var(--au-border);
    }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: var(--au-sp-2);
      height: var(--au-control-h); padding: 0 var(--au-sp-4);
      border-radius: var(--au-radius-sm); border: var(--au-border-w) solid var(--au-border); background: var(--au-card);
      color: var(--au-text); font: var(--au-font)/1 inherit; cursor: pointer;
      transition: border-color var(--au-transition), background var(--au-transition), opacity var(--au-transition);
    }
    .btn:hover:not(:disabled) { border-color: var(--au-accent); }
    .btn--primary { background: var(--au-accent); border-color: var(--au-accent); color: var(--au-text); }
    .btn--primary:hover:not(:disabled) { background: color-mix(in srgb, var(--au-accent) 82%, var(--au-text)); }
    .btn:disabled { opacity: .45; cursor: not-allowed; }
    .btn[hidden] { display: none; }
    .btn:focus-visible { outline: var(--au-focus-ring) solid var(--au-accent); outline-offset: var(--au-focus-offset); }
    .status { color: var(--au-muted); font-size: var(--au-font-sm); }
    .status[data-tone="ok"] { color: var(--au-ok); }
    .status[data-tone="warn"] { color: var(--au-warn); }
    .status[data-tone="error"] { color: var(--au-danger); }
    /* 长 URL（GitHub 422 报错里会带完整仓库地址）必须能换行，否则会撑破面板宽度 */
    .status, .banner > span { min-width: 0; overflow-wrap: anywhere; word-break: break-word; }

    /* 状态栏：逐行 key：value。key 统一次要色，value 按语义分色（data-kind）。
       分色只用于「让人一眼分辨信息类型」，不改变 banner 的边框/底色（那由 data-tone 决定）。 */
    .banner-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; overflow-wrap: anywhere; word-break: break-word; }
    .kv { display: flex; gap: 4px; min-width: 0; }
    .kv-k { color: var(--au-muted); flex-shrink: 0; }
    .kv-v { min-width: 0; overflow-wrap: anywhere; word-break: break-word; }
    .kv-v[data-kind="ok"]      { color: var(--au-ok); }
    .kv-v[data-kind="warn"]    { color: var(--au-warn); }
    .kv-v[data-kind="danger"]  { color: var(--au-danger); }
    .kv-v[data-kind="accent"]  { color: var(--au-accent); }
    .kv-v[data-kind="accent2"] { color: var(--au-accent2); }
    .kv-v[data-kind="muted"]   { color: var(--au-muted); }

    .banner {
      margin-top: var(--au-sp-4); padding: var(--au-sp-3);
      border: var(--au-border-w) solid var(--au-border); border-radius: var(--au-radius-sm);
      background: var(--au-card); color: var(--au-muted); font-size: var(--au-font-sm);
      display: flex; align-items: flex-start; gap: var(--au-sp-2);
    }
    .banner[data-tone="ok"] { color: var(--au-ok); border-color: color-mix(in srgb, var(--au-ok) 40%, var(--au-border)); }
    .banner[data-tone="warn"] { color: var(--au-warn); border-color: color-mix(in srgb, var(--au-warn) 40%, var(--au-border)); }
    .banner[data-tone="error"] { color: var(--au-danger); border-color: color-mix(in srgb, var(--au-danger) 40%, var(--au-border)); }
  </style>

  <!-- 图标 sprite：在 shadow root 内部（\`<use href="#i-x">\` 只认同一 root 内的 id）。
       每个实例带一份，symbol 很小、可忽略。 -->
  <svg class="icon-sprite" aria-hidden="true" focusable="false" width="0" height="0">
    <symbol id="i-refresh" viewBox="0 0 24 24"><path d="M19.2 12a7.2 7.2 0 1 1-2.2-5.1"/><path d="M19.4 4.6V8h-3.4"/></symbol>
    <symbol id="i-search" viewBox="0 0 24 24"><path d="M10.7 4.4a6.3 6.3 0 1 0 4.4 10.8l4.2 4.2"/><path d="M15.4 15.4l4.2 4.2"/></symbol>
    <symbol id="i-check" viewBox="0 0 24 24"><path d="M5.2 12.6l4.4 4.4L18.8 7.8"/></symbol>
    <symbol id="i-power" viewBox="0 0 24 24"><path d="M12 3.5v8"/><path d="M7.2 6.6a7.2 7.2 0 1 0 9.6 0"/></symbol>
    <symbol id="i-info" viewBox="0 0 24 24"><path d="M12 3.6a8.4 8.4 0 1 0 0 16.8 8.4 8.4 0 0 0 0-16.8z"/><path d="M12 10.8v5.4"/><path d="M12 7.8v.6"/></symbol>
  </svg>

  <section class="settings-section" id="autoUpdateCard">
    <header class="section-header">
      <span class="section-icon"><svg class="icon" aria-hidden="true" focusable="false"><use href="#i-refresh"></use></svg></span>
      <div class="section-title">
        <h3>自动更新</h3>
        <p>服务端代码自动更新 + 优雅重启</p>
      </div>
      <span class="badge" id="stateBadge" data-on="0"><span class="badge-dot"></span><span id="stateBadgeText">读取中…</span></span>
    </header>

    <p class="settings-hint">
      github 模式定时从 GitHub 拉取（服务端无需 <code>.git</code>）。仓库 / 分支 / 凭据属于<strong>部署配置</strong>，
      由部署方在服务端配置文件维护，本组件不提交这三项。
    </p>

    <div class="toggle-row">
      <div class="toggle-text">
        <span class="toggle-title">启用自动更新</span>
        <span class="toggle-sub">关闭后停止检测新版本，需要手动重启服务。</span>
      </div>
      <button class="switch" id="auToggle" type="button"
              role="switch" aria-checked="false" aria-label="启用自动更新" disabled></button>
    </div>

    <div class="field">
      <div class="field-label">更新模式</div>
      <div class="mode-list" role="radiogroup" aria-label="更新模式">
        <label class="mode-card">
          <input type="radio" name="auMode" value="watch" disabled />
          <span class="mode-dot" aria-hidden="true"></span>
          <span class="mode-text">
            <span class="mode-name">文件监控 <span class="tag">watch</span></span>
            <span class="mode-desc">监听服务端文件变化，检测到改动后立即优雅重启（适合本地开发）</span>
          </span>
        </label>
        <label class="mode-card">
          <input type="radio" name="auMode" value="git" disabled />
          <span class="mode-dot" aria-hidden="true"></span>
          <span class="mode-text">
            <span class="mode-name">定时 git pull <span class="tag">git</span></span>
            <span class="mode-desc">按设定间隔在服务端执行 <code>git pull</code>，要求服务端存在 <code>.git</code> 目录</span>
          </span>
        </label>
        <label class="mode-card">
          <input type="radio" name="auMode" value="github" disabled />
          <span class="mode-dot" aria-hidden="true"></span>
          <span class="mode-text">
            <span class="mode-name">从 GitHub 拉取 <span class="tag">github</span></span>
            <span class="mode-desc">按设定间隔从 GitHub 拉取代码，服务端无需 <code>.git</code>，推荐生产环境使用</span>
          </span>
        </label>
      </div>
    </div>

    <div class="field interval-field" id="intervalField">
      <div class="field-label">检查间隔</div>
      <div class="interval-wrap">
        <input type="number" id="auInterval" value="" min="30" max="86400" step="10"
               inputmode="numeric" aria-label="检查间隔（秒）" disabled />
        <span class="unit">秒</span>
      </div>
      <p class="field-hint">按服务端约定：github 模式默认 3600 秒（每次检查要打一次 GitHub API）；填写范围 30 ~ 86400 秒，超出会被纠偏。</p>
    </div>

    <div class="actions">
      <button class="btn btn--primary" id="autoUpdateSaveBtn" type="button" disabled>
        <svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-check"></use></svg>保存设置
      </button>
      <button class="btn" id="autoUpdateCheckBtn" type="button" title="立即检查 GitHub 新版本（仅 github 模式）" disabled>
        <svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-search"></use></svg>立即检查
      </button>
      <button class="btn btn--primary" id="autoUpdateApplyBtn" type="button" title="应用已检测到的新版本（先「立即检查」发现新版本才可用）" hidden>
        <svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-refresh"></use></svg>立即更新
      </button>
      <button class="btn" id="autoUpdateRestartBtn" type="button" title="立即重启（不依赖文件变更检测）" disabled>
        <svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-power"></use></svg>立即重启
      </button>
      <span class="status" id="autoUpdateStatus" role="status" aria-live="polite"></span>
    </div>

    <div class="banner" id="autoUpdateInfo" data-tone="warn">
      <svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-info"></use></svg>
      <div id="autoUpdateInfoText" class="banner-body">正在读取服务端状态…</div>
    </div>
  </section>
`;

  /** 真实时间格式化：null / 空 / 非法一律「—」，不编造日期 */
  function AU_formatTime(value) {
    if (value === null || value === undefined || value === "") return "—";
    var d = new Date(value);
    if (isNaN(d.getTime())) return "—";
    var p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
      " " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }

  function AU_formatInterval(sec) {
    var n = Number(sec);
    if (!n || n <= 0) return "—";
    if (n % 3600 === 0) return n / 3600 + " 小时";
    if (n % 60 === 0) return n / 60 + " 分钟";
    return n + " 秒";
  }

  class AU_AutoUpdateSettings extends HTMLElement {
    // base-path：接口前缀（默认 /api/auto-update）；auth-mode：same-origin（默认）| none（跨源嵌入时可关 Cookie）
    static get observedAttributes() { return ["base-path", "auth-mode"]; }

    constructor() {
      super();
      this._state = { enabled: false, mode: "", interval: 0, status: null, connected: false };
      this._busy = false;
      this._restartTimer = null;
      this._mounted = false;
    }

    get basePath() {
      var v = (this.getAttribute("base-path") || "").trim().replace(/\/+$/, "");
      return v || "/api/auto-update";
    }

    get credentialsMode() {
      return (this.getAttribute("auth-mode") || "same-origin") === "none" ? "omit" : "same-origin";
    }

    attributeChangedCallback(name) {
      if (!this._mounted) return;
      if (name === "base-path") this._loadStatus();
      if (name === "auth-mode") this._loadStatus();
    }

    /** 幂等初始化：断开再插入 / 同一节点被移动时不会重复建 Shadow DOM */
    connectedCallback() {
      if (this._mounted) return;
      var root = this.shadowRoot || this.attachShadow({ mode: "open" });
      root.appendChild(AU_TEMPLATE.content.cloneNode(true));
      this._root = root;
      this._bind(root);
      this._mounted = true;
      this._loadStatus();
    }

    /** 公开方法：重新拉一次服务端状态。
     *  为什么需要：组件在页面加载时就挂载并拉了一次 status，那时用户可能还没登录
     *  ⇒ 会显示「需要登录：请先在主站登录」。主应用在**登录成功 / 登出后**调用本方法，
     *  组件才会立刻切到真实配置，而不是停在首帧状态直到用户刷新整页。 */
    refresh() {
      if (!this._mounted) return;
      this._loadStatus();
    }

    /** 模板来自本文件内的常量：不再依赖页面里存在 <template id="au-tpl"> */
    static template() {
      return AU_TEMPLATE;
    }

    disconnectedCallback() {
      if (this._restartTimer) { clearTimeout(this._restartTimer); this._restartTimer = null; }
      if (this._applyTimer) { clearTimeout(this._applyTimer); this._applyTimer = null; }
    }

    // ─── DOM 引用（全部限定在 shadow root 内：shadow 里的 id 在 document 上查不到）───
    _bind(root) {
      this._switchBtn = root.getElementById("auToggle");
      this._badge = root.getElementById("stateBadge");
      this._badgeText = root.getElementById("stateBadgeText");
      this._modeInputs = Array.prototype.slice.call(root.querySelectorAll('input[name="auMode"]'));
      this._intervalIn = root.getElementById("auInterval");
      this._intervalField = root.getElementById("intervalField");
      this._cardEl = root.getElementById("autoUpdateCard");
      this._saveBtn = root.getElementById("autoUpdateSaveBtn");
      this._checkBtn = root.getElementById("autoUpdateCheckBtn");
      this._applyBtn = root.getElementById("autoUpdateApplyBtn");
      this._restartBtn = root.getElementById("autoUpdateRestartBtn");
      this._statusEl = root.getElementById("autoUpdateStatus");
      this._infoEl = root.getElementById("autoUpdateInfo");
      this._infoTextEl = root.getElementById("autoUpdateInfoText");

      var self = this;
      this._switchBtn.addEventListener("click", function () {
        self._state.enabled = !self._state.enabled;
        self._renderForm();
        self._renderInfo();
        self._emit("toggle", { enabled: self._state.enabled });
      });
      this._modeInputs.forEach(function (input) {
        input.addEventListener("change", function () {
          if (!input.checked) return;
          self._state.mode = input.value;
          self._intervalField.hidden = (self._state.mode === "watch");
          self._syncDisabled();
          self._renderInfo();
          self._emit("mode-change", { mode: self._state.mode });
        });
      });
      // 间隔失焦纠偏：只接受 30 ~ 86400 秒，非法/空值回落到服务端当前值（没有就用 3600）
      this._intervalIn.addEventListener("blur", function () {
        var fallback = self._state.interval > 0 ? self._state.interval : 3600;
        var n = Number(self._intervalIn.value);
        if (!isFinite(n) || n <= 0) n = fallback;
        self._intervalIn.value = Math.min(86400, Math.max(30, Math.round(n)));
      });
      this._saveBtn.addEventListener("click", function () { self._save(); });
      this._checkBtn.addEventListener("click", function () { self._check(); });
      this._applyBtn.addEventListener("click", function () { self._apply(); });
      this._restartBtn.addEventListener("click", function () { self._restart(); });
    }

    /** 向宿主派发冒泡 + 穿透 shadow 的事件（嵌进主应用时可直接 addEventListener 监听） */
    _emit(name, detail) {
      this.dispatchEvent(new CustomEvent("au:" + name, {
        bubbles: true, composed: true, detail: detail || {}
      }));
    }

    // ─── 工具 ───
    _setStatus(text, tone) {
      this._statusEl.textContent = text || "";
      if (tone) this._statusEl.setAttribute("data-tone", tone); else this._statusEl.removeAttribute("data-tone");
    }

    _setBanner(text, tone) {
      this._infoTextEl.textContent = text;
      this._infoEl.setAttribute("data-tone", tone || "warn");
    }

    /** 逐行 kv 渲染：rows = [{ key, value, kind }]，kind 决定 value 的颜色（见 .kv-v[data-kind]） */
    _setBannerRows(rows, tone) {
      var el = this._infoTextEl;
      el.textContent = "";
      (rows || []).forEach(function (row) {
        var line = document.createElement("div");
        line.className = "kv";
        var k = document.createElement("span");
        k.className = "kv-k";
        k.textContent = row.key;
        var v = document.createElement("span");
        v.className = "kv-v";
        v.setAttribute("data-kind", row.kind || "muted");
        v.textContent = String(row.value);
        line.appendChild(k);
        line.appendChild(v);
        el.appendChild(line);
      });
      this._infoEl.setAttribute("data-tone", tone || "warn");
    }

    _api(path, options) {
      var opts = Object.assign({ credentials: this.credentialsMode, headers: {} }, options || {});
      if (opts.body !== undefined) {
        opts.method = opts.method || "POST";
        opts.headers["Content-Type"] = "application/json";
        opts.body = JSON.stringify(opts.body);
      }
      return fetch(this.basePath + path, opts).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          return { status: res.status, data: data };
        });
      });
    }

    /** 401=需要登录；其它/网络错误=未连接服务端（都不假装成功） */
    _failText(err, resp) {
      if (resp && resp.status === 401) return "需要登录：请先在主站登录后再打开本页";
      if (resp && resp.data && resp.data.error) return "失败：" + resp.data.error;
      if (err) return "未连接服务端（" + (err.message || "网络错误") + "）";
      return "未连接服务端";
    }

    _markDisconnected() {
      this._badge.setAttribute("data-on", "0");
      this._badgeText.textContent = "未连接";
    }

    // ─── 渲染 ───
    _renderForm() {
      var s = this._state;
      this._switchBtn.setAttribute("aria-checked", s.enabled ? "true" : "false");
      this._badge.setAttribute("data-on", s.enabled ? "1" : "0");
      this._badgeText.textContent = s.enabled ? "已启用" : "已停用";
      this._cardEl.classList.toggle("is-off", !s.enabled);
      this._modeInputs.forEach(function (input) { input.checked = (input.value === s.mode); });
      this._intervalIn.value = s.interval || "";
      this._intervalField.hidden = (s.mode === "watch");
      this._syncDisabled();
    }

    /** 按钮禁用联动：未连接全禁；检查仅「启用 + github」可用；busy 时全禁（防重入） */
    _syncDisabled() {
      var s = this._state;
      var usable = s.connected && !this._busy;
      this._switchBtn.disabled = !usable;
      this._modeInputs.forEach(function (input) { input.disabled = !usable; });
      this._intervalIn.disabled = !usable;
      this._saveBtn.disabled = !usable;
      this._restartBtn.disabled = !usable;
      this._checkBtn.disabled = !usable || s.mode !== "github" || !s.enabled;
      this._applyBtn.disabled = !usable;
    }

    _renderInfo() {
      var s = this._state;
      var st = s.status || {};
      var lastCheck = st.lastCheck || null;
      if (!s.connected) {
        this._setBanner("未连接服务端：无法读取自动更新状态。请确认服务在运行、且本组件与接口同源。", "error");
        return;
      }
      var modeLabel = s.mode === "github" ? "GitHub 拉取" : s.mode === "git" ? "定时 git pull" : s.mode === "watch" ? "文件监控" : "未配置";
      // 逐行 kv：key 统一次要色，value 按语义分色，便于一眼分辨「状态 / 配置 / 版本 / 时间 / 结果」
      var rows = [];
      rows.push({ key: "运行状态：", value: (s.enabled ? "监控中" : "已停用") + "（mode=" + (s.mode || "—") + "，" + modeLabel + "）", kind: s.enabled ? "ok" : "muted" });
      rows.push({ key: "检查间隔：", value: AU_formatInterval(s.interval), kind: "accent" });
      rows.push({
        key: "本地版本：",
        value: AU_formatTime(st.lastCommitDate || null) + (st.lastSha ? "（sha " + String(st.lastSha).slice(0, 7) + "）" : ""),
        kind: "muted"
      });
      // 更新时间：最近一次成功更新代码的时间（与「最近检查」不同，后者只是检查动作的时间）
      if (st.lastUpdatedAt) rows.push({ key: "更新时间：", value: AU_formatTime(st.lastUpdatedAt), kind: "accent2" });
      if (lastCheck) {
        var lcKind = lastCheck.result === "error" ? "danger"
          : lastCheck.result === "latest" || lastCheck.result === "updated" ? "ok"
          : lastCheck.result === "baseline" ? "accent2"
          : lastCheck.result === "available" || lastCheck.result === "applying" ? "warn"
          : "muted";
        rows.push({
          key: "最近检查：",
          value: AU_formatTime(lastCheck.time) + " · " + (lastCheck.result || "—") +
            (lastCheck.message ? " · " + lastCheck.message : ""),
          kind: lcKind
        });
      } else {
        rows.push({ key: "最近检查：", value: "—", kind: "muted" });
      }
      // 「立即更新」按钮：仅在检测到可用新版本（available）时露出（隐藏见 .btn[hidden]）
      this._applyBtn.hidden = !(lastCheck && lastCheck.result === "available");
      if (st.restarting) rows.push({ key: "服务状态：", value: "正在重启…", kind: "warn" });
      this._setBannerRows(rows, s.enabled ? "ok" : "warn");
    }

    // ─── 数据 ───
    _loadStatus(quiet) {
      if (this._busy && !quiet) return Promise.resolve();
      var self = this;
      this._busy = true; this._syncDisabled();
      return this._api("/status", { method: "GET" }).then(function (resp) {
        if (resp.status !== 200 || !resp.data || resp.data.ok !== true) {
          self._state.connected = false;
          self._markDisconnected();
          self._setStatus(self._failText(null, resp), "error");
          self._renderInfo();
          self._busy = false; self._syncDisabled();
          self._emit("status", { ok: false, status: resp.status });
          return;
        }
        var cfg = resp.data.config || {};
        self._state.connected = true;
        self._state.enabled = !!cfg.enabled;
        self._state.mode = cfg.mode || "watch";
        self._state.interval = Number(cfg.interval) || 0;
        self._state.status = resp.data.status || {};
        self._renderForm();
        self._renderInfo();
        if (!quiet) self._setStatus("已读取服务端配置", "ok");
        self._busy = false; self._syncDisabled();
        self._emit("status", { ok: true, config: cfg, status: self._state.status });
      }).catch(function (err) {
        self._state.connected = false;
        self._markDisconnected();
        self._setStatus(self._failText(err, null), "error");
        self._renderInfo();
        self._busy = false; self._syncDisabled();
        self._emit("status", { ok: false, error: String(err && err.message || err) });
      });
    }

    _save() {
      if (this._busy) return;
      var self = this;
      this._busy = true; this._syncDisabled();
      this._setStatus("保存中…");
      var body = {
        enabled: this._state.enabled,
        mode: this._state.mode,
        interval: Number(this._intervalIn.value) || undefined
      };
      this._api("/config", { body: body }).then(function (resp) {
        if (resp.status !== 200 || !resp.data || resp.data.ok !== true) {
          self._setStatus(self._failText(null, resp), "error");
          self._busy = false; self._syncDisabled();
          self._emit("save", { ok: false, status: resp.status });
          return;
        }
        // 保存后**回读**服务端，确认落盘值与提交值一致（不靠本地变量自证）
        return self._loadStatus(true).then(function () {
          self._setStatus("已保存（服务端回读：" + (self._state.enabled ? "启用" : "停用") + "／" +
            self._state.mode + "／" + self._state.interval + "s）", "ok");
          self._emit("save", { ok: true, config: { enabled: self._state.enabled, mode: self._state.mode, interval: self._state.interval } });
        });
      }).catch(function (err) {
        self._setStatus(self._failText(err, null), "error");
        self._busy = false; self._syncDisabled();
        self._emit("save", { ok: false, error: String(err && err.message || err) });
      });
    }

    _check() {
      if (this._busy) return;
      var self = this;
      this._busy = true; this._syncDisabled();
      this._setStatus("检查中…");
      this._api("/check", { body: {} }).then(function (resp) {
        if (resp.status === 400) {
          self._setStatus("仅 github 模式支持手动检查（" + ((resp.data && resp.data.error) || "服务端拒绝") + "）", "warn");
        } else if (resp.status !== 200 || !resp.data || resp.data.ok !== true) {
          self._setStatus(self._failText(null, resp), "error");
        } else {
          var c = resp.data.check;
          if (!c) self._setStatus("检查已触发，但服务端未返回检测结果（可能刚重启）", "warn");
          else self._setStatus((c.result || "完成") + "：" + (c.message || "无 message"),
            c.result === "error" ? "error" : (c.result === "available" || c.result === "applying" ? "warn" : "ok"));
        }
        self._emit("check", { ok: resp.status === 200, result: (resp.data && resp.data.check) || null });
        self._busy = false;
        return self._loadStatus(true);
      }).catch(function (err) {
        self._setStatus(self._failText(err, null), "error");
        self._busy = false; self._syncDisabled();
        self._emit("check", { ok: false, error: String(err && err.message || err) });
      });
    }

    /** 应用已检测到的新版本（检测/更新两步的第二步）：调用 /apply，成功后 2 秒服务重启 */
    _apply() {
      if (this._busy) return;
      var self = this;
      this._busy = true; this._syncDisabled();
      this._setStatus("更新中：正在下载/应用…");
      this._api("/apply", { body: {} }).then(function (resp) {
        if (resp.status === 400) {
          self._setStatus("没有待应用的新版本（" + ((resp.data && resp.data.error) || "请先检查") + "）", "warn");
        } else if (resp.status !== 200 || !resp.data || resp.data.ok !== true) {
          self._setStatus(self._failText(null, resp), "error");
        } else {
          var c = resp.data.check;
          if (!c) self._setStatus("更新已触发，但服务端未返回结果（可能已重启）", "warn");
          else self._setStatus((c.result || "完成") + "：" + (c.message || "无 message"),
            c.result === "error" ? "error" : (c.result === "applying" ? "warn" : "ok"));
          // 成功应用后 2 秒服务重启：4 秒后回读状态（页面无需手动刷新）
          if (c && c.result === "updated") {
            self._applyTimer = setTimeout(function () {
              self._applyTimer = null;
              self._loadStatus(true);
            }, 4000);
          }
        }
        self._emit("apply", { ok: resp.status === 200, result: (resp.data && resp.data.check) || null });
        self._busy = false;
        return self._loadStatus(true);
      }).catch(function (err) {
        // 重启瞬间 fetch 可能被掐断：按「可能重启中」提示，稍后回读状态
        self._setStatus("更新中：服务端连接中断（可能在重启）…", "warn");
        self._busy = false; self._syncDisabled();
        self._emit("apply", { ok: false, error: String(err && err.message || err) });
      });
    }

    _restart() {
      if (this._busy) return;
      var self = this;
      this._busy = true; this._syncDisabled();
      this._setStatus("正在请求重启…");
      this._api("/restart", { body: {} }).then(function (resp) {
        if (resp.status !== 200 || !resp.data || resp.data.ok !== true) {
          self._setStatus(self._failText(null, resp), "error");
          self._busy = false; self._syncDisabled();
          self._emit("restart", { ok: false, status: resp.status });
          return;
        }
        self._setStatus(resp.data.message || "已请求重启", "warn");
        self._emit("restart", { ok: true, message: resp.data.message || "" });
        // 重启后服务会短暂不可达：等 4 秒再回读，把真实结果告诉用户（连不上就如实说未连接）
        self._restartTimer = setTimeout(function () {
          self._restartTimer = null;
          self._busy = false;
          self._loadStatus(true).then(function () {
            if (self._state.connected) self._setStatus("服务已重启并恢复响应", "ok");
          });
        }, 4000);
      }).catch(function (err) {
        self._setStatus(self._failText(err, null), "error");
        self._busy = false; self._syncDisabled();
        self._emit("restart", { ok: false, error: String(err && err.message || err) });
      });
    }
  }

  // 重复注册守卫：同一页两次执行本段（或热重载）时不要再 define，否则抛 NotSupportedError
  if (!customElements.get("auto-update-settings")) {
    customElements.define("auto-update-settings", AU_AutoUpdateSettings);
  }
