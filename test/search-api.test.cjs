'use strict';
// /api/search：只搬索引 + 交给 search-filter.js + 按 limit 截断。
// 七类用例对应验收清单；所有用例都不碰磁盘（readIndexText 注入），也不改真实索引。

const test = require('node:test');
const assert = require('node:assert/strict');
const { apiSearch } = require('../server/routes/search.js');

const HEADER_LINE = '{"version":2,"category":"%CAT%"}\n';

function entryLine(key, dir, fileName) {
  return JSON.stringify({
    k: key,
    dir,
    dirMtime: 1700000000000,
    items: [{ t: 'f', img: { rel: fileName, size: '1 KB', modified: 'm', width: 1, height: 2 } }, { t: 'd', name: 'sub' }],
  });
}

function makeIndex(category, dirs) {
  return HEADER_LINE.replace('%CAT%', category) + dirs.map((d) => entryLine(`${category}|${d}`, d, 'a.png')).join('\n') + '\n';
}

const FIXTURES = {
  alpha: makeIndex('alpha', ['/vol/原神/雷电将军/Mods', '/vol/原神/雷电将军/Mods2']),
  beta: makeIndex('beta', ['/vol/崩坏3/雷电芽衣/Mods']),
  gamma: makeIndex('gamma', ['/vol/星穹铁道/胡桃/Mods']),
};

function makeRes() {
  const res = {
    statusCode: 0,
    headers: {},
    body: null,
    writeHead(code, headers) { this.statusCode = code; this.headers = headers; },
    end(body) { this.body = body == null ? '' : body; },
  };
  return res;
}

function callApi(query, deps) {
  const res = makeRes();
  apiSearch(query, res, deps);
  return res;
}

const lines = (body) => body.split('\n').filter((l) => l.trim());

test('q 为空 → 返回空，且一次索引都不读', () => {
  let reads = 0;
  const res = callApi({ q: '  ' }, {
    categories: ['alpha', 'beta'],
    readIndexText: () => { reads += 1; return FIXTURES.alpha; },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, '');
  assert.equal(reads, 0, '空关键词不得读索引（组件对空词是不过滤，会把整份索引吐出来）');
  assert.equal(res.headers['X-Search-Matched'], '0');
  assert.equal(res.headers['X-Search-Returned'], '0');
});

test('roots 指定两个 → 只读/只搜这两个仓库', () => {
  const reads = [];
  const res = callApi({ q: '雷电', roots: 'alpha,beta' }, {
    categories: ['alpha', 'beta', 'gamma'],
    readIndexText: (c) => { reads.push(c); return FIXTURES[c]; },
  });
  assert.deepEqual(reads, ['alpha', 'beta']);
  const hit = lines(res.body);
  assert.equal(hit.length, 3, 'alpha 两行 + beta 一行');
  hit.forEach((line) => {
    const obj = JSON.parse(line);
    assert.deepEqual(Object.keys(obj).sort(), ['dir', 'dirMtime', 'items', 'k'], '必须原样返回目录条目结构');
    assert.ok(!obj.dir.includes('胡桃'), 'gamma 的内容不应出现');
  });
});

test('roots 为空/缺失 → 搜全部仓库', () => {
  const reads = [];
  callApi({ q: '雷电' }, {
    categories: ['alpha', 'beta', 'gamma'],
    readIndexText: (c) => { reads.push(c); return FIXTURES[c]; },
  });
  assert.deepEqual(reads, ['alpha', 'beta', 'gamma']);
});

test('roots 含不存在的仓库 → 忽略它、其余照常，响应头标注', () => {
  const reads = [];
  const res = callApi({ q: '雷电', roots: 'alpha,nope' }, {
    categories: ['alpha', 'beta'],
    readIndexText: (c) => { reads.push(c); return FIXTURES[c]; },
  });
  assert.deepEqual(reads, ['alpha']);
  assert.equal(res.headers['X-Search-Unknown-Roots'], 'nope');
  assert.equal(lines(res.body).length, 2);
});

test('limit=2 → 只返回 2 行，X-Search-Matched 仍是截断前总数', () => {
  const res = callApi({ q: '雷电', limit: '2' }, {
    categories: ['alpha', 'beta'],
    readIndexText: (c) => FIXTURES[c],
  });
  assert.equal(lines(res.body).length, 2);
  assert.equal(res.headers['X-Search-Matched'], '3', '截断前命中 3 行');
  assert.equal(res.headers['X-Search-Returned'], '2');
});

test('limit 缺失/为 0 → 返回全部命中', () => {
  const withoutLimit = callApi({ q: '雷电' }, { categories: ['alpha', 'beta'], readIndexText: (c) => FIXTURES[c] });
  const zeroLimit = callApi({ q: '雷电', limit: '0' }, { categories: ['alpha', 'beta'], readIndexText: (c) => FIXTURES[c] });
  assert.equal(lines(withoutLimit.body).length, 3);
  assert.equal(lines(zeroLimit.body).length, 3);
  assert.equal(zeroLimit.headers['X-Search-Returned'], '3');
});

test('中文命中来自目录名（dir 字段），不是只搜文件名', () => {
  const res = callApi({ q: '雷电' }, { categories: ['alpha'], readIndexText: (c) => FIXTURES[c] });
  const hit = lines(res.body).map((l) => JSON.parse(l));
  assert.equal(hit.length, 2);
  // 两个文件的文件名都是 a.png，命中只能来自 dir 里的「雷电将军」
  hit.forEach((obj) => {
    assert.ok(obj.dir.includes('雷电将军'));
    assert.equal(obj.items[0].img.rel, 'a.png');
  });
});

test('响应头：ndjson 类型 + 计数头齐全；每行可被 JSON.parse', () => {
  const res = callApi({ q: 'Mods' }, { categories: ['alpha'], readIndexText: (c) => FIXTURES[c] });
  assert.equal(res.headers['Content-Type'], 'application/x-ndjson; charset=utf-8');
  assert.equal(res.headers['X-Search-Matched'], res.headers['X-Search-Returned']);
  lines(res.body).forEach((line) => assert.doesNotThrow(() => JSON.parse(line)));
});

// ── T92：同一目录在索引里有多行（历史追加）→ 接口按「仓库|k」去重 ──

const DUP_DIR = '/vol/原神/雷电将军/Mods';

function dupLine(k, dirMtime, fileName) {
  return JSON.stringify({
    k,
    dir: DUP_DIR,
    dirMtime,
    items: [{ t: 'f', img: { rel: fileName, size: '1 KB', modified: 'm', width: 1, height: 2 } }],
  });
}

test('同一 k 两行（dirMtime 不同）→ 只返回 1 行，保留 dirMtime 更大的', () => {
  const index = '{"version":2,"category":"alpha"}\n' + dupLine('alpha|雷电', 100, 'old.png') + '\n' + dupLine('alpha|雷电', 200, 'new.png') + '\n';
  const res = callApi({ q: '雷电' }, { categories: ['alpha'], readIndexText: () => index });
  const out = lines(res.body).map((l) => JSON.parse(l));
  assert.equal(out.length, 1);
  assert.equal(out[0].dirMtime, 200);
  assert.equal(out[0].items[0].img.rel, 'new.png');
  assert.equal(res.headers['X-Search-Matched'], '1');
});

test('同一 k 两行（dirMtime 相同）→ 只返回 1 行', () => {
  const index = '{"version":2,"category":"alpha"}\n' + dupLine('alpha|雷电', 200, 'a.png') + '\n' + dupLine('alpha|雷电', 200, 'a.png') + '\n';
  const res = callApi({ q: '雷电' }, { categories: ['alpha'], readIndexText: () => index });
  assert.equal(lines(res.body).length, 1);
  assert.equal(res.headers['X-Search-Matched'], '1');
});

test('不同分类下相同 k → 都保留（去重键含仓库）', () => {
  // 用 header 驱动分类归属（两个仓库各自的 header 声明自己的 category），k 故意相同
  const alphaIndex = '{"version":2,"category":"alpha"}\n' + dupLine('same|k', 100, 'a.png') + '\n';
  const betaIndex = '{"version":2,"category":"beta"}\n' + dupLine('same|k', 100, 'a.png') + '\n';
  const res = callApi({ q: '雷电' }, {
    categories: ['alpha', 'beta'],
    readIndexText: (c) => (c === 'alpha' ? alphaIndex : betaIndex),
  });
  assert.equal(lines(res.body).length, 2, '两个仓库各自保留一行');
  assert.equal(res.headers['X-Search-Matched'], '2');
});

test('X-Search-Matched = 去重后总数（重复行不计数）', () => {
  const index = '{"version":2,"category":"alpha"}\n'
    + dupLine('alpha|雷电', 100, 'a.png') + '\n'
    + dupLine('alpha|雷电', 300, 'a.png') + '\n'
    + dupLine('alpha|雷电2', 100, 'b.png') + '\n'
    + dupLine('alpha|雷电2', 200, 'b.png') + '\n'
    + dupLine('alpha|雷电3', 100, 'c.png') + '\n';
  const res = callApi({ q: '雷电' }, { categories: ['alpha'], readIndexText: () => index });
  assert.equal(res.headers['X-Search-Matched'], '3', '5 行原始数据去重后 3 个目录');
  assert.equal(res.headers['X-Search-Returned'], '3');
});

test('limit 作用在去重后的行数上', () => {
  const index = '{"version":2,"category":"alpha"}\n'
    + dupLine('alpha|雷电1', 100, 'a.png') + '\n' + dupLine('alpha|雷电1', 200, 'a.png') + '\n'
    + dupLine('alpha|雷电2', 100, 'b.png') + '\n'
    + dupLine('alpha|雷电3', 100, 'c.png') + '\n';
  const res = callApi({ q: '雷电', limit: '2' }, { categories: ['alpha'], readIndexText: () => index });
  assert.equal(lines(res.body).length, 2);
  assert.equal(res.headers['X-Search-Matched'], '3');
  assert.equal(res.headers['X-Search-Returned'], '2');
});

test('header 行不返回（前端按 dir 前缀反推仓库）', () => {
  const index = '{"version":2,"category":"alpha","updatedAt":"2026-12-05T00:00:00.000Z"}\n' + dupLine('alpha|雷电', 100, 'a.png') + '\n';
  const res = callApi({ q: 'a' }, { categories: ['alpha'], readIndexText: () => index });
  const out = lines(res.body).map((l) => JSON.parse(l));
  assert.equal(out.length, 1);
  assert.ok(out.every((rec) => rec.k), '返回的每一行都必须是目录条目（带 k）');
});
