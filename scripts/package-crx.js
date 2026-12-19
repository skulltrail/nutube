import crx3 from 'crx3';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

if (process.argv[2] !== 'crx') {
  console.error('For optional CRX packaging, run npm run package -- crx after npm run build.');
  process.exit(1);
}

const packageJson = JSON.parse(readFileSync('package.json', 'utf8'));
const version = packageJson.version;
const artifactsDir = resolve('web-ext-artifacts');
const sourceDir = resolve('dist');

if (!existsSync(sourceDir) || !existsSync(resolve(sourceDir, 'manifest.json'))) {
  console.error('Chromium build directory dist/ not found or missing manifest.json. Run "npm run build" first.');
  process.exit(1);
}

mkdirSync(artifactsDir, { recursive: true });

const crxPath = resolve(artifactsDir, `nutube-chrome-${version}.crx`);
const keyPath = process.env.CRX_KEY_PATH || process.env.CHROME_KEY_PATH || resolve(artifactsDir, 'nutube-chrome.pem');

try {
  await crx3([sourceDir], {
    crxPath,
    keyPath,
  });
  console.log(`Created ${crxPath}`);
} catch (err) {
  console.error(`Failed to create CRX package: ${err.message || err}`);
  process.exit(1);
}
