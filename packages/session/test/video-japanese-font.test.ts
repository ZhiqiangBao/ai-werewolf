import { it, expect } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatAssDocument } from '../../../scripts/video/captions';
import { assFontName } from '../../../scripts/video/fonts';

const canCheck = process.platform === 'win32' && existsSync('C:/Windows/Fonts/YuGothB.ttc') &&
  !existsSync('C:/Windows/Fonts/NotoSansJP-Bold.otf') && spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0;

it.skipIf(!canCheck)('libass resolves the installed Japanese bold face instead of a variable Thin face', () => {
  const dir = mkdtempSync(join(tmpdir(), 'video-japanese-font-'));
  try {
    expect(assFontName('ja')).toBe('Yu Gothic');
    writeFileSync(join(dir, 'test.ass'), formatAssDocument(
      [{ text: '文章を最後まで読んでください。', start: 0, end: 1, phase: 'day' }],
      { format: 'horizontal', layout: 'war-report', locale: 'ja', fontSize: 76 },
    ));
    const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'verbose', '-f', 'lavfi', '-i', 'color=s=640x360:r=1:d=1',
      '-vf', 'ass=test.ass', '-frames:v', '1', '-f', 'null', '-'], { cwd: dir, encoding: 'utf8', windowsHide: true });
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/fontselect:.*YuGothic-Bold/);
    expect(result.stderr).not.toMatch(/fontselect:.*Thin/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
