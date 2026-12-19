// @ts-check
// 内存排序实现（当前唯一实现）。
//
// 字段名与数据属性不是一一对应（对外叫 time，数据里是 mtime），所以统一走 accessor 取值，
// 比较和判空共用同一个取值器 —— 否则判空拿不到值会把所有项都当成缺失，排序静默失效。
//
// 比较规则：主键按 field + order，**平局始终按名称升序**（与既有行为一致：
// 「数量降序、同数量按名称升序」），方向只作用于主键，不影响 tie-break。
//
// 中文名称用 Intl.Collator("zh-CN")：浏览器自带完整 ICU，拼音序正常。
// 注意：这个实现只在浏览器里成立 —— 服务端 Node 可能是 small-icu，
// zh-CN collation 会静默退化成码点序，所以服务端排序不是「换个地方跑同一段代码」。

const collator = new Intl.Collator("zh-CN");

/** 字段名 → 取值器：字段名对外稳定，底层属性名可以不同 */
const FIELD_ACCESSORS = {
  name: (item) => item.name,
  count: (item) => item.count,
  time: (item) => item.mtime,
};

/** 各字段的默认方向：沿用既有行为（名称升序、数量降序、时间降序） */
export const DEFAULT_ORDER = { name: "asc", count: "desc", time: "desc" };

export const SUPPORTED_FIELDS = Object.keys(FIELD_ACCESSORS);

/** 缺失值判定：null / undefined / NaN 一律视为缺失 */
function isMissing(value) {
  return value === null || value === undefined || Number.isNaN(value);
}

/** 主键比较器：全部按「升序」语义写，方向由 sortInMemory 统一施加 */
const PRIMARY_COMPARATORS = {
  name: (a, b) => collator.compare(a.name, b.name),
  count: (a, b) => a.count - b.count,
  time: (a, b) => a.mtime - b.mtime,
};

export function sortInMemory(items, spec) {
  const field = spec && spec.field;
  const order = spec && spec.order === "desc" ? "desc" : "asc";
  const accessor = FIELD_ACCESSORS[field];
  const primary = PRIMARY_COMPARATORS[field];
  if (!accessor || !primary) throw new Error(`未知排序字段: ${field}`);
  const direction = order === "desc" ? -1 : 1;

  return [...items].sort((a, b) => {
    // 缺失值恒排末尾，与方向无关：
    // 若把缺失当成 0/-1 参与比较，升序时它们会跑到最前面，用户会以为数据乱了。
    const aMissing = isMissing(accessor(a));
    const bMissing = isMissing(accessor(b));
    if (aMissing || bMissing) {
      if (aMissing && bMissing) return collator.compare(a.name, b.name);
      return aMissing ? 1 : -1;
    }
    const delta = direction * primary(a, b);
    return delta !== 0 ? delta : collator.compare(a.name, b.name);
  });
}
