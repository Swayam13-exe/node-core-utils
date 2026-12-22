import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';

import { builder, handler, command } from '../../components/git/land.js';

function createFakeYargs() {
  const fake = {
    calls: { options: [], positional: [], examples: [], epilogue: [] },
    helpCount: 0,
    options(o) { fake.calls.options.push(o); return fake; },
    positional(name, o) { fake.calls.positional.push([name, o]); return fake; },
    epilogue(e) { fake.calls.epilogue.push(e); return fake; },
    example(cmd, desc) { fake.calls.examples.push([cmd, desc]); return fake; },
    showHelp() { fake.helpCount++; }
  };
  return fake;
}

describe('git node land', () => {
  let yargs;

  beforeEach(() => {
    yargs = createFakeYargs();
    builder(yargs);
  });

  it('exports the land command signature', () => {
    assert.strictEqual(command, 'land [prid|options]');
  });

  it('registers all actions and options in the builder', () => {
    assert.strictEqual(yargs.calls.options.length, 1);
    const opts = yargs.calls.options[0];
    for (const name of [
      'apply', 'amend', 'continue', 'final', 'abort', 'backport',
      'gpg-sign', 'autorebase', 'fixupAll', 'oneCommitMax',
      'yes', 'skipRefs', 'lint', 'checkCI'
    ]) {
      assert.ok(name in opts, `missing option ${name}`);
    }
    assert.strictEqual(opts.checkCI.default, true);
    assert.strictEqual(opts.yes.default, false);
    assert.strictEqual(opts.continue.alias, 'c');
    assert.strictEqual(yargs.calls.positional[0][0], 'prid');
    assert.strictEqual(yargs.calls.epilogue.length, 1);
    assert.strictEqual(yargs.calls.examples.length, 6);
  });

  it('shows help when prid is neither an integer nor a PR URL', () => {
    const result = handler({ prid: 'not-a-pr' });
    assert.strictEqual(result, undefined);
    assert.strictEqual(yargs.helpCount, 1);
  });

  it('shows help when no action is provided', () => {
    assert.strictEqual(handler({}), undefined);
    assert.strictEqual(yargs.helpCount, 1);
  });

  it('shows help when more than one action is provided', () => {
    assert.strictEqual(handler({ abort: true, final: true }), undefined);
    assert.strictEqual(yargs.helpCount, 1);
  });

  it('ignores falsy actions when counting provided ones', () => {
    handler({ abort: false, final: false, amend: false });
    assert.strictEqual(yargs.helpCount, 1);
  });
});
