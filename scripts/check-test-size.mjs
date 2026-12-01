import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const extensions = new Set(['.ts', '.tsx', '.js', '.mjs', '.py', '.ps1', '.css', '.html']);
const testScripts = new Set([
  'packages/session/scripts/audio-lifecycle-measure.ts',
  'packages/session/scripts/observability-accept.ts',
  'packages/session/scripts/observability-resources.ts',
  'packages/session/scripts/observability-server.ts',
  'packages/session/scripts/observability-synthetic.ts',
  'packages/session/scripts/probe-action-tools.ts',
  'packages/session/scripts/probe-protocols.ts',
  'packages/session/scripts/smoke-models.ts',
  'scripts/check-locales.ts',
  'scripts/check-test-size.mjs',
  'scripts/client-server-check.mjs',
  'scripts/client-server-fixture-lifecycle.mjs',
  'scripts/p1-rework-verify.mjs',
  'scripts/passive-experiment.ts',
  'scripts/passive-revalidate.ts',
  'scripts/video/test-tts.ts',
  'scripts/video/verify-bundle.mjs',
  'vitest.config.ts',
]);
const testAreas = [
  /(?:^|\/)tests?\//,
  /(?:^|\/)test_[^/]+\.py$|\.(?:test|spec)\.[mc]?[jt]sx?$/,
  /^packages\/session\/scripts\/(?:event-store-|model-(?:certainty|quality)-evaluation\.)/,
  /^packages\/session\/src\/(?:experiments\/|observability\/synthetic-)/,
];

function effectiveLines(source, extension) {
  const hashComments = extension === '.py' || extension === '.ps1';
  const pureComment = hashComments ? /^\s*#/ : /^\s*(?:\/\/|<!--)/;
  const withoutBlocks = source
    .replace(/^[ \t]*\/\*(?:(?!\*\/)[\s\S])*\*\/[ \t]*(?=\r?$)/gm, '')
    .replace(/^[ \t]*<!--(?:(?!-->)[\s\S])*-->[ \t]*(?=\r?$)/gm, '');
  return withoutBlocks.split(/\r?\n/).filter((line) => line.trim() && !pureComment.test(line)).length;
}

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  cwd: fileURLToPath(root),
  encoding: 'utf8',
}).split('\0');

let implementation = 0;
let tests = 0;
for (const path of new Set(files)) {
  const extension = extname(path);
  if (!extensions.has(extension) || path.startsWith('skills/werewolf-video/assets/pipeline/')) continue;
  const file = new URL(path.split('/').map(encodeURIComponent).join('/'), root);
  if (!existsSync(file)) continue;
  const lines = effectiveLines(readFileSync(file, 'utf8'), extension);
  if (testScripts.has(path) || testAreas.some((area) => area.test(path))) {
    tests += lines;
  } else {
    implementation += lines;
  }
}

const ratio = tests / implementation;
console.log(`Test source: ${tests}, implementation source: ${implementation}, ratio: ${(ratio * 100).toFixed(2)}% (limit 20%)`);
if (ratio > 0.2) process.exitCode = 1;
