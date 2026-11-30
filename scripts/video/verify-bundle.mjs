/** Offline smoke test against a fresh, bootstrapped temporary project. */
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join, resolve, basename } from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd(), base = resolve(root, 'data/video-bootstrap-tests');
await mkdir(base, { recursive: true });
const target = await mkdtemp(join(base, 'smoke-'));
try {
for (const file of ['package.json', 'tsconfig.json', 'vitest.config.ts']) await cp(join(root, file), join(target, file));
await cp(join(root, 'packages'), join(target, 'packages'), { recursive: true, filter: (path) => basename(path) !== 'node_modules' });
await cp(join(root, 'scripts/asr'), join(target, 'scripts/asr'), { recursive: true });
// Test-only junctions reuse the checkout's installed dependencies without network access.
await symlink(join(root, 'node_modules'), join(target, 'node_modules'), 'junction');
for (const entry of await readdir(join(root, 'packages'), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  try { await symlink(join(root, 'packages', entry.name, 'node_modules'), join(target, 'packages', entry.name, 'node_modules'), 'junction'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const run = (args, cwd) => {
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 240000, maxBuffer: 10 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw Error(`${args[0]} failed (${result.status}): ${result.error?.message ?? ''}\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
};
run([join(root, 'skills/werewolf-video/scripts/bootstrap.mjs'), `--project=${target}`], root);
const artSource = join(root, 'skills/werewolf-video/assets/art/moon-village');
const artTarget = join(target, 'apps/web/public/art/moon-village');
for (const name of ['role-tokens-v2.webp', 'skill-actions-v2.webp', 'skill-impacts-v2.webp', 'guard-impact-cels-v3.webp']) {
  assert.deepEqual(await readFile(join(artTarget, name)), await readFile(join(artSource, name)), `New installation missed ${name}`);
}
// An upgrade installs missing files while leaving local customizations untouched.
const kept = join(target, 'scripts/video/production-settings.ts');
const customized = await readFile(kept, 'utf8') + '\n// local upgrade sentinel\n';
await writeFile(kept, customized);
const missing = join(target, 'scripts/video/captions.ts');
await rm(missing);
const existingArt = join(artTarget, 'role-tokens-v2.webp'), missingArt = join(artTarget, 'skill-actions-v2.webp');
const originalArt = await readFile(existingArt), customizedArt = Buffer.concat([originalArt, Buffer.from('local upgrade sentinel')]);
await writeFile(existingArt, customizedArt);
await rm(missingArt);
run([join(root, 'skills/werewolf-video/scripts/bootstrap.mjs'), `--project=${target}`], root);
assert.equal(await readFile(kept, 'utf8'), customized, 'Bootstrap overwrote an existing pipeline file');
assert.equal(await readFile(missing, 'utf8'), await readFile(join(root, 'skills/werewolf-video/assets/pipeline/captions.ts'), 'utf8'), 'Bootstrap failed to add a missing file');
assert.deepEqual(await readFile(existingArt), customizedArt, 'Bootstrap overwrote existing artwork');
assert.deepEqual(await readFile(missingArt), await readFile(join(artSource, 'skill-actions-v2.webp')), 'Bootstrap failed to add missing artwork');
await writeFile(existingArt, originalArt);
const output = run([join(root, 'node_modules/vitest/vitest.mjs'), 'run', 'packages/session/test/player-video.test.ts', '-t', '合成局贯通'], target);
console.log(output);
console.log(JSON.stringify({ test: 'fresh bootstrap and non-overwriting upgrade → player export → prepare → synthetic TTS → timeline → render → verify', fixture: 'synthetic' }, null, 2));
} finally {
  await rm(target, { recursive: true, force: true });
}
