import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, it } from 'vitest';

function setup(...args: string[]) {
  return spawnSync(process.execPath, ['scripts/install.js', ...args], { encoding: 'utf8' });
}

it.each(['firefox', 'waterfox'])('guides %s users to a temporary Gecko install', browser => {
  const result = setup(browser, '--dry-run');
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('about:debugging#/runtime/this-firefox');
  expect(result.stdout).toContain(join('dist-firefox', 'manifest.json'));
  expect(result.stdout).toContain('restart');
});

it.each(['chrome', 'helium'])('guides %s users to an unpacked Chromium install', browser => {
  const result = setup(browser, '--dry-run');
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('chrome://extensions');
  expect(result.stdout).toContain('Load unpacked');
  expect(result.stdout).not.toContain('manifest.json');
});

it.each([
  [['unknown'], 'Unknown browser'],
  [['chrome', '--xpi', 'extension.xpi'], 'only for Firefox'],
  [['firefox', '--xpi', 'extension.zip'], 'signed .xpi'],
  [['waterfox', '--xpi', 'missing.xpi'], 'not found'],
])('rejects unsupported setup arguments %j', (args, reason) => {
  const result = setup(...args, '--dry-run');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(reason);
});
