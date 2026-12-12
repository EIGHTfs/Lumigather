'use strict';
// 主机信息（GET /api/host）：四字段 / 探测降级 / 主机名降级 / 进程内缓存。
// 为什么要这几条：探测链会读系统文件并跑子进程，一旦异常逃出去就是 500 —— 主机信息不该拖垮接口。

const test = require('node:test');
const assert = require('node:assert/strict');

const { createHostInfo, UNKNOWN_PLATFORM, UNKNOWN_HOSTNAME } = require('../server/lib/host-info.js');
const { apiHost } = require('../server/routes/host.js');

function makeRes() {
  const res = { statusCode: 0, headers: {}, body: null };
  res.writeHead = (code, headers) => { res.statusCode = code; res.headers = headers || {}; };
  res.end = (body) => { res.body = body == null ? '' : body; };
  return res;
}

test('正常探测：四个字段齐备', async () => {
  const getInfo = createHostInfo({
    detect: async () => ({ platform: 'Synology', version: 'DSM 7.4.1-90080 Update 2', ip: '10.10.10.92' }),
    hostname: () => 'SA6400',
  });
  assert.deepEqual(await getInfo(), {
    hostname: 'SA6400',
    platform: 'Synology',
    version: 'DSM 7.4.1-90080 Update 2',
    ip: '10.10.10.92',
  });
});

test('探测抛错 → 仍返回结果，平台 Unknown、版本/IP 为 null，主机名照常', async () => {
  const getInfo = createHostInfo({
    detect: async () => { throw new Error('sys-id 炸了'); },
    hostname: () => 'SA6400',
  });
  assert.deepEqual(await getInfo(), { hostname: 'SA6400', platform: UNKNOWN_PLATFORM, version: null, ip: null });
});

test('探测返回空/缺字段 → 平台 Unknown、版本/IP 为 null', async () => {
  for (const detect of [async () => ({}), async () => ({ platform: '' }), async () => ({ platform: 'Linux', version: '', ip: 42 })]) {
    const getInfo = createHostInfo({ detect, hostname: () => 'host1' });
    const info = await getInfo();
    assert.equal(info.hostname, 'host1');
    assert.equal(info.version, null, '空串/数字都要归一成 null');
    assert.equal(info.ip, null);
  }
});

test('主机名抛错 → 降级 unknown，平台字段不受影响', async () => {
  const getInfo = createHostInfo({
    detect: async () => ({ platform: 'fnOS', version: '0.9', ip: '10.0.0.5' }),
    hostname: () => { throw new Error('os.hostname 不可用'); },
  });
  const info = await getInfo();
  assert.equal(info.hostname, UNKNOWN_HOSTNAME);
  assert.equal(info.platform, 'fnOS');
  assert.equal(info.version, '0.9');
});

test('缓存生效：连续调用两次，探测只执行一次', async () => {
  let calls = 0;
  const getInfo = createHostInfo({
    detect: async () => { calls += 1; return { platform: 'Synology', version: 'v1', ip: '1.2.3.4' }; },
    hostname: () => 'host',
  });
  const first = await getInfo();
  const second = await getInfo();
  assert.equal(calls, 1, 'detect 只能被调用一次');
  assert.deepEqual(first, second);
});

test('并发调用也只探测一次（同时到达的请求不会各跑一遍）', async () => {
  let calls = 0;
  const getInfo = createHostInfo({
    detect: async () => { calls += 1; await new Promise((r) => setTimeout(r, 10)); return { platform: 'Linux' }; },
    hostname: () => 'host',
  });
  await Promise.all([getInfo(), getInfo(), getInfo()]);
  assert.equal(calls, 1);
});

test('路由 GET /api/host → 200 且四个字段都在（走真实探测链）', async () => {
  const res = makeRes();
  await apiHost({}, res);
  assert.equal(res.statusCode, 200);
  const body = JSON.parse(res.body);
  assert.deepEqual(Object.keys(body).sort(), ['hostname', 'ip', 'platform', 'version']);
  assert.equal(typeof body.hostname, 'string');
  assert.ok(body.hostname.length > 0);
  assert.equal(typeof body.platform, 'string');
  assert.ok(body.platform.length > 0);
  assert.ok(body.version === null || typeof body.version === 'string');
  assert.ok(body.ip === null || typeof body.ip === 'string');
});
