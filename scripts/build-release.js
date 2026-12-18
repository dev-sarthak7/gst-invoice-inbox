// Builds the versioned release zip from the last commit:
//   npm run release   ->   release/gst-invoice-inbox-<version>.zip
// The zip holds the source, the sample data, the README and the CHANGELOG, in one folder
// named after the version. It is made with "git archive", so it contains exactly what is
// committed and never a local .env file, database or node_modules folder.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const { name, version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

if (git('status', '--porcelain') !== '') {
  console.error('There are uncommitted changes. Commit them first, so that the zip matches a commit.');
  process.exit(1);
}
if (!readFileSync(new URL('CHANGELOG.md', root), 'utf8').includes(`## ${version} `)) {
  console.error(`CHANGELOG.md has no entry for version ${version}.`);
  process.exit(1);
}

const folder = `${name}-${version}`;
const zip = `release/${folder}.zip`;
mkdirSync(new URL('release/', root), { recursive: true });
git('archive', '--format=zip', `--prefix=${folder}/`, '-o', zip, 'HEAD');

const megabytes = (statSync(new URL(zip, root)).size / 1_048_576).toFixed(1);
console.log(`Wrote ${zip} (${megabytes} MB) from commit ${git('rev-parse', '--short', 'HEAD')}.`);
