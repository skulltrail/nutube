import { expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

it('passes only the production signing pair to an unlisted build and isolates its version', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nutube-'));
  try {
    mkdirSync(join(dir, 'dist-firefox/icons'), { recursive: true });
    mkdirSync(join(dir, 'node_modules/web-ext/bin'), { recursive: true });
    const files = ['background.js', 'content.js', 'dashboard.js', 'dashboard.html', 'options.js',
      'options.html', 'popup.js', 'popup.html', 'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png'];
    for (const file of [...files, 'background.js.map', 'content.js.map', 'dashboard.js.map', 'unexpected.txt']) {
      writeFileSync(join(dir, 'dist-firefox', file), '');
    }
    writeFileSync(join(dir, 'dist-firefox/manifest.json'),
      JSON.stringify({ version: '1.0.0', browser_specific_settings: { gecko: { id: 'nutube@skulltrail' } } }));
    writeFileSync(join(dir, 'infisical'), `#!/bin/sh
[ "$1 $2 $4 $5" = "secrets get --env prod" ] || exit 1
case "$3" in
  WEB_EXT_API_KEY|WEB_EXT_API_SECRET) echo "fake-$3" ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
    writeFileSync(join(dir, 'node_modules/web-ext/bin/web-ext.js'), `
const fs = require('node:fs');
const args = process.argv;
const source = args[args.indexOf('--source-dir')+1];
if (args[args.indexOf('--channel')+1] !== 'unlisted' ||
    fs.existsSync(source+'/unexpected.txt') ||
    require(source+'/manifest.json').version !== '1.0.0.1' ||
    require(process.cwd()+'/dist-firefox/manifest.json').version !== '1.0.0' ||
    args.some(arg => arg.includes('fake-')) ||
    process.env.WEB_EXT_API_KEY !== 'fake-WEB_EXT_API_KEY' ||
    process.env.WEB_EXT_API_SECRET !== 'fake-WEB_EXT_API_SECRET') process.exit(1);
console.error(process.env.WEB_EXT_API_SECRET);
if (process.env.MOCK_AGREEMENT) {
  console.error('Upload failed: Please read and accept our Firefox Add-on Distribution Agreement');
  process.exit(1);
}
console.log('Signed xpi downloaded: /example/nutube.xpi');
`);
    const run = (agreement = '') => spawnSync(process.execPath, [resolve('scripts/sign.js'), '--version', '1.0.0.1'], {
      env: { PATH: dir + ':' + process.env.PATH, WEB_EXT_API_KEY: 'stale', MOCK_AGREEMENT: agreement },
      cwd: dir, encoding: 'utf8',
    });
    const result = run();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('nutube.xpi');
    expect(result.stdout + result.stderr).not.toContain('fake-');
    const blocked = run('required');
    expect(blocked.status).toBe(1);
    expect(blocked.stderr).toContain('Firefox Add-on Distribution Agreement');
    expect(blocked.stdout + blocked.stderr).not.toContain('fake-');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
