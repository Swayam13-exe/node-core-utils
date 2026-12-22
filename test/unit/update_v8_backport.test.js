import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { checkOptions, doBackport } from '../../lib/update-v8/backport.js';

function collect(options) {
  const { title, task } = doBackport(options);
  assert.strictEqual(title, 'V8 commit backport');
  let todo;
  task({}, { newListr: (list) => { todo = list; return list; } });
  return todo;
}

function findTask(todo, title) {
  const found = todo.find(t => t.title === title);
  assert.ok(found, `task "${title}" not found`);
  return found;
}

function fakeCtx(extra = {}) {
  const calls = [];
  return {
    calls,
    gpgSign: [],
    execGitNode: async(...args) => { calls.push(['node', ...args]); },
    execGitV8: async(...args) => {
      calls.push(['v8', ...args]);
      return `out-${args.join('-')}\n`;
    },
    ...extra
  };
}

describe('update-v8 backport', () => {
  it('checkOptions does not abort for a single sha', async() => {
    assert.strictEqual(
      await checkOptions({ sha: ['abc'], squash: true }), undefined);
    assert.strictEqual(
      await checkOptions({ sha: ['abc', 'def'], squash: false }), undefined);
  });

  it('builds the squash task list', () => {
    const titles = collect({ squash: true, nodeMajorVersion: 20 })
      .map(t => t.title);
    assert.deepStrictEqual(titles.slice(1), [
      'Generate patches',
      'Apply patches to deps/v8',
      'Increment embedder version number',
      'Commit backport'
    ]);
  });

  it('uses V8 version bump for old node and skips bump with bump=false', () => {
    const old = collect({ squash: true, nodeMajorVersion: 8 })
      .map(t => t.title);
    assert.ok(old.includes('Increment V8 version'));
    const nobump = collect({ squash: true, bump: false, nodeMajorVersion: 20 })
      .map(t => t.title);
    assert.ok(!nobump.some(t => t.startsWith('Increment')));
  });

  it('builds non-squash task lists', () => {
    assert.strictEqual(
      collect({ nodeMajorVersion: 20 })[2].title,
      'Apply and commit patches to deps/v8');
    assert.strictEqual(
      collect({ preserveOriginalAuthor: true })[2].title,
      'Cherry-pick commit from V8 clone to deps/v8');
  });

  it('generates patches from shas', async() => {
    const ctx = fakeCtx({ sha: ['a', 'b'] });
    await findTask(collect({ squash: true }), 'Generate patches').task(ctx);
    assert.strictEqual(ctx.patches.length, 2);
    assert.strictEqual(ctx.patches[0].sha, 'out-rev-parse-a');
    assert.ok(ctx.patches[0].data.startsWith('out-format-patch'));
    assert.ok(ctx.patches[1].message.startsWith('out-log'));
  });

  it('commits a single squashed patch', async() => {
    const ctx = fakeCtx({
      patches: [{ sha: '1234567890abcdef', message: 'line1\nline2' }]
    });
    await findTask(collect({ squash: true }), 'Commit backport').task(ctx);
    const commit = ctx.calls.find(c => c[1] === 'commit');
    assert.strictEqual(commit[2][1], 'deps: V8: cherry-pick 1234567890ab');
    assert.ok(commit[2][3].includes('    line1\n    line2'));
    assert.ok(commit[2][3].endsWith(
      'Refs: https://github.com/v8/v8/commit/1234567890abcdef'));
  });

  it('commits multiple squashed patches with conflicts as backport', async() => {
    const patches = ['a', 'b', 'c', 'd'].map(s => ({
      sha: s.repeat(20), message: 'm', hadConflicts: s === 'b'
    }));
    const expected = [
      'deps: V8: backport aaaaaaaaaaaa',
      'deps: V8: backport aaaaaaaaaaaa and bbbbbbbbbbbb',
      'deps: V8: backport aaaaaaaaaaaa, bbbbbbbbbbbb and cccccccccccc',
      'deps: V8: backport 4 commits'
    ];
    for (let n = 1; n <= 4; n++) {
      const ctx = fakeCtx({ patches: patches.slice(0, n) });
      await findTask(collect({ squash: true }), 'Commit backport').task(ctx);
      const commit = ctx.calls.find(c => c[1] === 'commit');
      if (n === 1) {
        assert.strictEqual(commit[2][1], 'deps: V8: cherry-pick aaaaaaaaaaaa');
      } else {
        assert.strictEqual(commit[2][1], expected[n - 1]);
        assert.ok(commit[2][3].startsWith('Cherry-pick aaaaaaaaaaaa.\n'));
        assert.ok(commit[2][3].includes('Backport bbbbbbbbbbbb.\n'));
      }
    }
  });

  it('increments the embedder version in common.gypi', async() => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backport-test-'));
    try {
      const file = path.join(dir, 'common.gypi');
      fs.writeFileSync(file, "x\n'v8_embedder_string': '-node.7'\ny\n");
      const ctx = fakeCtx({ nodeDir: dir });
      await findTask(collect({ squash: true, nodeMajorVersion: 20 }),
        'Increment embedder version number').task(ctx);
      assert.strictEqual(fs.readFileSync(file, 'utf8'),
        "x\n'v8_embedder_string': '-node.8'\ny\n");
      assert.deepStrictEqual(ctx.calls, [['node', 'add', ['common.gypi']]]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('increments the V8 patch level in v8-version.h', async() => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backport-test-'));
    try {
      const inc = path.join(dir, 'deps', 'v8', 'include');
      fs.mkdirSync(inc, { recursive: true });
      const file = path.join(inc, 'v8-version.h');
      fs.writeFileSync(file, '#define V8_PATCH_LEVEL 3\n');
      const ctx = fakeCtx({ nodeDir: dir, currentVersion: { patch: 3 } });
      await findTask(collect({ squash: true, nodeMajorVersion: 8 }),
        'Increment V8 version').task(ctx);
      assert.strictEqual(fs.readFileSync(file, 'utf8'),
        '#define V8_PATCH_LEVEL 4\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
