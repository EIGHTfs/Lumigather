// 网页端全局声明（手写，非生成）：web/api-client.js 挂在 window 上的 API 对象与常量。
//
// 响应类型来自契约生成的 ../shared/api-types.d.ts（改字段先在 shared/api-contract.json 改，再
// `node scripts/gen-api-types.mjs` 重新生成）。
//
// 本文件无 import/export 语句 → 是全局声明脚本，interface Window 直接与 DOM 库的 Window 合并；
// 类型引用用 import("../shared/api-types") 的 type query（不会把本文件变成模块）。

interface Window {
  /** web/api-client.js 暴露的 API 对象（调用方：web/src/* 与各 Web Component） */
  API: {
    apiGet(path: string): Promise<any>;
    apiPost(path: string, body?: any): Promise<any>;
    apiDelete(path: string, body?: any): Promise<any>;
    /** multipart 上传；带 targetDir = 登录后上传到真实目录，不带 = 游客写 uploads/ */
    apiUpload(formData: FormData, targetDir?: string): Promise<import('../shared/api-types').ApiPostUploadResponse>;
    isAPIAvailable(): Promise<boolean>;
    /** 相对地址原样返回（同源），绝对 http(s) 也原样返回 */
    apiUrl(p: string): string;
    apiAuthStatus(): Promise<ApiAuthStatus>;
    apiLogin(password: string): Promise<{
      ok: boolean;
      status: number;
      data: import('../shared/api-types').ApiPostLoginResponse | null;
    }>;
    apiLogout(): Promise<void>;
  };
  API_ROOT: string;
  API_BASE: string;
  API_AVAILABLE: boolean;
  /** FS 根（main.js 取 /api/lumigather 后写入，旧脚本/内联读它） */
  __LUMIGATHER_FS_ROOT: string;
  /** 每行图片数的服务端下发值（main.js 写入；取不到时 20） */
  __LUMIGATHER_IMAGES_PER_ROW: number;
}

/**
 * apiAuthStatus() 的返回值 —— 客户端投影，不是 /api/status 原响应：
 * 原响应 readAuthStatus 取出 authed / needsAuth / needsSetup，这里改叫 passwordSet。
 */
interface ApiAuthStatus {
  /** 登录态只看它（服务端按 session 判定）；不可用 !needsAuth 推导 */
  authed: boolean;
  /** 服务端 needsAuth：只表示「密码已设置」，≠ 已登录 */
  passwordSet: boolean;
  needsSetup: boolean;
}
