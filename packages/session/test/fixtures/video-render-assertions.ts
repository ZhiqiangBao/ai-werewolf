import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

// Compare decoded pixels with the actual source plate; a four-frame fade starts at black.
export function assertNoFadeAtStart(plate: string, segment: string) {
  const decode = (file: string, frames: number) => execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-i', file, '-frames:v', String(frames),
    '-vf', 'scale=64:64,format=gray', '-f', 'rawvideo', 'pipe:1',
  ], { windowsHide: true });
  const average = (pixels: Buffer) => pixels.reduce((sum, value) => sum + value, 0) / pixels.length;
  const reference = average(decode(plate, 1)), decoded = decode(segment, 5);
  assert.equal(decoded.length, 5 * 64 * 64);
  const means = Array.from({ length: 5 }, (_, i) => average(decoded.subarray(i * 4096, (i + 1) * 4096)));
  assert(reference > 10, 'Fixture plate must be bright enough to detect a fade');
  assert(means.every(value => value > reference * .55), `Unexpected dark frame: plate=${reference}, frames=${means}`);
  assert(Math.max(...means) - Math.min(...means) < reference * .25 + 3, `Brightness changes across switch: ${means}`);
}
