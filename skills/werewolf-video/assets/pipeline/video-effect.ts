import { createRequire } from 'node:module';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import type { GameEvent, Viewer } from '../../packages/protocol/src/index';
import { landscapeSeatAnchor } from './geometry';
import type { VideoLayout } from './production-settings';
import { drawSkillEffect, skillEffectForEvent, SKILL_EFFECT_DURATION_MS, LEGACY_SKILL_EFFECT_DURATION_MS, type SkillEffectKind, type GuardPlacement } from './skill-effects';
import { FPS, type Script, type TimedClip } from './project';
import { hostingChoice } from './hosting';
import { videoText } from './video-locale';

const require = createRequire(import.meta.url);
const { createCanvas, Path2D } = require(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas');
export const videoEffectVersion = 'local-impact-motion-v12-cupid';

/** Only documented action types receive a target label; unrelated targets are not wolf attacks. */
export function actionTargetLabel(type: string): string | undefined {
  const labels: Record<string, string> = {
    'guard.protect': '守护目标', 'seer.result': '查验目标', 'mirror.result': '查验目标',
    'witch.save': '使用解药', 'witch.poison': '使用毒药', 'lucky.poison': '使用毒药',
    'lucky.guard': '守护目标', 'lucky.inspect': '查验目标', 'wolf.kill.result': '狼刀目标',
    'awakened.knife': '狼刀目标', 'white_wolf_king.take': '自爆带走',
    'wolf_king.shot': '开枪目标', 'hunter.shot': '开枪目标', 'shot': '开枪目标',
    'wolf_beauty.charm.pick': '魅惑目标', 'wolf_beauty.charm': '殉情目标', 'dream_catcher.dream': '梦游目标', 'awakened.dream': '梦游目标',
    'knight.duel': '决斗目标', 'gargoyle.result': '查验目标', 'gargoyle.knife': '狼刀目标', 'nightmare.fear': '恐惧目标', 'demon_hunter.hunt': '狩猎目标',
    'wolf_witch.result': '查验目标', 'pure_white.result': '查验目标', 'admirer.target': '暗恋对象',
    'time_wolf.seal': '封锁目标', 'crow.mark': '标记目标', 'crow.curse': '标记目标', 'cupid.lover_death': '情侣殉情',
  };
  return labels[type];
}

type EffectClip = Pick<TimedClip, 'sourceSeq' | 'type' | 'data' | 'text' | 'part' | 'seat' | 'startFrame'>;
const awakenedActions = new Set(['awakened.mimic', 'awakened.skill', 'awakened.dream', 'mirror.result', 'awakened.knife']);

/** A cue can disclose the recorded target, but never advances the replay state. */
function disclosedCue(script: Script, clip: EffectClip, fact: Script['events'][number]): boolean {
  if (script.perspective !== 'god' || clip.part !== 1 || !clip.data.presentationOnly ||
      clip.sourceSeq !== fact.sourceSeq || clip.data.replayThrough !== fact.sourceSeq - 1 ||
      !awakenedActions.has(fact.type) || typeof fact.data.target !== 'number') return false;
  const actor = Array.isArray(fact.audience) && fact.audience.length === 1 ? fact.audience[0] : undefined;
  if (actor === undefined) return false;
  if (fact.type === 'mirror.result' && fact.data.round?.roundKind !== 'awakened' &&
      !script.cast.some((player) => player.seat === actor && player.role === 'awakened_wolf')) return false;
  const fallback = !!fact.data.systemFallback || (Array.isArray(fact.data.fallbackSeats) && fact.data.fallbackSeats.includes(actor));
  if (clip.type === 'hosting.choice' && !fallback && clip.seat === actor && clip.data.target === fact.data.target &&
      clip.data.presentationKey === (fact.type === 'awakened.knife' ? 'wolf-choice' : 'awakened-choice')) {
    return clip.text === hostingChoice(script.locale ?? 'zh-CN', fact.type, fact.data);
  }
  return fact.type === 'awakened.knife' && fallback && clip.type === 'hosting.judge' &&
    clip.data.presentationKey === 'wolf-summary' && clip.data.actionSummary === true &&
    ['{0}号的刀口是{1}号。', '系统托管，{0}号的攻击目标记为{1}号。'].some(key =>
      clip.text === videoText(script.locale ?? 'zh-CN', key, actor, fact.data.target));
}

/** Animate a recorded fact or its validated target disclosure, once per included timeline. */
export function clipSkillEffect(script: Script, clip: TimedClip, clips: readonly EffectClip[] = [], layout: VideoLayout = 'legacy') {
  if (clip.part !== 1) return null;
  const fact = script.events.find((event) => event.sourceSeq === clip.sourceSeq && (clip.data.presentationOnly || event.type === clip.type));
  if (!fact) return null;
  const cue = disclosedCue(script, clip, fact);
  if (clip.data.presentationOnly && !cue) return null;
  if (!cue && script.perspective === 'god' && awakenedActions.has(fact.type) &&
      clips.some((other) => other.sourceSeq === fact.sourceSeq && other.startFrame < clip.startFrame && disclosedCue(script, other, fact))) return null;
  const viewer: Viewer = script.perspective === 'player' && script.playerSeat ? { kind: 'seat', seat: script.playerSeat } : { kind: 'god' };
  const event = { seq: fact.sourceSeq, day: fact.day, phase: fact.phase, type: fact.type, audience: fact.audience, text: fact.text, payload: fact.data } as GameEvent;
  const effect = skillEffectForEvent(event, viewer, cue ? fact.sourceSeq : (clip.data.replayThrough ?? clip.sourceSeq));
  if (!effect || (layout === 'legacy' && ['heal', 'gift', 'badge'].includes(effect.kind))) return null;
  const index = script.cast.findIndex((seat) => seat.seat === effect.target);
  if (index < 0) return null;
  const { x, y } = landscapeSeatAnchor(index, script.cast.length, layout);
  const size = layout === 'war-report' ? 146 : 150;
  return { ...effect, x: Math.round(x - size / 2), y: Math.round(y - size / 2), size };
}

export function effectFrameBounds(size: number, painted: boolean) {
  const left = painted ? Math.ceil(.70 * size) : 0, top = painted ? Math.ceil(1.55 * size) : 0;
  // The closed portrait pulse sits on the card's lower edge, so painted frames keep a margin below it.
  return { left, top, width: left + size + (painted ? Math.ceil(.85 * size) : 0), height: top + size + (painted ? Math.ceil(.06 * size) : 0) };
}

export function effectFrameCount(painted: boolean) {
  return Math.ceil((painted ? SKILL_EFFECT_DURATION_MS : LEGACY_SKILL_EFFECT_DURATION_MS) * FPS / 1000);
}

/**
 * Transparent, time-varying frames; ffmpeg overlays these on the static scene.
 *
 * The sequence is exactly as long as the clip: animated frames first, then fully
 * transparent ones. A looped still plate ends the overlay with its shorter input,
 * and trim/tpad padding does not stay in step with the overlay's frame sync, so the
 * segment would stop when the effect does (guard 008-1 kept 33 of 87 frames).
 * The directory is rebuilt so frames from an earlier, longer effect cannot survive.
 */
export async function writeSkillFrames(directory: string, effect: { kind: SkillEffectKind; size: number; closedEdge?: boolean; guardPlacement?: GuardPlacement }, clipFrames: number, atlas?: Parameters<typeof drawSkillEffect>[7]) {
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true });
  const size = effect.size;
  const bounds = effectFrameBounds(size, !!atlas);
  const canvas = createCanvas(bounds.width, bounds.height), context = canvas.getContext('2d');
  const name = (frame: number) => `${directory}/${String(frame).padStart(3, '0')}.png`;
  const animated = Math.min(clipFrames, effectFrameCount(!!atlas));
  for (let frame = 0; frame < animated; frame++) {
    context.clearRect(0, 0, bounds.width, bounds.height);
    drawSkillEffect(context, Path2D, effect.kind, frame * 1000 / FPS, bounds.left, bounds.top, size, atlas, effect.closedEdge, effect.guardPlacement);
    await writeFile(name(frame), await canvas.encode('png'));
  }
  if (animated < clipFrames) {
    context.clearRect(0, 0, bounds.width, bounds.height);
    const tail = await canvas.encode('png');
    for (let frame = animated; frame < clipFrames; frame++) await writeFile(name(frame), tail);
  }
}
