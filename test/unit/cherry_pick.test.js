import { describe, it } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';

import CherryPick from '../../lib/cherry_pick.js';

function stubCli() {
  return {
    warn() {},
    ok() {},
    log() {},
    async prompt() { return 'CVE-2026-XXXXX'; }
  };
}

describe('CherryPick: prototype wiring', () => {
  // `amend()` is borrowed from LandingSession and calls
  // `this.generateAmendedMessage()`, so it must be borrowed too.
  for (const method of [
    'downloadAndPatch',
    'validateLint',
    'getMessagePath',
    'saveMessage',
    'generateAmendedMessage'
  ]) {
    it(`borrows ${method} from LandingSession`, () => {
      assert.strictEqual(typeof CherryPick.prototype[method], 'function');
    });
  }
});

describe('CherryPick: generateAmendedMessage', () => {
  it('adds the CVE-ID trailer from cveIds during a security cherry-pick', async() => {
    const cp = new CherryPick(896, process.cwd(), stubCli(), {
      owner: 'nodejs-private',
      repo: 'node-private',
      includeCVE: true,
      cveIds: ['CVE-2026-58044']
    });
    cp.metadata = 'PR-URL: https://github.com/nodejs-private/node-private/pull/896\n' +
      'Reviewed-By: Robert Nagy <ronagy@icloud.com>';

    const original = 'sqlite: invalidate tag store iterators on statement reset\n\n' +
      'PR-URL: https://github.com/nodejs/node/pull/123';

    const amended = await cp.generateAmendedMessage(original);
    assert.match(amended, /CVE-ID: CVE-2026-58044/);
  });
});

describe('CherryPick: option getters', () => {
  it('uses defaults when no options are given', () => {
    const cp = new CherryPick(1, process.cwd(), stubCli());
    assert.strictEqual(cp.owner, 'nodejs');
    assert.strictEqual(cp.repo, 'node');
    assert.strictEqual(cp.includeCVE, false);
    assert.strictEqual(cp.promptAmend, true);
    assert.strictEqual(cp.cveIds, null);
    assert.strictEqual(cp.vulnCveMap, null);
    assert.strictEqual(cp.lint, undefined);
    assert.strictEqual(cp.skipMessagePrompt, false);
  });

  it('returns provided options', () => {
    const vulnCveMap = new Map([['a', 'b']]);
    const cp = new CherryPick(1, process.cwd(), stubCli(), {
      owner: 'foo',
      repo: 'bar',
      lint: true,
      includeCVE: true,
      cveIds: ['CVE-1'],
      vulnCveMap,
      promptAmend: false,
      skipMessagePrompt: true,
      upstream: 'origin',
      gpgSign: true
    });
    assert.strictEqual(cp.owner, 'foo');
    assert.strictEqual(cp.repo, 'bar');
    assert.strictEqual(cp.lint, true);
    assert.strictEqual(cp.includeCVE, true);
    assert.deepStrictEqual(cp.cveIds, ['CVE-1']);
    assert.strictEqual(cp.vulnCveMap, vulnCveMap);
    assert.strictEqual(cp.promptAmend, false);
    assert.strictEqual(cp.skipMessagePrompt, true);
    assert.strictEqual(cp.upstream, 'origin');
    assert.strictEqual(cp.gpgSign, true);
  });
});

describe('CherryPick: paths and no-ops', () => {
  it('resolves pullDir under the ncu dir using the PR id', () => {
    const cp = new CherryPick(42, process.cwd(), stubCli());
    assert.ok(cp.ncuDir.length > 0);
    assert.strictEqual(path.basename(cp.pullDir), '42');
    assert.strictEqual(path.dirname(cp.pullDir), path.resolve(cp.ncuDir));
  });

  it('readyToAmend is true and the no-ops return undefined', () => {
    const cp = new CherryPick(1, process.cwd(), stubCli());
    assert.strictEqual(cp.readyToAmend(), true);
    assert.strictEqual(cp.startAmending(), undefined);
    assert.strictEqual(cp.saveCommitInfo(), undefined);
  });
});
