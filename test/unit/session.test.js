import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import Session from '../../lib/session.js';

function makeSession(dir, props = {}) {
  // Bypass the constructor, which reads the real user/project configuration.
  const session = Object.create(Session.prototype);
  const calls = [];
  session.cli = {
    warn: (m) => calls.push(['warn', m]),
    info: (m) => calls.push(['info', m]),
    ok: (m) => calls.push(['ok', m]),
    separator: () => {},
    setExitCode: (c) => calls.push(['exit', c])
  };
  session.calls = calls;
  session.dir = dir;
  session.prid = 123;
  session.config = { upstream: 'origin', branch: 'main' };
  Object.assign(session, props);
  return session;
}

describe('Session', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ncu-session-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('exposes config-derived getters with defaults', () => {
    const s = makeSession(dir, { config: { upstream: 'up', branch: 'dev' } });
    assert.strictEqual(s.owner, 'nodejs');
    assert.strictEqual(s.repo, 'node');
    assert.strictEqual(s.ciType, 'nodejs');
    assert.strictEqual(s.updateDeprecations, 'yes');
    assert.strictEqual(s.pullName, 'nodejs/node/pulls/123');
    assert.strictEqual(s.gitDir, path.join(dir, '.git'));
    assert.strictEqual(s.sessionPath, path.join(dir, '.ncu', 'land'));
    assert.strictEqual(s.pullDir, path.join(dir, '.ncu', '123'));
    assert.deepStrictEqual(
      [s.argv.upstream, s.argv.branch, s.argv.prid], ['up', 'dev', 123]);
  });

  it('tracks landing state through the session file', () => {
    const s = makeSession(dir, { backport: true });
    assert.strictEqual(s.hasStarted(), false);
    s.startLanding();
    assert.strictEqual(s.hasStarted(), true);
    assert.strictEqual(s.session.state, 'STARTED');
    assert.strictEqual(s.session.config.branch, 'main');
    assert.strictEqual(s.isApplying(), false);
    assert.strictEqual(s.readyToAmend(), false);

    s.startApplying();
    assert.strictEqual(s.isApplying(), true);
    assert.strictEqual(s.readyToAmend(), true);

    s.startAmending();
    assert.strictEqual(s.readyToAmend(), true);
    assert.strictEqual(s.readyToFinal(), true);
  });

  it('detects git operations in progress', () => {
    const s = makeSession(dir);
    const git = s.gitDir;
    assert.strictEqual(s.amInProgress(), false);
    assert.strictEqual(s.rebaseInProgress(), false);
    assert.strictEqual(s.cherryPickInProgress(), false);

    fs.mkdirSync(path.join(git, 'rebase-merge'), { recursive: true });
    assert.strictEqual(s.rebaseInProgress(), true);

    fs.mkdirSync(path.join(git, 'rebase-apply'), { recursive: true });
    fs.writeFileSync(path.join(git, 'rebase-apply', 'applying'), '');
    assert.strictEqual(s.amInProgress(), true);
    assert.strictEqual(s.rebaseInProgress(), false);

    fs.writeFileSync(path.join(git, 'CHERRY_PICK_HEAD'), 'abc');
    assert.strictEqual(s.cherryPickInProgress(), true);
    s.startLanding();
    s.startApplying();
    assert.strictEqual(s.readyToAmend(), false);
    s.startAmending();
    assert.strictEqual(s.readyToFinal(), false);
  });

  it('saves and reads status, metadata, commit info and messages', () => {
    const s = makeSession(dir);
    s.saveStatus({ ok: true });
    assert.deepStrictEqual(s.status, { ok: true });
    s.saveMetadata({ metadata: 'meta' });
    assert.strictEqual(s.metadata, 'meta');
    s.saveCommitInfo({ a: 1 });
    assert.deepStrictEqual(s.commitInfo, { a: 1 });
    const file = s.saveMessage('0123456789abcdef', 'msg');
    assert.strictEqual(
      file, path.join(s.pullDir, '0123456789ab.COMMIT_EDITMSG'));
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'msg');
  });

  it('restores state and cleans files', () => {
    const s = makeSession(dir, { backport: true });
    s.startLanding();
    s.saveStatus({ x: 1 });

    const other = makeSession(dir, { prid: undefined, config: {} });
    other.restore();
    assert.strictEqual(other.prid, 123);
    assert.strictEqual(other.backport, true);
    assert.strictEqual(other.config.branch, 'main');

    s.cleanFiles();
    assert.strictEqual(fs.existsSync(s.sessionPath), false);
    assert.strictEqual(fs.existsSync(s.pullDir), false);
  });

  it('cleanFiles removes a corrupt session file', () => {
    const s = makeSession(dir);
    fs.mkdirSync(s.ncuDir, { recursive: true });
    fs.writeFileSync(s.sessionPath, '{not json');
    s.cleanFiles();
    assert.strictEqual(fs.existsSync(s.sessionPath), false);
  });

  it('warnForMissing reports a missing branch', () => {
    const s = makeSession(dir, { config: { upstream: 'origin' } });
    assert.strictEqual(s.warnForMissing(), true);
    assert.deepStrictEqual(s.calls.filter(([k]) => k === 'exit'), [['exit', 1]]);
    assert.ok(s.calls.some(([k, m]) => k === 'warn' && /branch/.test(m)));
  });

  it('tryAbort helpers do nothing when nothing is in progress', async() => {
    const s = makeSession(dir);
    await s.tryAbortAm();
    await s.tryAbortRebase();
    await s.tryAbortCherryPick();
    assert.deepStrictEqual(s.calls.map(([, m]) => m), [
      'No git am in progress',
      'No git rebase in progress',
      'No git cherry-pick in progress'
    ]);
  });
});
