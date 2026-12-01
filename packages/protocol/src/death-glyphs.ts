export type DeathCause = 'exile' | 'poison' | 'wolf' | 'shot' | 'explode' | 'white_wolf_king' | 'guard_and_save' | 'merchant_backfire' | 'charm' | 'lover' | 'duel' | 'dream' | 'hunt' | 'wolf_witch' | 'pure_white' | 'night' | 'other';
/** 只供页面展示，与模型使用的 Projection 分开传输。 */
export interface SeatDeathView { seat: number; day: number; causes: DeathCause[] }

export function deathCauses(via: string, causes: readonly string[], god: boolean): DeathCause[] {
  const knownCause = (cause: string): DeathCause => {
    if (cause === 'dream_repeat' || cause === 'dream_link') return 'dream';
    if (cause === 'hunt' || cause === 'hunt_backfire') return 'hunt';
    if (cause === 'wolf_witch' || cause === 'pure_white') return cause;
    return ['wolf', 'poison', 'guard_and_save', 'merchant_backfire', 'white_wolf_king'].includes(cause) ? cause as DeathCause : 'other';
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

export interface DeathGlyphLayer { path: string; fill?: string; stroke?: string; width?: number }
/** 原创具象图标：人物出门、毒瓶、狼头、猎枪、炸弹和月亮。 */
export const DEATH_GLYPHS: Record<DeathCause, { label: string; shortLabel: string; layers: readonly DeathGlyphLayer[] }> = {
  lover: { label: '情侣殉情出局', shortLabel: '情侣殉情', layers: [
    { path: 'M12 21 3 12C-1 7 5 2 9 5l3 3 3-3c4-3 10 2 6 7Z', fill: '#9b4267', stroke: '#ffd4e1', width: 1.3 },
    { path: 'm12 7-2 4 3 2-2 4', stroke: '#fff1db', width: 1.6 },
  ] },
  wolf_witch: { label: '狼巫查杀出局', shortLabel: '狼巫', layers: [
    { path: 'M3 12s3-7 9-7 9 7 9 7-3 7-9 7-9-7-9-7Z', stroke: '#e6c7ef', width: 1.5 },
    { path: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z', fill: '#ab638e', stroke: '#f9d4eb', width: 1 },
    { path: 'M4 3l16 18', stroke: '#f6c0aa', width: 1.4 },
  ] },
  pure_white: { label: '纯白查杀出局', shortLabel: '纯白', layers: [
    { path: 'M3 12s3-7 9-7 9 7 9 7-3 7-9 7-9-7-9-7Z', stroke: '#d7f0ff', width: 1.5 },
    { path: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z', fill: '#bedcf0', stroke: '#ffffff', width: 1 },
    { path: 'M12 2v4 M10 4h4 M12 18v4', stroke: '#fff4c8', width: 1.4 },
  ] },
  hunt: { label: '猎魔出局', shortLabel: '猎魔', layers: [
    { path: 'M12 2v20 M3 12h18 M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z', stroke: '#f4d78f', width: 1.7 },
    { path: 'm8 9 4 3 4-3-1 6-3 3-3-3Z', fill: '#795060', stroke: '#fff0d3', width: 1 },
  ] },
  dream: { label: '梦死出局', shortLabel: '梦死', layers: [
    { path: 'M16 3A9 9 0 1 0 21 17 9 9 0 0 1 16 3Z', fill: '#9f8dd0', stroke: '#e2d7ff', width: 1.2 },
    { path: 'm18 3 1 2 2 .5-2 .5-1 2-.5-2L15 5.5l2.5-.5Z M8 13l5 5 M13 13l-5 5', stroke: '#fff1df', width: 1.5 },
  ] },
  charm: { label: '殉情出局', shortLabel: '殉情', layers: [
    { path: 'M12 21 3 12C-1 7 5 2 9 5l3 3 3-3c4-3 10 2 6 7Z', fill: '#9b4267', stroke: '#ffd4e1', width: 1.3 },
    { path: 'm12 7-2 4 3 2-2 4', stroke: '#fff1db', width: 1.6 },
  ] },
  duel: { label: '决斗出局', shortLabel: '决斗', layers: [
    { path: 'M4 3 20 19 M20 3 4 19', stroke: '#e4eaf1', width: 2.3 },
    { path: 'm3 16 5 5 M16 21l5-5 M2 22l3-3 M19 19l3 3', stroke: '#e8b76a', width: 2 },
  ] },
  exile: { label: '放逐出局', shortLabel: '放逐', layers: [
    { path: 'M15 3h6v18h-6', stroke: '#9dd7f0', width: 1.8 },
    { path: 'M8 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z', fill: '#ffda94', stroke: '#fff1cd' },
    { path: 'm7 9 3 3h5 M6 9l-2 5 M7 10l-1 5-3 6 M6 15l5 6', stroke: '#fff1cd', width: 2.1 },
    { path: 'M13 12h10 M20 9l3 3-3 3', stroke: '#ffd16d', width: 1.8 },
  ] },
  poison: { label: '中毒出局', shortLabel: '毒药', layers: [
    { path: 'M9 3h6v5l4 4v8H5v-8l4-4Z', fill: '#3c925e', stroke: '#b7f5bd', width: 1.3 },
    { path: 'M8 2h8v3H8Z', fill: '#d7b77e', stroke: '#fff0bd' },
    { path: 'M8 14a4 4 0 1 1 8 0v3h-2v2h-4v-2H8Z', fill: '#fff4d7', stroke: '#fff4d7', width: .7 },
    { path: 'M10 13v1 M14 13v1 M11 17h2', stroke: '#314c40', width: 1.7 },
  ] },
  wolf: { label: '狼刀出局', shortLabel: '狼刀', layers: [
    { path: 'M3 3 9 6h6l6-3-1 10-4 7-4 3-4-3-4-7Z', fill: '#826c7d', stroke: '#e6d1dd', width: 1.2 },
    { path: 'M4 5 8 8 M20 5l-4 3 M6 11l3 2 M18 11l-3 2', stroke: '#ffd075', width: 1.8 },
    { path: 'm8 16 4-3 4 3-2 4h-4Z', fill: '#e3d6d5', stroke: '#e3d6d5', width: .5 },
    { path: 'm10 16 2-1 2 1-2 2Z', fill: '#352936', stroke: '#352936' },
    { path: 'M9 19v2 M15 19v2', stroke: '#fff4df', width: 1.5 },
  ] },
  shot: { label: '猎枪出局', shortLabel: '猎枪', layers: [
    { path: 'M2 11h7l-3 8H2l2-7Z', fill: '#bb8154', stroke: '#f5d3a2', width: 1.2 },
    { path: 'M7 8h13v4H7Z M18 6h3v2h-3Z', fill: '#aabac6', stroke: '#ecf7ff', width: 1.2 },
    { path: 'M9 12v4h3l2-4', stroke: '#d7e5ed', width: 1.2 },
    { path: 'm21 9 2-2 M22 10h2 M21 11l2 2', stroke: '#ffca62', width: 1.4 },
  ] },
  explode: { label: '自爆出局', shortLabel: '自爆', layers: [
    { path: 'M17 15A7 7 0 1 1 3 15a7 7 0 0 1 14 0Z', fill: '#34313c', stroke: '#ffe0bb', width: 1.4 },
    { path: 'm12 8 2-3 3 1 1-3', stroke: '#e5b67c', width: 1.8 },
    { path: 'm19 1 1 2 3-1-1 3 2 1-3 1 1 3-3-2-2 1V6l-2-1 3-1Z', fill: '#ffbc4f', stroke: '#ff7660', width: .6 },
    { path: 'M6 13q0-2 2-2', stroke: '#aab1c7', width: 1.4 },
  ] },
  white_wolf_king: { label: '白狼王带走', shortLabel: '带走', layers: [
    { path: 'M3 4 8 7l4-4 4 4 5-3-1 9-4 7-4 3-4-3-4-7Z', fill: '#d9e0e5', stroke: '#fff2df', width: 1.2 },
    { path: 'M6 11l3 2 M18 11l-3 2 M9 17l3-2 3 2 M5 2l3 2 4-3 4 3 3-2', stroke: '#f2bc6c', width: 1.7 },
    { path: 'M8 19l4-2 4 2', stroke: '#8b5360', width: 1.5 },
  ] },
  guard_and_save: { label: '同守同救出局', shortLabel: '同守同救', layers: [
    { path: 'M9 2 2 5v7q0 6 7 10 7-4 7-10V5Z', fill: '#4d849a', stroke: '#bdeaf1', width: 1.2 },
    { path: 'M16 6h5v4l2 3v7h-9v-7l2-3Z', fill: '#72ad75', stroke: '#e1f3c3', width: 1 },
    { path: 'M7 10l10 9 M17 10l-10 9', stroke: '#ff8d80', width: 2.5 },
  ] },
  merchant_backfire: { label: '商人反噬出局', shortLabel: '反噬', layers: [
    { path: 'M4 8h16v12H4Z M3 5h18v3H3Z M12 5v15', fill: '#855c88', stroke: '#f3d3ef', width: 1.2 },
    { path: 'M12 5C4-2 4 7 12 5C20-2 20 7 12 5Z M8 12l8 6 M16 12l-8 6', stroke: '#ffd4ac', width: 1.6 },
  ] },
  night: { label: '夜晚出局', shortLabel: '夜晚', layers: [
    { path: 'M16 3A9 9 0 1 0 21 17 9 9 0 0 1 16 3Z', fill: '#f8d67e', stroke: '#fff0bd', width: 1 },
    { path: 'm19 3 .7 2.3L22 6l-2.3.7L19 9l-.7-2.3L16 6l2.3-.7Z', fill: '#bbd8ff', stroke: '#bbd8ff', width: .5 },
  ] },
  other: { label: '其他原因出局', shortLabel: '其他', layers: [
    { path: 'M5 21V10a7 7 0 0 1 14 0v11Z M3 21h18', fill: '#87939c', stroke: '#dce5e8', width: 1.3 },
    { path: 'M10 9q0-3 3-2t-1 5v2 M12 17h.1', stroke: '#fff5d9', width: 1.8 },
  ] },
};
