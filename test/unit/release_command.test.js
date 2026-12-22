import { describe, it } from 'node:test';
import assert from 'node:assert';

import * as releaseCommand from '../../components/git/release.js';

function fakeYargs() {
  const calls = { options: null, positional: [], examples: [], helpShown: 0 };
  const yargs = {
    options(opts) {
      calls.options = opts;
      return yargs;
    },
    positional(name, config) {
      calls.positional.push({ name, config });
      return yargs;
    },
    example(cmd, desc) {
      calls.examples.push({ cmd, desc });
      return yargs;
    },
    showHelp() {
      calls.helpShown++;
    }
  };
  return { yargs, calls };
}

describe('git release command: metadata', () => {
  it('exports the command name and description', () => {
    assert.strictEqual(releaseCommand.command, 'release [prid..]');
    assert.match(releaseCommand.describe, /release/i);
  });
});

describe('git release command: builder', () => {
  it('registers options, the prid positional and examples', () => {
    const { yargs, calls } = fakeYargs();
    const result = releaseCommand.builder(yargs);
    assert.strictEqual(result, yargs);

    for (const name of [
      'gpg-sign', 'newVersion', 'prepare', 'promote', 'fetchFrom',
      'releaseDate', 'run', 'security', 'skipBranchDiff', 'startLTS', 'yes'
    ]) {
      assert.ok(name in calls.options, `missing option ${name}`);
    }
    assert.strictEqual(calls.options.yes.default, false);
    assert.strictEqual(calls.options['gpg-sign'].alias, 'S');
    assert.strictEqual(calls.positional.length, 1);
    assert.strictEqual(calls.positional[0].name, 'prid');
    assert.strictEqual(calls.positional[0].config.type, 'string');
    assert.ok(calls.examples.length >= 4);
  });

  it('coerces --security without a value to true', () => {
    const { yargs, calls } = fakeYargs();
    releaseCommand.builder(yargs);
    const { coerce } = calls.options.security;
    assert.strictEqual(coerce(''), true);
    assert.strictEqual(coerce(true), true);
    assert.strictEqual(coerce('/path/to/vulnerabilities.json'),
      '/path/to/vulnerabilities.json');
  });
});

describe('git release command: handler', () => {
  it('shows help when neither --prepare nor --promote is given', () => {
    const { yargs, calls } = fakeYargs();
    releaseCommand.builder(yargs);
    const result = releaseCommand.handler({ prid: [] });
    assert.strictEqual(result, undefined);
    assert.strictEqual(calls.helpShown, 1);
  });
});
