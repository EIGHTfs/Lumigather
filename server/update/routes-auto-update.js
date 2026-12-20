// ============================================================
// 路由：自动更新（/api/auto-update）——框架层·通用
// 自动更新配置在独立 JSON 文件（见 ./auto-update-config.js），不放站点 config.json。
// 端点：GET status / POST config / POST check / POST restart
// ============================================================
"use strict";

const { readAutoUpdateConfig, writeAutoUpdateConfig } = require("./auto-update-config.js");

module.exports = function register(api) {
  const { route, sendJson, readBody, autoUpdate } = api;

  /**
   * 对外配置视图：剥离 githubToken（明文 PAT 永不回传），只以 hasGithubToken 布尔告知是否已配 token。
   * GET status 的 config 与 POST config 的 autoUpdate 共用同一形态 —— 避免出现「一个端点脱敏、
   * 另一个把内部对象原样回显」的不一致（多个端点各自拼字段就会这样漂移）。
   */
  function publicAutoUpdate(raw) {
    const config = Object.assign({}, raw && typeof raw === "object" ? raw : {});
    const hasGithubToken = !!config.githubToken;
    delete config.githubToken;
    config.hasGithubToken = hasGithubToken;
    return config;
  }

  // GET /api/auto-update/status
  route("GET", "/api/auto-update/status", (req, res) => {
    const status = autoUpdate.getStatus();
    return sendJson(res, 200, {
      ok: true,
      config: publicAutoUpdate(readAutoUpdateConfig()),
      status: status
    });
  });

  // POST /api/auto-update/config
  // { enabled, mode, interval } —— github 模式的仓库/分支/Token 不在前端设置，
  // 只存独立配置 JSON 文件；本端点不接收也不覆盖这三个字段。
  route("POST", "/api/auto-update/config", async (req, res) => {
    const body = await readBody(req);
    const cur = readAutoUpdateConfig();

    const next = {
      enabled: body.enabled !== undefined ? !!body.enabled : cur.enabled,
      mode: body.mode || cur.mode || "watch",
      // 缺省 3600 秒（1 小时）：github 模式每次检查要打一次 GitHub API，而多数项目每天推送不足 3 次
      interval: body.interval ? parseInt(body.interval, 10) : (cur.interval || 3600)
    };
    // github 模式字段仅从配置文件继承（前端不提交，也不允许通过 body 覆盖）
    for (const k of ["githubRepo", "githubBranch", "githubToken"]) {
      if (cur[k] !== undefined) next[k] = cur[k];
    }

    writeAutoUpdateConfig(next);

    // 重新启停监控
    autoUpdate.stop();
    autoUpdate.start(next, async () => {
      // 重启回调：保存当前任务状态（已 pause 的任务下次启动自动恢复）
      console.log("[auto-update] 重启回调：任务状态已保存");
    }, (msg) => {
      console.log("[auto-update] " + msg);
    });

    return sendJson(res, 200, { ok: true, autoUpdate: publicAutoUpdate(next) });
  });

  // POST /api/auto-update/check
  // 手动触发一次 github 模式检查（不等定时轮询），等待完成后返回检查结果
  route("POST", "/api/auto-update/check", async (req, res) => {
    const au = readAutoUpdateConfig();
    if (!au.enabled || au.mode !== "github") {
      return sendJson(res, 400, { ok: false, error: "仅 github 模式支持手动检查" });
    }
    const before = autoUpdate.getStatus().lastCheck || null;
    autoUpdate.checkGitHubUpdate(au);
    // 轮询等待检查完成（网络/下载/应用可能超过 10 秒；检测到新版本时 checkGitHubUpdate 会先写
    // applying 中间态，路由即可返回「正在下载/应用」）。此处最多等 30 秒，拿不到结果再如实返回 null。
    let result = null;
    for (let i = 0; i < 150; i++) {
      await new Promise((r) => setTimeout(r, 200));
      const now = autoUpdate.getStatus().lastCheck || null;
      if (now && now !== before && now.time !== (before && before.time)) { result = now; break; }
      // 若进程已重启（lastCheck 内存态清空），退出等待
      if (autoUpdate.getStatus().restarting && now === null) break;
    }
    return sendJson(res, 200, { ok: true, check: result });
  });

  // POST /api/auto-update/restart
  // 手动触发重启（不依赖文件变更检测）
  route("POST", "/api/auto-update/restart", async (req, res) => {
    autoUpdate.scheduleRestart();
    return sendJson(res, 200, { ok: true, message: "2 秒后重启" });
  });
};
