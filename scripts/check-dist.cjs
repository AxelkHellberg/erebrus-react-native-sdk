#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, readdirSync, readFileSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function filesIn(directory, relative = '') {
  return readdirSync(path.join(directory, relative), { withFileTypes: true }).flatMap(entry => {
    const name = path.posix.join(relative, entry.name);
    return entry.isDirectory() ? filesIn(directory, name) : [name];
  }).sort();
}

function checkDist(directory = process.cwd()) {
  const compilerManifest = require.resolve('typescript/package.json', { paths: [directory] });
  const compilerVersion = JSON.parse(readFileSync(compilerManifest, 'utf8')).version;
  const lock = JSON.parse(readFileSync(path.join(directory, 'package-lock.json'), 'utf8'));
  assert.equal(compilerVersion, lock.packages?.['node_modules/typescript']?.version,
    'Installed TypeScript differs from package-lock.json; run npm ci before checking dist.');

  const temporary = mkdtempSync(path.join(os.tmpdir(), 'sdk-dist-check-'));
  try {
    const output = path.join(temporary, 'dist');
    const result = spawnSync(process.execPath, [
      path.join(path.dirname(compilerManifest), 'bin', 'tsc'),
      '--project', path.join(directory, 'tsconfig.json'),
      '--outDir', output, '--incremental', 'false', '--noEmitOnError', 'true',
    ], { cwd: directory, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, `TypeScript build failed:\n${result.stdout}${result.stderr}`);
    const expected = filesIn(output);
    assert.ok(expected.length, 'TypeScript emitted no distribution files.');
    let actual;
    try {
      actual = filesIn(path.join(directory, 'dist'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      actual = [];
    }
    const missing = expected.filter(file => !actual.includes(file));
    const extra = actual.filter(file => !expected.includes(file));
    const stale = expected.filter(file => actual.includes(file) &&
      !readFileSync(path.join(output, file)).equals(readFileSync(path.join(directory, 'dist', file))));
    const differences = [
      ...missing.map(file => `missing dist/${file}`),
      ...extra.map(file => `extra dist/${file}`),
      ...stale.map(file => `stale dist/${file}`),
    ];
    assert.equal(differences.length, 0,
      `Distribution differs from a fresh build:\n${differences.join('\n')}\nRun npm run build and review the dist changes.`);
    return expected.length;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

if (require.main === module) {
  try {
    console.log(`Distribution freshness verified (${checkDist()} files).`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { checkDist };
