import type { GameEvent, Viewer } from './index';

export type SkillEffectKind = 'poison' | 'shot' | 'inspect' | 'guard' | 'wolf' | 'mimic' | 'heal' | 'gift' | 'badge';
export interface SkillEffect { kind: SkillEffectKind; target: number; sourceSeq: number }
export const SKILL_EFFECT_DURATION_MS = 1100;

const roleCells = ['unknown', 'villager', 'werewolf', 'seer', 'witch', 'guard', 'hunter', 'idiot', 'wolf_king', 'miracle_merchant', 'mirror_maiden', 'awakened_wolf'];
const skillCells: Record<SkillEffectKind, number> = { guard: 0, inspect: 1, poison: 2, shot: 3, wolf: 4, mimic: 5, heal: 6, gift: 7, badge: 8 };
export const roleRelicCell = (visibleRole: string) => Math.max(0, roleCells.indexOf(visibleRole));
export const skillRelicCell = (kind: SkillEffectKind) => skillCells[kind];

/** Position the painted effect in fractions of its own size. The portrait itself stays stationary. */
export function skillRelicPose(kind: SkillEffectKind, elapsedMs: number) {
  const t = Math.max(0, Math.min(1, elapsedMs / SKILL_EFFECT_DURATION_MS));
  const approach = 1 - Math.pow(1 - Math.min(t / 0.45, 1), 3);
  const settle = Math.max(0, (t - 0.48) / 0.52);
  const lift = Math.sin(Math.PI * t);
  const visible = elapsedMs >= 0 && elapsedMs < SKILL_EFFECT_DURATION_MS;
  switch (kind) {
    case 'guard': return { visible, dx: 0, dy: .05 * (1 - approach), scale: .74 + .28 * approach - .04 * settle, rotation: -8 * (1 - approach) };
    case 'inspect': return { visible, dx: -.16 + .22 * approach, dy: -.06 * lift, scale: .9 + .1 * lift, rotation: -17 + 26 * approach };
    case 'heal': return { visible, dx: 0, dy: -.24 + .24 * approach, scale: .73 + .31 * approach - .09 * settle, rotation: 5 * lift };
    case 'poison': return { visible, dx: .11 * (1 - approach), dy: -.16 * (1 - approach) + .04 * settle, scale: .8 + .23 * approach, rotation: -23 * (1 - approach) + 5 * settle };
    case 'shot': return { visible, dx: -.34 * (1 - approach), dy: -.06 * (1 - approach), scale: 1.1 - .16 * settle, rotation: -8 * (1 - approach) };
    case 'wolf': return { visible, dx: .18 * (1 - approach) - .04 * settle, dy: -.13 * (1 - approach), scale: .8 + .23 * approach, rotation: 12 * (1 - approach) };
    case 'mimic': return { visible, dx: -.08 * lift, dy: -.04 * lift, scale: .78 + .25 * lift, rotation: -13 + 22 * approach };
    case 'gift': return { visible, dx: -.19 * (1 - approach), dy: -.11 * lift, scale: .77 + .23 * approach, rotation: -32 * (1 - approach) };
    case 'badge': return { visible, dx: -.27 * (1 - approach), dy: -.15 * lift, scale: .75 + .25 * approach, rotation: -20 * (1 - approach) };
  }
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
    case 'badge.transfer': kind = 'badge'; target = p.to; break;
    case 'lucky.poison': case 'witch.poison': kind = 'poison'; break;
    case 'wolf_king.shot': case 'hunter.shot': kind = 'shot'; break;
    case 'lucky.inspect': case 'seer.result': case 'mirror.result': kind = 'inspect'; break;
    case 'lucky.guard': case 'guard.protect': kind = 'guard'; break;
    case 'wolf.kill.result': kind = 'wolf'; target = p.knife; break;
    case 'awakened.knife': kind = 'wolf'; break;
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
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs >= SKILL_EFFECT_DURATION_MS) return [];
  const t = elapsedMs / SKILL_EFFECT_DURATION_MS;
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
