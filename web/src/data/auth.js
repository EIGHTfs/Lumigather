// @ts-check
/* 登录态：状态查询、按钮可见性、登录弹窗与登出。
 *
 * 界面规则（按登录态三态切换，别改成"都显示"）：
 *   未设密码 → 不显示 🔒，⚙ 设置直接可用；
 *   已登录   → 只显示 ⚙（登出入口移到设置面板内）；
 *   游客     → 只显示 🔒，⚙ 隐藏。
 *
 * 依赖方向：auth → state / dom / toast / i18n / favorites / hooks。
 *   登录成功后要刷新设置面板，但设置模块会反过来引用本模块的 updateAuthUI ——
 *   直接互相 import 会成环，所以走 hooks.requestRenderSettings() 出口。
 */
import { state } from "../core/state.js";
import { dom } from "../core/dom.js";
import { showNotification } from "../core/toast.js";
import { t } from "../core/i18n.js";
import { icon } from "../core/util.js";
import { loadFavorites } from "./favorites.js";
import { requestRenderSettings } from "../core/hooks.js";

export async function refreshAuth() {
  try {
    const s = await window.API.apiAuthStatus();
    state.authed = !!s.authed;
    state.passwordSet = !!s.passwordSet;
  } catch (e) {
    state.authed = false; state.passwordSet = false;
  }
  updateAuthUI();
}

/** 已设密码 → 让密码组件补出「当前密码」格（改密需验旧）；未设 → 首次设置只填新密码。
 *  文案与按钮语义由组件自己按 i18n 决定，这里只同步这一个状态位。 */
export function syncPasswordUI() {
  const component = dom.passwordSettings;
  if (!component) return;
  if (state.passwordSet) component.setAttribute("has-password", "");
  else component.removeAttribute("has-password");
}

export function updateAuthUI() {
  if (!dom.loginBtn || !dom.settingsBtn) return;
  if (!state.passwordSet) {
    // 未设密码：无需登录，设置直接可用，不显锁
    dom.loginBtn.style.display = "none";
    dom.settingsBtn.style.display = "inline-block";
  } else if (state.authed) {
    // 已登录：只显 ⚙ 设置，不显 🔒/🔓（logout 移到设置面板内）
    dom.loginBtn.style.display = "none";
    dom.settingsBtn.style.display = "inline-block";
  } else {
    // 游客：只显 🔒 登录，不显 ⚙ 设置
    dom.loginBtn.style.display = "inline-block";
    dom.loginBtn.innerHTML = icon("lock");
    dom.loginBtn.title = t("login");
    dom.settingsBtn.style.display = "none";
  }
  // 设置面板内的 logout 按钮
  if (dom.settingsLogoutBtn) {
    dom.settingsLogoutBtn.style.display = (state.passwordSet && state.authed) ? "block" : "none";
  }
  syncPasswordUI();
}

export function openLoginModal() {
  if (!dom.loginModal) return;
  dom.loginModal.classList.add("open");
  dom.loginError.style.display = "none";
  dom.loginPassword.value = "";
  setTimeout(() => dom.loginPassword.focus(), 50);
}

export function closeLoginModal() {
  if (dom.loginModal) dom.loginModal.classList.remove("open");
}

export async function doLogin() {
  const pw = dom.loginPassword.value || "";
  const r = await window.API.apiLogin(pw);
  if (r && r.ok) {
    state.authed = true;
    state.authedUser = true;            // 登录后立即可收藏（只设 authed 会让收藏按钮仍报未登录）
    closeLoginModal();
    updateAuthUI();
    showNotification(t("loginSuccess") || "登录成功", "success");
    // 登录后自动打开设置
    dom.settingsPanel.classList.add("open");
    requestRenderSettings();
    loadFavorites();                    // 刷新收藏状态（authedUser / 收藏列表）
    refreshAutoUpdateSettings();        // 自动更新组件挂载时还没登录，登录后要让它重拉一次状态
  } else {
    dom.loginError.style.display = "block";
  }
}

/** 通知设置面板里的 <auto-update-settings> 重新拉状态。
 *  组件是在页面加载时挂载的，那时用户可能还没登录 ⇒ 会停在「需要登录」；
 *  登录/登出后调用它的公开 refresh()，无需整页刷新。 */
function refreshAutoUpdateSettings() {
  const el = /** @type {{ refresh?: () => void } | null} */ (document.querySelector("auto-update-settings"));
  if (el && typeof el.refresh === "function") el.refresh();
}

export async function doLogout() {
  await window.API.apiLogout();
  state.authed = false;
  state.authedUser = false;
  state.favoriteImages = [];
  state.favoriteSrcs = new Set();
  updateAuthUI();
  dom.settingsPanel.classList.remove("open");
  refreshAutoUpdateSettings();          // 登出后也要重拉：否则组件还显示登录态的配置
  showNotification(t("logoutSuccess") || "已退出登录", "success");
}
