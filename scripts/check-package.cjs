#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function sourceOutputs(directory, relative = '') {
  return readdirSync(path.join(directory, relative), { withFileTypes: true }).flatMap(entry => {
    const name = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) return sourceOutputs(directory, name);
    if (!/\.tsx?$/.test(name) || name.endsWith('.d.ts')) return [];
    const stem = name.replace(/\.tsx?$/, '');
    return [`dist/${stem}.js`, `dist/${stem}.d.ts`];
  });
}

function checkPackage(directory = process.cwd()) {
  const manifest = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'));
  // npm supplies its CLI path to npm scripts, including on Windows.
  const executable = process.env.npm_execpath ? process.execPath : 'npm';
  const runNpm = args => {
    const commandArgs = process.env.npm_execpath ? [process.env.npm_execpath, ...args] : args;
    const result = spawnSync(executable, commandArgs, {
      cwd: directory,
      encoding: 'utf8',
      timeout: 60_000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, npm_config_update_notifier: 'false' },
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, `npm ${args[0]} failed: ${result.stderr.trim()}`);
    return result.stdout.trim();
  };
  // Older npm/pacote versions can run prepare even with --ignore-scripts.
  // Refuse before packing instead of relying on that flag alone.
  const version = runNpm(['--version']);
  const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  assert.ok(parts && (Number(parts[1]) > 11 ||
    (Number(parts[1]) === 11 && Number(parts[2]) >= 9)),
  `Package checks require npm 11.9.0 or later to skip lifecycle scripts (found ${version}).`);
  const packages = JSON.parse(runNpm(['pack', '--dry-run', '--ignore-scripts', '--json']));
  assert.equal(packages.length, 1, 'Expected one packed SDK');
  const files = new Set(packages[0].files.map(file => file.path));
  const unexpected = [...files].filter(file =>
    !['package.json', 'README.md', 'LICENSE'].includes(file) &&
    !(file.startsWith('dist/') && !file.split('/').some(part => part === '.' || part === '..')));
  assert.deepEqual(unexpected, [], `Unexpected packed files: ${unexpected.join(', ')}`);

  const required = ['package.json', 'README.md', 'LICENSE', ...sourceOutputs(path.join(directory, 'src'))];
  for (const key of ['main', 'types']) {
    assert.equal(typeof manifest[key], 'string', `Missing package ${key} entrypoint`);
    const entrypoint = manifest[key].replace(/^\.\//, '');
    assert.ok(entrypoint.startsWith('dist/'), `${key} must point inside dist`);
    required.push(entrypoint);
  }
  const missing = [...new Set(required)].filter(file => !files.has(file));
  assert.deepEqual(missing, [], `Missing packed files: ${missing.join(', ')}`);
  return files.size;
}

if (require.main === module) {
  try {
    console.log(`Package surface verified (${checkPackage()} files).`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { checkPackage };
