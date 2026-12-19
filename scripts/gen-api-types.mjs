#!/usr/bin/env node
// ============================================================
// 从 shared/api-contract.json 生成 shared/api-types.d.ts（TS 类型声明）。
//
// 契约是唯一事实源：本脚本只把契约里的 JSON Schema 子集翻译成 TypeScript 类型，
// 不手写字段清单（避免「契约改了类型没跟上」的漂移）。
//
// 用法：
//   node scripts/gen-api-types.mjs                      # 写入 shared/api-types.d.ts
//   node scripts/gen-api-types.mjs --out <file>         # 写到别处
//   node scripts/gen-api-types.mjs --stdout             # 打印到 stdout
//   node scripts/gen-api-types.mjs --check              # 只比对，不一致退出 1（可当门禁）
//
// 类型命名：
//   - $defs 用契约原名（ImageItem / Favorite / PublicConfig …）
//   - 每个端点的 200 JSON 响应 → Api<Method><Path>Response（如 ApiGetStatusResponse）
//     · ndjson 端点（/api/search）→ SearchEntryLine[]（逐行解析后的数组，不是 JSON 数组响应）
//     · 二进制 / 纯文本 / 空响应不生成类型（它们不是对象；请求方自己读 .arrayBuffer()/.text()）
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CONTRACT_PATH = path.join(ROOT, 'shared', 'api-contract.json');
const DEFAULT_OUT = path.join(ROOT, 'shared', 'api-types.d.ts');

const contract = JSON.parse(fs.readFileSync(CONTRACT_PATH, 'utf8'));
const DEFS = contract.$defs || {};

function indent(text, pad) {
  return text
    .split('\n')
    .map((l) => (l ? pad + l : l))
    .join('\n');
}

function docComment(description, pad = '') {
  if (!description) return '';
  const safe = String(description).replace(/\*\//g, '* /').replace(/\r?\n/g, ' ');
  return `${pad}/** ${safe} */\n`;
}

/** 字面量枚举 → TS 联合（字符串加引号；true/false/数字原样） */
function enumType(values) {
  return values
    .map((v) => {
      if (typeof v === 'string') return JSON.stringify(v);
      if (typeof v === 'number' || typeof v === 'boolean') return String(v);
      return 'unknown';
    })
    .join(' | ');
}

/**
 * schema → TS 类型文本。
 * 支持契约里用到的子集：$ref、allOf、type（字符串或数组）、nullable、enum、properties、required、
 * additionalProperties、items。
 */
function tsType(schema, pad = '') {
  if (!schema || typeof schema !== 'object') return 'unknown';
  const parts = [];
  let nullable = schema.nullable === true;
  let core = null;

  if (schema.$ref || Array.isArray(schema.allOf)) {
    // 组合：$ref / allOf 与同级 properties 求交（如 POST /api/lumigather 200 = PublicConfig & { ok, brand }）
    const parts = [];
    if (schema.$ref) parts.push(String(schema.$ref).replace(/^#\/\$defs\//, ''));
    if (Array.isArray(schema.allOf)) schema.allOf.forEach((s) => parts.push(tsType(s, pad)));
    const own = Object.assign({}, schema);
    delete own.$ref;
    delete own.allOf;
    delete own.nullable;
    delete own.description;
    delete own.type;
    if (own.properties && Object.keys(own.properties).length) parts.push(objectLiteral(mergeObjectShape(own), pad));
    core = parts.join(' & ');
  }

  const types = schema.type ? (Array.isArray(schema.type) ? schema.type : [schema.type]) : [];
  if (types.includes('null')) nullable = true;

  if (!core) {
    if (Array.isArray(schema.enum) && schema.enum.length) {
      core = enumType(schema.enum);
    } else if (types.length) {
      const nonNull = types.filter((t) => t !== 'null');
      if (nonNull.length === 0) return 'null';
      core = nonNull
        .map((t) => {
          if (t === 'string' || t === 'number' || t === 'boolean') return t;
          if (t === 'null') return 'null';
          if (t === 'array') {
            const item = schema.items ? tsType(schema.items, pad) : 'unknown';
            return /[|&]/.test(item) ? `(${item})[]` : `${item}[]`;
          }
          if (t === 'object') {
            // $ref / allOf 之外的内联对象
            const m = mergeObjectShape(schema);
            return objectLiteral(m, pad);
          }
          return 'unknown';
        })
        .join(' | ');
    } else if (schema.properties || schema.properties === undefined && schema.additionalProperties) {
      core = objectLiteral(mergeObjectShape(schema), pad);
    } else {
      core = 'unknown';
    }
  }

  if (core == null) core = 'unknown';
  parts.push(core);
  if (nullable) parts.push('null');
  return parts.join(' | ');
}

/** 收集对象字段（$ref / allOf 展开后） */
function mergeObjectShape(schema, seen = new Set()) {
  const acc = { props: {}, required: new Set(), additional: false };
  const walk = (node) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (node.$ref) walk(DEFS[String(node.$ref).replace(/^#\/\$defs\//, '')]);
    if (Array.isArray(node.allOf)) node.allOf.forEach(walk);
    if (node.properties) Object.assign(acc.props, node.properties);
    if (Array.isArray(node.required)) node.required.forEach((k) => acc.required.add(k));
    if (node.additionalProperties === true) acc.additional = true;
  };
  walk(schema);
  return acc;
}

function objectLiteral(shape, pad = '') {
  const names = Object.keys(shape.props);
  const lines = [];
  const inner = pad + '  ';
  for (const name of names) {
    const prop = shape.props[name] || {};
    const key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : JSON.stringify(name);
    const optional = shape.required.has(name) ? '' : '?';
    const propDoc = prop.description ? `${inner}/** ${String(prop.description).replace(/\*\//g, '* /').replace(/\r?\n/g, ' ')} */\n` : '';
    lines.push(`${propDoc}${inner}${key}${optional}: ${tsType(prop, inner)};`);
  }
  if (shape.additional) lines.push(`${inner}[key: string]: unknown;`);
  if (!lines.length) return 'Record<string, unknown>';
  return `{\n${lines.join('\n')}\n${pad}}`;
}

function pascal(segment) {
  return segment
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('');
}

/** GET /api/zip/scan → ApiGetZipScanResponse */
function endpointTypeName(key) {
  const space = key.indexOf(' ');
  const method = key.slice(0, space);
  const p = key.slice(space + 1);
  const segs = p.replace(/^\/api\/?/, '').split('/').filter(Boolean).map(pascal);
  return `Api${pascal(method.toLowerCase())}${segs.join('')}Response`;
}

function generate() {
  const lines = [];
  lines.push('/* eslint-disable */');
  lines.push('// ============================================================');
  lines.push('// ⚠️ 自动生成，勿手改：node scripts/gen-api-types.mjs');
  lines.push('// 来源：shared/api-contract.json（契约是唯一事实源；改字段请改契约再重新生成）');
  lines.push('// 本文件是 TS 声明（无运行时代码），供 // @ts-check 的 JS 通过 JSDoc import("../shared/api-types") 引用。');
  lines.push('// ============================================================');
  lines.push('');

  // ─── $defs ───
  lines.push('// ─── 共享结构（$defs） ───');
  lines.push('');
  for (const [name, def] of Object.entries(DEFS)) {
    if (def.description) lines.push(docComment(def.description).trimEnd());
    const isPlainInterface =
      def.type === 'object' && def.properties && !def.$ref && !Array.isArray(def.allOf) && !Array.isArray(def.enum) && def.nullable !== true;
    if (isPlainInterface) {
      const shape = mergeObjectShape(def);
      lines.push(`export interface ${name} ${objectLiteral(shape, '')}`);
    } else {
      lines.push(`export type ${name} = ${tsType(def, '')};`);
    }
    lines.push('');
  }

  // ─── 端点 200 响应 ───
  lines.push('// ─── 端点 200 响应 ───');
  lines.push('');
  let count = 0;
  for (const [key, ep] of Object.entries(contract.endpoints || {})) {
    const resp = ep.responses && ep.responses['200'];
    if (!resp) continue;
    const typeName = endpointTypeName(key);
    if (resp.type === 'ndjson') {
      const lineType = resp.lines ? tsType(resp.lines, '') : 'unknown';
      lines.push(`/** ${key} → 200：ndjson 文本，逐行 JSON.parse 后为 ${lineType}[]（响应本身不是 JSON 数组） */`);
      lines.push(`export type ${typeName} = ${lineType}[];`);
      lines.push('');
      count += 1;
      continue;
    }
    if (resp.type === 'binary' || resp.type === 'text' || resp.type === 'empty') continue; // 非 JSON，无对象类型可生成
    lines.push(`/** ${key} → 200 */`);
    lines.push(`export type ${typeName} = ${tsType(resp, '')};`);
    lines.push('');
    count += 1;
  }

  lines.push(`// 以上：$defs ${Object.keys(DEFS).length} 个 + 端点 200 响应 ${count} 个`);
  lines.push('');
  return lines.join('\n');
}

function parseArgs(argv) {
  const out = { out: '', stdout: false, check: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--stdout') out.stdout = true;
    else if (a === '--check') out.check = true;
    else if (a === '--out') out.out = argv[++i] || '';
    else if (a === '--help' || a === '-h') out.help = true;
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('用法: node scripts/gen-api-types.mjs [--stdout] [--out <file>] [--check]');
    return 0;
  }
  const content = generate();
  if (args.stdout) {
    process.stdout.write(content);
    return 0;
  }
  const dest = args.out ? path.resolve(process.cwd(), args.out) : DEFAULT_OUT;
  if (args.check) {
    let existing = '';
    try {
      existing = fs.readFileSync(dest, 'utf8');
    } catch (err) {
      console.error(`读不到 ${dest}：${err.message}`);
      return 2;
    }
    if (existing !== content) {
      console.error(`✗ ${path.relative(process.cwd(), dest)} 与契约生成结果不一致 —— 请重新生成：node scripts/gen-api-types.mjs`);
      return 1;
    }
    console.log(`✅ ${path.relative(process.cwd(), dest)} 与契约一致`);
    return 0;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content, 'utf8');
  console.log(`✅ 已生成 ${path.relative(process.cwd(), dest)}（${content.length} 字符）`);
  return 0;
}

process.exitCode = main();
