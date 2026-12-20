import { describe, it } from 'node:test';
import assert from 'node:assert';

import BackportSession from '../../lib/backport_session.js';

const createMockCli = () => {
  const logs = [];
  const record = (kind) => (msg) => logs.push([kind, msg]);
  return {
    logs,
    SPINNER_STATUS: { WARN: 'warn', INFO: 'info' },
    log: record('log'),
    info: record('info'),
    warn: record('warn'),
    startSpinner: record('start'),
    updateSpinner: record('update'),
    stopSpinner: (msg, status) => logs.push(['stop', msg, status])
  };
};

// Build a session without running the constructor, which touches git/config.
const createSession = (target = 20) => {
  const session = Object.create(BackportSession.prototype);
  session.cli = createMockCli();
  session.target = target;
  for (const [key, value] of Object.entries({
    owner: 'nodejs', repo: 'node', upstream: 'origin'
  })) {
    Object.defineProperty(session, key, { value });
  }
  return session;
};

const prMessage = (title, prid) =>
  `${title}\n\nPR-URL: https://github.com/nodejs/node/pull/${prid}`;

describe('BackportSession', () => {
  it('computes the staging branch name from the target', () => {
    assert.strictEqual(createSession(18).stagingBranch, 'v18.x-staging');
  });

  it('prints hint commands', () => {
    const session = createSession();
    session.hintCommands(['git a', 'git b']);
    const out = session.cli.logs.map(l => l[1]);
    assert.deepStrictEqual(out.slice(1), ['$ git a', '$ git b']);
    assert.match(out[0], /Tips/);
  });

  describe('getPotentialConflicts', () => {
    it('collects commits that are not backported, grouping files', () => {
      const session = createSession();
      session.getChangedFiles = () => ['a.js', 'b.js'];
      session.getPreviousCommits = () => ['abc'];
      session.getCommitMessage = () => prMessage('src: do thing', 30000);
      session.getCommitsFromBranch = () => [];
      const result = session.getPotentialConflicts('rev', 'v20.x-staging');
      assert.strictEqual(result.size, 1);
      const record = result.get('abc');
      assert.strictEqual(record.prid, 30000);
      assert.strictEqual(record.title, 'src: do thing');
      assert.strictEqual(record.url, 'https://github.com/nodejs/node/pull/30000');
      assert.deepStrictEqual([...record.files], ['a.js', 'b.js']);
    });

    it('skips already backported commits', () => {
      const session = createSession();
      session.getChangedFiles = () => ['a.js'];
      session.getPreviousCommits = () => ['abc'];
      session.getCommitMessage = () => prMessage('src: x', 30000);
      session.getCommitsFromBranch = () => [{ sha: 'abc', title: 'x' }];
      assert.strictEqual(session.getPotentialConflicts('r', 'b').size, 0);
    });

    it('warns when a file has no history and skips empty ancestors', () => {
      const session = createSession();
      session.getChangedFiles = () => ['gone.js', 'new.js'];
      session.getPreviousCommits = (rev, file) => file === 'gone.js' ? null : [];
      const result = session.getPotentialConflicts('r', 'b');
      assert.strictEqual(result.size, 0);
      const stops = session.cli.logs.filter(l => l[0] === 'stop');
      assert.strictEqual(stops[0][2], 'warn');
      assert.match(stops[0][1], /gone\.js does not exist/);
      assert.strictEqual(stops[1][2], 'info');
      assert.match(stops[1][1], /Cannot find ancestor commits of new\.js/);
    });

    it('warns on ill-formed commit messages', () => {
      const session = createSession();
      session.getChangedFiles = () => ['a.js'];
      session.getPreviousCommits = () => ['abc'];
      session.getCommitMessage = () => 'no url here';
      const result = session.getPotentialConflicts('r', 'b');
      assert.strictEqual(result.size, 0);
      assert.ok(session.cli.logs.some(
        l => l[0] === 'stop' && /ill-formed/.test(l[1])));
    });

    it('stops at commits older than the oldest known PR id', () => {
      const session = createSession(10);
      session.getChangedFiles = () => ['a.js'];
      session.getPreviousCommits = () => ['abc'];
      session.getCommitMessage = () => prMessage('old', 100);
      session.getCommitsFromBranch = () => assert.fail('should not be called');
      assert.strictEqual(session.getPotentialConflicts('r', 'b').size, 0);
      assert.ok(session.cli.logs.some(
        l => l[0] === 'update' && /too old/.test(l[1])));
    });
  });

  describe('warnForPotentialConflicts', () => {
    it('reports when everything is backported', () => {
      const session = createSession();
      session.getPotentialConflicts = () => new Map();
      session.warnForPotentialConflicts('abc');
      assert.deepStrictEqual(session.cli.logs.at(-1),
        ['info', 'All ancestor commits of abc have been backported']);
    });

    it('lists commits that are missing from staging', () => {
      const session = createSession();
      session.getPotentialConflicts = (rev, branch) => {
        assert.strictEqual(branch, 'v20.x-staging');
        return new Map([['def', {
          title: 'src: t', url: 'http://u', files: new Set(['a.js'])
        }]]);
      };
      session.warnForPotentialConflicts('abc');
      const out = session.cli.logs.map(l => l.slice(0, 2));
      assert.ok(out.some(([k, m]) => k === 'warn' && /not on v20\.x-staging/.test(m)));
      assert.ok(out.some(([, m]) => m === '  - def src: t, http://u'));
      assert.ok(out.some(([, m]) => m === '    a.js'));
    });
  });
});
