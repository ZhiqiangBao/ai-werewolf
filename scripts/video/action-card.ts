import { skillEffectForEvent, skillRelicCell, type SkillEffectKind } from '../../packages/protocol/src/skill-effects';
import type { GameEvent, Viewer } from '../../packages/protocol/src/index';
import { canvasFontFamily } from './fonts';
import type { Script, TimedClip } from './project';

type Atlas = CanvasImageSource & { width: number; height: number };
export interface ActionCardBounds { x: number; y: number; width: number; height: number }

/** Resolve the recorded event at this clip, never a presentation cue or a later fact. */
export function actionCardForClip(script: Script, clip: TimedClip) {
  if (clip.data.presentationOnly) return null;
  const fact = script.events.find((item) => item.sourceSeq === clip.sourceSeq && item.type === clip.type);
  if (!fact) return null;
  const viewer: Viewer = script.perspective === 'god' ? { kind: 'god' }
    : script.perspective === 'player' && script.playerSeat ? { kind: 'seat', seat: script.playerSeat }
    : { kind: 'spectator' };
  const event: GameEvent = { seq: fact.sourceSeq, day: fact.day, phase: fact.phase as GameEvent['phase'], type: fact.type,
    audience: fact.audience, text: fact.text, payload: fact.data };
  const throughSeq = clip.data.replayThrough ?? clip.sourceSeq;
  const effect = skillEffectForEvent(event, viewer, throughSeq);
  if (!effect) return null;
  // A seer's result is an alignment, not the target's exact role. Never infer it
  // from cast data or use a clip payload in place of this authorized event.
  const result = event.type === 'seer.result' && (event.payload.result === 'wolf' || event.payload.result === 'good')
    ? event.payload.result as 'wolf' | 'good' : undefined;
  return { event, viewer, throughSeq, kind: effect.kind, result };
}

export function actionCardLabel(kind: SkillEffectKind, locale: string, eventType?: string): string {
  const index = locale.startsWith('en') ? 1 : locale.startsWith('ja') ? 2 : 0;
  const special: Record<string, [string, string, string]> = {
    'cupid.lovers': ['情侣', 'Lover', '恋人'], 'cupid.lover_death': ['情侣殉情', 'Lovers', '恋人の道連れ'],
    'admirer.target': ['暗恋', 'Admire', '片想い'], 'time_wolf.seal': ['封锁', 'Seal', '封鎖'],
    'crow.mark': ['标记', 'Mark', '印'], 'crow.curse': ['标记', 'Mark', '印'],
  };
  if (eventType && special[eventType]) return special[eventType][index];
  if (eventType === 'demon_hunter.hunt') return locale.startsWith('en') ? 'Hunt' : locale.startsWith('ja') ? '狩猟' : '狩猎';
  if (eventType === 'blood_moon.defer' || eventType === 'vote.result') return locale.startsWith('en') ? 'Blood Moon' : locale.startsWith('ja') ? '赤月の加護' : '赤月庇佑';
  if (eventType === 'nightmare.fear') return locale.startsWith('en') ? 'Fear' : locale.startsWith('ja') ? '恐怖' : '恐惧';
  if (eventType === 'dream_catcher.dream' || eventType === 'awakened.dream') return locale.startsWith('en') ? 'Dream' : locale.startsWith('ja') ? '夢遊' : '梦游';
  if (eventType === 'wolf_beauty.charm') return locale.startsWith('en') ? 'Taken down' : locale.startsWith('ja') ? '道連れ' : '殉情';
  if (eventType === 'knight.duel') return locale.startsWith('en') ? 'Duel' : locale.startsWith('ja') ? '決闘' : '决斗';
  if (eventType === 'white_wolf_king.take') return locale.startsWith('en') ? 'Take out' : locale.startsWith('ja') ? '道連れ' : '自爆带走';
  const labels: Record<SkillEffectKind, [string, string, string]> = {
    guard: ['守护', 'Guard', '守護'], inspect: ['查验', 'Inspect', '占い'],
    heal: ['解药', 'Antidote', '解毒薬'], poison: ['毒药', 'Poison', '毒薬'],
    shot: ['开枪', 'Shoot', '射撃'], wolf: ['狼刀', 'Attack', '襲撃'],
    mimic: ['模仿', 'Mimic', '模倣'], gift: ['赠予', 'Gift', '贈与'], badge: ['移交警徽', 'Pass badge', '警徽移譲'],
  };
  return labels[kind][locale.startsWith('en') ? 1 : locale.startsWith('ja') ? 2 : 0];
}

/** The card is local to the table; no background layer is drawn outside it. */
function cardPath(g: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, kind: SkillEffectKind, inset = 0) {
  const l = x + inset, r = x + width - inset, t = y + inset, b = y + height - inset;
  const corner = kind === 'guard' ? 18 : kind === 'inspect' ? 14 : 10;
  g.beginPath();
  if (kind === 'poison' || kind === 'heal') {
    g.roundRect(l, t, r - l, b - t, 18);
  } else {
    g.moveTo(l + corner, t); g.lineTo(r - corner, t); g.lineTo(r, t + corner);
    g.lineTo(r, b - corner); g.lineTo(r - corner, b); g.lineTo(l + corner, b);
    g.lineTo(l, b - corner); g.lineTo(l, t + corner); g.closePath();
  }
}

/**
 * Draw only a fact visible to this viewer at or before the clip's replay point.
 * The caller supplies UI-localized short action text and a formatter that is
 * given the already-authorized target seat, never an independently supplied seat.
 */
export function drawActionCard(
  g: CanvasRenderingContext2D, atlas: Atlas, event: GameEvent, viewer: Viewer, throughSeq: number,
  localizedAction: string, formatTarget: (seat: number) => string, cx: number, cy: number, locale = 'zh-CN',
): ActionCardBounds | null {
  const effect = skillEffectForEvent(event, viewer, throughSeq);
  if (!effect) return null;
  if (!localizedAction.trim() || !Number.isFinite(cx) || !Number.isFinite(cy) || atlas.width <= 0 || atlas.height <= 0) throw Error('Invalid action card input');
  const target = formatTarget(effect.target);
  if (!target.trim()) throw Error('Missing action card target');

  const family = canvasFontFamily('bodyBold', locale);
  let actionSize = 34, targetSize = 33;
  const widths = () => {
    g.font = `${actionSize}px ${family}`; const action = g.measureText(localizedAction).width;
    g.font = `${targetSize}px ${family}`; const targetText = g.measureText(target).width;
    return { action, target: Math.max(70, Math.ceil(targetText) + 24) };
  };
  g.save();
  try {
    let measured = widths();
    while (116 + measured.action + 14 + measured.target + 16 > 475 && (actionSize > 22 || targetSize > 22)) {
      if (actionSize > 22) actionSize -= 2;
      if (targetSize > 22) targetSize -= 1;
      measured = widths();
    }
    const required = 116 + measured.action + 14 + measured.target + 16;
    if (required > 475) throw Error('Action card label exceeds available width');
    const width = Math.max(340, Math.ceil(required)), height = 112, x = Math.round(cx - width / 2), y = Math.round(cy - height / 2);

    g.shadowColor = '#07131a99'; g.shadowBlur = 12; g.shadowOffsetY = 4;
    cardPath(g, x, y, width, height, effect.kind); g.fillStyle = '#10272e'; g.fill();
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
    g.lineWidth = 2; g.strokeStyle = '#c8a96d'; g.stroke();
    cardPath(g, x, y, width, height, effect.kind, 5); g.strokeStyle = '#488d91'; g.lineWidth = 1; g.stroke();

    // The left artwork is the actual authorized skill cell, not an icon substitute.
    const cellWidth = atlas.width / 3, cellHeight = atlas.height / 3, cell = skillRelicCell(effect.kind);
    g.drawImage(atlas, (cell % 3) * cellWidth, Math.floor(cell / 3) * cellHeight, cellWidth, cellHeight, x + 12, y + 13, 86, 86);
    g.beginPath(); g.moveTo(x + 104, y + 19); g.lineTo(x + 104, y + 93); g.strokeStyle = '#967f50'; g.lineWidth = 1; g.stroke();

    // Small category-specific marks give non-colour cues without competing with the action.
    if (effect.kind === 'wolf') {
      g.strokeStyle = '#e4c996'; g.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(x + 14 + i * 5, y + 96); g.lineTo(x + 18 + i * 5, y + 89); g.stroke(); }
    } else if (effect.kind === 'badge') {
      const sx = x + width - 11, sy = y + 11;
      g.beginPath(); g.moveTo(sx - 4, sy); g.lineTo(sx + 4, sy); g.moveTo(sx, sy - 4); g.lineTo(sx, sy + 4); g.strokeStyle = '#f0d69b'; g.lineWidth = 1.5; g.stroke();
    }

    const badgeWidth = measured.target, badgeX = x + width - badgeWidth - 16, badgeY = y + 25;
    g.beginPath(); g.roundRect(badgeX, badgeY, badgeWidth, 62, 9); g.fillStyle = '#1d4650'; g.fill();
    g.strokeStyle = '#d4bd86'; g.lineWidth = 1.5; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${targetSize}px ${family}`; g.fillStyle = '#fff5df';
    g.fillText(target, badgeX + badgeWidth / 2, badgeY + 31);
    g.textAlign = 'left'; g.font = `${actionSize}px ${family}`; g.fillStyle = '#fff0ca';
    g.fillText(localizedAction, x + 116, y + height / 2);
    return { x, y, width, height };
  } finally { g.restore(); }
}
