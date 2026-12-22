import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert';

import CLI from '../../lib/cli.js';
import PrepareSecurityRelease from '../../lib/prepare_security.js';
import UpdateSecurityRelease from '../../lib/update_security_release.js';
import SecurityBlog from '../../lib/security_blog.js';
import SecurityAnnouncement from '../../lib/security-announcement.js';
import { builder, handler, command } from '../../components/git/security.js';

describe('git node security command', () => {
  const restores = [];
  function stub(target, name, impl) {
    const original = target[name];
    target[name] = impl;
    restores.push(() => { target[name] = original; });
  }
  afterEach(() => {
    while (restores.length) restores.pop()();
  });

  it('exports the command name', () => {
    assert.strictEqual(command, 'security [options]');
  });

  it('registers every option and example in the builder', () => {
    let options;
    const examples = [];
    const yargs = {
      options(o) { options = o; return this; },
      example(cmd) { examples.push(cmd); return this; }
    };
    assert.strictEqual(builder(yargs), yargs);
    assert.deepStrictEqual(Object.keys(options).sort(), [
      'add-report', 'apply-patches', 'cleanup', 'notify-pre-release',
      'post-release', 'pre-release', 'remove-report', 'request-cve',
      'start', 'sync', 'update-date'
    ]);
    assert.strictEqual(examples.length, 11);
  });

  const dispatch = [
    ['start', true, PrepareSecurityRelease, 'start', []],
    ['sync', true, UpdateSecurityRelease, 'sync', []],
    ['update-date', '2030/01/01', UpdateSecurityRelease, 'updateReleaseDate', ['2030/01/01']],
    ['add-report', 'H1-1', UpdateSecurityRelease, 'addReport', ['H1-1']],
    ['remove-report', 'H1-2', UpdateSecurityRelease, 'removeReport', ['H1-2']],
    ['request-cve', true, UpdateSecurityRelease, 'requestCVEs', []],
    ['pre-release', '../site', SecurityBlog, 'createPreRelease', ['../site']],
    ['post-release', '../site', SecurityBlog, 'createPostRelease', ['../site']],
    ['notify-pre-release', true, SecurityAnnouncement, 'notifyPreRelease', []],
    ['cleanup', true, PrepareSecurityRelease, 'cleanup', []]
  ];

  for (const [flag, value, Klass, method, expectedArgs] of dispatch) {
    it(`dispatches --${flag} to ${Klass.name}#${method}`, async() => {
      const calls = [];
      stub(Klass.prototype, method, async function(...args) {
        calls.push(args);
        return 'done';
      });
      await handler({ [flag]: value });
      assert.deepStrictEqual(calls, [expectedArgs]);
    });
  }

  it('shows help when no option is given', () => {
    let shown = 0;
    builder({
      options() { return this; },
      example() { return this; },
      showHelp() { shown++; }
    });
    assert.strictEqual(handler({}), undefined);
    assert.strictEqual(shown, 1);
  });

  it('propagates unexpected errors', async() => {
    stub(PrepareSecurityRelease.prototype, 'start', async() => {
      throw new Error('boom');
    });
    await assert.rejects(handler({ start: true }), /boom/);
  });

  for (const error of [
    Object.assign(new Error('x'), { name: 'ExitPromptError' }),
    Object.assign(new Error('x'), { name: 'AbortPromptError' }),
    new Error('User force closed the prompt')
  ]) {
    it(`reports an aborted prompt (${error.name}: ${error.message})`, async() => {
      const warnings = [];
      const exitCodes = [];
      stub(CLI.prototype, 'warn', (text) => warnings.push(text));
      stub(CLI.prototype, 'setExitCode', (code) => exitCodes.push(code));
      stub(PrepareSecurityRelease.prototype, 'cleanup', async() => {
        throw error;
      });
      await handler({ cleanup: true });
      assert.deepStrictEqual(warnings, ['Aborted.']);
      assert.deepStrictEqual(exitCodes, [1]);
    });
  }
});
