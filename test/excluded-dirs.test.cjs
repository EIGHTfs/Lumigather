'use strict';
// 系统缩略图目录黑名单（T94）：默认清单 / 追加语义 / 前缀规则 / 大小写，以及扫描期真的过滤掉。
// 为什么重要：群晖 @eaDir 里存的是缩略图 jpg，进索引会让同一张图出现两次（原图 + 缩略图）。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  isExcludedDirName,
  isExcludedDirNameWith,
  DEFAULT_EXCLUDED_DIR_NAMES,
} = require('../server/lib/config.js');
const { scanDirShallow, scanDirShallowAsync } = require('../server/lib/index-store.js');
const { recursiveScanAll } = require('../server/lib/scan.js');

function makeTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-excl-'));
  const normal = path.join(root, 'mods');
  const eaDir = path.join(root, '@eaDir');
  const thumb = path.join(root, '.thumbnails');
  const trash = path.join(root, '.Trash-1000');
  [normal, eaDir, thumb, trash].forEach((d) => fs.mkdirSync(d, { recursive: true }));
  // 1x1 PNG（内容不重要，扩展名决定是否进索引）
  const png = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000002000154a24f5f0000000049454e44ae426082',
    'hex'
  );
  fs.writeFileSync(path.join(normal, 'real.png'), png);
  fs.writeFileSync(path.join(eaDir, 'SYNOPKG_DSM_version_thumb.jpg'), png);
  fs.writeFileSync(path.join(thumb, 'x.jpg'), png);
  fs.writeFileSync(path.join(trash, 'y.jpg'), png);
  return { root, normal, eaDir, thumb, trash };
}

test('默认清单命中：群晖/Linux/Windows 常见系统目录', () => {
  for (const name of ['@eaDir', '@Recycle', '#recycle', '@tmp', 'lost+found', '$RECYCLE.BIN', '.thumbnails', 'System Volume Information']) {
    assert.equal(isExcludedDirName(name), true, name + ' 应在黑名单');
    assert.ok(DEFAULT_EXCLUDED_DIR_NAMES.includes(name), name + ' 应在默认清单里');
  }
});

test('前缀规则：Linux 回收站 .Trash-<uid>', () => {
  assert.equal(isExcludedDirName('.Trash-1000'), true);
  assert.equal(isExcludedDirName('.Trash-0'), true);
  assert.equal(isExcludedDirName('.Trash'), false, '不带 uid 后缀的普通目录不误杀');
});

test('大小写敏感：@eadir 不算（避免误杀正常目录）', () => {
  assert.equal(isExcludedDirName('@eadir'), false);
  assert.equal(isExcludedDirName('EADIR'), false);
});

test('普通目录与空值：不排除', () => {
  for (const name of ['mods', '雷电将军', '角色', 'Mods', '']) {
    assert.equal(isExcludedDirName(name), false, JSON.stringify(name) + ' 不应被排除');
  }
  assert.equal(isExcludedDirName(null), false);
  assert.equal(isExcludedDirName(undefined), false);
});

test('追加语义：配置只写额外的，默认清单始终生效', () => {
  const extra = ['MySystemDir', ' 自定义目录 '];
  assert.equal(isExcludedDirNameWith('MySystemDir', extra), true, '追加项生效');
  assert.equal(isExcludedDirNameWith('自定义目录', extra), true, '追加项会 trim');
  assert.equal(isExcludedDirNameWith('@eaDir', extra), true, '默认项仍然生效（追加不是覆盖）');
  assert.equal(isExcludedDirNameWith('.Trash-1000', extra), true, '前缀规则仍然生效');
  assert.equal(isExcludedDirNameWith('mods', extra), false);
  assert.equal(isExcludedDirNameWith('@eaDir', []), true, '配置为空/缺失 → 用默认清单');
});

test('浅扫（sync/async）：@eaDir / .thumbnails / .Trash-1000 不产出条目，普通目录照常', async () => {
  const tree = makeTree();
  try {
    for (const scanned of [scanDirShallow(tree.root), await scanDirShallowAsync(tree.root)]) {
      const dirNames = scanned.items.filter((it) => it.t === 'd').map((it) => it.name);
      assert.deepEqual(dirNames, ['mods'], '只应保留普通子目录');
      assert.equal(scanned.items.filter((it) => it.t === 'f').length, 0, '根层没有图片');
    }
  } finally {
    fs.rmSync(tree.root, { recursive: true, force: true });
  }
});

test('递归扫描：系统目录里的图片不会出现在结果里', async () => {
  const tree = makeTree();
  try {
    const { images } = await recursiveScanAll(tree.root);
    const paths = images.map((im) => im.path);
    assert.equal(paths.length, 1, '只有 mods/real.png 应被收进来');
    assert.ok(paths[0].endsWith(path.join('mods', 'real.png')));
    paths.forEach((p) => {
      assert.ok(!p.includes('@eaDir'), '不应包含 @eaDir: ' + p);
      assert.ok(!p.includes('.thumbnails'), '不应包含 .thumbnails: ' + p);
      assert.ok(!p.includes('.Trash-'), '不应包含 .Trash-: ' + p);
    });
  } finally {
    fs.rmSync(tree.root, { recursive: true, force: true });
  }
});
