#!/usr/bin/env node
// ============================================================
// 从 shared/api-contract.json 生成 API 字段表（Markdown）。
//
// 契约是唯一事实源：本脚本只做「读契约 → 排版」，不维护任何字段清单，
// 避免文档里手抄字段与契约/实现漂移。
//
// 用法：
//   node scripts/gen-api-doc.mjs                  # 输出到 stdout
//   node scripts/gen-api-doc.mjs --out docs/x.md  # 写入文件
//   node scripts/gen-api-doc.mjs --check docs/x.md # 比对文件与生成结果，不一致退出 1（可当门禁）
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CONTRACT_PATH = path.join(ROOT, 'shared', 'api-contract.json');

function parseArgs(argv) {
  const args = { out: '', check: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') args.out = argv[++i] || '';
    else if (a === '--check') args.check = argv[++i] || '';
    else if (a === '--help' || a === '-h') args.help = true;
  }
  return args;
}

const contract = JSON.parse(fs.readFileSync(CONTRACT_PATH, 'utf8'));
const DEFS = contract.$defs || {};

function refName(ref) {
  return String(ref).replace(/^#\/\$defs\//, '');
}

/** 合并 $ref / allOf / 自身 properties（生成文档只关心字段视图） */
function merged(schema, seen = new Set()) {
  const acc = { types: [], nullable: false, props: {}, required: new Set(), additional: false, items: null, hasItems: false, enum: null };
  const walk = (node) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (node.$ref) walk(DEFS[refName(node.$ref)]);
    if (Array.isArray(node.allOf)) node.allOf.forEach(walk);
    if (node.type) (Array.isArray(node.type) ? node.type : [node.type]).forEach((t) => acc.types.push(t));
    if (node.nullable === true) acc.nullable = true;
    if (Array.isArray(node.enum) && !acc.enum) acc.enum = node.enum;
    if (node.properties) Object.assign(acc.props, node.properties);
    if (Array.isArray(node.required)) node.required.forEach((k) => acc.required.add(k));
    if (node.additionalProperties === true) acc.additional = true;
    if (node.items) {
      acc.hasItems = true;
      acc.items = node.items;
    }
  };
  walk(schema);
  return acc;
}

function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

/** 描述一个 schema 的类型短名（不展开内部字段） */
function typeLabel(schema) {
  if (!schema || typeof schema !== 'object') return '—';
  if (schema.$ref) return `→ ${refName(schema.$ref)}`;
  if (Array.isArray(schema.allOf)) return 'object（合并）';
  const t = Array.isArray(schema.type) ? schema.type.filter((x) => x !== 'null') : schema.type ? [schema.type] : [];
  const nul = schema.nullable === true || (Array.isArray(schema.type) && schema.type.includes('null'));
  let label = t.length ? t.join('|') : 'any';
  if (label === 'array' && schema.items) label = `array<${typeLabel(schema.items)}>`;
  if (label === 'object' && schema.properties) label = 'object';
  return nul ? `${label}?` : label;
}

/** 一个 schema 的字段表（单层；nested 用 typeLabel 指向 $defs） */
function fieldsTable(schema) {
  const m = merged(schema);
  const names = Object.keys(m.props);
  if (!names.length) return [];
  const rows = [
    '| 字段 | 类型 | 必填 | 说明 |',
    '|---|---|---|---|',
  ];
  for (const name of names) {
    const prop = m.props[name];
    const mm = merged(prop);
    const nullable = mm.nullable || (Array.isArray(prop.type) && prop.type.includes('null')) ? '（可 null）' : '';
    const required = m.required.has(name) ? '是' : '否';
    let desc = prop.description || '';
    if (prop.$ref) desc = desc || '';
    rows.push(`| \`${esc(name)}\` | ${esc(typeLabel(prop) + nullable)} | ${required} | ${esc(desc)} |`);
  }
  return rows;
}

function queryTable(endpoint) {
  const q = endpoint.query;
  if (!q) return [];
  const m = merged(q);
  const names = Object.keys(m.props);
  if (!names.length) return [];
  const rows = ['| 查询参数 | 类型 | 必填 | 说明 |', '|---|---|---|---|'];
  for (const name of names) {
    const prop = m.props[name];
    rows.push(`| \`${esc(name)}\` | ${esc(typeLabel(prop))} | ${m.required.has(name) ? '是' : '否'} | ${esc(prop.description || '')} |`);
  }
  return rows;
}

function bodyTable(endpoint) {
  const b = endpoint.body;
  if (!b) return [];
  const m = merged(b);
  const names = Object.keys(m.props);
  if (!names.length) {
    return [b.description ? `请求体：${esc(b.description)}` : '请求体：无字段'];
  }
  const rows = ['| 请求体字段 | 类型 | 必填 | 说明 |', '|---|---|---|---|'];
  for (const name of names) {
    const prop = m.props[name];
    rows.push(`| \`${esc(name)}\` | ${esc(typeLabel(prop))} | ${m.required.has(name) ? '是' : '否'} | ${esc(prop.description || '')} |`);
  }
  if (m.additional) rows.push('', '> 请求体允许额外字段（契约 `additionalProperties: true`），以上为已知字段。');
  return rows;
}

function responseBlock(code, schema) {
  const m = merged(schema);
  const out = [];
  const head = [`### ${code}`, '', `- 类型：\`${esc(m.types.join('|') || '—')}\``];
  if (schema.contentType !== undefined) {
    head.push(`- Content-Type：\`${esc(Array.isArray(schema.contentType) ? schema.contentType.join('` 或 `') : schema.contentType)}\``);
  }
  if (schema.$ref) head.push(`- 结构：→ \`${refName(schema.$ref)}\``);
  if (schema.description) head.push(`- 说明：${esc(schema.description)}`);
  out.push(...head, '');

  if (m.types.includes('ndjson')) {
    out.push('每行一个 JSON：', '');
    if (schema.lines) out.push(...fieldsTable(schema.lines), '');
    if (schema.headers) {
      out.push('| 响应头 | 必有 | 说明 |', '|---|---|---|');
      for (const [h, meta] of Object.entries(schema.headers)) {
        out.push(`| \`${esc(h)}\` | ${meta.required ? '是' : '否'} | ${esc(meta.description || '')} |`);
      }
      out.push('');
    }
    return out;
  }
  if (m.types.includes('binary') || m.types.includes('text') || m.types.includes('empty')) {
    return out;
  }
  if (m.types.includes('array') && m.hasItems) {
    out.push('数组元素：', '', ...fieldsTable(m.items), '');
    return out;
  }
  const rows = fieldsTable(schema);
  if (rows.length) out.push(...rows, '');
  if (m.additional) out.push('> 该对象为**开放对象**（`additionalProperties: true`）：以上是已声明的已知字段，运行时可能带用户自定义键。', '');
  return out;
}

function generate() {
  const lines = [];
  lines.push('# Lumigather API 契约（自动生成，勿手改）', '');
  lines.push('> 本文件由 `node scripts/gen-api-doc.mjs` 从 `shared/api-contract.json` 生成；改字段请改契约并重新生成，不要在这里手改。');
  lines.push(`> 契约 formatVersion：${contract.formatVersion} ｜ 端点数：${Object.keys(contract.endpoints).length}`, '');

  // 总览
  lines.push('## 端点总览', '', '| 端点 | 鉴权 | 状态码 | 说明（首句） |', '|---|---|---|---|');
  for (const [key, ep] of Object.entries(contract.endpoints)) {
    const first = String(ep.description || '').split(/[。.\n]/)[0];
    lines.push(`| \`${esc(key)}\` | ${esc(ep.auth || '')} | ${Object.keys(ep.responses || {}).join(' / ')} | ${esc(first)} |`);
  }
  lines.push('');

  // 逐端点
  for (const [key, ep] of Object.entries(contract.endpoints)) {
    lines.push(`## ${esc(key)}`, '');
    lines.push(`- 鉴权：\`${esc(ep.auth || '')}\``);
    lines.push(`- 说明：${esc(ep.description || '')}`, '');
    const q = queryTable(ep);
    if (q.length) lines.push('**查询参数**', '', ...q, '');
    const b = bodyTable(ep);
    if (b.length) lines.push('**请求体**', '', ...b, '');
    lines.push('**响应**', '');
    for (const [code, schema] of Object.entries(ep.responses || {})) {
      lines.push(...responseBlock(code, schema));
    }
    lines.push('---', '');
  }

  // 共享结构
  const defNames = Object.keys(DEFS);
  if (defNames.length) {
    lines.push('## 共享结构（$defs）', '');
    for (const name of defNames) {
      const def = DEFS[name];
      lines.push(`### ${name}`, '');
      if (def.description) lines.push(esc(def.description), '');
      lines.push(...fieldsTable(def), '');
    }
  }
  return lines.join('\n') + '\n';
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('用法: node scripts/gen-api-doc.mjs [--out <file>] [--check <file>]');
    return 0;
  }
  const out = generate();
  if (args.check) {
    let existing = '';
    try {
      existing = fs.readFileSync(path.resolve(process.cwd(), args.check), 'utf8');
    } catch (err) {
      console.error(`读不到 ${args.check}：${err.message}`);
      return 2;
    }
    if (existing !== out) {
      console.error(`✗ ${args.check} 与契约生成结果不一致 —— 请重新生成：node scripts/gen-api-doc.mjs --out ${args.check}`);
      return 1;
    }
    console.log(`✅ ${args.check} 与契约一致`);
    return 0;
  }
  if (args.out) {
    const dest = path.resolve(process.cwd(), args.out);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, out, 'utf8');
    console.log(`✅ 已生成 ${dest}（${out.length} 字节）`);
    return 0;
  }
  process.stdout.write(out);
  return 0;
}

process.exitCode = main();
