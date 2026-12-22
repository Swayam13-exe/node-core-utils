import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import nodePath from 'node:path';
import TestCLI from '../fixtures/test_cli.js';
import sinon from 'sinon';

import {
  WPTUpdater, ResourcesUpdater, InterfacesUpdater
} from '../../lib/wpt/index.js';

function makeRequest(entries) {
  return {
    gql: sinon.stub().resolves({
      repository: { object: { entries } }
    }),
    buffer: sinon.stub().resolves(Buffer.from('downloaded'))
  };
}

function withTempDir(fn) {
  return async() => {
    const tempDir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'ncu-wpt-'));
    try {
      await fn(tempDir, nodePath.join(tempDir, 'test', 'fixtures', 'wpt'));
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  };
}

describe('WPT updaters', () => {
  it('skips the update when local commit matches upstream',
    withTempDir(async(tempDir, fixtures) => {
      fs.mkdirSync(fixtures, { recursive: true });
      fs.writeFileSync(nodePath.join(fixtures, 'versions.json'),
        JSON.stringify({ url: { commit: 'abcdef1234567', path: 'url' } }));
      const request = makeRequest([]);
      const updater = new WPTUpdater(
        'url', new TestCLI(), request, tempDir, 'abcdef1234567');
      assert.strictEqual(await updater.checkNeedsUpdate(), false);
      await updater.update();
      assert.strictEqual(request.buffer.callCount, 0);
      assert.strictEqual(request.gql.callCount, 0);
    }));

  it('requires update when the upstream commit differs',
    withTempDir(async(tempDir, fixtures) => {
      fs.mkdirSync(fixtures, { recursive: true });
      fs.writeFileSync(nodePath.join(fixtures, 'versions.json'),
        JSON.stringify({ url: { commit: 'abcdef1234567', path: 'url' } }));
      const updater = new WPTUpdater(
        'url', new TestCLI(), makeRequest([]), tempDir, 'fedcba7654321');
      assert.strictEqual(await updater.checkNeedsUpdate(), true);
    }));

  it('ResourcesUpdater excludes test directories',
    withTempDir(async(tempDir, fixtures) => {
      fs.mkdirSync(fixtures, { recursive: true });
      fs.writeFileSync(nodePath.join(fixtures, 'versions.json'), '{}');
      const request = makeRequest([
        { name: 'testharness.js', type: 'blob' },
        { name: 'test/skip.js', type: 'blob' },
        { name: 'chromium/skip.js', type: 'blob' },
        { name: 'webidl2/test/skip.js', type: 'blob' }
      ]);
      const cli = new TestCLI();
      const updater = new ResourcesUpdater(cli, request, tempDir, 'testcommit');
      await updater.update();

      const dir = nodePath.join(fixtures, 'resources');
      assert.deepStrictEqual(fs.readdirSync(dir), ['testharness.js']);
      assert.deepStrictEqual(
        JSON.parse(fs.readFileSync(nodePath.join(fixtures, 'versions.json'), 'utf8')),
        { resources: { commit: 'testcommit', path: 'resources' } }
      );
      assert(cli._calls.log.some(
        args => args[0] === 'Excluded 3 files, 1 files to write.'));
    }));

  it('InterfacesUpdater pulls only supported IDL files and warns',
    withTempDir(async(tempDir, fixtures) => {
      fs.mkdirSync(fixtures, { recursive: true });
      fs.writeFileSync(nodePath.join(fixtures, 'versions.json'),
        JSON.stringify({ zzz: { commit: 'c', path: 'zzz' } }));
      const request = makeRequest([
        { name: 'url.idl', type: 'blob' },
        { name: 'dom.idl', type: 'blob' }
      ]);
      const cli = new TestCLI();
      const updater = new InterfacesUpdater(
        cli, request, tempDir, 'testcommit', ['url', 'missing']);
      await updater.update();

      assert.deepStrictEqual(
        fs.readdirSync(nodePath.join(fixtures, 'interfaces')), ['url.idl']);
      assert.deepStrictEqual(cli._calls.warn,
        [['Couldn\'t find missing.idl in the upstream']]);
      const versions = JSON.parse(
        fs.readFileSync(nodePath.join(fixtures, 'versions.json'), 'utf8'));
      // keys are sorted alphabetically
      assert.deepStrictEqual(Object.keys(versions), ['interfaces', 'zzz']);
    }));
});
