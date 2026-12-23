import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  GLOBAL_CONFIG,
  PROJECT_CONFIG,
  LOCAL_CONFIG,
  getNcurcPath,
  getMergedConfig,
  clearCachedConfig,
  getConfig,
  updateConfig,
  getHomeDir,
  getNcuDir
} from '../../lib/config.js';

describe('config', () => {
  let root;
  let savedXdg;

  beforeEach(() => {
    savedXdg = process.env.XDG_CONFIG_HOME;
    delete process.env.XDG_CONFIG_HOME;
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ncu-config-test-'));
    clearCachedConfig();
  });

  afterEach(() => {
    if (savedXdg === undefined) {
      delete process.env.XDG_CONFIG_HOME;
    } else {
      process.env.XDG_CONFIG_HOME = savedXdg;
    }
    clearCachedConfig();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('getNcurcPath uses XDG_CONFIG_HOME when set', () => {
    process.env.XDG_CONFIG_HOME = root;
    assert.strictEqual(getNcurcPath(), path.join(root, 'ncurc'));
  });

  it('getNcurcPath ignores the string "undefined"', () => {
    process.env.XDG_CONFIG_HOME = 'undefined';
    assert.strictEqual(getNcurcPath(), path.join(os.homedir(), '.ncurc'));
  });

  it('getHomeDir prefers XDG_CONFIG_HOME, then home, then os.homedir()', () => {
    assert.strictEqual(getHomeDir('/some/home'), '/some/home');
    assert.strictEqual(getHomeDir(), os.homedir());
    process.env.XDG_CONFIG_HOME = root;
    assert.strictEqual(getHomeDir('/some/home'), root);
  });

  it('getNcuDir joins .ncu to the dir or cwd', () => {
    assert.strictEqual(getNcuDir(root), path.join(root, '.ncu'));
    assert.strictEqual(getNcuDir(), path.join(process.cwd(), '.ncu'));
  });

  it('getConfig returns an empty object when the file is missing', () => {
    assert.deepStrictEqual(getConfig(PROJECT_CONFIG, root), {});
  });

  it('getConfig throws for an invalid config type', () => {
    assert.throws(() => getConfig(Symbol('bogus'), root), /Invalid configType/);
  });

  it('getConfig wraps parse errors', () => {
    fs.writeFileSync(path.join(root, '.ncurc'), '{not json');
    assert.throws(() => getConfig(PROJECT_CONFIG, root), (err) => {
      assert.match(err.message, /Unable to parse config file/);
      assert.ok(err.cause instanceof SyntaxError);
      return true;
    });
  });

  it('updateConfig writes and merges into project and local configs', () => {
    updateConfig(PROJECT_CONFIG, { a: 1 }, root);
    updateConfig(PROJECT_CONFIG, { b: 2 }, root);
    assert.deepStrictEqual(getConfig(PROJECT_CONFIG, root), { a: 1, b: 2 });

    updateConfig(LOCAL_CONFIG, { c: 3 }, root);
    assert.ok(fs.existsSync(path.join(root, '.ncu', 'config')));
    assert.deepStrictEqual(getConfig(LOCAL_CONFIG, root), { c: 3 });
  });

  it('updateConfig writes the global config under XDG_CONFIG_HOME', () => {
    process.env.XDG_CONFIG_HOME = root;
    updateConfig(GLOBAL_CONFIG, { token: 'x' });
    assert.deepStrictEqual(
      JSON.parse(fs.readFileSync(path.join(root, 'ncurc'), 'utf8')),
      { token: 'x' });
  });

  it('getMergedConfig merges with local > project > global precedence', () => {
    const home = path.join(root, 'home');
    process.env.XDG_CONFIG_HOME = home;
    updateConfig(GLOBAL_CONFIG, { a: 'global', b: 'global', c: 'global' });
    updateConfig(PROJECT_CONFIG, { b: 'project', c: 'project' }, root);
    updateConfig(LOCAL_CONFIG, { c: 'local' }, root);

    const merged = getMergedConfig(root, home);
    assert.strictEqual(merged.a, 'global');
    assert.strictEqual(merged.b, 'project');
    assert.strictEqual(merged.c, 'local');
    assert.strictEqual(Object.getPrototypeOf(merged), null);
  });

  it('getMergedConfig caches and applies additional overrides', () => {
    updateConfig(PROJECT_CONFIG, { a: 1 }, root);
    process.env.XDG_CONFIG_HOME = path.join(root, 'home');
    const merged = getMergedConfig(root);
    updateConfig(PROJECT_CONFIG, { a: 2 }, root);
    assert.strictEqual(getMergedConfig(root), merged);
    assert.strictEqual(getMergedConfig(root).a, 1);

    const extra = getMergedConfig(root, undefined, { a: 'extra', z: 1 });
    assert.strictEqual(extra.a, 'extra');
    assert.strictEqual(extra.z, 1);
    assert.strictEqual(merged.a, 1);

    clearCachedConfig();
    assert.strictEqual(getMergedConfig(root).a, 2);
  });

  it('refuses to overwrite an encrypted value with a plain one', () => {
    const encrypted = '-----BEGIN PGP MESSAGE-----\nabc\n-----END PGP MESSAGE-----\n';
    fs.writeFileSync(path.join(root, '.ncurc'), JSON.stringify({ secret: encrypted, plain: 'v' }));

    const raw = getConfig(PROJECT_CONFIG, root, true);
    assert.strictEqual(raw.secret, encrypted);

    const config = getConfig(PROJECT_CONFIG, root);
    assert.strictEqual(config.plain, 'v');
    assert.throws(() => { config.secret = 'plain'; },
      /Refusing to override an encrypted value/);
  });
});
