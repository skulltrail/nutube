import { mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const archive = 'web-ext-artifacts/nutube-source.zip';
const sourcePaths = [
  '.release-please-manifest.json',
  'README.md',
  'package.json',
  'package-lock.json',
  'build.js',
  'scripts',
  'src',
  'assets/icons',
];

mkdirSync('web-ext-artifacts', { recursive: true });
rmSync(archive, { force: true });

const result = spawnSync('zip', ['-q', '-r', archive, ...sourcePaths, '-x', '*/CLAUDE.md', '*/.DS_Store'], {
  stdio: 'inherit',
});

if (result.error) {
  console.error(`Could not create source archive: ${result.error.message}`);
  process.exit(1);
}

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log(`Created ${archive}`);
