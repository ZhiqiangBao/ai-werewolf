import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { FPS } from './project';
import type { VideoLayout } from './production-settings';
import { avatarWaveSize, createAvatarWaveRgba } from './vertical-scene';

/** Decode the plate once, then repeat it at the source frame rate inside the graph. */
export function stillSceneArgs(plate: string, filters: string, wave?: 'raw' | { pngSequence: string }, overlays: { path: string; start: number; end: number; sequence?: boolean; x?: number; y?: number; size?: number; width?: number; height?: number; ranges?: { start: number; end: number }[] }[] = [], layout: VideoLayout = 'legacy') {
  const frameRate = String(FPS);
  const plateInput = ['-threads', '1', '-framerate', frameRate, '-i', plate];
  const loop = 'loop=loop=-1:size=1:start=0';
  if (overlays.length || (wave && layout === 'war-report')) {
    const waveInput = !wave ? [] : wave === 'raw' ? ['-thread_queue_size', '4', '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${avatarWaveSize}x${avatarWaveSize}`, '-i', 'pipe:0'] : ['-framerate', frameRate, '-i', wave.pngSequence];
    const inputs = overlays.flatMap(o => ['-threads', '1', '-framerate', frameRate, '-i', o.path]);
    const graph = [`[0:v]${loop}[plate]`]; let current = 'plate';
    if (wave) {
      if (layout === 'war-report') graph.push('[1:v]scale=527:527[waveinput]');
      graph.push(`[${current}][${layout === 'war-report' ? 'waveinput' : '1:v'}]overlay=${layout === 'war-report' ? '276:452' : '130:370'}:shortest=1${wave === 'raw' ? ':alpha=straight' : ''}[wave]`); current = 'wave';
    }
    overlays.forEach((o, i) => {
      const input = i + (wave ? 2 : 1), name = `overlay${i}`;
      graph.push(`[${input}:v]${o.sequence ? 'null' : loop}${o.width && o.height ? `,scale=${o.width}:${o.height}` : o.size ? `,scale=${o.size}:${o.size}` : ''}[layer${i}]`);
      const enabled = (o.ranges ?? [o]).map(range => `between(t,${range.start},${range.end})`).join('+');
      graph.push(`[${current}][layer${i}]overlay=${o.x ?? 0}:${o.y ?? 0}:eof_action=pass:enable='${enabled}'[${name}]`); current = name;
    });
    graph.push(`[${current}]${filters}[v]`);
    return [...plateInput, ...waveInput, ...inputs, '-filter_complex_threads', '1', '-filter_complex', graph.join(';'), '-map', '[v]'];
  }
  if (!wave) return [...plateInput, '-filter_threads', '1', '-vf', `${loop},${filters}`];
  const waveInput = wave === 'raw'
    ? ['-thread_queue_size', '4', '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${avatarWaveSize}x${avatarWaveSize}`, '-i', 'pipe:0']
    : ['-i', wave.pngSequence];
  const alpha = wave === 'raw' ? ':alpha=straight' : '';
  return [...plateInput, '-threads', '1', '-framerate', frameRate, ...waveInput,
    '-filter_complex_threads', '1', '-filter_complex',
    `[0:v]${loop}[plate];[plate][1:v]overlay=130:370:shortest=1${alpha},${filters}[v]`, '-map', '[v]'];
}

export async function renderWave(args: string[], cwd: string, pcm: Int16Array, frames: number, layout: VideoLayout = 'legacy') {
  const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, { cwd, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let log = ''; child.stderr.on('data', b => { log = (log + b).slice(-10000); });
  const ended = new Promise<void>((ok, fail) => {
    child.once('error', fail);
    child.once('close', (code, signal) => code === 0 ? ok() : fail(Error(`ffmpeg exited ${code ?? signal}: ${log}`)));
  });
  void ended.catch(() => {});
  function* waveFrames() {
    const rgba = createAvatarWaveRgba(pcm, layout);
    for (let i = 0; i < frames; i++) yield rgba(i);
  }
  try {
    // Each frame exceeds stdin's high-water mark. Wait for it to drain before generating the next.
    await pipeline(waveFrames(), child.stdin);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code && ['EPIPE', 'EOF', 'ECONNRESET', 'ERR_STREAM_PREMATURE_CLOSE', 'ERR_STREAM_DESTROYED'].includes(code)) {
      // Keep FFmpeg's encoder or filter error when the child closed its input early.
      await ended;
      return;
    } else {
      child.kill();
      await ended.catch(() => {});
    }
    throw error;
  }
  await ended;
}
