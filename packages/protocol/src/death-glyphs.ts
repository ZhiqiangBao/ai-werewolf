import type { EmblemLayer } from './emblem';
export type { EmblemLayer as DeathGlyphLayer } from './emblem';

export type DeathCause = 'exile' | 'poison' | 'wolf' | 'shot' | 'explode' | 'white_wolf_king' | 'guard_and_save' | 'merchant_backfire' | 'charm' | 'lover' | 'duel' | 'dream' | 'hunt' | 'wolf_witch' | 'pure_white' | 'night' | 'other';
/** 只供页面展示，与模型使用的 Projection 分开传输。 */
export interface SeatDeathView { seat: number; day: number; causes: DeathCause[] }

export function deathCauses(via: string, causes: readonly string[], god: boolean): DeathCause[] {
  const knownCause = (cause: string): DeathCause => {
    if (cause === 'dream_repeat' || cause === 'dream_link') return 'dream';
    if (cause === 'hunt' || cause === 'hunt_backfire') return 'hunt';
    if (cause === 'wolf_witch' || cause === 'pure_white') return cause;
    return ['wolf', 'poison', 'guard_and_save', 'merchant_backfire', 'white_wolf_king', 'charm'].includes(cause) ? cause as DeathCause : 'other';
  };
  if (via === 'white_wolf_king') {
    if (!god) return ['white_wolf_king'];
    const known = causes.map(knownCause);
    return [...new Set([...known, 'white_wolf_king' as const])];
  }
  if (via !== 'night') return [via === 'exile' || via === 'shot' || via === 'explode' || via === 'charm' || via === 'lover' || via === 'duel' ? via : 'other'];
  if (!god) return ['night'];
  const known = causes.map(knownCause);
  return [...new Set(known.length ? known : ['night' as const])];
}

/** Normalized boxes inside the portrait. Even a partial last row is centred. */
export function portraitDeathMarks(causes: readonly DeathCause[]) {
  if (!causes.length) return [];
  const columns = causes.length <= 3 ? causes.length : Math.ceil(Math.sqrt(causes.length));
  const rows = Math.ceil(causes.length / columns);
  const gap = 0.025;
  const size = Math.min(0.54, (0.90 - gap * (columns - 1)) / columns, (0.70 - gap * (rows - 1)) / rows);
  const pitch = size + gap;
  return causes.map((cause, index) => {
    const row = Math.floor(index / columns);
    const inRow = Math.min(columns, causes.length - row * columns);
    const x = (1 - size - (inRow - 1) * pitch) / 2 + (index % columns) * pitch;
    const y = (1 - size - (rows - 1) * pitch) / 2 + row * pitch;
    return { cause, x, y, size };
  });
}

/** 各自完整的 64×64 暗色金属版画；靠轮廓和少量高光区分出局原因。 */
export const DEATH_GLYPHS: Record<DeathCause, { label: string; shortLabel: string; layers: readonly EmblemLayer[] }> = {
  wolf: { label: '狼刀出局', shortLabel: '狼刀', layers: [
    { path: 'M26 5C15 13 7 27 4 42c9-6 15-18 18-26l-4 4ZM44 4C30 14 17 35 12 58c11-9 20-24 25-37l-5 5ZM60 13C46 22 35 40 29 59c11-7 21-22 25-33l-5 4Z', fill: '#da6669', stroke: '#e78c80', width: 1.6 },
    { path: 'M23 11Q12 22 7 35q6-7 10-14ZM40 11Q26 24 18 44q8-11 14-21ZM56 20Q43 32 36 49q9-11 14-21Z', fill: '#933345' },
  ] },
  exile: { label: '放逐出局', shortLabel: '放逐', layers: [
    { path: 'M21 29 46 4l5 5-25 25Z', fill: '#756051', stroke: '#ead3ab', width: 3 },
    { path: 'M10 25 17 18l15 15-7 7Z', fill: '#756051', stroke: '#ead3ab', width: 3 },
    { path: 'm13 28 7-7m3 17 7-7', stroke: '#c5a36e', width: 2.5 },
    { path: 'M8 52h38v7H8Zm5-5h28v5H13Z', fill: '#34464b', stroke: '#ead3ab', width: 3 },
    { path: 'm36 39 4 3m-7 1 2 3', stroke: '#ead3ab', width: 3 },
  ] },
  poison: { label: '中毒出局', shortLabel: '毒药', layers: [
    { path: 'M25 10h14v9l10 10q3 3 3 7v14q0 7-7 7H19q-7 0-7-7V36q0-4 3-7l10-10Z', fill: '#28554b', stroke: '#e8d6a8', width: 3 },
    { path: 'M23 7h18v7H23Z', fill: '#8e795b', stroke: '#e8d6a8', width: 2.5 },
    { path: 'M18 34q14 5 28 0v15q0 3-3 3H21q-3 0-3-3Z', fill: '#729c76' },
    { path: 'M24 39q0-7 8-7t8 7v5h-4v4h-8v-4h-4Z', fill: '#e8d6a8', stroke: '#28554b', width: 2.5 },
    { path: 'M28 39h1m6 0h1m-6 6h4', stroke: '#28554b', width: 3 },
  ] },
  shot: { label: '猎枪出局', shortLabel: '猎枪', layers: [
    { path: 'M32 9a23 23 0 1 0 0 46 23 23 0 0 0 0-46Z', stroke: '#d5ded5', width: 4 },
    { path: 'M4 32h17m22 0h17M32 4v17m0 22v17', stroke: '#e8c895', width: 4 },
    { path: 'M32 27a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z', fill: '#bd5360' },
  ] },
  explode: { label: '自爆出局', shortLabel: '自爆', layers: [
    { path: 'M22 19q-13 5-13 18 0 17 17 20t24-11q7-17-9-27Z', fill: '#303740', stroke: '#e7c493', width: 3 },
    { path: 'M27 19v-7h10v7M36 12q4-7 11-7', fill: '#745348', stroke: '#e7c493', width: 3 },
    { path: 'm51 3 2 5 6-2-3 5 5 3-6 1 1 6-5-4-4 4 1-6-5-2 5-2Z', fill: '#de8066', stroke: '#e7c493', width: 2.5 },
    { path: 'm28 27-6 9 8 1-5 11 13-15-8-1 5-7', stroke: '#de8066', width: 4 },
  ] },
  white_wolf_king: { label: '白狼王带走', shortLabel: '带走', layers: [
    { path: 'M6 16 16 24 23 7l7 14-5 10 5 7-6 8 2 10L11 53Z', fill: '#9fb7b9', stroke: '#ead7b4', width: 3 },
    { path: 'M35 21 41 7l7 17 10-8-5 37-16 3 3-11-5-7 5-7Z', fill: '#b8c9c4', stroke: '#ead7b4', width: 3 },
    { path: 'M11 48 24 50m14 0 15-2', stroke: '#b99668', width: 3.5 },
  ] },
  guard_and_save: { label: '同守同救出局', shortLabel: '同守同救', layers: [
    { path: 'M23 7 6 14v15q0 17 17 28 17-11 17-28V14Z', fill: '#345965', stroke: '#c5d8d0', width: 3 },
    { path: 'M13 21v8q0 12 10 20', stroke: '#c5d8d0', width: 2.6 },
    { path: 'M43 19h8v9l5 6v15q0 5-5 5H39q-5 0-5-5V34l5-6v-9Z', fill: '#73916f', stroke: '#c5d8d0', width: 3 },
    { path: 'm34 10-13 25h9l-6 20 22-30H35l7-15Z', fill: '#d44c5c', stroke: '#ffd3ad', width: 1.6 },
  ] },
  merchant_backfire: { label: '商人反噬出局', shortLabel: '反噬', layers: [
    { path: 'M10 23h19l-4 8 4 6-4 6 3 10H10Zm26 0h18v30H36l-3-10 4-6-4-6Zm-29-8h50v9H7Z', fill: '#51445e', stroke: '#e3bf8d', width: 3 },
    { path: 'M32 15q-3-11-10-9-7 2-3 7 3 3 13 2Zm0 0q3-11 10-9 7 2 3 7-3 3-13 2Z', stroke: '#e3bf8d', width: 3 },
    { path: 'm20 28 24 22m0-22L20 50', stroke: '#d85c62', width: 6 },
  ] },
  charm: { label: '殉情出局', shortLabel: '殉情', layers: [
    { path: 'M30 38q-1 8-10 21l6 1q7-11 9-18 8 2 15-6-11 2-12-5Zm-4 10-12-7q2 9 10 12Z', fill: '#92a492', stroke: '#b6c2a7', width: 2 },
    { path: 'M9 17q5 2 11 2 1-8 10-13l8 6 11-2q-1 6-3 11l9-3q-4 19-19 23C22 45 13 35 9 17Z', fill: '#8d3756', stroke: '#e7a8a7', width: 3 },
    { path: 'M15 22q13-5 22 2-12 0-15 8 9 3 18-4-2 9-12 12-9-6-13-18Zm9-6 6-6 7 5-4 5Z', fill: '#d0828d' },
  ] },
  lover: { label: '情侣殉情出局', shortLabel: '情侣殉情', layers: [
    { path: 'M6 52 54 15m-10 1 14-4-6 13M6 44l5 5-1 8', stroke: '#eac097', width: 4 },
    { path: 'M26 54 11 40C2 32 1 20 9 14c8-6 17-3 23 4l-10 13 8-1-10 14 7-2Z', fill: '#9d566a', stroke: '#f2c2b5', width: 3 },
    { path: 'M34 55 38 38l-8 2 13-16-9 2 6-11c7-7 16-7 20 1 5 11-3 22-12 30Z', fill: '#ae7180', stroke: '#f2c2b5', width: 3 },
  ] },
  duel: { label: '决斗出局', shortLabel: '决斗', layers: [
    { path: 'm10 7 25 23-5 5L7 10l-1-5ZM54 7 29 30l5 5 23-25 1-5Z', fill: '#9daeb0', stroke: '#e8ded0', width: 3 },
    { path: 'm22 34 8 8m12-8-8 8M20 39l6 6-8 10-5-5Zm24 0-6 6 8 10 5-5Z', fill: '#775b49', stroke: '#e0bc82', width: 3 },
    { path: 'm10 52 5 5m39-5-5 5', stroke: '#e0bc82', width: 3.5 },
  ] },
  dream: { label: '梦死出局', shortLabel: '梦死', layers: [
    { path: 'M40 7Q28 17 33 27l-8-3-4 7H8Q8 15 24 8q8-3 16-1Z', fill: '#786b94', stroke: '#d8c9e1', width: 3 },
    { path: 'M9 37h13l-3 6 10-3-3 7 9-3q10 4 22-3Q48 58 30 57 14 56 9 37Z', fill: '#786b94', stroke: '#d8c9e1', width: 3 },
    { path: 'M14 40q3 8 10 12', stroke: '#f0deea', width: 2.6 },
  ] },
  hunt: { label: '猎魔出局', shortLabel: '猎魔', layers: [
    { path: 'M15 16q12-8 24 0L23 32l3-8-11 8q-4-8 0-16Zm30 9q8 13-3 21-8 7-18 2l9-10-1 6Z', fill: '#794657', stroke: '#cb968c', width: 2.5 },
    { path: 'M8 45l10-4 4 4-6 7-11 4Zm1-9 9-3 1 10-8 9Z', fill: '#bf985d', stroke: '#e5c08b', width: 2 },
    { path: 'M13 48 41 19l-5-3 21-9-7 22-4-5-29 28Z', fill: '#dce6df', stroke: '#f4e8cb', width: 2.5 },
  ] },
  wolf_witch: { label: '狼巫查杀出局', shortLabel: '狼巫', layers: [
    { path: 'M5 32Q17 13 32 13t27 19Q47 51 32 51T5 32Z', fill: '#49364f', stroke: '#d9bdd4', width: 3 },
    { path: 'M17 32q15-14 30 0-15 14-30 0Z', fill: '#a174a0', stroke: '#ecd4d5', width: 2.8 },
    { path: 'M32 23q6 9 0 18-6-9 0-18Z', fill: '#49364f' },
    { path: 'M10 54 54 10', stroke: '#ecd4d5', width: 5 },
  ] },
  pure_white: { label: '纯白查杀出局', shortLabel: '纯白', layers: [
    { path: 'M32 5 38 20 53 12 46 27l13 5-13 5 7 15-15-8-6 15-6-15-15 8 7-15-13-5 13-5-7-15 15 8Z', fill: '#86a3a7', stroke: '#eedebd', width: 3 },
    { path: 'M32 12 38 30 32 49 26 30Z', fill: '#e4efeb', stroke: '#eedebd', width: 2.5 },
    { path: 'M25 50h14M32 49v8', stroke: '#eedebd', width: 3.5 },
  ] },
  night: { label: '夜晚出局', shortLabel: '夜晚', layers: [
    { path: 'M40 7Q28 18 35 31q7 12 22 10Q48 58 30 57 11 55 8 36 5 16 24 8q8-3 16-1Z', fill: '#b59a67', stroke: '#f3d8a4', width: 3 },
    { path: 'M14 36q1 12 13 16M20 14q-6 5-7 12', stroke: '#f8e8c6', width: 3 },
    { path: 'm49 9 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z', fill: '#cadcd8' },
  ] },
  other: { label: '其他原因出局', shortLabel: '其他', layers: [
    { path: 'M13 56V27Q13 8 32 7q19 1 19 20v29Z', fill: '#515d61', stroke: '#d3c6a8', width: 3 },
    { path: 'M19 52V27q0-13 13-14M10 57h44', stroke: '#a9b6b3', width: 3 },
    { path: 'M26 28q0-7 7-7 7 0 7 6 0 4-5 7-3 2-3 5m0 7v1', stroke: '#f0dfb8', width: 4 },
  ] },
};
