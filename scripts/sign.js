import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

function signingValue(name) {
  const result = spawnSync('infisical', [
    'secrets', 'get', name, '--env', 'prod', '--path', '/', '--plain', '--silent',
    '--expand=false', '--include-imports=false', '--secret-overriding=false',
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const value = result.stdout?.trim();
  if (result.status !== 0 || !value || /\s/.test(value)) {
    throw new Error(`Could not load ${name} from NuTube production in Infisical.`);
  }
  return value;
}

function sign(folder) {
  const { values } = parseArgs({
    options: { version: { type: 'string' }, 'dry-run': { type: 'boolean' } },
  });
  const manifest = JSON.parse(readFileSync('dist-firefox/manifest.json', 'utf8'));
  if (manifest.browser_specific_settings?.gecko?.id !== 'nutube@skulltrail') {
    throw new Error('Unexpected Firefox extension ID.');
  }
  if (values.version !== undefined) {
    if (!/^\d+(?:\.\d+){1,3}$/.test(values.version)) throw new Error('Expected a numeric Firefox version.');
    manifest.version = values.version;
  }

  // Only stage the extension. Leave the development build and release versions alone.
  mkdirSync(join(folder, 'icons'));
  const scripts = ['background', 'dashboard', 'content'];
  for (const file of [
    ...scripts.flatMap(name => [name + '.js', name + '.js.map']),
    'dashboard.html', 'options.html', 'options.js', 'popup.html', 'popup.js',
    'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png',
  ]) {
    copyFileSync(join('dist-firefox', file), join(folder, file));
  }
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`NuTube ${manifest.version} · Mozilla unlisted signing · web-ext-artifacts/`);
  if (values['dry-run']) return;

  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('WEB_EXT_')) delete env[key];
  }
  env.WEB_EXT_API_KEY = signingValue('WEB_EXT_API_KEY');
  env.WEB_EXT_API_SECRET = signingValue('WEB_EXT_API_SECRET');

  const result = spawnSync(process.execPath, [
    resolve('node_modules/web-ext/bin/web-ext.js'), 'sign',
    '--source-dir', folder, '--artifacts-dir', resolve('web-ext-artifacts'),
    '--channel', 'unlisted', '--no-input', '--no-config-discovery',
    '--approval-timeout', '300000',
  ], { env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  // Raw subprocess diagnostics can include request details. Only surface known outcomes.
  const log = [result.stdout, result.stderr].join('\n');
  if (result.status !== 0) {
    if (/already (?:been )?(?:uploaded|exists|submitted|used)|duplicate version/i.test(log)) {
      throw new Error('Version already submitted. Use a new --version for the unlisted build.');
    }
    if (/distribution agreement|review policies and rules/i.test(log)) {
      throw new Error('Mozilla requires the developer to review the Firefox Add-on Distribution Agreement and policies in the Developer Hub.');
    }
    const stage = ['Download of signed xpi failed', 'Waiting for approval', 'Submission failed',
      'Validation failed', 'Getting details failed', 'Waiting for validation', 'Upload failed'].find(step => log.includes(step));
    const reason = ['Unauthorized', 'Forbidden', 'Bad Request', 'invalid JWT', 'invalid signature',
      'invalid token', 'two-factor', 'two-step', 'terms of use', 'developer agreement', 'rate limit',
      'authentication', 'expired', 'timeout exceeded', 'too many requests', 'not permitted', 'not allowed',
      'permission', 'invalid version', 'fetch failed', 'must be verified', 'source code', 'not found']
      .filter(term => log.toLowerCase().includes(term.toLowerCase()));
    if (stage || reason.length) {
      throw new Error(['Mozilla signing failed', stage, ...reason].filter(Boolean).join(' · '));
    }
    throw new Error('Signing did not complete. Check the Mozilla Developer Hub before submitting again.');
  }
  const file = log.match(/Signed xpi downloaded: .*[/\\]([\w.-]+\.xpi)/i)?.[1];
  if (!file) throw new Error('No download confirmed. Check the Mozilla Developer Hub.');
  console.log(`Signed add-on: ${resolve('web-ext-artifacts', file)}`);
}

const folder = mkdtempSync(join(tmpdir(), 'nutube-'));
try {
  sign(folder);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  rmSync(folder, { recursive: true, force: true });
}
