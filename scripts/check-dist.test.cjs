'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { checkPackage } = require('./check-package.cjs');
const { checkDist } = require('./check-dist.cjs');

const compiler = require.resolve('typescript/bin/tsc');
const compilerDirectory = path.dirname(require.resolve('typescript/package.json'));
const compilerVersion = require('typescript/package.json').version;

function runNpm(args, cwd) {
  const result = spawnSync(process.env.npm_execpath ? process.execPath : 'npm',
    process.env.npm_execpath ? [process.env.npm_execpath, ...args] : args,
    { cwd, encoding: 'utf8', timeout: 60_000 });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout;
}

function fixture(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'sdk-dist-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const write = (name, contents) => {
    mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    writeFileSync(path.join(directory, name), contents);
  };
  write('package.json', JSON.stringify({
    name: 'sdk-dist-fixture', version: '1.0.0', main: 'dist/index.js', types: 'dist/index.d.ts',
    files: ['dist', 'README.md', 'LICENSE'], scripts: { prepare: 'node -e "process.exit(71)"' },
  }));
  write('package-lock.json', JSON.stringify({ packages: { 'node_modules/typescript': { version: compilerVersion } } }));
  write('README.md', 'Fixture documentation');
  write('LICENSE', 'Fixture license');
  write('tsconfig.json', JSON.stringify({
    compilerOptions: { target: 'ES2020', module: 'CommonJS', declaration: true, outDir: 'dist', types: [] },
    include: ['src'],
  }));
  write('src/index.ts', 'export const value = "before";\n');
  mkdirSync(path.join(directory, 'node_modules'), { recursive: true });
  symlinkSync(compilerDirectory, path.join(directory, 'node_modules', 'typescript'), 'junction');
  const build = () => {
    const result = spawnSync(process.execPath, [compiler, '--project', path.join(directory, 'tsconfig.json')], {
      encoding: 'utf8', timeout: 60_000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  };
  build();
  return { directory, write, build };
}

test('accepts a fresh build without changing tracked outputs', t => {
  const { directory } = fixture(t);
  const before = readFileSync(path.join(directory, 'dist/index.js'));
  assert.equal(checkDist(directory), 2);
  assert.deepEqual(readFileSync(path.join(directory, 'dist/index.js')), before);
  assert.deepEqual(readdirSync(directory).sort(),
    ['LICENSE', 'README.md', 'dist', 'node_modules', 'package-lock.json', 'package.json', 'src', 'tsconfig.json']);
});

test('rejects source changes that the existing package check would ship as stale runtime and types', t => {
  const { directory, write, build } = fixture(t);
  write('src/index.ts', 'export const value = "after";\n');
  assert.equal(checkPackage(directory), 5);
  const consumer = mkdtempSync(path.join(os.tmpdir(), 'sdk-dist-consumer-'));
  t.after(() => rmSync(consumer, { recursive: true, force: true }));
  const [packed] = JSON.parse(runNpm(['pack', '--ignore-scripts', '--json', '--pack-destination', consumer], directory));
  runNpm(['install', path.join(consumer, packed.filename), '--prefix', consumer,
    '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], consumer);
  assert.equal(require(path.join(consumer, 'node_modules/sdk-dist-fixture')).value, 'before');
  assert.match(readFileSync(path.join(consumer, 'node_modules/sdk-dist-fixture/dist/index.d.ts'), 'utf8'), /before/);
  assert.throws(() => checkDist(directory), /stale dist\/index\.d\.ts[\s\S]*stale dist\/index\.js/);
  assert.match(readFileSync(path.join(directory, 'dist/index.js'), 'utf8'), /before/);
  build();
  assert.equal(checkDist(directory), 2);
  assert.match(readFileSync(path.join(directory, 'dist/index.js'), 'utf8'), /after/);
});

for (const file of ['index.js', 'index.d.ts']) {
  test(`rejects edited ${file} even when source is unchanged`, t => {
    const { directory, write } = fixture(t);
    write(`dist/${file}`, 'outdated output\n');
    assert.throws(() => checkDist(directory), new RegExp(`stale dist/${file.replaceAll('.', '\\.')}`));
  });
}

test('rejects missing outputs and obsolete files left after a source module is removed', t => {
  const { directory, write } = fixture(t);
  rmSync(path.join(directory, 'dist/index.d.ts'));
  write('dist/removed.js', 'exports.removed = true;');
  assert.throws(() => checkDist(directory), /missing dist\/index\.d\.ts[\s\S]*extra dist\/removed\.js/);
});

test('reports an absent dist without creating or repairing it', t => {
  const { directory } = fixture(t);
  rmSync(path.join(directory, 'dist'), { recursive: true });
  assert.throws(() => checkDist(directory), /missing dist\/index\.js/);
  assert.equal(readdirSync(directory).includes('dist'), false);
});

test('rejects a compilation error without changing existing output', t => {
  const { directory, write } = fixture(t);
  const before = readFileSync(path.join(directory, 'dist/index.js'));
  write('src/index.ts', 'export const value: number = "invalid";\n');
  assert.throws(() => checkDist(directory), /TypeScript build failed/);
  assert.deepEqual(readFileSync(path.join(directory, 'dist/index.js')), before);
});

test('refuses a compiler version different from the lockfile', t => {
  const { directory, write } = fixture(t);
  write('package-lock.json', JSON.stringify({ packages: { 'node_modules/typescript': { version: '0.0.0' } } }));
  assert.throws(() => checkDist(directory), /Installed TypeScript differs from package-lock/);
});

test('the CLI fails for stale output instead of rebuilding it', t => {
  const { directory, write } = fixture(t);
  write('src/index.ts', 'export const value = "after";\n');
  const result = spawnSync(process.execPath, [path.join(__dirname, 'check-dist.cjs')], {
    cwd: directory, encoding: 'utf8', timeout: 65_000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /stale dist\/index\.js/);
  assert.match(readFileSync(path.join(directory, 'dist/index.js'), 'utf8'), /before/);
});
