'use strict';
// ============================================================
// P0 API 契约门禁（task-111）
//
// 契约 = shared/api-contract.json 是唯一事实源；本文件用**真实 handler** 逐个端点打一遍，
// 断言：①观察到的状态码在契约里声明过；②真实响应键 ⊆ 契约键集合（未声明字段即失败）；
// ③required 字段都在；④类型/枚举匹配；⑤可空字段为 null 不炸。
//
// 隔离：数据根/会话/黑名单/收藏文件全部换到临时沙箱，不碰项目真实配置与数据；
// 不联网、不起服务、零依赖。
// ============================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable, Writable } = require('node:stream');

const ROOT = path.join(__dirname, '..');

// ─── 沙箱准备：必须在 require 服务端模块之前设好 env ───
// （lib/config.js 在 require 时就把 CONFIG 定死为 <数据根>/server/config.json）
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'lumigather-contract-'));
const IMG_DIR = path.join(sandbox, 'imgs');
const BLOCKED_DIR = path.join(sandbox, 'blocked');
fs.mkdirSync(path.join(IMG_DIR, 'sub'), { recursive: true });
fs.mkdirSync(path.join(IMG_DIR, 'empty-dir'), { recursive: true });
fs.mkdirSync(BLOCKED_DIR, { recursive: true });

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
fs.writeFileSync(path.join(IMG_DIR, 'a.png'), PNG);
fs.writeFileSync(path.join(IMG_DIR, 'sub', 'b.png'), PNG);

process.env.LUMIGATHER_DATA_DIR = sandbox;
// 黑名单换成沙箱内目录：403 分支可确定复现，且不依赖系统路径（默认黑名单含 /tmp 会挡住沙箱）
process.env.LUMIGATHER_BLACKLIST_DIRS = BLOCKED_DIR;
// 自动更新配置已独立成文件（server/update/auto-update-config.json）：测试指向沙箱，不碰真实文件
const AU_CONFIG_FILE = path.join(sandbox, 'update', 'auto-update-config.json');
process.env.AUTO_UPDATE_CONFIG_FILE = AU_CONFIG_FILE;
delete process.env.LUMIGATHER_FS_ROOT;
delete process.env.LUMIGATHER_FS_ROOTS;

const CONFIG_FILE = path.join(sandbox, 'server', 'config.json');
fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
fs.writeFileSync(
  CONFIG_FILE,
  JSON.stringify(
    {
      title: '契约门禁',
      categories: [{ name: 'c1', label: 'C1', color: '#7c5cfc' }],
      directories: [{ path: IMG_DIR, category: 'c1' }],
    },
    null,
    2
  ),
  'utf8'
);

// ─── 契约与真实模块 ───
const contract = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'api-contract.json'), 'utf8'));
const { jsonRes } = require(path.join(ROOT, 'server', 'lib', 'util.js'));
const browse = require(path.join(ROOT, 'server', 'routes', 'browse.js'));
const archive = require(path.join(ROOT, 'server', 'routes', 'archive.js'));
const lumigather = require(path.join(ROOT, 'server', 'routes', 'lumigather.js'));
const upload = require(path.join(ROOT, 'server', 'routes', 'upload.js'));
const favorites = require(path.join(ROOT, 'server', 'routes', 'favorites.js'));
const authRoutesAdapter = require(path.join(ROOT, 'server', 'routes', 'auth.js'));
const searchRoute = require(path.join(ROOT, 'server', 'routes', 'search.js'));
const hostRoute = require(path.join(ROOT, 'server', 'routes', 'host.js'));
const autoUpdateAdapter = require(path.join(ROOT, 'server', 'routes', 'auto-update.js'));
const autoUpdate = require(path.join(ROOT, 'server', 'update', 'index.js'));
const { auth, createConfig } = require(path.join(ROOT, 'server', 'infra', 'index.js'));
const configSchema = JSON.parse(fs.readFileSync(path.join(ROOT, 'server', 'config.schema.json'), 'utf8'));

auth.init({ sessionFile: path.join(sandbox, 'sessions.json'), cookieName: 'session' });
const cfg = createConfig({ configFile: CONFIG_FILE, schema: configSchema });
const authTable = authRoutesAdapter.init({ cfg });
const auTable = autoUpdateAdapter.init({ cfg });

// ─── 契约校验器（JSON Schema 子集） ───
// 只实现契约里用到的关键字：$ref、allOf、type、enum、nullable、properties、required、additionalProperties、items

function schemaByRef(ref) {
  const name = String(ref).replace(/^#\/\$defs\//, '');
  const target = contract.$defs && contract.$defs[name];
  assert.ok(target, `契约 $ref 指向不存在的定义：${ref}`);
  return target;
}

/** 展开 $ref / allOf，返回该 schema 的有效约束（对象字段合并；required 取并集） */
function describeSchema(schema) {
  const acc = {
    types: [],
    nullable: false,
    enums: [],
    props: {},
    required: new Set(),
    additional: false,
    hasItems: false,
    items: null,
  };
  const walk = (node, guard = new Set()) => {
    if (!node || typeof node !== 'object' || guard.has(node)) return;
    guard.add(node);
    if (node.$ref) walk(schemaByRef(node.$ref), guard);
    if (Array.isArray(node.allOf)) node.allOf.forEach((sub) => walk(sub, guard));
    if (node.type) (Array.isArray(node.type) ? node.type : [node.type]).forEach((tp) => acc.types.push(tp));
    if (node.nullable === true) acc.nullable = true;
    if (Array.isArray(node.enum)) acc.enums.push(node.enum);
    if (node.properties && typeof node.properties === 'object') Object.assign(acc.props, node.properties);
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

function jsonTypeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value; // string | number | boolean | object | undefined
}

/** 递归校验：把发现的问题都收集进 errors（不抛，便于一次看全） */
function checkValue(schema, value, at, errors) {
  if (!schema || typeof schema !== 'object') return;
  const desc = describeSchema(schema);
  const types = desc.types.length ? [...new Set(desc.types)] : null;
  const allowNull = desc.nullable || (types && types.includes('null'));

  if (value === null) {
    if (!allowNull) errors.push(`${at}: 值为 null，但契约未声明 nullable`);
    return;
  }
  if (types) {
    const actual = jsonTypeOf(value);
    if (!types.includes(actual)) {
      errors.push(`${at}: 类型不符（期望 ${types.join('|')}，实际 ${actual}）`);
      return;
    }
  }
  if (desc.enums.length && !desc.enums.some((list) => list.includes(value))) {
    errors.push(`${at}: 值 ${JSON.stringify(value)} 不在 enum ${JSON.stringify(desc.enums[0])}`);
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of Object.keys(value)) {
      if (Object.prototype.hasOwnProperty.call(desc.props, key)) {
        checkValue(desc.props[key], value[key], `${at}.${key}`, errors);
      } else if (!desc.additional) {
        errors.push(`${at}: 响应含契约未声明的字段 "${key}"（真实响应键必须 ⊆ 契约键集合）`);
      }
    }
    for (const key of desc.required) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) errors.push(`${at}: 缺 required 字段 "${key}"`);
    }
    return;
  }
  if (Array.isArray(value) && desc.hasItems) {
    value.forEach((item, idx) => checkValue(desc.items, item, `${at}[${idx}]`, errors));
  }
}

// ─── 假 req / res（res 是真 Writable：二进制 handler 走 fs.createReadStream().pipe(res)） ───
function makeRes() {
  const chunks = [];
  let resolveEnded;
  const res = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.from(chunk));
      callback();
    },
  });
  res.statusCode = 0;
  res.headers = {};
  res.ended = new Promise((resolve) => {
    resolveEnded = resolve;
  });
  res.writeHead = function (code, headers) {
    this.statusCode = code;
    if (headers) Object.assign(this.headers, headers);
  };
  res.setHeader = function (name, value) {
    this.headers[String(name).toLowerCase()] = value;
  };
  res.getHeader = function (name) {
    return this.headers[String(name).toLowerCase()];
  };
  let finished = false;
  const nativeEnd = res.end.bind(res);
  res.end = function (chunk, encoding, callback) {
    if (typeof chunk === 'function') {
      callback = chunk;
      chunk = undefined;
      encoding = undefined;
    } else if (typeof encoding === 'function') {
      callback = encoding;
      encoding = undefined;
    }
    if (chunk !== undefined && chunk !== null) {
      chunks.push(
        Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), typeof encoding === 'string' ? encoding : 'utf8')
      );
    }
    res.body = Buffer.concat(chunks);
    if (!finished) {
      finished = true;
      resolveEnded();
    }
    if (typeof callback === 'function') nativeEnd(callback);
    else nativeEnd();
    return res;
  };
  return res;
}

/** 取响应头（大小写不敏感：writeHead 保留原键名，setHeader 存小写） */
function headerOf(res, name) {
  const want = String(name).toLowerCase();
  const key = Object.keys(res.headers || {}).find((k) => k.toLowerCase() === want);
  return key === undefined ? undefined : res.headers[key];
}

/** 等 handler 真正结束响应（二进制 pipe 是异步的）；超时判失败而不是挂死 */
function waitEnded(res, ms = 5000) {
  return Promise.race([
    res.ended,
    new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error(`handler 未结束响应（${ms}ms 超时）`)), ms);
      if (timer.unref) timer.unref();
    }),
  ]);
}

function makeReq(method, opts = {}) {
  const req = {
    method,
    headers: Object.assign({}, opts.headers || {}),
    socket: { localPort: opts.localPort || 8081 },
  };
  if (opts.body !== undefined) req.body = opts.body; // readJsonBody 优先用 req.body
  if (method === 'POST') req._bodyCache = opts.body !== undefined ? opts.body : {}; // readBody 读它
  return req;
}

/** 调路由表（createRoute 生成的 routeHandler，签名 (req,res,url,ctx)） */
async function callTableRoute(table, method, pathname, ctx, opts = {}) {
  const res = makeRes();
  const req = makeReq(method, opts);
  const matched = await table(req, res, { pathname, query: opts.query || {} }, ctx);
  assert.equal(matched, true, `路由表未匹配 ${method} ${pathname}`);
  await waitEnded(res);
  return res;
}

/** 调 auth 路由表（publicOnly=true 走 .public） */
function callAuthTable(publicOnly, method, pathname, opts = {}) {
  const table = publicOnly ? authTable.public : authTable;
  return callTableRoute(table, method, pathname, { cfg, auth }, opts);
}

/** 模拟 app.js 的 requireAuth（未登录写 401 {error:"unauthorized",needsLogin:true} 并返回 false） */
function requireAuthStub(allow) {
  return (req, res) => {
    if (allow) return true;
    jsonRes(res, 401, { error: 'unauthorized', needsLogin: true });
    return false;
  };
}

/** 调业务 handler：业务 handler 的签名全是 (第一参数, res, ...其余) */
function callHandler(fn, firstArg, tail = []) {
  const res = makeRes();
  let result;
  try {
    result = fn(firstArg, res, ...tail);
  } catch (err) {
    return Promise.reject(err);
  }
  return Promise.resolve(result).then(() => waitEnded(res)).then(() => res);
}

// ─── 契约断言 ───
const exercised = new Set();

/** Content-Type 匹配：字符串精确比较；以 * 结尾按前缀；数组任选其一 */
function ctMatches(declared, actual) {
  const wanted = Array.isArray(declared) ? declared : [declared];
  const ct = String(actual === undefined ? '' : actual);
  return wanted.some((pattern) => (pattern.endsWith('*') ? ct.startsWith(pattern.slice(0, -1)) : ct === pattern));
}

/** 校验一次真实响应，并记录「端点 + 状态码」已被门禁打到 */
function expectContract(endpointKey, res) {
  const ep = contract.endpoints[endpointKey];
  assert.ok(ep, `契约里没有端点：${endpointKey}`);
  const status = res.statusCode;
  assert.ok(status >= 200 && status < 600, `${endpointKey}: handler 未写响应状态码`);
  const statusText = String(status);
  const responseSchema = ep.responses && ep.responses[statusText];
  assert.ok(
    responseSchema,
    `${endpointKey} 返回了契约未声明的状态码 ${status}（契约已声明：${Object.keys(ep.responses || {}).join(', ')}）`
  );
  const typeList = describeSchema(responseSchema).types;
  const contentType = headerOf(res, 'content-type');

  // ndjson：逐行按 lines schema 校验 + 校验声明过的响应头
  if (typeList.includes('ndjson')) {
    if (responseSchema.contentType !== undefined) {
      assert.ok(
        ctMatches(responseSchema.contentType, contentType),
        `${endpointKey}: Content-Type 期望 ${responseSchema.contentType} 实际 ${contentType}`
      );
    }
    const raw = res.body ? res.body.toString('utf8') : '';
    const lines = raw.split('\n').filter((l) => l.trim());
    const errors = [];
    lines.forEach((line, idx) => {
      let record;
      try {
        record = JSON.parse(line);
      } catch (_) {
        errors.push(`行[${idx}]: 不是 JSON → ${line.slice(0, 80)}`);
        return;
      }
      checkValue(responseSchema.lines, record, `${endpointKey} 行[${idx}]`, errors);
    });
    const declaredHeaders = responseSchema.headers || {};
    for (const [name, meta] of Object.entries(declaredHeaders)) {
      if (meta.required && headerOf(res, name) === undefined) errors.push(`缺响应头 ${name}`);
    }
    const declaredLower = new Set(Object.keys(declaredHeaders).map((k) => k.toLowerCase()));
    for (const key of Object.keys(res.headers || {})) {
      const lower = key.toLowerCase();
      if (lower.startsWith('x-search-') && !declaredLower.has(lower)) errors.push(`响应含契约未声明的头 "${key}"`);
    }
    const uniqueErrors = [...new Set(errors)];
    assert.deepEqual(uniqueErrors, [], `${endpointKey} → ${status} 响应与契约不符：\n  - ` + uniqueErrors.join('\n  - '));
    exercised.add(`${endpointKey} ${statusText}`);
    return lines.map((line) => JSON.parse(line));
  }

  // binary / text / empty：只校验状态码已声明 + Content-Type（契约声明了才比）；empty 还要求无 body
  if (typeList.includes('binary') || typeList.includes('text') || typeList.includes('empty')) {
    if (responseSchema.contentType !== undefined) {
      assert.ok(
        ctMatches(responseSchema.contentType, contentType),
        `${endpointKey} ${status}: Content-Type 期望 ${JSON.stringify(responseSchema.contentType)} 实际 ${JSON.stringify(contentType)}`
      );
    }
    if (typeList.includes('empty')) {
      assert.equal(res.body.length, 0, `${endpointKey} ${status}: 声明空响应体，实际 ${res.body.length} 字节`);
    }
    exercised.add(`${endpointKey} ${statusText}`);
    return res.body;
  }

  let body;
  try {
    body = JSON.parse(res.body ? res.body.toString('utf8') : '');
  } catch (_) {
    assert.fail(`${endpointKey} ${status}: 响应不是 JSON → ${String(res.body).slice(0, 120)}`);
  }
  const errors = [];
  checkValue(responseSchema, body, `${endpointKey} ${status}`, errors);
  const uniqueErrors = [...new Set(errors)];
  assert.deepEqual(uniqueErrors, [], `${endpointKey} → ${status} 响应与契约不符：\n  - ` + uniqueErrors.join('\n  - '));
  exercised.add(`${endpointKey} ${statusText}`);
  return body;
}

// ─── 极简 stored-zip 构造（给 /api/zip/scan 造真压缩包，避免依赖系统 zip 命令） ───
function crc32(buf) {
  const table = crc32.table || (crc32.table = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })());
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function buildStoredZip(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 8); // method = stored
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    locals.push(lh, nameBuf, data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 10); // method stored
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);

    offset += 30 + nameBuf.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

// ─── 收藏文件重定向：FAV_FILE 写死在 server/favorites.json（不随数据根走） ───
// 门禁不去碰项目真实收藏数据：调用收藏 handler 期间把对它的读写临时指到沙箱文件。
const FAV_REAL = path.join(ROOT, 'server', 'favorites.json');
const FAV_SANDBOX = path.join(sandbox, 'favorites.json');

async function withFavoritesSandbox(fn) {
  const orig = { readFileSync: fs.readFileSync, writeFileSync: fs.writeFileSync, existsSync: fs.existsSync };
  const map = (p) => (p === FAV_REAL ? FAV_SANDBOX : p);
  fs.readFileSync = function (p, ...rest) {
    return orig.readFileSync.call(fs, map(p), ...rest);
  };
  fs.writeFileSync = function (p, ...rest) {
    return orig.writeFileSync.call(fs, map(p), ...rest);
  };
  fs.existsSync = function (p) {
    return orig.existsSync.call(fs, map(p));
  };
  try {
    return await fn();
  } finally {
    fs.readFileSync = orig.readFileSync;
    fs.writeFileSync = orig.writeFileSync;
    fs.existsSync = orig.existsSync;
  }
}

// ─── 契约自检 ───
test('契约文件自检：P0 端点齐全 + 每条响应有结构', () => {
  const REQUIRED_P0 = [
    'GET /api/status',
    'POST /api/login',
    'POST /api/logout',
    'POST /api/change-password',
    'GET /api/lumigather',
    'POST /api/lumigather',
    'GET /api/images',
    'GET /api/directories',
    'GET /api/uploaded',
    'POST /api/upload',
    'GET /api/favorites',
    'POST /api/favorites',
    'DELETE /api/favorites',
    'GET /api/zip/scan',
  ];
  for (const key of REQUIRED_P0) {
    assert.ok(contract.endpoints[key], `契约缺 P0 端点：${key}`);
    const ep = contract.endpoints[key];
    assert.equal(ep.method + ' ' + ep.path, key, `端点键与 method/path 不一致：${key}`);
    assert.ok(ep.description && ep.description.length > 10, `${key} 缺 description`);
    const codes = Object.keys(ep.responses || {});
    assert.ok(codes.includes('200'), `${key} 缺 200 响应声明`);
    for (const code of codes) assert.ok(ep.responses[code], `${key} ${code} 响应声明为空`);
  }
  // $ref 全部可解析、声明的响应结构有 type
  for (const [key, ep] of Object.entries(contract.endpoints)) {
    for (const [code, schema] of Object.entries(ep.responses)) {
      const desc = describeSchema(schema);
      assert.ok(desc.types.length > 0, `${key} ${code} 缺 type`);
    }
  }
});

// ─── 真实 handler 门禁 ───
test('真实 handler 响应符合契约（P0 端点逐项）', async (t) => {
  let loginToken = '';

  await t.test('GET /api/status：未设密码 / 设密码后未登录 / 带 Bearer 已登录（port 来自 socket）', async () => {
    // 1) 初始：未设密码
    let res = await callAuthTable(true, 'GET', '/api/status', { localPort: 43210 });
    let body = expectContract('GET /api/status', res);
    assert.equal(body.ok, true);
    assert.equal(body.needsSetup, true);
    assert.equal(body.needsAuth, false);
    assert.equal(body.authed, false);
    assert.equal(body.port, 43210, 'port 必须取本次请求的 socket.localPort（不是配置值）');

    // 2) 未设密码时登录 → 直接放行（noPassword 分支）
    res = await callAuthTable(true, 'POST', '/api/login', { body: { password: 'whatever' } });
    body = expectContract('POST /api/login', res);
    assert.equal(body.noPassword, true);
    assert.equal(typeof body.token, 'string');
    assert.equal(body.cookieName, 'session');

    // 3) 首次设密码（无需旧密码）
    res = await callAuthTable(false, 'POST', '/api/change-password', { body: { password: 'gate-pass' } });
    expectContract('POST /api/change-password', res);

    // 4) 设密码后：needsSetup=false needsAuth=true；未带会话 ⇒ authed=false
    res = await callAuthTable(true, 'GET', '/api/status');
    body = expectContract('GET /api/status', res);
    assert.equal(body.needsSetup, false);
    assert.equal(body.needsAuth, true);
    assert.equal(body.authed, false, 'needsAuth=true ≠ 已登录；authed 才是登录态');

    // 5) 带未设密码时签发的会话 ⇒ authed=true（设密码不撤销已有会话）
    res = await callAuthTable(true, 'POST', '/api/login', { body: { password: 'gate-pass' } });
    body = expectContract('POST /api/login', res);
    const earlyToken = body.token;
    res = await callAuthTable(true, 'GET', '/api/status', { headers: { authorization: 'Bearer ' + earlyToken } });
    body = expectContract('GET /api/status', res);
    assert.equal(body.authed, true);
  });

  await t.test('POST /api/login：错误密码 401 / 正确密码 200（带 token）', async () => {
    let res = await callAuthTable(true, 'POST', '/api/login', { body: { password: 'wrong-password' } });
    let body = expectContract('POST /api/login', res);
    assert.equal(res.statusCode, 401);
    assert.equal(body.ok, false);

    res = await callAuthTable(true, 'POST', '/api/login', { body: { password: 'gate-pass', remember: true } });
    body = expectContract('POST /api/login', res);
    assert.equal(res.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(typeof body.token, 'string');
    assert.equal(body.cookieName, 'session');
    assert.ok(!('noPassword' in body), '已设密码时不应带 noPassword');
    assert.ok(!('message' in body));
    loginToken = body.token;

    // 带 token 的 status：authed=true（证明 authed 由 session 判定）
    res = await callAuthTable(true, 'GET', '/api/status', { headers: { authorization: 'Bearer ' + loginToken } });
    body = expectContract('GET /api/status', res);
    assert.equal(body.authed, true);
  });

  await t.test('POST /api/change-password：400 太短 / 403 旧密码错 / 200 改密成功', async () => {
    let res = await callAuthTable(false, 'POST', '/api/change-password', { body: { password: 'abc' } });
    let body = expectContract('POST /api/change-password', res);
    assert.equal(res.statusCode, 400);
    assert.equal(body.ok, false);

    res = await callAuthTable(false, 'POST', '/api/change-password', {
      body: { password: 'gate-pass-2', oldPassword: 'wrong-old' },
    });
    body = expectContract('POST /api/change-password', res);
    assert.equal(res.statusCode, 403);
    assert.equal(body.ok, false);

    res = await callAuthTable(false, 'POST', '/api/change-password', {
      body: { password: 'gate-pass-2', oldPassword: 'gate-pass' },
    });
    body = expectContract('POST /api/change-password', res);
    assert.equal(res.statusCode, 200);
    assert.equal(body.ok, true);
  });

  await t.test('POST /api/logout：200，且原 token 立即失效', async () => {
    let res = await callAuthTable(true, 'POST', '/api/logout', { headers: { authorization: 'Bearer ' + loginToken } });
    let body = expectContract('POST /api/logout', res);
    assert.equal(body.ok, true);

    res = await callAuthTable(true, 'GET', '/api/status', { headers: { authorization: 'Bearer ' + loginToken } });
    body = expectContract('GET /api/status', res);
    assert.equal(body.authed, false, '登出后旧 token 必须失效');

    // 用新密码重新登录，供后续写接口用
    res = await callAuthTable(true, 'POST', '/api/login', { body: { password: 'gate-pass-2' } });
    body = expectContract('POST /api/login', res);
    loginToken = body.token;
  });

  await t.test('GET /api/lumigather：PublicConfig + brand，凭据已剥离', async () => {
    const res = await callHandler(lumigather.apiGetConfig, makeReq('GET'), [{}]);
    const body = expectContract('GET /api/lumigather', res);
    assert.equal(body.title, '契约门禁');
    assert.ok(Array.isArray(body.categories) && body.categories.length === 1);
    assert.ok(Array.isArray(body.directories) && body.directories.length === 1);
    assert.equal(typeof body.brand.title, 'string');
    assert.ok(!('passwordHash' in body) && !('passwordSalt' in body), '响应不得含密码哈希');
  });

  await t.test('POST /api/lumigather：未登录 401 / 登录后 200（只认 6 字段白名单）', async () => {
    const body0 = {
      title: '契约门禁-改',
      categories: [{ name: 'c1', label: 'C1' }],
      directories: [{ path: IMG_DIR, category: 'c1' }],
    };

    let res = await callHandler(lumigather.apiPostConfig, makeReq('POST', { body: body0 }), [
      { requireAuth: requireAuthStub(false) },
    ]);
    let out = expectContract('POST /api/lumigather', res);
    assert.equal(res.statusCode, 401);
    assert.equal(out.ok, undefined);

    res = await callHandler(
      lumigather.apiPostConfig,
      makeReq('POST', { body: Object.assign({}, body0, { notWhitelisted: 'should be ignored' }) }),
      [{ requireAuth: requireAuthStub(true) }]
    );
    out = expectContract('POST /api/lumigather', res);
    assert.equal(res.statusCode, 200);
    assert.equal(out.ok, true);
    assert.equal(out.title, '契约门禁-改');
    assert.ok(!('notWhitelisted' in out), 'POST 只认 6 个字段白名单，未知字段不应被写入/回显');

    // 还原标题，给后续端点用
    res = await callHandler(lumigather.apiPostConfig, makeReq('POST', { body: body0 }), [
      { requireAuth: requireAuthStub(true) },
    ]);
    expectContract('POST /api/lumigather', res);
  });

  await t.test('GET /api/directories：200（列子目录）与 403（黑名单）', async () => {
    const res = await callHandler(browse.apiDirectories, { root: IMG_DIR }, [{ authed: false }]);
    const body = expectContract('GET /api/directories', res);
    assert.equal(res.statusCode, 200);
    assert.equal(body.root, IMG_DIR);
    // 夹具里除了有图的 sub，还有一个无图的 empty-dir：目录列表是 readdir 全目录，两者都要列出
    assert.deepEqual([...body.items].sort(), ['empty-dir', 'sub']);
    assert.equal(body.clamped, false);
    assert.equal(body.canUp, true);

    const res403 = await callHandler(browse.apiDirectories, { root: BLOCKED_DIR }, [{ authed: false }]);
    const body403 = expectContract('GET /api/directories', res403);
    assert.equal(res403.statusCode, 403);
    assert.equal(body403.error, 'blocked-by-blacklist');
  });

  await t.test('GET /api/dir：无递归缓存也带子目录统计（与缓存路径同源）与未配置目录 200 空结果', async () => {
    // 先于 /api/images 的递归请求调用 —— 这是「冷启动」场景。
    // 以前这里走「无递归缓存 → 单层扫描」，子目录统计是占位值（count=-1 / mtime=0 / hasSub=true），
    // 界面表现为「刚启动文件夹只有名字、没有张数和日期」；现在改走按需索引补全 → 统计直接可用。
    const res = await callHandler(browse.apiDir, { root: IMG_DIR, path: '' }, []);
    const body = expectContract('GET /api/dir', res);
    assert.equal(res.statusCode, 200);
    assert.equal(body.path, '');
    const sub = body.subdirs.find((d) => d.name === 'sub');
    assert.ok(sub, '未找到 sub 子目录');
    assert.equal(sub.count, 1, '无递归缓存时也应有真实张数（sub 下 b.png）');
    assert.ok(sub.mtime > 0, '无递归缓存时也应有真实 mtime');
    assert.equal(sub.hasSub, false, 'sub 只有直图、无更深子目录');
    assert.equal(body.images.length, 1, '当前层应有 a.png 一张');

    // subdirs 与网页端 dirs 同口径：从递归 images 反推（只列有图的目录）→ 无图的 empty-dir 不列。
    // 关键：冷缓存（按需索引）与命中缓存两条路径走同一反推，列表与统计恒定
    // （之前冷缓存 readdir 全列、热缓存 images 反推，同一层会随缓存状态时多时少）。
    const names = body.subdirs.map((d) => d.name).sort();
    assert.deepEqual(names, ['sub'], '无图目录不列出（与网页端 dirs 同口径）');

    // 第二次请求命中缓存 → 列表与统计必须与第一次完全一致（不会再出现「时多时少」）
    const resAgain = await callHandler(browse.apiDir, { root: IMG_DIR, path: '' }, []);
    const bodyAgain = expectContract('GET /api/dir', resAgain);
    assert.deepEqual(
      bodyAgain.subdirs.map((d) => [d.name, d.count, d.hasSub]),
      body.subdirs.map((d) => [d.name, d.count, d.hasSub]),
      '冷/热缓存两次的 subdirs 列表与统计必须一致'
    );

    // 未配置目录（越出配置根）：200 空结果 + unconfigured
    const res2 = await callHandler(browse.apiDir, { root: IMG_DIR, path: '..' }, []);
    const body2 = expectContract('GET /api/dir', res2);
    assert.equal(res2.statusCode, 200);
    assert.equal(body2.unconfigured, true);
    assert.deepEqual(body2.subdirs, []);
    assert.deepEqual(body2.images, []);
  });

  await t.test('GET /api/images：递归 / 非递归 / 未配置 / 黑名单 403', async () => {
    // 递归：带 dirs 目录树
    let res = await callHandler(browse.apiImages, { root: IMG_DIR, path: '', recursive: 'true' }, []);
    let body = expectContract('GET /api/images', res);
    assert.equal(body.count, 2, 'a.png + sub/b.png');
    assert.equal(body.returned, 2);
    assert.equal(body.images.length, 2);
    assert.ok(body.dirs.some((d) => d.name === 'sub'), '递归结果应带 dirs 目录树');
    body.images.forEach((im) => {
      assert.equal(im.path.startsWith(IMG_DIR), true);
      assert.ok(im.url.startsWith('/api/media?file='));
    });

    // 非递归：本层 1 张；条目无 width/height（契约里它们是可选字段）
    res = await callHandler(browse.apiImages, { root: IMG_DIR, path: '', recursive: 'false' }, []);
    body = expectContract('GET /api/images', res);
    assert.equal(body.count, 1);
    assert.equal(body.images.length, 1);
    assert.ok(!('width' in body.images[0]), '非递归分支条目不带 width/height');

    // 未配置目录：200 + unconfigured
    res = await callHandler(browse.apiImages, { root: IMG_DIR, path: '..' }, []);
    body = expectContract('GET /api/images', res);
    assert.equal(res.statusCode, 200);
    assert.equal(body.unconfigured, true);
    assert.equal(body.count, 0);
    assert.deepEqual(body.images, []);

    // 黑名单：403
    res = await callHandler(browse.apiImages, { root: BLOCKED_DIR }, []);
    body = expectContract('GET /api/images', res);
    assert.equal(res.statusCode, 403);
    assert.equal(body.error, 'blocked-by-blacklist');
  });

  await t.test('POST /api/upload：游客上传 / 带 targetDir 需登录 / 目录无效 400 / 无文件 400', async () => {
    const boundary = '----gate-boundary-1';
    function multipartReq(filename, dataBuf) {
      const head = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
        'utf8'
      );
      const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
      const req = Readable.from([Buffer.concat([head, dataBuf, tail])]);
      req.method = 'POST';
      req.headers = { 'content-type': 'multipart/form-data; boundary=' + boundary };
      return req;
    }

    // 游客（无 targetDir）：写入数据根 uploads/
    let res = await callHandler(
      upload.apiUpload,
      multipartReq('guest.png', PNG),
      [{ query: {} }, {}]
    );
    let body = expectContract('POST /api/upload', res);
    assert.equal(res.statusCode, 200);
    assert.equal(body.name, 'guest.png');
    assert.ok(!('targetDir' in body));

    // 游客上传一张「坏图」：后面 /api/uploaded 校验 width/height 为 null（可空字段 null 不炸）
    res = await callHandler(upload.apiUpload, multipartReq('bad.png', Buffer.from('not an image at all')), [
      { query: {} },
      {},
    ]);
    body = expectContract('POST /api/upload', res);
    assert.equal(body.name, 'bad.png');

    // 带 targetDir：未登录 401（upload.js 自己实现 requireAuth：读 ctx.cfg 且有密码时校验会话，先于 multipart 解析）
    res = await callHandler(
      upload.apiUpload,
      { method: 'POST', headers: {} },
      [{ query: { targetDir: IMG_DIR } }, { cfg }]
    );
    body = expectContract('POST /api/upload', res);
    assert.equal(res.statusCode, 401);
    assert.equal(body.needsLogin, true);

    // 带 targetDir + 已登录（带 Bearer 会话）：成功（写入真实目标目录）
    const withTarget = multipartReq('target.png', PNG);
    withTarget.headers.authorization = 'Bearer ' + loginToken;
    res = await callHandler(upload.apiUpload, withTarget, [{ query: { targetDir: IMG_DIR } }, { cfg }]);
    body = expectContract('POST /api/upload', res);
    assert.equal(res.statusCode, 200);
    assert.equal(body.targetDir, IMG_DIR);

    // targetDir 不存在：400
    const noSuch = multipartReq('x.png', PNG);
    noSuch.headers.authorization = 'Bearer ' + loginToken;
    res = await callHandler(upload.apiUpload, noSuch, [
      { query: { targetDir: path.join(sandbox, 'no-such-dir') } },
      { cfg },
    ]);
    body = expectContract('POST /api/upload', res);
    assert.equal(res.statusCode, 400);

    // 无文件字段（filename 为空）→ 400 「No file」
    const emptyHead = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename=""\r\nContent-Type: application/octet-stream\r\n\r\n\r\n--${boundary}--\r\n`,
      'utf8'
    );
    const emptyReq = Readable.from([emptyHead]);
    emptyReq.method = 'POST';
    emptyReq.headers = { 'content-type': 'multipart/form-data; boundary=' + boundary };
    res = await callHandler(upload.apiUpload, emptyReq, [{ query: {} }, {}]);
    expectContract('POST /api/upload', res);
    assert.equal(res.statusCode, 400);
  });

  await t.test('GET /api/uploaded：数组条目齐全，坏图 width/height 为 null', async () => {
    const res = await callHandler(upload.apiUploaded, makeReq('GET'), []);
    const body = expectContract('GET /api/uploaded', res);
    assert.equal(res.statusCode, 200);
    assert.ok(body.length >= 2, '至少包含 guest.png 与 bad.png');
    // 存盘名带时间戳前缀（<ts>-bad.png），name 是存盘名而非原始文件名
    const bad = body.find((it) => it.name.endsWith('-bad.png'));
    assert.ok(bad, '应列出 bad.png');
    assert.equal(bad.width, null, '坏图宽应为 null（可空字段 null 不炸）');
    assert.equal(bad.height, null);
    assert.equal(bad.cat, 'guest');
    assert.equal(bad.dirId, 'Uploaded');
  });

  await t.test('收藏 GET/POST/DELETE：400 无 src / 200 添加 / alreadyExists / 200 删除 / 401 未登录', async () => {
    await withFavoritesSandbox(async () => {
      // 空列表
      let res = await callHandler(favorites.apiGetFavorites, makeReq('GET'), []);
      let body = expectContract('GET /api/favorites', res);
      assert.deepEqual(body, []);

      // 未登录 POST → 401
      res = await callHandler(favorites.apiPostFavorite, makeReq('POST', { body: { src: '/api/media?file=x' } }), [
        { requireAuth: requireAuthStub(false) },
      ]);
      expectContract('POST /api/favorites', res);
      assert.equal(res.statusCode, 401);

      // 无 src → 400
      res = await callHandler(favorites.apiPostFavorite, makeReq('POST', { body: {} }), [
        { requireAuth: requireAuthStub(true) },
      ]);
      body = expectContract('POST /api/favorites', res);
      assert.equal(res.statusCode, 400);

      // 正常添加（src 用完整 URL，服务端规范化成相对路径）
      const src = '/api/media?file=' + encodeURIComponent(path.join(IMG_DIR, 'a.png'));
      res = await callHandler(
        favorites.apiPostFavorite,
        makeReq('POST', {
          body: {
            src: 'http://example.com' + src,
            name: 'a.png',
            title: 'A',
            cat: 'c1',
            dir: 'imgs',
            size: '1 KB',
            root: IMG_DIR,
          },
        }),
        [{ requireAuth: requireAuthStub(true) }]
      );
      body = expectContract('POST /api/favorites', res);
      assert.equal(res.statusCode, 200);
      assert.equal(body.ok, true);
      assert.equal(body.favorites.length, 1);
      assert.equal(body.favorites[0].src, src, 'src 必须被规范化成 pathname+search');

      // 再添加同一 src（换个写法）→ alreadyExists
      res = await callHandler(favorites.apiPostFavorite, makeReq('POST', { body: { src: src } }), [
        { requireAuth: requireAuthStub(true) },
      ]);
      body = expectContract('POST /api/favorites', res);
      assert.equal(body.alreadyExists, true);
      assert.equal(body.favorites.length, 1);

      // GET 列表：补尺寸（width/height 来自本地文件）
      res = await callHandler(favorites.apiGetFavorites, makeReq('GET'), []);
      body = expectContract('GET /api/favorites', res);
      assert.equal(body.length, 1);
      assert.equal(typeof body[0].addedAt, 'number');
      assert.equal(body[0].width, 1);
      assert.equal(body[0].height, 1);

      // 未登录 DELETE → 401；无 src → 400
      res = await callHandler(favorites.apiDeleteFavorite, makeReq('DELETE', { body: { src } }), [
        { requireAuth: requireAuthStub(false) },
      ]);
      expectContract('DELETE /api/favorites', res);
      assert.equal(res.statusCode, 401);

      res = await callHandler(favorites.apiDeleteFavorite, makeReq('DELETE', { body: {} }), [
        { requireAuth: requireAuthStub(true) },
      ]);
      body = expectContract('DELETE /api/favorites', res);
      assert.equal(res.statusCode, 400);

      // 正常删除（src 传完整 URL，同样要规范化才删得掉）
      res = await callHandler(favorites.apiDeleteFavorite, makeReq('DELETE', { body: { src: 'http://example.com' + src } }), [
        { requireAuth: requireAuthStub(true) },
      ]);
      body = expectContract('DELETE /api/favorites', res);
      assert.equal(res.statusCode, 200);
      assert.deepEqual(body.favorites, []);

      // 删完为空
      res = await callHandler(favorites.apiGetFavorites, makeReq('GET'), []);
      body = expectContract('GET /api/favorites', res);
      assert.deepEqual(body, []);
    });
  });

  await t.test('GET /api/zip/scan：200（含 ini → hasIni/speed/gifUrl；无 ini → null）/ 400 不存在 / 403 越界', async () => {
    const frame = (n) => ({ name: `frame0${n}.png`, data: PNG });

    // 1) 含 ini 的包：hasIni=true、speed=0.5、帧数≥3 ⇒ gifUrl 非空
    const zipWithIni = buildStoredZip([
      frame(1),
      frame(2),
      frame(3),
      { name: 'mod.ini', data: Buffer.from('[Constants]\nglobal persist $speed = 0.5\n', 'utf8') },
    ]);
    fs.writeFileSync(path.join(IMG_DIR, 'mod_pack.zip'), zipWithIni);

    // 2) 纯图包：hasIni=false、speed=null、gifUrl=null（可空字段 null 不炸）
    const zipPlain = buildStoredZip([
      { name: 'x1.png', data: PNG },
      { name: 'y2.png', data: PNG },
    ]);
    fs.writeFileSync(path.join(IMG_DIR, 'plain.zip'), zipPlain);

    let res = await callHandler(archive.apiZipScan, { dir: IMG_DIR }, []);
    let body = expectContract('GET /api/zip/scan', res);
    assert.equal(res.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(body.zips.length, 2);

    const withIni = body.zips.find((z) => z.name === 'mod_pack.zip');
    assert.ok(withIni, '应扫到 mod_pack.zip');
    assert.equal(withIni.hasIni, true);
    assert.equal(withIni.speed, 0.5);
    assert.equal(typeof withIni.gifUrl, 'string', '帧数≥3 时服务端应给 gifUrl');
    assert.ok(withIni.gifUrl.startsWith('/api/zip/gif?path='));
    assert.equal(withIni.images.length, 3);

    const plain = body.zips.find((z) => z.name === 'plain.zip');
    assert.ok(plain, '应扫到 plain.zip');
    assert.equal(plain.hasIni, false);
    assert.equal(plain.speed, null);
    assert.equal(plain.gifUrl, null);
    assert.equal(plain.images.length, 2);

    // 不存在目录 → 400
    res = await callHandler(archive.apiZipScan, { dir: path.join(sandbox, 'nope') }, []);
    body = expectContract('GET /api/zip/scan', res);
    assert.equal(res.statusCode, 400);
    assert.equal(body.ok, false);

    // 越界（不在允许根内）→ 403
    res = await callHandler(archive.apiZipScan, { dir: BLOCKED_DIR }, []);
    body = expectContract('GET /api/zip/scan', res);
    assert.equal(res.statusCode, 403);
    assert.equal(body.ok, false);
  });

  await t.test('GET /api/search：ndjson 行结构 + 响应头（命中 / limit / 空 q / roots 未知）', async () => {
    // 索引已由前面的 /api/images 递归请求落盘（c1：imgs 与 imgs/sub 两个目录条目）
    let res = await callHandler(searchRoute.apiSearch, { q: 'a.png' }, []);
    let lines = expectContract('GET /api/search', res);
    assert.equal(res.statusCode, 200);
    assert.equal(lines.length, 1, '只有 imgs 这个条目含 a.png');
    assert.equal(headerOf(res, 'X-Search-Matched'), '1');
    assert.equal(headerOf(res, 'X-Search-Returned'), '1');
    assert.equal(headerOf(res, 'X-Search-Unknown-Roots'), undefined);
    assert.ok(lines[0].k && Array.isArray(lines[0].items), '每行是目录条目原结构');
    assert.ok(lines[0].dir.startsWith(IMG_DIR));

    // limit 作用在去重之后：命中 2 条，只回 1 条，Matched 不回缩
    res = await callHandler(searchRoute.apiSearch, { q: '.png', limit: '1' }, []);
    lines = expectContract('GET /api/search', res);
    assert.equal(lines.length, 1);
    assert.equal(headerOf(res, 'X-Search-Returned'), '1');
    assert.equal(headerOf(res, 'X-Search-Matched'), '2', '索引 2 个目录条目都含 .png');

    // 空关键词：直接 200 空 body、0/0
    res = await callHandler(searchRoute.apiSearch, { q: '   ' }, []);
    lines = expectContract('GET /api/search', res);
    assert.equal(lines.length, 0);
    assert.equal(headerOf(res, 'X-Search-Matched'), '0');
    assert.equal(headerOf(res, 'X-Search-Returned'), '0');

    // roots 指向未知仓库：无命中 + X-Search-Unknown-Roots 回显
    res = await callHandler(searchRoute.apiSearch, { q: 'a.png', roots: 'nope' }, []);
    lines = expectContract('GET /api/search', res);
    assert.equal(lines.length, 0);
    assert.equal(headerOf(res, 'X-Search-Unknown-Roots'), 'nope');
  });

  await t.test('GET /api/media：200 图片字节 + Content-Type / 304 / 404 / 403 越界', async () => {
    const file = path.join(IMG_DIR, 'a.png');
    let res = await callHandler(browse.apiMedia, { file }, [{}]);
    const bytes = expectContract('GET /api/media', res);
    assert.equal(res.statusCode, 200);
    assert.equal(headerOf(res, 'Content-Type'), 'image/png');
    assert.ok(Buffer.isBuffer(bytes) && Buffer.compare(bytes, PNG) === 0, '响应体应等于原图字节');
    const etag = headerOf(res, 'ETag');
    assert.ok(etag, '应带 ETag');

    // 304：带 If-None-Match 再次请求 → 无 body
    res = await callHandler(browse.apiMedia, { file }, [{ 'if-none-match': etag }]);
    expectContract('GET /api/media', res);
    assert.equal(res.statusCode, 304);

    // 404：文件不存在（writeHead(404)，无 Content-Type）
    res = await callHandler(browse.apiMedia, { file: path.join(IMG_DIR, 'missing.png') }, [{}]);
    expectContract('GET /api/media', res);
    assert.equal(res.statusCode, 404);

    // 403：文件存在但不在允许根内
    const secret = path.join(BLOCKED_DIR, 'secret.txt');
    fs.writeFileSync(secret, 'x');
    res = await callHandler(browse.apiMedia, { file: secret }, [{}]);
    expectContract('GET /api/media', res);
    assert.equal(res.statusCode, 403);
  });

  await t.test('GET /api/zip/img：200 包内图片 / 404 条目不存在 / 403 zip slip', async () => {
    const zp = path.join(IMG_DIR, 'mod_pack.zip');
    let res = await callHandler(archive.apiZipImg, { path: zp, file: 'frame01.png' }, []);
    const bytes = expectContract('GET /api/zip/img', res);
    assert.equal(res.statusCode, 200);
    assert.equal(headerOf(res, 'Content-Type'), 'image/png');
    assert.ok(Buffer.isBuffer(bytes) && bytes.length > 0);

    // 404：包内无此条目（writeHead(404) 无 Content-Type）
    res = await callHandler(archive.apiZipImg, { path: zp, file: 'nope.png' }, []);
    expectContract('GET /api/zip/img', res);
    assert.equal(res.statusCode, 404);

    // 403：zip slip（第二层校验独立于包的允许根校验）
    res = await callHandler(archive.apiZipImg, { path: zp, file: '../../etc/passwd' }, []);
    expectContract('GET /api/zip/img', res);
    assert.equal(res.statusCode, 403);
  });

  await t.test('GET /api/zip/gif：200 image/gif / 400 非序列帧 / 400 压缩包无效 / 403 越界', async () => {
    const zp = path.join(IMG_DIR, 'mod_pack.zip');
    let res = await callHandler(archive.apiZipGif, { path: zp }, []);
    const bytes = expectContract('GET /api/zip/gif', res);
    assert.equal(res.statusCode, 200);
    assert.equal(headerOf(res, 'Content-Type'), 'image/gif');
    assert.ok(Buffer.isBuffer(bytes) && bytes.slice(0, 3).toString('latin1') === 'GIF', '应为 GIF 字节流');

    // 400：包内帧不成序列
    res = await callHandler(archive.apiZipGif, { path: path.join(IMG_DIR, 'plain.zip') }, []);
    let body = expectContract('GET /api/zip/gif', res);
    assert.equal(res.statusCode, 400);
    assert.equal(body.error, '压缩包内非序列帧');

    // 400：压缩包不存在
    res = await callHandler(archive.apiZipGif, { path: path.join(IMG_DIR, 'nope.zip') }, []);
    body = expectContract('GET /api/zip/gif', res);
    assert.equal(res.statusCode, 400);
    assert.equal(body.error, '压缩包无效');

    // 403：存在但不在允许根内
    const trap = path.join(BLOCKED_DIR, 'trap.zip');
    fs.writeFileSync(trap, Buffer.from('not a zip'));
    res = await callHandler(archive.apiZipGif, { path: trap }, []);
    body = expectContract('GET /api/zip/gif', res);
    assert.equal(res.statusCode, 403);
    assert.equal(body.error, '压缩包无效');
  });

  await t.test('GET /api/gif：200 image/gif（目录序列帧）/ 400 非序列帧目录 / 403 越界', async () => {
    const seqDir = path.join(IMG_DIR, 'seq');
    fs.mkdirSync(seqDir, { recursive: true });
    for (const n of ['01', '02', '03']) fs.writeFileSync(path.join(seqDir, `f${n}.png`), PNG);

    let res = await callHandler(archive.apiGif, { dir: seqDir }, []);
    const bytes = expectContract('GET /api/gif', res);
    assert.equal(res.statusCode, 200);
    assert.equal(headerOf(res, 'Content-Type'), 'image/gif');
    assert.equal(bytes.slice(0, 3).toString('latin1'), 'GIF');

    // 400：目录里不成序列（只有 a.png/target.png/mod_pack.zip… 等非序列文件）
    res = await callHandler(archive.apiGif, { dir: IMG_DIR }, []);
    let body = expectContract('GET /api/gif', res);
    assert.equal(res.statusCode, 400);
    assert.equal(body.ok, false);

    // 403：目录不在允许根内
    res = await callHandler(archive.apiGif, { dir: BLOCKED_DIR }, []);
    body = expectContract('GET /api/gif', res);
    assert.equal(res.statusCode, 403);

    // 400：目录不存在
    res = await callHandler(archive.apiGif, { dir: path.join(IMG_DIR, 'no-such-dir') }, []);
    expectContract('GET /api/gif', res);
    assert.equal(res.statusCode, 400);
  });

  await t.test('GET /api/host：主机名 + 平台 + 版本 + IP（可空字段 null 不炸）', async () => {
    const res = await callHandler(hostRoute.apiHost, makeReq('GET'), []);
    const body = expectContract('GET /api/host', res);
    assert.equal(res.statusCode, 200);
    assert.equal(typeof body.hostname, 'string');
    assert.ok(body.hostname.length > 0);
    assert.equal(typeof body.platform, 'string');
    assert.ok(body.version === null || typeof body.version === 'string');
    assert.ok(body.ip === null || typeof body.ip === 'string');
  });

  await t.test('auto-update ×5：status / config（停用）/ check 400 / apply 400 / restart（stub 替掉真实重启）', async () => {
    let res = await callTableRoute(auTable, 'GET', '/api/auto-update/status', { cfg, auth });
    let body = expectContract('GET /api/auto-update/status', res);
    assert.equal(res.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(typeof body.status.enabled, 'boolean');
    assert.ok(!('githubToken' in body.config), 'status 的 config 必须脱敏（无 githubToken）');
    assert.equal(body.config.hasGithubToken, false, '未配 token 时 hasGithubToken=false');

    // 改配置（停用：避免真起 watcher / 定时器）；沙箱配置，不动真实 config.json
    res = await callTableRoute(auTable, 'POST', '/api/auto-update/config', { cfg, auth }, {
      body: { enabled: false, mode: 'watch', interval: 3600 },
    });
    body = expectContract('POST /api/auto-update/config', res);
    assert.equal(res.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(body.autoUpdate.enabled, false);
    assert.equal(body.autoUpdate.interval, 3600);
    assert.ok(!('githubToken' in body.autoUpdate), 'POST config 的 autoUpdate 必须脱敏（无 githubToken）');
    assert.equal(body.autoUpdate.hasGithubToken, false);
    assert.ok(!res.body.toString('utf8').includes('githubToken'), '响应体任何位置都不得出现 githubToken 键');

    // 停用 + 非 github 模式下手动检查 → 400（不会去打 GitHub）
    res = await callTableRoute(auTable, 'POST', '/api/auto-update/check', { cfg, auth }, { body: {} });
    body = expectContract('POST /api/auto-update/check', res);
    assert.equal(res.statusCode, 400);
    assert.equal(body.ok, false);

    // 停用 + 非 github 模式下应用更新 → 400（无待应用版本；/apply 与 /check 是检测/更新两步）
    res = await callTableRoute(auTable, 'POST', '/api/auto-update/apply', { cfg, auth }, { body: {} });
    body = expectContract('POST /api/auto-update/apply', res);
    assert.equal(res.statusCode, 400);
    assert.equal(body.ok, false);

    // 重启：真实 scheduleRestart 会起 2 秒定时器改进程（会把测试进程重启）→ 用 stub 接住
    let restartCalls = 0;
    const origScheduleRestart = autoUpdate.scheduleRestart;
    autoUpdate.scheduleRestart = () => {
      restartCalls += 1;
    };
    try {
      res = await callTableRoute(auTable, 'POST', '/api/auto-update/restart', { cfg, auth }, { body: {} });
      body = expectContract('POST /api/auto-update/restart', res);
      assert.equal(res.statusCode, 200);
      assert.equal(body.ok, true);
      assert.equal(body.message, '2 秒后重启');
      assert.equal(restartCalls, 1, 'handler 必须调到 scheduleRestart（被 stub 接住）');
    } finally {
      autoUpdate.scheduleRestart = origScheduleRestart;
    }
  });

  await t.test('auto-update：配置里有 githubToken 时 status/config 响应仍不回显（只回 hasGithubToken 布尔）', async () => {
    const SECRET = 'ghp_contract_gate_secret_token_0123456789';
    // 手改沙箱的独立自动更新配置：塞入 githubToken + githubRepo（模拟已配 token 的部署）
    fs.mkdirSync(path.dirname(AU_CONFIG_FILE), { recursive: true });
    fs.writeFileSync(AU_CONFIG_FILE, JSON.stringify({
      enabled: false, mode: 'watch', interval: 300, githubToken: SECRET, githubRepo: 'owner/repo-1',
    }, null, 2), 'utf8');

    // GET status：不回 token，只回 hasGithubToken:true
    let res = await callTableRoute(auTable, 'GET', '/api/auto-update/status', { cfg, auth });
    let body = expectContract('GET /api/auto-update/status', res);
    assert.equal(res.statusCode, 200);
    assert.ok(!('githubToken' in body.config), 'status config 不得含 githubToken');
    assert.equal(body.config.hasGithubToken, true);
    assert.equal(body.config.githubRepo, 'owner/repo-1', '非凭据字段照常回显');
    assert.ok(!res.body.toString('utf8').includes(SECRET), '整个响应体不得出现 token 明文');

    // POST config：同样不回 token；hasGithubToken:true；githubRepo 继承回显
    res = await callTableRoute(auTable, 'POST', '/api/auto-update/config', { cfg, auth }, {
      body: { enabled: false, mode: 'watch', interval: 1800 },
    });
    body = expectContract('POST /api/auto-update/config', res);
    assert.equal(res.statusCode, 200);
    assert.ok(!('githubToken' in body.autoUpdate), 'POST config 的 autoUpdate 不得含 githubToken（本次修复点）');
    assert.equal(body.autoUpdate.hasGithubToken, true);
    assert.equal(body.autoUpdate.githubRepo, 'owner/repo-1');
    assert.equal(body.autoUpdate.interval, 1800);
    assert.ok(!res.body.toString('utf8').includes(SECRET), '整个响应体不得出现 token 明文');

    // 配置存储里的 token 不能被误删（github 模式还要用它）
    const saved = JSON.parse(fs.readFileSync(AU_CONFIG_FILE, 'utf8'));
    assert.equal(saved.githubToken, SECRET, '存储中的 token 必须保留');

    // 清掉沙箱里的 token，避免影响后续
    delete saved.githubToken;
    fs.writeFileSync(AU_CONFIG_FILE, JSON.stringify(saved, null, 2), 'utf8');
  });

  await t.test('兼容别名 /api/gallery（GET/POST）与 /api/lumigather 同响应', async () => {
    let res = await callHandler(lumigather.apiGetConfig, makeReq('GET'), [{}]);
    expectContract('GET /api/gallery', res);

    const body = {
      title: '契约门禁',
      categories: [{ name: 'c1', label: 'C1' }],
      directories: [{ path: IMG_DIR, category: 'c1' }],
    };
    res = await callHandler(lumigather.apiPostConfig, makeReq('POST', { body }), [
      { requireAuth: requireAuthStub(true) },
    ]);
    const out = expectContract('POST /api/gallery', res);
    assert.equal(res.statusCode, 200);
    assert.equal(out.ok, true);
  });

  await t.test('GET /api/index-cache：索引缓存统计（计数与上限，不含路径）', async () => {
    const res = await callHandler(lumigather.apiIndexCache, makeReq('GET'), [{}]);
    const body = expectContract('GET /api/index-cache', res);
    assert.equal(res.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(typeof body.enabled, 'boolean');
    assert.equal(typeof body.hit, 'number');
    assert.equal(typeof body.miss, 'number');
    assert.equal(typeof body.entries, 'number');
    assert.equal(typeof body.bytes, 'number');
    assert.equal(typeof body.limitBytes, 'number');
    assert.equal(typeof body.hitRate, 'number');
  });

  // 收尾：契约里声明的每个端点都必须被门禁实际打到过（防止「声明了但没人验证」）
  const neverExercised = Object.keys(contract.endpoints).filter(
    (key) => ![...exercised].some((e) => e.startsWith(key + ' '))
  );
  assert.deepEqual(neverExercised, [], '契约里有端点从未被门禁实际验证过：' + neverExercised.join(', '));
});

test.after(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});
