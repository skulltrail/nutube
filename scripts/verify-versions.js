import { readFileSync } from 'node:fs';

const packageJson = JSON.parse(readFileSync('package.json', 'utf8'));
const packageLock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const manifest = JSON.parse(readFileSync('src/manifest.json', 'utf8'));
const released = JSON.parse(readFileSync('.release-please-manifest.json', 'utf8'));
const versions = {
  'package.json': packageJson.version,
  'package-lock.json': packageLock.version,
  'package-lock.json root package': packageLock.packages?.['']?.version,
  'src/manifest.json': manifest.version,
};
// Release Please records the root package only after the first release PR.
if (Object.hasOwn(released, '.')) versions['.release-please-manifest.json'] = released['.'];
const expected = packageJson.version;
const mismatches = Object.entries(versions).filter(([, version]) => version !== expected);

if (mismatches.length > 0) {
  for (const [file, version] of mismatches) {
    console.error(`${file} has version ${version || 'missing'}; expected ${expected}`);
  }
  process.exit(1);
}

console.log(`All release versions match ${expected}.`);
