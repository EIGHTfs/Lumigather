// @ts-check
/* 顶部轻提示（toast）。
 *
 * 为什么单独成模块：几乎每个业务流程都要给一句反馈（加载中/已保存/失败），
 * 把它放在任何业务模块里都会让其他模块为了提示而依赖那个模块。
 *
 * 约束：toast 节点**懒创建**（首次提示时才插进 body），因此页面初始 DOM 里没有 #toast；
 * 定时器只保留最后一个，连续提示不会互相覆盖关闭时机。
 */
let toastTimer = null;

export function showNotification(msg, type = "info") {
  let toast = document.getElementById("toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.className = "toast show " + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}
