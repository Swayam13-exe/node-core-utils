import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert';

import {
  CITGMComparisonBuild
} from '../../lib/ci/build-types/citgm_comparison_build.js';
import { statusType } from '../../lib/ci/ci_utils.js';

function makeCli() {
  const logs = [];
  return {
    logs,
    log: msg => logs.push(msg),
    separator: msg => logs.push(`--${msg}--`)
  };
}

function fakeBuild(id, failures = [], platforms = {}) {
  const calls = [];
  return {
    id,
    jobUrl: `https://ci.example/job/${id}/`,
    sourceURL: `https://ci.example/source/${id}`,
    failures,
    results: { failures: platforms },
    calls,
    async getResults() { calls.push('getResults'); },
    displayFailure(f) { calls.push(`failure:${f}`); },
    displayHeader() { calls.push('header'); }
  };
}

const mod = names => ({ modules: names.map(name => ({ name })) });

function makeComparison(base, comparison, cli = makeCli()) {
  const build = new CITGMComparisonBuild(cli, {}, { jobid: 1, jobid2: 2 });
  build.builds = { baseBuild: base, comparisonBuild: comparison };
  return build;
}

describe('CITGMComparisonBuild', () => {
  const origTable = console.table;
  const origWarn = console.warn;
  afterEach(() => {
    console.table = origTable;
    console.warn = origWarn;
  });

  it('should create base and comparison builds', () => {
    const build = new CITGMComparisonBuild(
      makeCli(), {}, { jobid: 10, jobid2: 20, noBuild: true });
    assert.strictEqual(build.builds.baseBuild.id, 10);
    assert.strictEqual(build.builds.comparisonBuild.id, 20);
    assert.deepStrictEqual(build.failures, {
      baseBuild: [], comparisonBuild: []
    });
  });

  it('should collect build failures and skip comparison', async() => {
    const base = fakeBuild(1, ['a']);
    const comp = fakeBuild(2, ['b', 'c']);
    const build = makeComparison(base, comp);
    const result = await build.getResults();
    assert.strictEqual(result, undefined);
    assert.deepStrictEqual(build.failures, {
      baseBuild: ['a'], comparisonBuild: ['b', 'c']
    });
    build.display();
    assert.deepStrictEqual(base.calls, ['getResults', 'failure:a']);
    assert.deepStrictEqual(
      comp.calls, ['getResults', 'failure:b', 'failure:c']);
  });

  it('should report new failures per platform', async() => {
    const base = fakeBuild(1, [], { linux: mod(['x']), mac: mod(['y']) });
    const comp = fakeBuild(2, [], {
      linux: mod(['x', 'z']),
      mac: mod(['y', 'z']),
      win: mod(['q'])
    });
    const cli = makeCli();
    const build = makeComparison(base, comp, cli);
    const result = await build.getResults();
    assert.strictEqual(result, statusType.FAILURE);
    assert.deepStrictEqual(build.results.failures, {
      linux: ['z'], mac: ['z'], win: []
    });
    assert.deepStrictEqual(build.results.allPlatformFailures, ['z']);

    let table;
    let warning;
    console.table = t => { table = t; };
    console.warn = w => { warning = w; };
    build.display();
    assert.deepStrictEqual(base.calls, ['getResults', 'header']);
    assert.deepStrictEqual(table, { linux: ['z'], mac: ['z'], win: [] });
    assert.strictEqual(
      warning, 'These modules failed in all platforms: z');
    assert.ok(cli.logs.includes('--Results--'));
    assert.ok(cli.logs.some(
      l => l === `${statusType.FAILURE}: 2 failures in 2 not present in 1\n\n`
    ));
  });

  it('should report success when there are no new failures', async() => {
    const base = fakeBuild(1, [], { linux: mod(['x', 'y']) });
    const comp = fakeBuild(2, [], { linux: mod(['x']) });
    const cli = makeCli();
    const build = makeComparison(base, comp, cli);
    assert.strictEqual(await build.getResults(), statusType.SUCCESS);
    assert.deepStrictEqual(build.results.failures, { linux: [] });
    build.displayBuilds();
    assert.ok(cli.logs.includes(
      `${statusType.SUCCESS}: No new failures in 2 compared to 1\n\n`));
  });

  it('should format JSON and markdown for new failures', async() => {
    const base = fakeBuild(1, [], { linux: mod(['x']), win: mod(['w']) });
    const comp = fakeBuild(2, [], {
      linux: mod(['x', 'z']),
      win: mod(['w'])
    });
    const build = makeComparison(base, comp);
    await build.getResults();

    assert.deepStrictEqual(build.formatAsJson(), {
      baseBuild: {
        source: base.sourceURL,
        upstream: comp.jobUrl
      },
      comparisonBuild: {
        source: comp.sourceURL,
        upstream: base.jobUrl
      },
      linux: ['z'],
      win: []
    });

    assert.strictEqual(build.formatAsMarkdown(),
      '# CITGM Data for [#1](https://ci.example/job/1/) - ' +
      '[#2](https://ci.example/job/2/)\n\n' +
      '## New Failures in job [#2](https://ci.example/job/2/)\n\n' +
      '### linux\n\n* z\n\n' +
      '### win\n\nNone.\n\n');
  });

  it('should format markdown for a lowercase success result', () => {
    const build = makeComparison(fakeBuild(1), fakeBuild(2));
    build.result = 'success';
    assert.strictEqual(build.formatAsMarkdown(),
      '# CITGM Data for [#1](https://ci.example/job/1/) - ' +
      '[#2](https://ci.example/job/2/)\n\n' +
      'No new failures in 2 compared to 1');
  });
});
