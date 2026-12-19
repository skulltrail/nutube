import { spawnSync } from 'node:child_process';

const allowedAdvisories = new Set([
  'https://github.com/advisories/GHSA-w3rx-r6r6-pgpr',
  'https://github.com/advisories/GHSA-5p2g-fcmc-qvqq',
]);
const severity = { low: 1, moderate: 2, high: 3, critical: 4 };
const result = spawnSync('npm', ['audit', '--json'], { encoding: 'utf8' });

if (result.error) {
  console.error(`Could not run npm audit: ${result.error.message}`);
  process.exit(1);
}

let report;
try {
  report = JSON.parse(result.stdout);
} catch {
  console.error(result.stderr || 'npm audit returned invalid JSON');
  process.exit(1);
}

if (report.error) {
  console.error(`npm audit failed: ${report.error.summary || report.error.code || 'unknown error'}`);
  process.exit(1);
}

const advisories = Object.values(report.vulnerabilities || {})
  .flatMap(vulnerability => vulnerability.via)
  .filter(vulnerability => typeof vulnerability === 'object');
const blocking = advisories.filter(
  advisory => severity[advisory.severity] >= severity.high && !allowedAdvisories.has(advisory.url)
);
const allowed = advisories.filter(advisory => allowedAdvisories.has(advisory.url));

for (const advisory of allowed) {
  console.warn(`Allowed build-time advisory: ${advisory.url} (${advisory.title})`);
}

if (blocking.length > 0) {
  for (const advisory of blocking) {
    console.error(`Blocking ${advisory.severity} advisory: ${advisory.url} (${advisory.title})`);
  }
  process.exit(1);
}

console.log('No unapproved high or critical npm advisories found.');
