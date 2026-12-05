import { expect, it } from 'vitest';
import { replay, roleData, seatTools, submit } from '../src/index';
import { DEAL12, TestGame } from './harness';

const game = (sheriff = false) => new TestGame({ preset: 'nightmare12', toolsetVersion: 2, electionVersion: 4,
  values: { 'sheriff.enabled': sheriff, 'sheriff.timing': 'before_announcement' },
  deal: DEAL12.with(3, 'nightmare').with(7, 'dream_catcher') });
const fear = (g: TestGame, target: number) => g.untilTool('nightmare_fear').ok(4, 'nightmare_fear', { targetSeat: target });
const seen = (g: TestGame, seat: number, type: string) => g.view(seat).events.filter(e => e.type === type);
const death = (g: TestGame, seat: number) => g.state.deaths.find(d => d.seat === seat);

it.each([[5, 'seer_inspect', 'seer.result'], [6, 'witch_save', 'witch.knife'], [8, 'dream_catch', 'dream_catcher.dream']] as const)
('恐惧 %i 号时拦截夜间技能；摄梦保护不解除恐惧', (target, tool, secret) => {
  const g = game();
  const catalog = seatTools(g.state, 4);
  fear(g, target).night({ kill: target === 6 ? 9 : target, inspect: 1, save: target === 6, actions: { dream_catch: { target: target === 5 ? 5 : 10 } } });
  if (target === 5) expect(g.alive()).toContain(5);
  if (target === 8) expect([death(g, 8)?.via, death(g, 10)]).toEqual(['night', undefined]);
  expect(seen(g, target, 'nightmare.feared')).toHaveLength(1);
  expect(seen(g, target, secret)).toHaveLength(0);
  expect(g.actions.some(a => a.seat === target && a.call.tool === tool)).toBe(false);
  for (const view of [g.view(1), g.view(9), g.spectator()]) expect(view.events.some(e => e.type === 'nightmare.feared')).toBe(false);
  if (target === 6) {
    expect(seen(g, 6, 'witch.targets')).toHaveLength(0);
    expect(roleData(g.state.players[5], 'witch')).toMatchObject({ antidote: true, poison: true });
  }
  expect(seatTools(g.state, 4)).toEqual(catalog);
});

it('摄梦人被恐惧中断连梦，隔夜选择原目标不会致死', () => {
  const g = fear(game(), 5).night({ actions: { dream_catch: { target: 9 } } }).toNight();
  fear(g, 8).night().toNight();
  expect(roleData(g.state.players[7], 'dream_catcher').lastTarget).toBeNull();
  fear(g, 5).night({ actions: { dream_catch: { target: 9 } } });
  expect([g.alive().includes(9), death(g, 9)]).toEqual([true, undefined]);
});

it.each([1, 4])('恐惧狼队 %i 号时全队失刀、不泄露目标且不能连恐', target => {
  const g = game(), wolves = [1, 2, 3, 4];
  expect(wolves.map(seat => g.view(seat).me?.teammates)).toEqual(wolves.map(() => undefined));
  fear(g, target);
  expect(g.pending?.step.type).toBe('night:dream_catcher');
  expect(seen(g, 4, 'wolf.team')).toEqual([]);
  g.night();
  expect(g.events.some(e => e.type === 'wolf.chat' || e.type === 'wolf.kill.result')).toBe(false);
  for (const seat of wolves) {
    expect(g.view(seat).me?.teammates).toEqual(wolves.filter(wolf => wolf !== seat));
    expect(seen(g, seat, 'wolf.team')).toMatchObject([{ payload: { wolves } }]);
    expect(seen(g, seat, 'nightmare.wolf_feared')).toEqual([expect.objectContaining({ payload: {}, text: expect.not.stringMatching(/\d+号/) })]);
  }
  expect(g.spectator().events.some(e => ['wolf.team', 'nightmare.wolf_feared'].includes(e.type))).toBe(false);
  expect(seen(g, 6, 'witch.knife').at(-1)?.payload.knife).toBeNull();
  g.toNight().untilTool('nightmare_fear');
  const param = g.toolsOf(4).find(t => t.name === 'nightmare_fear')?.params.find(p => p.name === 'targetSeat');
  expect(param?.kind === 'seat' && param.options.includes(target)).toBe(false);
  expect(g.act(4, 'nightmare_fear', { targetSeat: target })?.code).toBe('FEAR_REPEAT');
  fear(g.ok(4, 'nightmare_skip').night().toNight(), target);
});

it('被恐猎人夜死禁枪并从待通报存档恢复；白天放逐仍可开枪', () => {
  const g = fear(game(true), 7).night({ kill: 7 });
  expect(g.state.pendingDeaths?.deaths).toContainEqual(expect.objectContaining({ seat: 7, shotBlocked: true }));
  const saved = JSON.parse(JSON.stringify(g.state)), before = g.events.length;
  g.state = JSON.parse(JSON.stringify(saved));
  g.auto(g.waiting()[0]);
  expect(submit(saved, g.actions.at(-1)!)).toEqual({ state: g.state, events: g.events.slice(before) });
  g.until(x => !!death(x, 7));
  expect(death(g, 7)).toMatchObject({ via: 'night', shotBlocked: true });
  expect(g.hasTool('hunter_shoot')).toBe(false);
  g.until(x => !!x.state.result);
  expect(replay(g.options, g.actions)).toEqual({ state: g.state, events: g.events });
  expect(g.events.map(e => e.seq)).toEqual(g.events.map((_, i) => i + 1));
  const day = fear(game(), 7).night().toVote().vote(seat => seat === 7 ? null : 7);
  day.ok(7, 'hunter_shoot', { targetSeat: 1 });
  expect(death(day, 1)?.via).toBe('shot');
});
