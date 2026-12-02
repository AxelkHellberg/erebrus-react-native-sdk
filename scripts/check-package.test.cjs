'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { checkPackage } = require('./check-package.cjs');

function fixture(t, change = () => {}) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'sdk-package-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const manifest = {
    name: 'sdk-package-fixture', version: '1.0.0',
    main: 'dist/index.js', types: 'dist/index.d.ts',
    files: ['dist', 'README.md', 'LICENSE'],
    scripts: { prepare: 'node -e "process.exit(71)"' },
  };
  const write = (name, contents = '') => {
    mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    writeFileSync(path.join(directory, name), contents);
  };
  write('README.md', 'Fixture documentation');
  write('LICENSE', 'Fixture license');
  write('src/index.ts', 'export { Component } from "./components/Component";');
  write('src/components/Component.tsx', 'export const Component = null;');
  write('src/types/native.d.ts', 'declare module "native";');
  for (const name of ['index', 'components/Component']) {
    write(`dist/${name}.js`, 'module.exports = {};');
    write(`dist/${name}.d.ts`, 'export {};');
  }
  // These files must remain excluded, even when they exist in the checkout.
  write('example/App.tsx', 'export default null;');
  write('.local/settings.json', '{}');
  write('scripts/local.cjs', 'process.exit(71);');
  change({ directory, manifest, write });
  write('package.json', JSON.stringify(manifest));
  return directory;
}

test('checks the actual npm file list without executing prepare or writing a tarball', t => {
  const directory = fixture(t);
  assert.equal(checkPackage(directory), 7);
  assert.throws(() => readFileSync(path.join(directory, 'sdk-package-fixture-1.0.0.tgz')), { code: 'ENOENT' });
});

for (const unwanted of ['example', '.local', 'scripts']) {
  test(`rejects a packed ${unwanted} file`, t => {
    const directory = fixture(t, ({ manifest }) => manifest.files.push(unwanted));
    assert.throws(() => checkPackage(directory), /Unexpected packed files/);
  });
}

for (const missing of ['dist', 'dist/index.js', 'dist/index.d.ts', 'dist/components/Component.js', 'dist/components/Component.d.ts', 'README.md', 'LICENSE']) {
  test(`rejects missing ${missing}`, t => {
    const directory = fixture(t, ({ directory }) => rmSync(path.join(directory, missing), { recursive: true }));
    assert.throws(() => checkPackage(directory), /Missing packed files/);
  });
}

test('rejects a source module whose generated output was never built', t => {
  const directory = fixture(t, ({ write }) => write('src/new-module.ts', 'export const value = 1;'));
  assert.throws(() => checkPackage(directory), /dist\/new-module\.js/);
});

test('checks the declared entrypoint, including a changed entrypoint inside dist', t => {
  const directory = fixture(t, ({ manifest }) => { manifest.main = 'dist/missing.js'; });
  assert.throws(() => checkPackage(directory), /dist\/missing\.js/);
});

test('requires runtime and declaration entrypoints in the distribution', t => {
  const directory = fixture(t, ({ manifest }) => { manifest.types = 'src/index.ts'; });
  assert.throws(() => checkPackage(directory), /types must point inside dist/);
});

test('the CLI exits unsuccessfully for an invalid tarball surface', t => {
  const directory = fixture(t, ({ manifest }) => manifest.files.push('example'));
  const result = spawnSync(process.execPath, [path.join(__dirname, 'check-package.cjs')], {
    cwd: directory, encoding: 'utf8', timeout: 65_000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unexpected packed files: example\/App\.tsx/);
});

test('refuses older npm before it can pack or execute prepare', t => {
  const directory = fixture(t);
  const cli = path.join(directory, 'old-npm.cjs');
  const marker = path.join(directory, 'pack-attempted');
  writeFileSync(cli, `
    if (process.argv[2] === '--version') console.log('10.9.6');
    else require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'unexpected pack');
  `);
  const result = spawnSync(process.execPath, [path.join(__dirname, 'check-package.cjs')], {
    cwd: directory, encoding: 'utf8', timeout: 65_000,
    env: { ...process.env, npm_execpath: cli },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /require npm 11\.9\.0 or later/);
  assert.throws(() => readFileSync(marker), { code: 'ENOENT' });
});
