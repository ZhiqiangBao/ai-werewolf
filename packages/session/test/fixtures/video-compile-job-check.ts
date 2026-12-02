import { editedFixture } from './video-edited-fixture';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { makeEditedVideo } from '../../../../scripts/video/edited-video';
test('renders both formats from checked source and a different-model narrator, and rejects tampering', { timeout: 120000 }, async () => {
  await mkdir(resolve('data'), { recursive: true });
  const root = await mkdtemp(join(resolve('data'), 'edited-video-test-'));
  try {
    const { src, sourceItem, selection, manifestFile, output, save } = await editedFixture(root, false);
    const selectionFile = join(root, 'selection.json');
    await save({ ...selection, items: [{ ...sourceItem, timingSha256: '0'.repeat(64) }] });
    await assert.rejects(makeEditedVideo(src, selectionFile, manifestFile, output, 'vertical', 'cpu', { validateOnly: true }), /Word timing hash mismatch/);
    await save(selection);
    const job = join(root, 'job.json');
    await writeFile(job, JSON.stringify({ sourceProject: 'source', selection: 'selection.json', narrationManifest: 'narration.json', outputDir: 'vertical', format: 'vertical', encoder: 'cpu' }));
    const cli = resolve('scripts/video/edited-video.ts');
    const run = (args: string[]) => execFileSync(process.execPath, ['--import', import.meta.resolve('tsx'), cli, ...args, '--validate-only'], { encoding: 'utf8' }).trim();
    const legacy = run([`--source-project=${src}`, `--selection=${selectionFile}`, `--narration-manifest=${manifestFile}`, `--output-dir=${output}`, '--format=vertical', '--encoder=cpu']);
    const fromJob = run([`--job=${job}`]);
    assert.equal(fromJob, legacy);
  } finally { await rm(root, { recursive: true, force: true }); }
});
