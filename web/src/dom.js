/* DOM 元素引用集中处。
 *
 * 为什么集中：脚本在 </body> 前加载，本模块求值时节点已就绪（与内联脚本同一下载时机），
 * 因此可以在模块层一次性取好引用。各模块从这里取，避免同一个 id 在多处各查一次 ——
 * 页面改 id 时只改这里一处，不会漏掉某个模块里的私有查询。
 *
 * 约束：这些引用是**常量元素句柄**，不随渲染变化；动态生成的后代节点（卡片、行容器等）
 * 仍然在使用处用 querySelector 查找。
 */
export const dom = {
  gallery: document.getElementById("gallery"),
  breadcrumb: document.getElementById("breadcrumb"),
  dirTree: document.getElementById("dirTree"),
  lightbox: document.getElementById("lightbox"),
  lbImgCur: document.getElementById("lbImgCur"),
  lbImgPrev: document.getElementById("lbImgPrev"),
  lbImgNext: document.getElementById("lbImgNext"),
  lbCarousel: document.getElementById("lbCarousel"),
  lbInfo: document.getElementById("lbInfo"),
  empty: document.getElementById("empty"),
  collapseBtn: document.getElementById("sidebarToggle"),
  app: document.querySelector(".app"),
  sidebar: document.querySelector(".sidebar"),
  drawerBackdrop: document.getElementById("drawerBackdrop"),
  searchInput: document.getElementById("search"),
  langBtn: document.getElementById("langBtn"),

  settingsPanel: document.getElementById("settingsPanel"),
  settingsBtn: document.getElementById("settingsBtn"),
  settingsLogoutBtn: document.getElementById("settingsLogout"),
  galleryTitleInput: document.getElementById("galleryTitleInput"),
  faviconInput: document.getElementById("faviconInput"),
  categoryList: document.getElementById("categoryList"),
  dirList: document.getElementById("dirList"),
  imageList: document.getElementById("imageList"),

  loginBtn: document.getElementById("loginBtn"),
  loginModal: document.getElementById("loginModal"),
  loginClose: document.getElementById("loginClose"),
  loginPassword: document.getElementById("loginPassword"),
  loginError: document.getElementById("loginError"),
  loginSubmit: document.getElementById("loginSubmit"),

  pwOldEl: document.getElementById("pwOld"),
  pwNewEl: document.getElementById("pwNew"),
  pwConfirmEl: document.getElementById("pwConfirm"),
  pwSubmitBtn: document.getElementById("pwSubmit"),
  pwErrorEl: document.getElementById("pwError"),
  pwOkEl: document.getElementById("pwOk"),

  uploadBtn: document.getElementById("uploadBtn"),
  fileInput: document.getElementById("fileInput"),
};
