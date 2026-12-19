import { describe, it } from 'node:test';
import assert from 'node:assert';

import UpdateSecurityRelease, {
  CVE_SOURCES,
  resolveCveSource
} from '../../lib/update_security_release.js';

describe('update_security_release: resolveCveSource', () => {
  it('exposes the supported CVE sources', () => {
    assert.deepStrictEqual(CVE_SOURCES, ['hackerone', 'openjs-cna']);
  });

  it('defaults to hackerone for missing, null or no config', () => {
    assert.strictEqual(resolveCveSource(), 'hackerone');
    assert.strictEqual(resolveCveSource({ cve_source: null }), 'hackerone');
  });

  it('lists the allowed sources in the error for unknown values', () => {
    assert.throws(
      () => resolveCveSource({ cve_source: 'nvd' }),
      /Unknown cve_source "nvd"; expected one of: hackerone, openjs-cna/
    );
  });
});

describe('update_security_release: getNodeProgramId', () => {
  it('returns the id of the nodejs program', async() => {
    const release = new UpdateSecurityRelease({});
    const req = {
      getPrograms: async() => ({
        data: [
          { id: '1', attributes: { handle: 'other' } },
          { id: '2', attributes: { handle: 'nodejs' } }
        ]
      })
    };
    assert.strictEqual(await release.getNodeProgramId(req), '2');
  });

  it('returns undefined when there is no nodejs program', async() => {
    const release = new UpdateSecurityRelease({});
    const req = {
      getPrograms: async() => ({ data: [{ id: '1', attributes: { handle: 'other' } }] })
    };
    assert.strictEqual(await release.getNodeProgramId(req), undefined);
  });
});

describe('update_security_release: calculateVersions', () => {
  const supportedVersions = [{ major: 24, version: '24.18.0' }];

  it('uses the next minor version once a minor release is chosen', async() => {
    const release = new UpdateSecurityRelease({
      prompt: async() => '24.18.0',
      promptRadio: async(message, choices) => choices[1]
    });

    const { h1AffectedVersions, patchedVersions } =
      await release.calculateVersions(['24.x'], supportedVersions, []);

    assert.deepStrictEqual(patchedVersions, ['24.19.0']);
    assert.deepStrictEqual(h1AffectedVersions, [{
      vendor: 'nodejs',
      product: 'node',
      func: '<=',
      version: '24.18.0',
      versionType: 'semver',
      affected: true
    }]);
  });

  it('marks valid EOL versions as affected and skips invalid ones', async() => {
    const release = new UpdateSecurityRelease({
      prompt: async() => '24.18.0',
      promptRadio: async(message, choices) => choices[0]
    });

    const { h1AffectedVersions } = await release.calculateVersions(
      ['24.x'],
      supportedVersions,
      [{ version: 'v18.20.8' }, { version: 'not-a-version' }, { version: '16.0.0' }]
    );

    assert.deepStrictEqual(
      h1AffectedVersions.map(({ version }) => version),
      ['24.18.0', '18.20.8', '16.0.0']
    );
    assert.ok(h1AffectedVersions.every(({ affected, func }) => affected && func === '<='));
  });
});
