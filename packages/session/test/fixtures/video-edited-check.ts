import { editedFixture } from './video-edited-fixture';
import { assertNoFadeAtStart } from './video-render-assertions';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { makeEditedVideo } from '../../../../scripts/video/edited-video';
test('renders both formats from checked source and a different-model narrator, and rejects tampering', { timeout: 120000 }, async () => {
  await mkdir(resolve('data'), { recursive: true });
  const root = await mkdtemp(join(resolve('data'), 'edited-video-test-'));
  try {
    const { src, pcm, selection, selectionFile, manifestFile, output, save } = await editedFixture(root, true);
    await save(selection); await makeEditedVideo(src, selectionFile, manifestFile, output, 'vertical', 'cpu');
    const map = JSON.parse(await readFile(join(output, 'output', 'source-map.json'), 'utf8'));
    assert.deepEqual({ ...map.clips[0].cut, charStart: undefined, charEnd: undefined, edgePunctuationFromSource: undefined }, { wordStart: 0, wordEnd: 1, firstBeginMs: 100, lastEndMs: 340, sampleStart: 1440, sampleEnd: 9120, charStart: undefined, charEnd: undefined, edgePunctuationFromSource: undefined });
    const verify = JSON.parse(await readFile(join(output, 'output', 'verification.json'), 'utf8')); assert.equal(verify.encoding.profile, 'compact'); for (const stem of ['000', '001']) assertNoFadeAtStart(join(output, 'segments', `${stem}.png`), join(output, 'segments', `${stem}.mp4`)); assert.equal(verify.frames, 50); assert.equal(verify.sampleCount, 40000); assert.equal(verify.width, 1080); assert.equal(verify.audioLanguage, 'eng');
    const master = await readFile(join(output, 'master.wav')); assert.deepEqual(master.subarray(44, 44 + 7680 * 2), pcm.subarray(1440 * 2, 9120 * 2));
    await makeEditedVideo(src, selectionFile, manifestFile, output, 'vertical', 'cpu');
    const originalProfile = process.env.VIDEO_ENCODING_PROFILE;
    try {
      process.env.VIDEO_ENCODING_PROFILE = 'upload';
      await assert.rejects(makeEditedVideo(src, selectionFile, manifestFile, output, 'vertical', 'cpu'), /different inputs or settings/);
    } finally {
      if (originalProfile === undefined) delete process.env.VIDEO_ENCODING_PROFILE; else process.env.VIDEO_ENCODING_PROFILE = originalProfile;
    }
    await save({ ...selection, review: { changed: true } }); await assert.rejects(makeEditedVideo(src, selectionFile, manifestFile, output, 'vertical', 'cpu'), /different inputs/);
    await save(selection); const horizontal = join(root, 'horizontal'); await makeEditedVideo(src, selectionFile, manifestFile, horizontal, 'horizontal', 'cpu');
    const horizontalVerify = JSON.parse(await readFile(join(horizontal, 'output', 'verification.json'), 'utf8')); for (const stem of ['000', '001']) assertNoFadeAtStart(join(horizontal, 'segments', `${stem}.png`), join(horizontal, 'segments', `${stem}.mp4`)); assert.equal(horizontalVerify.frames, 50); assert.equal(horizontalVerify.width, 1920); assert.equal(horizontalVerify.height, 1080);
    const savedLayout = process.env.VIDEO_LAYOUT;
    try {
      process.env.VIDEO_LAYOUT = 'war-report';
      for (const format of ['vertical', 'horizontal'] as const) {
        const warOutput = join(root, `war-${format}`);
        await makeEditedVideo(src, selectionFile, manifestFile, warOutput, format, 'cpu');
        assert.deepEqual(await readFile(join(warOutput, 'master.wav')), master, 'Changing layout must preserve the same PCM');
        assert.match(await readFile(join(warOutput, 'segments', '000.ass'), 'utf8'), /Hello/);
        assertNoFadeAtStart(join(warOutput, 'segments', '001.png'), join(warOutput, 'segments', '001.mp4'));
      }
    } finally { if (savedLayout === undefined) delete process.env.VIDEO_LAYOUT; else process.env.VIDEO_LAYOUT = savedLayout; }
  } finally { await rm(root, { recursive: true, force: true }); }
});
