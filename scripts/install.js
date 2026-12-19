import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const gecko = new Set(['firefox', 'waterfox', 'librewolf', 'zen']);
const chromium = new Map([
  ['chrome', 'chrome'], ['helium', 'chrome'], ['chromium', 'chrome'],
  ['brave', 'brave'], ['edge', 'edge'], ['vivaldi', 'vivaldi'],
]);
const usage = `npm run setup -- <browser> [--open] [--xpi path] [--dry-run]
Browsers: ${[...gecko, ...chromium.keys()].join(', ')}
--open     Reveal the build folder or open a signed XPI in the selected browser.
--xpi      Use an existing signed Firefox add-on instead of a temporary build.
--dry-run  Show instructions without building or opening anything.`;

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.signal || result.status}.`);
}

function openAddon(browser, path) {
  const app = process.env.FIREFOX_APP;
  if (process.platform === 'darwin' && (!app || app.endsWith('.app') || !app.includes('/'))) {
    const names = { firefox: 'Firefox', waterfox: 'Waterfox', librewolf: 'LibreWolf', zen: 'Zen' };
    run('open', ['-a', app || names[browser], path]);
  } else {
    run(app || browser, [path]);
  }
}

function setup() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      open: { type: 'boolean' }, xpi: { type: 'string' },
      'dry-run': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || process.argv.length === 2) {
    console.log(usage);
    return;
  }
  const browser = positionals[0]?.toLowerCase();
  const firefox = gecko.has(browser);
  if (positionals.length !== 1 || (!firefox && !chromium.has(browser))) {
    throw new Error(`Unknown browser or extra arguments.\n${usage}`);
  }
  const dryRun = values['dry-run'];
  if (values.xpi !== undefined) {
    if (!firefox) throw new Error('XPI packages are only for Firefox and its derivatives.');
    if (!/\.xpi$/i.test(values.xpi)) throw new Error('Choose a signed .xpi file, not a ZIP.');
    const path = resolve(values.xpi);
    if (!statSync(path, { throwIfNoEntry: false })?.isFile()) throw new Error(`XPI not found: ${path}`);
    console.log(`In ${browser}, go to about:addons > gear > Install Add-on From File and select:\n${path}
Review and approve the browser prompt. The browser checks the signature.`);
    if (values.open && !dryRun) openAddon(browser, path);
    return;
  }

  const folder = resolve(firefox ? 'dist-firefox' : 'dist');
  if (!dryRun) run(process.execPath, ['build.js', ...(firefox ? ['--firefox'] : [])]);
  if (firefox) {
    console.log(`In ${browser}, open about:debugging#/runtime/this-firefox.
Choose Load Temporary Add-on and select:\n${resolve(folder, 'manifest.json')}
Repeat after a browser restart. For a permanent install, use a signed .xpi.`);
  } else {
    console.log(`In ${browser}, open ${chromium.get(browser)}://extensions or the Extensions manager.
Enable Developer mode, choose Load unpacked and select this folder:\n${folder}
Keep it in place. After rebuilding, click Reload on NuTube.`);
  }
  if (values.open && !dryRun) {
    const opener = { darwin: 'open', win32: 'explorer.exe' }[process.platform] || 'xdg-open';
    run(opener, [folder]);
  }
}

try {
  setup();
} catch (error) {
  console.error(`Setup failed: ${error.message}`);
  process.exitCode = 1;
}
