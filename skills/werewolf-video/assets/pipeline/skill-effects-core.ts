type Viewer = { kind: 'god' } | { kind: 'spectator' } | { kind: 'seat'; seat: number };
type GameEvent = { seq: number; type: string; audience: 'public' | number[]; payload: Record<string, unknown> };

export type SkillEffectKind = 'poison' | 'shot' | 'inspect' | 'guard' | 'wolf' | 'mimic' | 'heal' | 'gift' | 'badge';
export interface SkillEffect { kind: SkillEffectKind; target: number; sourceSeq: number }
export const SKILL_EFFECT_DURATION_MS = 560;
export const LEGACY_SKILL_EFFECT_DURATION_MS = 1800;

const roleCells = ['unknown', 'villager', 'werewolf', 'seer', 'witch', 'guard', 'hunter', 'idiot', 'wolf_king', 'miracle_merchant', 'mirror_maiden', 'awakened_wolf'];
const skillCells: Record<SkillEffectKind, number> = { guard: 0, inspect: 1, poison: 2, shot: 3, wolf: 4, mimic: 5, heal: 6, gift: 7, badge: 8 };
const roleRelicFallback: Record<string, string> = {
  white_wolf_king: 'wolf_king',
  wolf_beauty: 'werewolf',
  knight: 'hunter',
  dream_catcher: 'guard',
  gargoyle: 'awakened_wolf',
  gravekeeper: 'seer',
  nightmare: 'werewolf',
  blood_moon_apostle: 'wolf_king',
  demon_hunter: 'hunter',
  wolf_witch: 'witch',
  pure_white_maiden: 'mirror_maiden',
  cupid: 'miracle_merchant',
  admirer: 'villager',
  time_wolf_queen: 'wolf_king',
  crow: 'seer',
};
export const roleRelicCell = (visibleRole: string) => Math.max(0, roleCells.indexOf(roleRelicFallback[visibleRole] ?? visibleRole));
export const skillRelicCell = (kind: SkillEffectKind) => skillCells[kind];

/** A portrait-relative pose shared by the web and offline canvas renderers. */
export interface SkillSpritePose {
  x: number; y: number; size: number; rotation: number; scaleX: number; scaleY: number; opacity: number;
}
export interface SkillMotionFrame {
  visible: boolean; phase: 'prepare' | 'approach' | 'contact' | 'recoil' | 'settle' | 'complete';
  action: SkillSpritePose; impact: SkillSpritePose; contactFlash: boolean;
  /** For guard, a hand-drawn cel and a separate pulse anchored to the portrait edge. */
  guardCel?: number; guardEdgeOpacity?: number;
}
type MotionVector = readonly [number, number, number];
interface SkillMotionProfile {
  x: number; y: number; size: number; prepare: MotionVector; contact: MotionVector; recoil: MotionVector;
  compress: readonly [number, number]; tangent: readonly [number, number];
}
/** Motions stay at the portrait edge; badge transfers sit on the opposite shoulder. */
const skillMotionProfiles: Record<SkillEffectKind, SkillMotionProfile> = {
  guard:   { x: -.22, y: .28, size: .68, prepare: [-.012,.010,-18], contact: [.012,0,8], recoil: [-.010,.006,-9], compress: [.82,1.12], tangent: [-.018,-.055] },
  inspect: { x: -.22, y: .28, size: .55, prepare: [-.008,-.012,-22], contact: [.010,.003,13], recoil: [-.005,-.004,4], compress: [.94,1.04], tangent: [.015,-.050] },
  poison:  { x: -.22, y: .28, size: .55, prepare: [.006,-.012,-25], contact: [-.005,.012,19], recoil: [.004,-.006,-7], compress: [1.06,.88], tangent: [-.015,.045] },
  shot:    { x: -.22, y: .28, size: .55, prepare: [-.014,.005,-10], contact: [.013,0,4], recoil: [-.016,.003,-14], compress: [.87,1.04], tangent: [-.022,-.035] },
  wolf:    { x: -.22, y: .28, size: .55, prepare: [-.010,-.011,-16], contact: [.012,.009,14], recoil: [-.009,-.006,-6], compress: [.88,1.08], tangent: [-.020,.042] },
  mimic:   { x: -.22, y: .28, size: .55, prepare: [.009,-.008,-28], contact: [-.004,.003,21], recoil: [.004,-.004,-8], compress: [.78,1.02], tangent: [.016,-.042] },
  heal:    { x: -.22, y: .28, size: .55, prepare: [.004,.012,14], contact: [-.004,-.010,-8], recoil: [.003,.005,5], compress: [1.04,.91], tangent: [.012,-.052] },
  gift:    { x: -.22, y: .28, size: .55, prepare: [-.011,.008,-24], contact: [.011,-.006,10], recoil: [-.006,.005,-6], compress: [.90,1.07], tangent: [.017,-.040] },
  badge:   { x: 1.06, y: .50, size: .30, prepare: [.009,-.009,18], contact: [-.008,.009,-9], recoil: [.006,-.004,5], compress: [.90,1.06], tangent: [.014,-.038] },
};
const easeOut = (v: number) => 1 - (1 - v) ** 3;
const mix = (a: number, b: number, v: number) => a + (b - a) * v;
const blend = (a: MotionVector, b: MotionVector, v: number): MotionVector => [mix(a[0], b[0], v), mix(a[1], b[1], v), mix(a[2], b[2], v)];

/** Shared 560 ms timeline. Guard advances hand-drawn cels; other tools keep distinct inertia. */
export function skillMotionFrame(kind: SkillEffectKind, elapsedMs: number): SkillMotionFrame {
  const p = skillMotionProfiles[kind], rest: MotionVector = [0, 0, 0];
  const valid = Number.isFinite(elapsedMs) && elapsedMs >= 0 && elapsedMs < SKILL_EFFECT_DURATION_MS;
  const t = valid ? elapsedMs : SKILL_EFFECT_DURATION_MS;
  if (kind === 'guard') {
    // 30fps: 1–2 edge streak, 3–4 impact, 5–8 deflection, 9–15 recoil.
    const cel = t < 2000 / 30 ? 0 : t < 4000 / 30 ? 1 : t < 8000 / 30 ? 2 : t < 11000 / 30 ? 3 : t < 13000 / 30 ? 4 : 5;
    const phase: SkillMotionFrame['phase'] = !valid ? 'complete' : t < 2000 / 30 ? 'prepare' : t < 8000 / 30 ? 'contact' : t < 500 ? 'recoil' : 'settle';
    const contactFlash = valid && t >= 2000 / 30 && t < 4000 / 30;
    const exit = t < 500 ? 1 : Math.max(0, (SKILL_EFFECT_DURATION_MS - t) / 60);
    const edge = !valid ? 0 : t < 100 ? .95 : t < 8000 / 30 ? .82 : Math.max(0, .82 * (1 - (t - 8000 / 30) / 220));
    // Lift the shield towards the portrait, brace at impact, then deflect and withdraw.
    const motion = t < 100 ? blend([-.08, -.12, -18], [0, 0, -6], easeOut(t / 100))
      : t < 200 ? blend([0, 0, -6], [.08, -.03, 15], easeOut((t - 100) / 100))
      : blend([.08, -.03, 15], [-.05, -.10, -8], easeOut(Math.min(1, (t - 200) / 300)));
    return {
      visible: valid, phase, contactFlash, guardCel: valid ? cel : undefined, guardEdgeOpacity: edge,
      action: { x: 1.02 + motion[0], y: -.12 + motion[1], size: 1.10, rotation: motion[2], scaleX: 1, scaleY: 1, opacity: valid ? exit : 0 },
      impact: { x: 0, y: 0, size: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 0 },
    };
  }
  let phase: SkillMotionFrame['phase'], move: MotionVector, compression = 0;
  if (t < 50) { phase = 'prepare'; move = blend(rest, p.prepare, easeOut(t / 50)); }
  else if (t < 100) { phase = 'approach'; move = blend(p.prepare, p.contact, easeOut((t - 50) / 50)); }
  else if (t < 500 / 3) { phase = 'contact'; move = p.contact; compression = 1; }
  else if (t < 300) { phase = 'recoil'; const v = easeOut((t - 500 / 3) / (300 - 500 / 3)); move = blend(p.contact, p.recoil, v); compression = 1 - v; }
  else if (valid) { phase = 'settle'; move = blend(p.recoil, rest, easeOut(Math.min(1, (t - 300) / 220))); }
  else { phase = 'complete'; move = rest; }
  const contactFlash = valid && t >= 100 && t < 500 / 3;
  const trail = Math.max(0, Math.min(1, (t - 500 / 3) / 180));
  const impactOpacity = valid && t >= 100 && t < 500 / 3 + 180 ? (contactFlash ? 1 : (1 - trail) ** 2) : 0;
  const exit = t < 500 ? 1 : Math.max(0, (SKILL_EFFECT_DURATION_MS - t) / 60);
  return {
    visible: valid, phase, contactFlash,
    action: { x: p.x + move[0], y: p.y + move[1], size: p.size, rotation: move[2], scaleX: mix(1, p.compress[0], compression), scaleY: mix(1, p.compress[1], compression), opacity: valid ? exit : 0 },
    impact: { x: p.x + p.tangent[0] * trail, y: p.y + p.tangent[1] * trail, size: p.size * .64, rotation: move[2] * .5 + trail * 20, scaleX: 1 + trail * .12, scaleY: 1 - trail * .12, opacity: impactOpacity },
  };
}

/** 仅消费已授权投影中的事件；throughSeq 是当前播放位置，不得传入未来事实。 */
export function skillEffectForEvent(event: GameEvent, viewer: Viewer, throughSeq: number): SkillEffect | null {
  if (!Number.isInteger(throughSeq) || !Number.isInteger(event.seq) || event.seq < 1 || event.seq > throughSeq) return null;
  if (viewer.kind !== 'god' && event.audience !== 'public' &&
      (!Array.isArray(event.audience) || viewer.kind !== 'seat' || !event.audience.includes(viewer.seat))) return null;
  const p = event.payload;
  let kind: SkillEffectKind | undefined;
  let target: unknown = p.target;
  switch (event.type) {
    case 'witch.save': kind = 'heal'; break;
    case 'merchant.gift': kind = 'gift'; break;
    case 'cupid.lovers': kind = 'gift'; target = p.partner; break;
    case 'admirer.target': kind = 'gift'; break;
    case 'badge.transfer': kind = 'badge'; target = p.to; break;
    case 'lucky.poison': case 'witch.poison': kind = 'poison'; break;
    case 'wolf_king.shot': case 'hunter.shot': case 'knight.duel': case 'demon_hunter.hunt': kind = 'shot'; break;
    case 'lucky.inspect': case 'seer.result': case 'mirror.result': case 'gargoyle.result': case 'wolf_witch.result': case 'pure_white.result': case 'crow.mark': case 'crow.curse': kind = 'inspect'; break;
    case 'lucky.guard': case 'guard.protect': case 'dream_catcher.dream': case 'awakened.dream': case 'time_wolf.seal': kind = 'guard'; break;
    case 'wolf.kill.result': kind = 'wolf'; target = p.knife; break;
    case 'white_wolf_king.take': case 'wolf_beauty.charm': case 'nightmare.fear': case 'cupid.lover_death': kind = 'wolf'; break;
    case 'blood_moon.defer': if (p.announced === true) return null; kind = 'wolf'; target = p.seat; break;
    case 'vote.result':
      if (p.kind === 'exile' && p.outcome === 'deferred' && p.role === 'blood_moon_apostle') { kind = 'wolf'; target = p.seat; }
      break;
    case 'awakened.knife': case 'gargoyle.knife': kind = 'wolf'; break;
    case 'awakened.mimic': kind = 'mimic'; break;
    case 'awakened.skill':
      kind = p.tool === 'awakened_poison' ? 'poison' : p.tool === 'awakened_guard' ? 'guard' : p.tool === 'awakened_claw' ? 'wolf' : undefined;
      break;
  }
  if (!kind || typeof target !== 'number' || !Number.isSafeInteger(target) || target < 1) return null;
  return { kind, target, sourceSeq: event.seq };
}

/** 100 × 100 坐标系，供 SVG 和离线 Canvas 消费；所有动画均由时间确定。 */
export interface SkillEffectShape {
  path: string;
  fill?: string;
  stroke?: string;
  width?: number;
  opacity?: number;
  transform?: string;
}
const path = (d: string, stroke: string, width = 3, opacity = 1, transform?: string): SkillEffectShape => ({ path: d, stroke, width, opacity, transform });
const clamp = (n: number) => Math.max(0, Math.min(1, n));
export function skillEffectFrame(kind: SkillEffectKind, elapsedMs: number): SkillEffectShape[] {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs >= LEGACY_SKILL_EFFECT_DURATION_MS) return [];
  const t = elapsedMs / LEGACY_SKILL_EFFECT_DURATION_MS;
  const fade = Math.min(1, t * 8, (1 - t) * 5);
  const grow = clamp(t * 2.5);
  const pulse = 1 + .08 * Math.sin(t * Math.PI * 6);
  // 中心 50% 人脸保留区（[25, 75] × [25, 75]）禁止实心填充与实体徽章；全部动画贴合外缘短弧与右上角徽标。
  const outerArc = (r: number, color: string, width: number, opacity: number, sweepStartDeg = 0): SkillEffectShape[] => {
    const a1 = (sweepStartDeg + t * 140) * Math.PI / 180;
    const a2 = a1 + Math.PI * 0.42;
    const a3 = a1 + Math.PI;
    const a4 = a3 + Math.PI * 0.42;
    const seg = (s: number, e: number) =>
      `M ${(50 + r * Math.cos(s)).toFixed(1)} ${(50 + r * Math.sin(s)).toFixed(1)} A ${r} ${r} 0 0 1 ${(50 + r * Math.cos(e)).toFixed(1)} ${(50 + r * Math.sin(e)).toFixed(1)}`;
    return [
      path(seg(a1, a2), color, width, opacity * fade),
      path(seg(a3, a4), color, width, opacity * fade),
    ];
  };
  const cornerBadge = (bg: string, border: string, inner: SkillEffectShape[]): SkillEffectShape[] => [
    { path: 'M72 4h22q4 0 4 4v22q0 4-4 4H72q-4 0-4-4V8q0-4 4-4Z', fill: bg, stroke: border, width: 2, opacity: fade, transform: `translate(83 18) scale(${0.86 + 0.14 * grow}) translate(-83 -18)` },
    ...inner.map((s) => ({ ...s, opacity: (s.opacity ?? 1) * fade })),
  ];

  if (kind === 'mimic') return [
    ...outerArc(46, '#d3baff', 3.2, 0.92),
    ...outerArc(41 + t * 5, '#f4e5ff', 2, (1 - t) * 0.65, 45),
    ...cornerBadge('#3d2c54', '#e8d7ff', [
      { path: 'M75 11l9-2 3 15-9 2Z', fill: '#6c528e', stroke: '#f0ddff', width: 1.5 },
      { path: 'M81 13l9 2-3 15-9-2Z', fill: '#8a6bb3', stroke: '#ffffff', width: 1.5 },
    ]),
  ];
  if (kind === 'poison') return [
    ...outerArc(46, '#8cf2a8', 3.2, 0.92),
    ...outerArc(41 + t * 6, '#d4ffb1', 2, (1 - t) * 0.7, 30),
    ...cornerBadge('#143b2a', '#b9f795', [
      { path: 'M80 9h6v4l4 6v7q0 2-2 2H78q-2 0-2-2v-7l4-6Z', fill: '#2c8658', stroke: '#e8ffd6', width: 1.6 },
      path('M79 8h8', '#edffb6', 2, 1),
    ]),
  ];
  if (kind === 'shot') return [
    ...outerArc(46, '#ffd875', 3.4, 0.95),
    ...outerArc(42 + grow * 6, '#fff0b5', 2, (1 - grow * 0.5), 20),
    ...cornerBadge('#4c2d17', '#ffe19b', [
      { path: 'M83 11a7 7 0 1 0 0 14 7 7 0 1 0 0-14Z', stroke: '#ffe9b0', width: 2 },
      path('M83 8v4 M83 24v4 M73 18h4 M89 18h4', '#ffca62', 2, 1),
    ]),
  ];
  if (kind === 'inspect') return [
    ...outerArc(46, '#c4adff', 3.2, 0.94),
    ...outerArc(42 + t * 5, '#efe5ff', 2, (1 - t) * 0.75, 60),
    ...cornerBadge('#271f4a', '#e2d5ff', [
      { path: 'M72 18q11-9 22 0-11 9-22 0Z', fill: '#4b3d82', stroke: '#efe5ff', width: 1.6 },
      { path: 'M83 15a3 3 0 1 0 0 6 3 3 0 1 0 0-6Z', fill: '#d6c6ff', stroke: '#ffffff', width: 1.2, transform: `translate(83 18) scale(${0.85 + 0.15 * pulse}) translate(-83 -18)` },
    ]),
  ];
  if (kind === 'guard') return [
    ...outerArc(46, '#7be7ff', 3.4, 0.95),
    ...outerArc(42 + t * 5, '#d5faff', 2, (1 - t) * 0.75, 45),
    ...cornerBadge('#103647', '#aef2ff', [
      { path: 'M83 9l9 3.5v6.5q0 7-9 11-9-4-9-11v-6.5Z', fill: '#2a7290', stroke: '#e8fcff', width: 1.6 },
      path('M79 18l3 3 5-6', '#ffffff', 2.2, 1),
    ]),
  ];
  return [
    ...outerArc(46, '#ff8d9c', 3.4, 0.95),
    ...outerArc(42 + t * 6, '#ffd1d6', 2, (1 - t) * 0.75, 35),
    ...cornerBadge('#4c1d28', '#ffacb1', [
      path('M76 11l6 15 M82 10l6 15 M88 11l4 11', '#ffd6aa', 2.4, 1),
    ]),
  ];
}
