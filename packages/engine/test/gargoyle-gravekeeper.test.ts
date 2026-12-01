import { expect, it } from 'vitest';
import { replay, seatTools, submit } from '../src/index';
import { seatIdentity } from '../../../apps/web/src/game-ui';
import { DEAL12, TestGame } from './harness';

const game = () => new TestGame({ preset: 'gargoyle_gravekeeper12', toolsetVersion: 2, electionVersion: 4,
  values: { 'sheriff.enabled': false }, deal: DEAL12.with(3, 'gargoyle').with(7, 'gravekeeper') });
const exile = (g: TestGame, target: number) => g.toVote().vote(seat => seat === target ? null : target);
const event = (g: TestGame, seat: number, type: string) => g.view(seat).events.findLast(e => e.type === type);
const eliminateWolves = (g: TestGame, afterAutopsy?: (g: TestGame) => void) => {
  const secondNight = exile(g, 1).toNight();
  afterAutopsy?.(secondNight);
  return exile(secondNight.night(), 3).toNight().untilTool('gargoyle_kill');
};
const savedStep = (g: TestGame) => {
  const saved = JSON.parse(JSON.stringify(g.state)), before = g.events.length;
  g.state = saved;
  g.auto(g.waiting()[0]);
  expect(submit(saved, g.actions.at(-1)!)).toEqual({ state: g.state, events: g.events.slice(before) });
};

it('狼人互认与密谈排除石像鬼，预言家验狼且石像鬼存活时不判好人胜', () => {
  const g = game().untilTool('wolf_discuss');
  expect(g.view(1).me?.teammates).not.toContain(4);
  expect(g.view(4).me?.teammates ?? []).toEqual([]);
  expect(seatTools(g.state, 4).map(t => t.name)).not.toContain('wolf_explode');
  expect(g.waiting()).not.toContain(4);
  g.ok(1, 'wolf_discuss', { content: '狼队密谈' }).untilTool('wolf_kill');
  expect(g.waiting()).not.toContain(4);
  g.night({ inspect: 4, poison: 2 });
  expect(event(g, 5, 'seer.result')?.payload).toMatchObject({ target: 4, result: 'wolf' });
  expect(event(g, 4, 'wolf.chat')).toBeUndefined();
  eliminateWolves(g);
  expect(g.state.result).toBeNull();
  exile(g.night(), 4);
  expect(g.state.result?.winner).toBe('good');
});

it.each([[6, 'witch'], [8, 'gravekeeper'], [1, 'werewolf']] as const)('石像鬼查验 %i 号获得 %s 身份且结果私密', (target, role) => {
  const g = game().untilTool('gargoyle_inspect').ok(4, 'gargoyle_inspect', { targetSeat: target });
  const view = g.view(4);
  expect(view.events.findLast(e => e.type === 'gargoyle.result')?.payload).toMatchObject({ target, role });
  for (const view of [g.view(1), g.view(6), g.spectator()]) expect(view.events.some(e => e.type === 'gargoyle.result')).toBe(false);
  expect(seatIdentity(view, view.seats.find(s => s.seat === target)!)).toMatchObject({ role, source: 'inspection' });
});

it('石像鬼不能重复查验已查目标，允许空验', () => {
  const g = game().night({ actions: { gargoyle_inspect: { target: 6 } } }).toNight().untilTool('gargoyle_inspect');
  expect(g.act(4, 'gargoyle_inspect', { targetSeat: 6 })).toBeDefined();
  g.ok(4, 'gargoyle_skip');
  expect(event(g, 4, 'gargoyle.skip')).toBeDefined();
});

it.each([false, true])('普通狼出局后接刀，空刀 %s；女巫可救刀口', empty => {
  const g = game();
  const catalog = seatTools(g.state, 4);
  eliminateWolves(g.night({ poison: 2 }));
  expect(event(g, 4, 'gargoyle.inherit')?.payload).toMatchObject({ night: 3 });
  expect(g.state.result).toBeNull();
  expect(seatTools(g.state, 4)).toEqual(catalog);
  expect(g.toolsOf(4).map(t => t.name)).toEqual(['gargoyle_kill', 'gargoyle_empty_kill']);
  const target = empty ? null : 9;
  g.ok(4, empty ? 'gargoyle_empty_kill' : 'gargoyle_kill', empty ? {} : { targetSeat: target });
  g.night({ save: !empty });
  expect(event(g, 4, 'gargoyle.knife')?.payload).toMatchObject({ target });
  expect(event(g, 6, 'witch.knife')?.payload).toMatchObject({ knife: target });
  if (!empty) expect(event(g, 6, 'witch.save')?.payload.target).toBe(9);
  expect(g.alive()).toContain(9);
  expect(g.events.some(e => e.day === 3 && ['gargoyle.result', 'gargoyle.skip'].includes(e.type))).toBe(false);
});

it.each([[4, 'gargoyle', 'wolf'], [1, 'werewolf', 'wolf'], [9, 'villager', 'good']] as const)('守墓人验尸 %s 号 %s 的真实阵营并在无放逐时收到空结果', (target, role, alignment) => {
  const g = exile(game().night(), target).toNight();
  const view = g.view(8);
  expect(view.events.findLast(e => e.type === 'gravekeeper.result')?.payload).toMatchObject({ day: 1, target, alignment });
  expect(view.me?.knownIdentities).toContainEqual(expect.objectContaining({ seat: target, kind: 'alignment', alignment, source: 'autopsy' }));
  expect(seatIdentity(view, view.seats.find(s => s.seat === target)!)).toMatchObject({ source: 'autopsy' });
  for (const other of [g.view(5), g.spectator()]) expect(other.events.some(e => e.type === 'gravekeeper.result')).toBe(false);
  g.night().toVote().vote(() => null);
  expect(event(g, 8, 'gravekeeper.none')).toMatchObject({ day: 3, payload: { day: 2 } });
  expect(g.spectator().events.some(e => e.type === 'gravekeeper.none')).toBe(false);
});

it('石像鬼 v2 固定工具目录与参数 Schema 在查验后保持稳定', () => {
  const g = game();
  const catalog = seatTools(g.state, 4);
  const target = [{ name: 'targetSeat', kind: 'seat' }];
  expect(catalog.filter(t => t.name.startsWith('gargoyle_'))).toMatchObject([
    { name: 'gargoyle_inspect', params: target }, { name: 'gargoyle_skip', params: [] },
    { name: 'gargoyle_kill', params: target }, { name: 'gargoyle_empty_kill', params: [] }]);
  g.night({ actions: { gargoyle_inspect: { target: 6 } } });
  expect(seatTools(g.state, 4)).toEqual(catalog);
});

it('验尸与接刀后分别读档续局，终局重放事件状态及序号一致', () => {
  const g = eliminateWolves(game().night({ poison: 2 }), afterExile => {
    expect(event(afterExile, 8, 'gravekeeper.result')?.payload).toMatchObject({ target: 1, alignment: 'wolf' });
    savedStep(afterExile);
  });
  expect(event(g, 4, 'gargoyle.inherit')).toBeDefined();
  savedStep(g);
  g.until(x => !!x.state.result);
  expect(replay(g.options, g.actions)).toEqual({ state: g.state, events: g.events });
  expect(g.events.map(e => e.seq)).toEqual(g.events.map((_, i) => i + 1));
});
