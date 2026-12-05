import { expect, it } from 'vitest';
import { replay, roleData, seatTools, submit } from '../src/index';
import { DEAL12, TestGame } from './harness';

const game = () => new TestGame({ preset: 'pure_white_shadow12', toolsetVersion: 2, electionVersion: 4,
  values: { 'sheriff.enabled': false, 'wolf.allowTeammateTarget': true }, deal: DEAL12.with(3, 'wolf_witch').with(4, 'pure_white_maiden') });
const action = (wolf: number | null, white: number | null) => ({ wolf_witch_inspect: { targetSeat: wolf }, pure_white_inspect: { targetSeat: white } });
const death = (g: TestGame, seat: number) => g.state.deaths.find(d => d.seat === seat);
const result = (g: TestGame, seat: number, type: string) => g.view(seat).events.findLast(e => e.type === type);

it.each([
  ['wolf_witch', 5, 'guard'], ['wolf_witch', 5, 'save'],
  ['pure_white', 1, 'guard'], ['pure_white', 1, 'save'],
] as const)('次夜 %s 查杀 %i 不被 %s 挡住', (role, target, protection) => {
  const g = game().night().toNight().night({ actions: action(role === 'wolf_witch' ? target : null, role === 'pure_white' ? target : null),
    ...(protection === 'guard' ? { guard: target } : { kill: target, save: true }) });
  expect(death(g, target)).toMatchObject({ via: 'night', causes: [role] });
  if (protection === 'save') expect(roleData(g.state.players[5], 'witch').antidote).toBe(false);
});

it('首夜互验仅得身份且狼巫禁查队友，结果仅授权席可见', () => {
  const g = game().untilTool('pure_white_inspect').ok(5, 'pure_white_inspect', { targetSeat: 4 }).untilTool('wolf_witch_inspect');
  expect(result(g, 4, 'wolf_witch.result')).toBeUndefined();
  expect(g.act(4, 'wolf_witch_inspect', { targetSeat: 1 })).toBeDefined();
  g.ok(4, 'wolf_witch_inspect', { targetSeat: 5 }).night();
  expect(result(g, 4, 'wolf_witch.result')?.payload.role).toBe('pure_white_maiden');
  expect(result(g, 5, 'pure_white.result')?.payload.role).toBe('wolf_witch');
  expect([g.alive().length, g.state.deaths]).toEqual([12, []]);
  for (const view of [g.view(1), g.view(9), g.spectator()])
    expect(view.events.some(e => ['wolf_witch.result', 'pure_white.result', 'night.resolution'].includes(e.type))).toBe(false);
  expect([result(g, 4, 'pure_white.result'), result(g, 5, 'wolf_witch.result')]).toEqual([undefined, undefined]);
});

it('双方固定目录和 v2 工具在查验、跳过与次夜后保持一致', () => {
  const g = game();
  const catalogs = [4, 5].map(seat => seatTools(g.state, seat));
  for (const [index, prefix] of ['wolf_witch', 'pure_white'].entries()) {
    const tools = catalogs[index].filter(t => t.name.startsWith(prefix));
    expect(tools).toMatchObject([{ name: `${prefix}_inspect`, params: [{ name: 'targetSeat', kind: 'seat' }] }, { name: `${prefix}_skip`, params: [] }]);
  }
  g.night({ actions: action(null, null) }).toNight().night({ actions: action(9, 9) });
  expect([4, 5].map(seat => seatTools(g.state, seat))).toEqual(catalogs);
  expect(result(g, 4, 'wolf_witch.skip')).toBeDefined();
  expect(result(g, 5, 'pure_white.skip')).toBeDefined();
});

it('首夜查验后与次夜互验途中分别读档，续局和终局 replay 完全一致', () => {
  const g = game();
  const catalogs = [4, 5].map(seat => seatTools(g.state, seat));
  for (const night of [1, 2]) {
    g.untilTool('pure_white_inspect').ok(5, 'pure_white_inspect', { targetSeat: 4 });
    g.untilTool('witch_skip').ok(6, 'witch_skip');
    const saved = g.untilTool('wolf_witch_inspect').state;
    g.state = JSON.parse(JSON.stringify(saved));
    g.ok(4, 'wolf_witch_inspect', { targetSeat: 5 });
    expect(submit(saved, g.actions.at(-1)!)).toEqual({ state: g.state, events: g.events.slice(saved.seq) });
    g.night();
    if (night === 1) g.toNight();
  }
  for (const [actor, target, role] of [[4, 5, 'wolf_witch'], [5, 4, 'pure_white_maiden']] as const)
    expect(roleData(g.state.players[actor - 1], role).roleChecks).toMatchObject([{ night: 1, target }, { night: 2, target }]);
  expect([4, 5].map(seat => seatTools(g.state, seat))).toEqual(catalogs);
  expect(death(g, 4)).toMatchObject({ via: 'night', causes: ['pure_white'], batch: death(g, 5)?.batch });
  expect(death(g, 5)).toMatchObject({ via: 'night', causes: ['wolf_witch'] });
  expect(g.state.result).toBeNull();
  for (const view of [g.view(1), g.view(9), g.spectator()]) {
    expect(view.events.some(e => ['wolf_witch.result', 'pure_white.result', 'night.resolution'].includes(e.type))).toBe(false);
    expect(view.events.findLast(e => e.type === 'dawn')?.payload).toMatchObject({ deaths: [4, 5] });
  }
  g.until(x => !!x.state.result);
  expect(replay(g.options, g.actions)).toEqual({ state: g.state, events: g.events });
  expect(g.events.map(e => e.seq)).toEqual(g.events.map((_, i) => i + 1));
});
