/* 上传流程：拖拽/选择文件 → 按登录态与当前分类决定落点 → 上传 → 刷新可见内容。
 *
 * 落点规则（三条硬约束）：
 *   1) 收藏分类不可上传（收藏是只读视图，没有对应目录）。
 *   2) 游客只能进预设「游客」分类，文件落项目本地 uploads/（重启后仍可见）。
 *   3) 登录后若正停在某个真实目录，就写进那个目录（需要重新扫描才显示）；
 *      否则落本地 uploads/。
 * 分类只从服务端下发的 state.categories 取，不写死任何默认分类名。
 *
 * 依赖方向：upload → state / util / i18n / toast / settings / data / hooks。
 *   （只用到 settings.renderUserImages 与本模块自己的 requestRebuild 出口，无环）
 */
import { state } from "./state.js";
import { t } from "./i18n.js";
import { showNotification } from "./toast.js";
import { renderUserImages } from "./settings.js";
import { loadAPIImages } from "./data.js";
import { requestRebuild } from "./hooks.js";

export async function handleFiles(files) {
  if (state.activeFilter === "favorites") {
    showNotification(t("favNoUpload") || "收藏分类不可上传", "error");
    return;
  }
  const isGuest = !state.authedUser;
  let targetCat, targetDir = "";
  if (isGuest) {
    // 游客：只能上传到预设「游客」分类，实际存储项目本地 uploads/（无 targetDir）
    targetCat = "guest";
  } else {
    // 登录后：可以上传到其他目录（若当前在真实目录，则写文件到该目录；否则存本地）
    // 分类只从配置来；拿不到就明确报错终止，不写死任何默认分类
    targetCat = state.activeFilter !== "all" && state.activeFilter !== "guest" ? state.activeFilter : (state.categories[0]?.name || "");
    if (!targetCat) {
      window.alert("请先在设置里创建分类，或先进入某个分类再上传");
      return;
    }
    if (state.activeDir) targetDir = state.activeDir;
  }
  for (const file of files) {
    if (!file.type.startsWith("image/")) continue;
    const form = new FormData();
    form.append("image", file);
    try {
      const result = await window.API.apiUpload(form, targetDir || undefined);
      if (result.targetDir) {
        // 登录上传到真实目录 → 需要重新扫描才显示（下面统一按根目录刷新）
        continue;
      }
      // 本地 uploads（游客 或 登录后无 activeDir 时）
      state.userImages.push({
        id:    result.id,
        src:   window.API.apiUrl(result.url),
        w:     600, h: 800,
        title: file.name.replace(/\.[^/.]+$/, ""),
        cat:   targetCat,
        dirId: "Uploaded",
        dirName: "Uploaded",
        size:  result.size,
      });
    } catch (e) {
      // 接口失败时退化为本地预览（至少让用户看到刚选的图，并保持原尺寸占位）
      const reader = new FileReader();
      reader.onload = ev => {
        state.userImages.push({
          src: ev.target.result, w: 600, h: 800,
          title: file.name.replace(/\.[^/.]+$/, ""),
          cat: targetCat, dirId: "Uploaded", dirName: "Uploaded",
          size: (file.size / 1024 / 1024).toFixed(1) + " MB",
        });
        renderUserImages(); requestRebuild();
      };
      reader.readAsDataURL(file);
      continue;
    }
  }
  // 如果有上传到真实目录，只刷新该目录所属的根（带 noCache 强制服务端跳过 30s 缓存）
  if (targetDir) {
    const root = state.directories
      .map(d => d.path)
      .filter(p => targetDir === p || targetDir.startsWith(p + '/'))
      .sort((a, b) => b.length - a.length)[0];
    if (root) await loadAPIImages(root, true);
  }
  renderUserImages();
  requestRebuild();
}
