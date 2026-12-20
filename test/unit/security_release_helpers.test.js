import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  SecurityRelease,
  NEXT_SECURITY_RELEASE_FOLDER,
  NEXT_SECURITY_RELEASE_REPOSITORY,
  confirmSecurityStep,
  createIssue,
  formatDateToYYYYMMDD,
  getReportSeverity,
  getSummary,
  getVulnerabilitiesJSON,
  getVulnerabilitiesJSONPath,
  validateDate,
  writeSecurityFile
} from '../../lib/security-release/security-release.js';

function createCli(answer = true) {
  const calls = { prompts: [], ok: [], error: [], info: [] };
  return {
    calls,
    async prompt(message) {
      calls.prompts.push(message);
      return answer;
    },
    ok(m) { calls.ok.push(m); },
    error(m) { calls.error.push(m); },
    info(m) { calls.info.push(m); },
    startSpinner() {},
    stopSpinner() {}
  };
}

describe('security-release: confirmSecurityStep', () => {
  it('includes the detail in the prompt', async() => {
    const cli = createCli(true);
    await confirmSecurityStep(cli, 'do thing', 'some detail');
    assert.strictEqual(cli.calls.prompts[0], 'Allow action: do thing?\n\nsome detail');
  });

  it('omits detail when not given', async() => {
    const cli = createCli(true);
    await confirmSecurityStep(cli, 'do thing');
    assert.strictEqual(cli.calls.prompts[0], 'Allow action: do thing?');
  });

  it('throws when the user declines', async() => {
    await assert.rejects(
      confirmSecurityStep(createCli(false), 'do thing'),
      /Aborted: do thing\./);
  });
});

describe('security-release: file helpers', () => {
  it('does not write the file when the user declines', async() => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-release-'));
    try {
      const file = path.join(dir, 'out.json');
      await assert.rejects(writeSecurityFile(createCli(false), file, 'x'), /Aborted/);
      assert.strictEqual(fs.existsSync(file), false);
      await writeSecurityFile(createCli(true), file, 'hello');
      assert.strictEqual(fs.readFileSync(file, 'utf8'), 'hello');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads vulnerabilities.json from the cwd based folder', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-release-'));
    const cwd = process.cwd();
    try {
      fs.mkdirSync(path.join(dir, NEXT_SECURITY_RELEASE_FOLDER), { recursive: true });
      process.chdir(dir);
      const jsonPath = getVulnerabilitiesJSONPath();
      fs.writeFileSync(jsonPath, JSON.stringify({ reports: [] }));
      assert.deepStrictEqual(getVulnerabilitiesJSON(createCli()), { reports: [] });
      const release = new SecurityRelease(createCli());
      assert.strictEqual(release.getVulnerabilitiesJSONPath(), jsonPath);
      assert.deepStrictEqual(release.readVulnerabilitiesJSON(), { reports: [] });
    } finally {
      process.chdir(cwd);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('security-release: report helpers', () => {
  it('getSummary returns the team summary only', () => {
    const report = { relationships: { summaries: { data: [
      { attributes: { category: 'researcher', content: 'no' } },
      { attributes: { category: 'team', content: 'yes' } }
    ] } } };
    assert.strictEqual(getSummary(report), 'yes');
    assert.strictEqual(getSummary({}), undefined);
    assert.strictEqual(getSummary({ relationships: { summaries: { data: [
      { attributes: { category: 'researcher', content: 'no' } }
    ] } } }), undefined);
  });

  it('getReportSeverity falls back to empty strings', () => {
    assert.deepStrictEqual(getReportSeverity({ relationships: {} }), {
      rating: '', cvss_vector_string: '', weakness_id: ''
    });
    assert.deepStrictEqual(getReportSeverity({ relationships: {
      severity: { data: { attributes: { rating: 'high', cvss_vector_string: 'CVSS:3' } } },
      weakness: { data: { id: '79' } }
    } }), { rating: 'high', cvss_vector_string: 'CVSS:3', weakness_id: '79' });
  });

  it('validateDate rejects invalid dates', () => {
    assert.doesNotThrow(() => validateDate('2026-01-20'));
    assert.throws(() => validateDate('nope'), /Invalid date format/);
    assert.throws(() => validateDate('1960-01-01'), /Invalid date format/);
  });

  it('formatDateToYYYYMMDD zero pads', () => {
    assert.strictEqual(formatDateToYYYYMMDD(new Date(2026, 0, 5)), '2026/01/05');
  });
});

describe('security-release: createIssue', () => {
  it('returns the issue url', async() => {
    const cli = createCli(true);
    const req = { async createIssue(title, content, repo) {
      assert.deepStrictEqual([title, content, repo],
        ['T', 'C', NEXT_SECURITY_RELEASE_REPOSITORY]);
      return { html_url: 'https://example.test/1' };
    } };
    const url = await createIssue('T', 'C', NEXT_SECURITY_RELEASE_REPOSITORY, { cli, req });
    assert.strictEqual(url, 'https://example.test/1');
    assert.deepStrictEqual(cli.calls.ok, ['Created: https://example.test/1']);
  });
});

describe('security-release: SecurityRelease.getAffectedVersions', () => {
  it('returns unique lines sorted from newest to oldest', () => {
    const release = new SecurityRelease(createCli());
    const content = { reports: [
      { affectedVersions: ['18.x', '22.x'] },
      { affectedVersions: ['v20.1.0', '22.x'] }
    ] };
    assert.strictEqual(release.getAffectedVersions(content), '22.x, 20.x, 18.x');
  });
});
