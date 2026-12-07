'use strict';
// 索引落盘瘦身（T89）：三种输入（新格式 / 老格式 / 混存）+ 落盘形态与读写往返。
// 为什么必须有这组用例：瘦身的前提是「API 契约不变」——补全逻辑错了，页面就少字段
// （url 不可用、name 空、path 空），而单看索引文件是看不出问题的。

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {
  hydrateImageItem,
  hydrateDirEntry,
  slimDirEntryForDisk,
} = require('../server/lib/index-store.js');

const DIR = '/vol/Game.Patch N MOD/[miHoYo]/Honkai Impact 3 – 崩坏3/Mods/.Mods/(gamebanana)/ModA';

test('新格式：只有 rel + 尺寸 → 补全 path/url/name', () => {
  const slim = { rel: 'a b.png', size: '1.2 MB', modified: '2026-12-01T00:00:00.000Z', width: 1024, height: 2048 };
  const full = hydrateImageItem(slim, DIR);
  assert.equal(full.name, 'a b.png');
  assert.equal(full.path, path.join(DIR, 'a b.png'));
  assert.equal(full.url, `/api/media?file=${encodeURIComponent(full.path)}`);
  assert.equal(full.size, '1.2 MB');
  assert.equal(full.modified, '2026-12-01T00:00:00.000Z');
  assert.equal(full.width, 1024);
  assert.equal(full.height, 2048);
  // url 里的路径必须已编码（含空格/中文时不能被截断）
  assert.ok(full.url.includes('%20') || full.url.includes('%2F'));
  assert.ok(!full.url.includes(' '));
});

test('老格式：带 path/url/name → 原值直通，不重复推导覆盖', () => {
  const old = {
    name: 'legacy.png',
    path: '/somewhere/else/legacy.png',
    url: '/api/media?file=%2Fsomewhere%2Felse%2Flegacy.png',
    size: '9 KB',
    modified: '2025-01-01T00:00:00.000Z',
    width: 10,
    height: 20,
  };
  const out = hydrateImageItem(old, DIR);
  assert.equal(out, old, '老格式应原样返回（同一对象）');
  assert.equal(out.path, '/somewhere/else/legacy.png', '不能被 dir 重算覆盖');
});

test('混存：同一份条目里新旧格式各一条 → 都对', () => {
  const entry = {
    dir: DIR,
    dirMtime: 1700000000000,
    items: [
      { t: 'd', name: 'sub' },
      { t: 'f', img: { rel: 'new.png', size: '1 KB', modified: 'm1', width: 1, height: 2 } },
      { t: 'f', img: { name: 'old.png', path: '/old/old.png', url: '/api/media?file=%2Fold%2Fold.png', size: '2 KB', modified: 'm2', width: 3, height: 4 } },
    ],
    images: [],
  };
  const out = hydrateDirEntry(entry);
  const dirItem = out.items[0];
  const newItem = out.items[1];
  const oldItem = out.items[2];
  assert.equal(dirItem.name, 'sub', '目录项原样保留');
  assert.equal(newItem.img.path, path.join(DIR, 'new.png'));
  assert.equal(newItem.img.name, 'new.png');
  assert.equal(oldItem.img.path, '/old/old.png');
  assert.equal(oldItem.img.url, '/api/media?file=%2Fold%2Fold.png');
});

test('落盘形态：只留 rel/size/modified/width/height；补全后再瘦身能往返', () => {
  const full = {
    dir: DIR,
    dirMtime: 1,
    items: [{ t: 'f', img: { rel: 'x.png', size: '3 KB', modified: 'm', width: 5, height: 6 } }],
    images: [],
  };
  const hydrated = hydrateDirEntry(JSON.parse(JSON.stringify(full)));
  const slim = slimDirEntryForDisk(hydrated);
  const img = slim.items[0].img;
  assert.deepEqual(Object.keys(img).sort(), ['height', 'modified', 'rel', 'size', 'width']);
  assert.equal(img.rel, 'x.png');
  // 再补全一次应与第一次一致（幂等）
  const again = hydrateDirEntry(slim);
  assert.equal(again.items[0].img.path, hydrated.items[0].img.path);
  assert.equal(again.items[0].img.url, hydrated.items[0].img.url);
});

test('images 不落盘（与 items 重复）→ 读时从 items 重建，缓存快路径照常可用', () => {
  const entry = {
    dir: DIR,
    dirMtime: 1,
    items: [{ t: 'f', img: { rel: 'x.png', size: '3 KB', modified: 'm', width: 5, height: 6 } }],
    images: [{ path: '/x.png' }],
  };
  const slim = slimDirEntryForDisk(entry);
  assert.equal('images' in slim, false, '落盘形态不应包含 images（每条目可省一半体积）');
  assert.equal(Object.keys(slim).includes('k'), false);

  const hydrated = hydrateDirEntry(JSON.parse(JSON.stringify(slim)));
  assert.equal(hydrated.images.length, 1, '读时按 items 重建 images');
  assert.equal(hydrated.images[0].path, path.join(DIR, 'x.png'));
  assert.equal(hydrated.images[0], hydrated.items[0].img, '重建的 images 与 items 里的图片是同一对象');
});
