import { expect, it } from 'vitest';
import { projectGod, replay, roleData, submit } from '../src/index';
import { DEAL12, TestGame, type NightPlan } from './harness';
import { seatIdentity } from '../../../apps/web/src/game-ui';

const game = (maxDays = 15) => new TestGame({ preset: 'blood_moon_hunter12', toolsetVersion: 2, electionVersion: 4,
  values: { 'sheriff.enabled': false, 'limits.maxDays': maxDays }, deal: DEAL12.with(3, 'blood_moon_apostle').with(6, 'demon_hunter').with(7, 'idiot') });
const exile = (g: TestGame, target: number) => g.toVote().vote(seat => seat === target ? null : target);
const nightOf = (g: TestGame, day: number) => g.until(x => x.state.day === day && x.state.phase === 'night');
const death = (g: TestGame, seat: number) => g.state.deaths.find(d => d.seat === seat);
const events = (g: TestGame, seat: number, type: string) => g.view(seat).events.filter(e => e.type === type);
const huntCases: { name: string; first: NightPlan; second?: NightPlan; deaths: [number, string][]; target?: number; poison?: boolean }[] = [
  { name: '狩狼与解药', first: {}, second: { actions: { demon_hunter_hunt: { target: 1 } }, kill: 1, save: true }, deaths: [[1, 'hunt']], target: 1 },
  { name: '狩好人反噬', first: {}, second: { actions: { demon_hunter_hunt: { target: 9 } } }, deaths: [[7, 'hunt_backfire']], target: 9 },
  { name: '狩狼同时中刀', first: {}, second: { actions: { demon_hunter_hunt: { target: 1 } }, kill: 7 }, deaths: [[1, 'hunt'], [7, 'wolf']], target: 1 },
  { name: '毒免疫', first: { poison: 7 }, deaths: [], poison: true },
  { name: '毒免疫但中刀', first: { poison: 7, kill: 7 }, deaths: [[7, 'wolf']], poison: true },
  { name: '次夜空猎', first: {}, second: { actions: { demon_hunter_hunt: { target: null } } }, deaths: [] },
];
it.each(huntCases)('猎魔人首夜静默，$name', ({ first, second, deaths, target, poison }) => {
  const g = game().night(first);
  expect(g.actions.filter(action => action.seat === 7)).toEqual([]);
  if (second) g.toNight().night(second);
  if (poison) expect(roleData(g.state.players[5], 'witch').poison).toBe(false);
  expect(g.state.deaths.map(d => [d.seat, d.via, d.causes])).toEqual(deaths.map(([seat, cause]) => [seat, 'night', [cause]]));
  if (target !== undefined) {
    expect(projectGod(g.state, g.events).events.findLast(e => e.type === 'night.resolution')?.payload.deaths)
      .toEqual(deaths.map(([seat, cause]) => ({ seat, causes: [cause] })));
    expect(events(g, 7, 'demon_hunter.hunt').at(-1)?.payload).toMatchObject({ target });
    for (const view of [g.view(5), g.spectator()]) expect(view.events.some(e => e.type === 'demon_hunter.hunt')).toBe(false);
  }
  if (second && target === undefined) expect(events(g, 7, 'demon_hunter.skip')).toHaveLength(1);
});
it('赤月自爆封印紧邻夜神职，狼刀照常且再下一夜恢复', () => {
  const g = game().night().until(x => x.view(4).interrupts.some(t => t.name === 'wolf_explode')).ok(4, 'wolf_explode');
  expect(g.events.find(e => e.type === 'explode')?.payload).toMatchObject({ seat: 4, role: 'blood_moon_apostle' });
  nightOf(g, 2).night({ kill: 9 });
  for (const seat of [5, 6, 7]) expect(events(g, seat, 'blood_moon.sealed')).toHaveLength(1);
  expect(events(g, 6, 'witch.knife').map(event => event.day)).toEqual([1]);
  expect(death(g, 9)?.causes).toEqual(['wolf']);
  expect(g.spectator().events.some(e => e.type === 'blood_moon.sealed')).toBe(false);
  expect(g.toNight().untilTool('seer_inspect').state.day).toBe(3);
});

it.each([false, true])('末狼被放逐延迟，夜刀是否屠边决定胜负 %s', lethal => {
  const g = game(lethal ? 5 : 3);
  exile(g.night({ poison: 2 }), 1);
  exile(nightOf(g, 2).night(), 3);
  for (const [i, victim] of (lethal ? [9, 10, 11] : [null]).entries()) {
    nightOf(g, i + 3).night({ kill: victim });
    if (lethal && victim !== 11) g.toVote().vote(() => null);
  }
  exile(g, 4);
  expect(g.events.findLast(e => e.type === 'blood_moon.defer')?.payload).toMatchObject({ seat: 4, role: 'blood_moon_apostle' });
  expect(g.events.findLast(e => e.type === 'vote.result')?.payload).toMatchObject({ outcome: 'deferred', seat: 4, role: 'blood_moon_apostle' });
  expect(g.alive()).toContain(4);
  const view = g.spectator();
  expect(seatIdentity(view, view.seats.find(s => s.seat === 4)!)).toMatchObject({ role: 'blood_moon_apostle', source: 'public' });
  const saved = g.untilTool('wolf_kill').state;
  g.state = JSON.parse(JSON.stringify(saved));
  g.ok(4, 'wolf_kill', { targetSeat: lethal ? 12 : 9 });
  expect(submit(saved, g.actions.at(-1)!)).toEqual({ state: g.state, events: g.events.slice(saved.seq) });
  g.night();
  expect(g.state.result?.winner).toBe(lethal ? 'wolf' : 'good');
  expect(death(g, 4)?.via).toBe(lethal ? undefined : 'exile');
  const conclusion = g.events.slice(saved.seq).filter(e => e.type === 'dawn' || e.type === 'game.end' || (e.type === 'exile' && e.payload.seat === 4));
  expect(conclusion.map(e => e.type)).toEqual(lethal ? ['dawn', 'game.end'] : ['dawn', 'exile', 'game.end']);
  expect(replay(g.options, g.actions)).toEqual({ state: g.state, events: g.events });
  expect(g.events.map(e => e.seq)).toEqual(g.events.map((_, i) => i + 1));
});

it('非末狼放逐赤月使徒立即出局而不延后', () => {
  const g = exile(game().night(), 4);
  expect(death(g, 4)?.via).toBe('exile');
  expect(g.events.some(e => e.type === 'blood_moon.defer')).toBe(false);
});
