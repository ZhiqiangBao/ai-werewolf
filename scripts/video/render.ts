import { assertFullNarration } from './editorial';
import { captionRevision, readProjectEncodingEnvironment, resolveVideoLayout, type VideoLayout } from './production-settings';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir, stat, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createSceneRenderer, sceneVersion } from './scene';
import { palettes, warReportPalettes } from './palette';
import { createRuleStrip, RULE_SCROLL_SPEED, RULE_VIEW } from './rule-strip';
import { landscapeLayout, landscapeSeatAnchor, voteCardLayout } from './geometry';
import { projectDir, ffmpeg, ffprobe, FPS, type Script, type TimedClip } from './project';
import { encodingSettings, videoEncodingArgs, verifyEncodingRate } from './encoding';
import { sceneTransition, sceneFadeFilters, transitionDescription } from './transitions';
import { assertAuthorizedProject, assertPlayerAudio } from './integrity';
import { clipSkillEffect, effectFrameBounds, effectFrameCount, videoEffectVersion, writeSkillFrames } from './video-effect';
import { videoAudioLanguage, videoRole, videoText, videoUiLocale } from './video-locale';
import assert from 'node:assert/strict';
import { assertTimelineAlignments, effectiveAudioAlignment } from './audio-alignment';
import { canvasFontFamily, ensureVideoFonts, fontFallbackReport, fontFingerprint } from './fonts';
import { replay } from './replay';
import { shortRoleRule } from './rule-cards';
import { loadTableRelics } from './skill-effects';
import { printedCaptionWords } from './printed-caption-words';
import { seatMentionCues, sourceCaptionWords } from './timeline';

ensureVideoFonts();
const require = createRequire(import.meta.url);
const { createCanvas } = require(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas');

const timeline = JSON.parse(await readFile(`${projectDir}/timeline.json`, 'utf8')) as {
  layout?: string;
  frames: number;
  duration: number;
  clips: TimedClip[];
};
const layout: VideoLayout = resolveVideoLayout(timeline.layout);
const script = JSON.parse(await readFile(`${projectDir}/script.json`, 'utf8')) as Script;
const { source } = await assertAuthorizedProject(timeline.clips);
if (script.sourceOnly && !script.sample) throw Error('Source-only preparation cannot be rendered as a complete video');
if (source.perspective === 'god' && !script.sample) await assertFullNarration(source, script, projectDir);
await assertTimelineAlignments(timeline.clips, source.locale ?? 'zh-CN');
const masterSha256 = await assertPlayerAudio(timeline.clips);
const viewHash = createHash('sha256').update(JSON.stringify(source)).digest('hex');
for (const folder of ['plates', 'segments', 'output', ...(layout === 'war-report' ? ['overlays'] : [])]) {
  await mkdir(`${projectDir}/${folder}`, { recursive: true });
}
const ruleStrips = layout === 'legacy'
  ? { day: await createRuleStrip(script, 'day'), night: await createRuleStrip(script, 'night') }
  : null;
if (ruleStrips) {
  for (const phase of ['day', 'night'] as const) {
    await writeFile(`${projectDir}/plates/rules-${phase}.png`, ruleStrips[phase].png);
  }
}

interface TimedOverlay {
  path: string;
  x: number;
  y: number;
  enable: string;
  signature: string;
}

const locale = videoUiLocale(script.uiLocale ?? script.locale);
const t = (key: string, ...values: unknown[]) => videoText(locale, key, ...values);
const geom = landscapeLayout(layout);
const validSeats = script.cast.map((c) => c.seat);

async function prepareMentionRings() {
  if (layout !== 'war-report') return { primaryPath: '', secondaryPath: '' };
  const primaryPath = join(projectDir, 'overlays', 'mention-primary.png');
  const secondaryPath = join(projectDir, 'overlays', 'mention-secondary.png');
  const drawRing = async (outPath: string, primary: boolean) => {
    const c = createCanvas(172, 172);
    const ctx = c.getContext('2d');
    ctx.save();
    ctx.strokeStyle = primary ? '#7BE7FF' : 'rgba(233, 197, 120, 0.65)';
    ctx.lineWidth = primary ? 4.5 : 2.5;
    if (primary) {
      ctx.shadowBlur = 14;
      ctx.shadowColor = '#7BE7FF';
    } else {
      ctx.setLineDash([8, 6]);
    }
    ctx.beginPath();
    ctx.roundRect(8, 8, 156, 156, 25);
    ctx.stroke();
    ctx.restore();
    if (primary) {
      ctx.strokeStyle = '#d6f9ff';
      ctx.lineWidth = 3;
      const b = 12;
      const len = 16;
      const corners: [number, number, number, number][] = [
        [b, b, 1, 1],
        [168 - b, b, -1, 1],
        [b, 168 - b, 1, -1],
        [168 - b, 168 - b, -1, -1],
      ];
      for (const [cx, cy, dx, dy] of corners) {
        ctx.beginPath();
        ctx.moveTo(cx, cy + dy * len);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx + dx * len, cy);
        ctx.stroke();
      }
    }
    await writeFile(outPath, await c.encode('png'));
  };
  await Promise.all([drawRing(primaryPath, true), drawRing(secondaryPath, false)]);
  return { primaryPath: 'overlays/mention-primary.png', secondaryPath: 'overlays/mention-secondary.png' };
}

const mentionRingPaths = await prepareMentionRings();
const relics = layout === 'war-report' ? await loadTableRelics() : undefined;
const effectArt = relics ? Buffer.concat(await Promise.all(['skill-actions-v2.webp', 'skill-impacts-v2.webp', 'guard-impact-cels-v3.webp'].map(name => readFile(join('apps/web/public/art/moon-village', name))))) : '';

/** Wrap by character; `truncated` is set when the text needs more than `maxLines` lines. */
function fitCanvasLines(ctx: any, value: string, maxW: number, maxLines: number) {
  const chars = [...value];
  const lines: string[] = [];
  let line = '', used = 0;
  for (const ch of chars) {
    const next = line + ch;
    if (ctx.measureText(next).width > maxW && line) {
      if (lines.length === maxLines - 1) break;
      lines.push(line);
      line = ch;
    } else {
      line = next;
    }
    used++;
  }
  return { lines, line, truncated: used < chars.length };
}

/** A text that does not fit keeps whole sentences and ends with an ellipsis, never a half sentence. */
function wrapCanvasLines(ctx: any, value: string, maxW: number, maxLines: number) {
  const text = value.trim(), first = fitCanvasLines(ctx, text, maxW, maxLines);
  if (!first.truncated) return [...first.lines, first.line].filter(Boolean);
  for (const end of [...text.matchAll(/[。；！？]/g)].map((match) => match.index!).filter(Boolean).reverse()) {
    const candidate = fitCanvasLines(ctx, text.slice(0, end) + '…', maxW, maxLines);
    if (!candidate.truncated) return [...candidate.lines, candidate.line].filter(Boolean);
  }
  let { line } = first;
  while (line && ctx.measureText(line + '…').width > maxW) line = [...line].slice(0, -1).join('');
  return [...first.lines, line + '…'];
}

function turningPointText(clip: TimedClip): string | null {
  if (clip.part !== 1 || clip.data.presentationOnly) return null;
  if (clip.type === 'dawn') {
    const deaths = Array.isArray(clip.data.deaths) ? clip.data.deaths : [];
    if (deaths.length === 0) return t('平安夜');
    if (deaths.length >= 2) return t('昨晚 {0} 人倒牌', deaths.length);
    return typeof deaths[0] === 'number' ? t('昨夜 {0}号倒牌', deaths[0]) : null;
  }
  if (clip.type === 'exile' && typeof clip.data.seat === 'number') return t('{0}号 被放逐', clip.data.seat);
  if ((clip.type === 'hunter.shot' || clip.type === 'wolf_king.shot') && typeof clip.data.shooter === 'number' && typeof clip.data.target === 'number') {
    return t('{0}号 开枪带走 {1}号', clip.data.shooter, clip.data.target);
  }
  if (clip.type === 'wolf_beauty.charm' && typeof clip.data.actor === 'number' && typeof clip.data.target === 'number') {
    return t('{0}号 连带 {1}号殉情', clip.data.actor, clip.data.target);
  }
  if ((clip.type === 'knight.duel.wolf' || clip.type === 'knight.duel.good') && typeof clip.data.seat === 'number') {
    return t('{0}号 决斗出局', clip.data.seat);
  }
  if ((clip.type === 'explode' || clip.type === 'wolf.explode') && typeof clip.data.seat === 'number') {
    return t('{0}号 狼人自爆', clip.data.seat);
  }
  if (clip.type === 'badge.transfer' && typeof clip.data.to === 'number') return t('警徽移交 {0}号', clip.data.to);
  if (clip.type === 'badge.tear') return t('警徽撕毁');
  if (clip.type === 'game.end') return t('对局结束');
  return null;
}

function mergeRanges(ranges: [number, number][]) {
  if (!ranges.length) return [];
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    if (sorted[i][0] <= prev[1]) prev[1] = Math.max(prev[1], sorted[i][1]);
    else merged.push([...sorted[i]]);
  }
  return merged;
}

async function buildWarOverlays(clip: TimedClip, state: ReturnType<typeof replay>): Promise<TimedOverlay[]> {
  if (layout !== 'war-report') return [];
  const overlays: TimedOverlay[] = [];
  const clipDir = join(projectDir, 'overlays', clip.id);

  // 1) 点名脉冲圈（区分唯一主焦点与静态次要边框）
  const primaryRanges = new Map<number, [number, number][]>();
  const secondaryRanges = new Map<number, [number, number][]>();
  if (clip.type === 'speech' || clip.type === 'wolf.chat') {
    const { meta } = await effectiveAudioAlignment(clip.audioFile, clip.audioMeta, script.locale ?? 'zh-CN');
    let primaryUntil = -1;
    const words = printedCaptionWords(sourceCaptionWords(meta, script.locale), clip.text, script.locale ?? 'zh-CN');
    for (const cue of seatMentionCues(words, validSeats, clip.seat)) {
      const ranges = cue.start < primaryUntil ? secondaryRanges : primaryRanges;
      const windows = ranges.get(cue.seat) ?? [];
      windows.push([cue.start, cue.end]);
      ranges.set(cue.seat, windows);
      if (ranges === primaryRanges) primaryUntil = cue.end;
    }
  }
  const emitMention = (map: Map<number, [number, number][]>, path: string, kind: string) => {
    for (const [seat, raw] of map.entries()) {
      const index = script.cast.findIndex((c) => c.seat === seat);
      if (index < 0) continue;
      const anchor = landscapeSeatAnchor(index, script.cast.length, 'war-report');
      const merged = mergeRanges(raw);
      const expr = merged.map(([s, e]) => `between(t,${s.toFixed(2)},${e.toFixed(2)})`).join('+');
      overlays.push({
        path,
        x: Math.round(anchor.left - 13),
        y: Math.round(anchor.top - 13),
        enable: expr,
        signature: `${kind}:${seat}:${expr}`,
      });
    }
  };
  emitMention(primaryRanges, mentionRingPaths.primaryPath, 'm1');
  emitMention(secondaryRanges, mentionRingPaths.secondaryPath, 'm2');

  // 2) 首次可见特殊角色规则短卡（3.6s）
  if (clip.part === 1) {
    const matched = [...state.resources.firstRoleTriggers.entries()].find(([, seq]) => seq === clip.sourceSeq);
    if (matched) {
      const [role] = matched;
      const ruleSummary = shortRoleRule(script, role, locale);
      if (ruleSummary) {
        await mkdir(clipDir, { recursive: true });
        const cardW = geom.rightPanel.width - 40;
        const cardH = 112;
        const c = createCanvas(cardW, cardH);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#10221df7';
        ctx.strokeStyle = '#E9C578';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(1, 1, cardW - 2, cardH - 2, 16);
        ctx.fill();
        ctx.stroke();
        ctx.font = `700 15px ${canvasFontFamily('bodyBold', locale)}`;
        ctx.fillStyle = '#E9C578';
        ctx.textBaseline = 'middle';
        ctx.fillText(ruleSummary.title, 16, 22, cardW - 32);
        ctx.font = `500 15px ${canvasFontFamily('body', locale)}`;
        ctx.fillStyle = '#F6F1E5';
        // Three lines hold the recorded role rule in full; a longer rule is marked with an ellipsis.
        const lines = wrapCanvasLines(ctx, ruleSummary.text, cardW - 32, 3);
        lines.forEach((line, i) => ctx.fillText(line, 16, 48 + i * 22, cardW - 32));
        const rel = `overlays/${clip.id}/role-rule.png`;
        await writeFile(join(projectDir, rel), await c.encode('png'));
        const endSec = Math.min(3.6, Math.max(0.8, clip.frames / FPS - 0.1));
        const enable = `between(t,0,${endSec.toFixed(2)})`;
        overlays.push({ path: rel, x: geom.rightPanel.x + 20, y: geom.rightPanel.y + geom.rightPanel.height - cardH - 10, enable, signature: `rule:${role}:${endSec.toFixed(2)}:${lines.join('|')}:${cardH}` });
      }
    }

    // 3) 关键转折短条（1.0s）
    const banner = turningPointText(clip);
    if (banner) {
      await mkdir(clipDir, { recursive: true });
      const bw = 320;
      const bh = 48;
      const c = createCanvas(bw, bh);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#182b24f2';
      ctx.strokeStyle = '#E9C578';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(1, 1, bw - 2, bh - 2, 14);
      ctx.fill();
      ctx.stroke();
      ctx.font = `700 20px ${canvasFontFamily('bodyBold', locale)}`;
      ctx.fillStyle = '#F6F1E5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(banner, bw / 2, bh / 2, bw - 24);
      const rel = `overlays/${clip.id}/turning-point.png`;
      await writeFile(join(projectDir, rel), await c.encode('png'));
      const endSec = Math.min(1.0, Math.max(0.5, clip.frames / FPS - 0.1));
      const enable = `between(t,0,${endSec.toFixed(2)})`;
      overlays.push({ path: rel, x: geom.tableCenter.cx - bw / 2, y: 311, enable, signature: `turn:${banner}` });
    }
  }

  return overlays;
}

const only = process.argv.find((s) => s.startsWith('--only='))?.slice(7);
const preview = process.argv.includes('--plates-only');
const clips = only ? timeline.clips.filter((c) => c.id === only) : timeline.clips;
if (!clips.length) throw Error('No requested clip');
const settings = encodingSettings(await readProjectEncodingEnvironment(projectDir)), encoder = settings.encoder;
const renderStarted = Date.now();
const encodingIdentity = { ...settings, format: 'native-export-v4', layout, captionRevision };
const execFileAsync = promisify(execFile);
async function segmentFrames(file: string): Promise<number> {
  const { stdout } = await execFileAsync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=nb_frames', '-of', 'default=noprint_wrappers=1:nokey=1', file], { windowsHide: true });
  const frames = Number(stdout.trim());
  if (!Number.isSafeInteger(frames) || frames <= 0) throw Error(`Cannot read segment frame count: ${file}`);
  return frames;
}
async function run(args: string[], logFile: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'warning', '-y', ...args], { cwd: projectDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = ''; child.stdout.on('data', (b) => { output = (output + b).slice(-12000); }); child.stderr.on('data', (b) => { output = (output + b).slice(-12000); });
    child.on('error', reject); child.on('close', async (code) => { await writeFile(logFile, output); code === 0 ? resolve() : reject(Error(`Video encoder exited ${code}: ${output.slice(-1800)}`)); });
  });
}
let cursor = 0, complete = 0;
async function worker() {
  const draw = await createSceneRenderer(script, { layout });
  while (cursor < clips.length) {
    const clip = clips[cursor++], image = await draw(clip), plate = join(projectDir, 'plates', `${clip.id}.png`);
    await writeFile(plate, image);
    if (preview) { console.log(`plate ${clip.id}`); continue; }
    const ass = await readFile(`${projectDir}/subtitles/${clip.id}.ass`, 'utf8');
    const state = replay(script, clip.data.replayThrough ?? clip.sourceSeq);
    const rules = ruleStrips?.[clip.phase === 'night' ? 'night' : 'day'];
    const effect = clipSkillEffect(script, clip, timeline.clips, layout);
    const overlays = await buildWarOverlays(clip, state);
    const index = timeline.clips.findIndex(c => c.id === clip.id), before = timeline.clips[index - 1], after = timeline.clips[index + 1];
    const transition = sceneTransition(clip, before, after, layout);
    const cacheKey = createHash('sha256')
      .update(image)
      .update(rules ? rules.png : 'no-rule-strip')
      .update(ass)
      .update(clip.audioMeta.cacheKey)
      .update(sceneVersion)
      .update(videoEffectVersion)
      .update(effectArt)
      .update(layout)
      .update(captionRevision)
      .update(script.uiLocale ?? script.locale ?? 'zh-CN')
      .update(fontFingerprint(script.locale))
      .update(JSON.stringify(effect))
      .update(JSON.stringify(overlays.map((o) => [o.signature, o.x, o.y])))
      .update(Buffer.concat(await Promise.all(overlays.map(o => readFile(join(projectDir, o.path))))))
      .update(JSON.stringify(encodingIdentity))
      .update(JSON.stringify({ frames: clip.frames, startFrame: clip.startFrame, ruleSpeed: RULE_SCROLL_SPEED, ruleView: RULE_VIEW, transition, effectFrames: effect ? Math.min(clip.frames, effectFrameCount(!!relics)) : 0 }))
      .digest('hex');
    const output = `${projectDir}/segments/${clip.id}.mp4`, marker = output + '.json';
    let cached = false;
    try {
      const saved = JSON.parse(await readFile(marker, 'utf8'));
      cached = saved.cacheKey === cacheKey && saved.frames === clip.frames && (await stat(output)).size > 1000 && await segmentFrames(output) === clip.frames;
      if (source.perspective === 'player') cached &&= saved.viewHash === viewHash && saved.videoSha256 === createHash('sha256').update(await readFile(output)).digest('hex');
    } catch { /* Render missing or stale segment. */ }
    if (!cached) {
      if (effect) await writeSkillFrames(`${projectDir}/animations/${clip.id}`, effect, clip.frames, relics?.skills);
      const wavePalette = layout === 'war-report'
        ? (clip.phase === 'night' ? warReportPalettes.night : warReportPalettes.day)
        : (clip.phase === 'night' ? palettes.night : palettes.day);
      const waveColor = wavePalette.wave.replace('#', '0x');
      const waveY = layout === 'war-report'
        ? 0
        : (clip.type === 'vote.result' ? voteCardLayout(clip.data.rows?.length ?? 0).waveY + 4 : 592);
      const waveH = layout === 'war-report' ? 28 : 32;
      const inputs = [
        '-threads', '1',
        '-framerate', String(FPS), '-i', `plates/${clip.id}.png`,
        '-i', `audio-normalized/${clip.id}.wav`,
      ];
      let nextInput = 2;
      const chain: string[] = [
        '[0:v]loop=loop=-1:size=1:start=0[plate]',
      ];
      if (layout === 'legacy') chain.push(`[1:a]apad=pad_dur=1,showwaves=s=230x${waveH}:mode=cline:rate=${FPS}:colors=${waveColor}:scale=sqrt:draw=full,format=rgba,colorkey=0x000000:0.01:0.01[wave]`);
      let baseLabel = 'plate';
      if (rules) {
        const ruleIdx = nextInput++;
        inputs.push('-framerate', String(FPS), '-i', `plates/rules-${clip.phase === 'night' ? 'night' : 'day'}.png`);
        chain.push(`[${ruleIdx}:v]loop=loop=-1:size=1:start=0,crop=${RULE_VIEW.width}:${RULE_VIEW.height}:0:'mod((t+${clip.startFrame / FPS})*${RULE_SCROLL_SPEED},${rules.cycleHeight})'[rules]`);
        chain.push(`[plate][rules]overlay=${RULE_VIEW.x}:${RULE_VIEW.y}:shortest=1[board]`);
        baseLabel = 'board';
      }
      if (effect) {
        const effIdx = nextInput++;
        // writeSkillFrames emits one PNG per clip frame (animation, then transparent).
        // Keep this input exactly as long as the clip: against the looped still plate a
        // shorter overlay input ends the segment with it, whatever eof_action or tpad says.
        inputs.push('-framerate', String(FPS), '-i', `animations/${clip.id}/%03d.png`);
        chain.push(`[${effIdx}:v]format=rgba[skill]`);
        const bounds = effectFrameBounds(effect.size, !!relics);
        chain.push(`[${baseLabel}][skill]overlay=${effect.x - bounds.left}:${effect.y - bounds.top}[effect]`);
        baseLabel = 'effect';
      }
      overlays.forEach((ov, ovIdx) => {
        const idx = nextInput++;
        inputs.push('-framerate', String(FPS), '-i', ov.path);
        const loopLabel = `ovloop${ovIdx}`;
        const outLabel = `ov${ovIdx}`;
        chain.push(`[${idx}:v]loop=loop=-1:size=1:start=0[${loopLabel}]`);
        chain.push(`[${baseLabel}][${loopLabel}]overlay=${ov.x}:${ov.y}:shortest=1:enable='${ov.enable}'[${outLabel}]`);
        baseLabel = outLabel;
      });
      const fades = sceneFadeFilters(transition, clip.frames).map(filter => `,${filter}`).join('');
      const prefix = layout === 'legacy' ? `[${baseLabel}][wave]overlay=599:${waveY}:shortest=1,` : `[${baseLabel}]`;
      chain.push(`${prefix}ass=subtitles/${clip.id}.ass${fades}[v]`);
      const filter = chain.join(';');
      const videoArgs = videoEncodingArgs(settings);
      // Loop decoded still frames; image2's input loop would decode the same large PNG every frame.
      const encode = (options: string[]) => run([
        ...inputs,
        '-filter_complex_threads', '1',
        '-filter_complex', filter,
        '-map', '[v]', '-an', '-frames:v', String(clip.frames), '-r', String(FPS), ...options, `segments/${clip.id}.partial.mp4`,
      ], output + '.log');
      let actualEncoder = encoder;
      const started = Date.now();
      try { await encode(videoArgs); }
      catch (error) {
        if (encoder !== 'h264_nvenc' || settings.strictGpu) throw error;
        console.log(JSON.stringify({ clip: clip.id, fallback: 'libx264', reason: 'Hardware encoder unavailable; audio and completed segments retained' }));
        actualEncoder = 'libx264'; await encode(videoEncodingArgs(settings, 'libx264'));
      }
      const partial = output.replace(/\.mp4$/, '.partial.mp4');
      const encodedFrames = await segmentFrames(partial);
      if (encodedFrames !== clip.frames) throw Error(`Segment ${clip.id} has ${encodedFrames} frames; expected ${clip.frames}`);
      await rename(partial, output);
      await writeFile(marker, JSON.stringify({ cacheKey, frames: clip.frames, encoder: actualEncoder, encoding: encodingIdentity, elapsedSeconds: (Date.now() - started) / 1000, bytes: (await stat(output)).size,
        ...(source.perspective === 'player' ? { viewHash, videoSha256: createHash('sha256').update(await readFile(output)).digest('hex') } : {}) }));
    }
    complete++; console.log(JSON.stringify({ rendered: complete, total: clips.length, clip: clip.id, cached }));
    await writeFile(`${projectDir}/render-progress.json`, JSON.stringify({ completed: complete, total: clips.length, lastClip: clip.id,
      elapsedSeconds: (Date.now() - renderStarted) / 1000, updatedAt: new Date().toISOString() }));
  }
}
// Each worker owns its canvas, so concurrent encodes cannot change another plate.
// Windows charges GPU allocations against system commit; a single encoder is the safe default.
const jobs = Math.max(1, Math.min(2, Number(process.env.VIDEO_JOBS) || 1));
const workers = await Promise.allSettled(Array.from({ length: jobs }, () => worker()));
for (const result of workers) if (result.status === 'rejected') throw result.reason;
if (preview || only) process.exit(0);
for (const clip of timeline.clips) if (!existsSync(`${projectDir}/segments/${clip.id}.mp4`)) throw Error(`Missing segment ${clip.id}`);
await writeFile(`${projectDir}/segments.ffconcat`, 'ffconcat version 1.0\n' + timeline.clips.map((c) => `file 'segments/${c.id}.mp4'`).join('\n') + '\n');
const englishMetadata = videoAudioLanguage(script.locale) === 'eng';
const metadataTitle = englishMetadata ? `AI Werewolf · ${script.perspective === 'player' ? `Seat ${script.playerSeat} View` : 'Full God View'}` : `狼人杀最新一局 · ${script.perspective === 'player' ? `${script.playerSeat}号玩家视角` : '上帝视角'}`;
const metadataComment = englishMetadata ? 'Reconstructed from the recorded match; AI voices' : '真实对局记录重建，人工智能配音';
let chapters = `;FFMETADATA1\ntitle=${metadataTitle}\ncomment=${metadataComment}\n`;
for (let i = 0; i < timeline.clips.length; i++) {
  const clip = timeline.clips[i]; if (i && timeline.clips[i - 1].chapter === clip.chapter) continue;
  const next = timeline.clips.slice(i + 1).find((c) => c.chapter !== clip.chapter);
  chapters += `[CHAPTER]\nTIMEBASE=1/30\nSTART=${clip.startFrame}\nEND=${next?.startFrame ?? timeline.frames}\ntitle=${clip.chapter}\n`;
}
await writeFile(`${projectDir}/chapters.txt`, chapters);
if (source.perspective === 'player') assert.equal(await assertPlayerAudio(timeline.clips), masterSha256, 'Player master audio changed during rendering');
await run(['-f', 'concat', '-safe', '0', '-i', 'segments.ffconcat', '-i', 'master.wav', '-i', 'chapters.txt',
  '-map', '0:v:0', '-map', '1:a:0', '-map_metadata', '2', '-map_chapters', '2', '-c:v', 'copy', '-c:a', 'aac', '-b:a', `${settings.audioKbps}k`,
  '-metadata:s:a:0', `language=${videoAudioLanguage(script.locale)}`, '-movflags', '+faststart', 'output/latest-match.partial.mp4'], `${projectDir}/output/mux.log`);
const bitrate = await verifyEncodingRate(`${projectDir}/output/latest-match.partial.mp4`, settings);
await rename(`${projectDir}/output/latest-match.partial.mp4`, `${projectDir}/output/latest-match.mp4`);
await writeFile(`${projectDir}/encoding-settings.json`, JSON.stringify(encodingIdentity, null, 2));
await writeFile(`${projectDir}/output/render-report.json`, JSON.stringify({ ...encodingIdentity, elapsedSeconds: (Date.now() - renderStarted) / 1000,
  bitrate, durationSeconds: timeline.duration, bytes: (await stat(`${projectDir}/output/latest-match.mp4`)).size, compactFromFirstEncode: settings.profile === 'compact', videoReencodedAtMux: false,
  fonts: fontFallbackReport(),
  transition: layout === 'war-report' ? 'hard cuts at every scene and chapter boundary' : transitionDescription,
  ...(source.perspective === 'player' ? { viewHash, masterSha256, videoSha256: createHash('sha256').update(await readFile(`${projectDir}/output/latest-match.mp4`)).digest('hex') } : {}) }, null, 2));
console.log(JSON.stringify({ video: `${projectDir}/output/latest-match.mp4`, duration: timeline.duration, frames: timeline.frames }));
