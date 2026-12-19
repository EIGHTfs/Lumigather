// @ts-check
// 排序适配层：调用方只说「按什么排、什么方向」，不关心实现来自前端还是后端。
//
// 为什么需要它：项目当前约定「排序只在前端做，后端永远不处理排序」，
// 但这条约定曾经被推翻过一次（移到服务端又整体回退）。把实现收敛到这里之后，
// 将来真要换实现只改本文件，所有调用方零改动。
//
// 暴露 sortBackend()：排查时能立刻知道当前用的是哪个实现（与 image-dimensions.js
// 的 backendName 同一套思路）。
import { sortInMemory, DEFAULT_ORDER, SUPPORTED_FIELDS } from "./client.js";

/** 实现注册表：新增实现只需在这里加一项，签名保持一致 */
const strategies = {
  client: sortInMemory,
  // server: 预留 —— 后端排序需要服务端先支持 sort 参数，且必须解决 small-icu
  // 导致的中文排序退化（详见 docs/部署与运维.md）。未实现前不注册，避免假成功。
};

let currentBackend = "client";

/** 当前生效的排序实现名 */
export function sortBackend() {
  return currentBackend;
}

/** 切换实现（测试与排障用）；名字不存在直接抛错，不静默退化 */
export function setSortBackend(name) {
  if (!strategies[name]) throw new Error(`排序实现不存在: ${name}`);
  currentBackend = name;
}

/**
 * 对列表排序，返回**新数组**（不修改入参）。
 * @param {Array} items
 * @param {{field: string, order: "asc"|"desc"}} spec
 */
export function sortItems(items, spec) {
  const strategy = strategies[currentBackend];
  if (!strategy) throw new Error(`排序实现未就绪: ${currentBackend}`);
  return strategy(items, spec);
}

export { DEFAULT_ORDER, SUPPORTED_FIELDS };
