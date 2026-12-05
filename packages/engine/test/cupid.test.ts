import { expect, it } from 'vitest';
import { buildRuleCard, Ctx, replay, roleData, submit } from '../src/index';
import { effectiveFaction } from '../src/flow/win';
import { TestGame } from './harness';

const deal = ['wolf_king', 'nightmare', 'time_wolf_queen', 'wolf_witch', 'seer', 'witch', 'hunter', 'idiot', 'dream_catcher', 'crow', 'cupid', 'admirer'];
const game = (size = 12) => new TestGame({ preset: size === 12 ? 'cupid12' : 'cupid10', toolsetVersion: 2, electionVersion: 4,
  values: { 'sheriff.enabled': false }, deal: size === 12 ? deal : deal.filter(role => !['wolf_witch', 'idiot'].includes(role)) });
const setup = (g: TestGame, first: number, second: number, target: number) => {
  g.untilTool('cupid_link').ok(g.waiting()[0], 'cupid_link', { firstSeat: first, secondSeat: second });
  return g.untilTool('admirer_choose').ok(g.waiting()[0], 'admirer_choose', { targetSeat: target });
};
const event = (g: TestGame, seat: number, type: string) => g.view(seat).events.findLast(e => e.type === type);
const death = (g: TestGame, seat: number) => g.state.deaths.find(d => d.seat === seat);
const exile = (g: TestGame, seat: number) => g.toVote().vote(voter => voter === seat ? null : seat);
const exileWolves = (g: TestGame, wolves: number[], after?: () => void) => {
  wolves.forEach((wolf, index) => {
    exile(g, wolf);
    after?.();
    if (index + 1 < wolves.length) g.until(x => x.state.day === index + 2 && x.state.phase === 'night').night();
  });
};
const expectReplay = (g: TestGame) => expect(replay(g.options, g.actions)).toEqual({ state: g.state, events: g.events });
const expectWinners = (g: TestGame, faction: string, seats: number[]) => {
  expect(g.state.result?.winner).toBe(faction);
  const roles = g.events.findLast(e => e.type === 'review')?.payload.roles as { seat: number; victoryFaction: string; won: boolean }[];
  for (const seat of seats) expect(roles.find(r => r.seat === seat)).toMatchObject({ victoryFaction: faction, won: true });
};
const expectLoverDeath = (g: TestGame, actor: number, target: number, shoot: string) => {
  expect(death(g, target)).toMatchObject({ via: 'lover', causes: ['lover'], lastWords: false, batch: death(g, actor)?.batch });
  expect(g.hasTool(shoot)).toBe(false);
};
const savedAction = (g: TestGame, seat: number, tool: string, args: Record<string, unknown>) => {
  const saved = JSON.parse(JSON.stringify(g.state)), before = g.events.length;
  g.state = JSON.parse(JSON.stringify(saved));
  g.ok(seat, tool, args);
  expect(submit(saved, g.actions.at(-1)!)).toEqual({ state: g.state, events: g.events.slice(before) });
};

it('人狼恋与暗恋者形成第三方，真实对局仅余第三方时获胜', () => {
  const g = setup(game(), 1, 5, 1);
  const factions = () => [1, 5, 11, 12].map(seat => effectiveFaction(new Ctx(g.state), seat));
  expect(factions()).toEqual(['third_party', 'third_party', 'third_party', 'third_party']);
  g.night({ kill: 6, poison: 2, actions: { dream_catch: { target: 11 } } });
  exile(g, 3);
  g.toNight().night({ kill: 7, actions: { dream_catch: { target: 12 } } });
  exile(g, 4);
  expect(g.state.result).toBeNull();
  g.toNight().night({ kill: 8, actions: { dream_catch: { target: 11 } } });
  exile(g, 9);
  g.toNight().night({ kill: 10 });
  expect(g.alive().toSorted((a, b) => a - b)).toEqual([1, 5, 11, 12]);
  expectWinners(g, 'third_party', [1, 5, 11, 12]);
  expectReplay(g);
});

it.each([
  { name: '同阵营情侣在丘比特先出局后同批殉情，猎人不能开枪', first: 5, second: 7, poison: 11, actor: 5, target: 7, shoot: 'hunter_shoot' },
  { name: '同狼情侣不形成第三方，狼王殉情不开枪', first: 1, second: 2, poison: 2, actor: 2, target: 1, shoot: 'wolf_king_shoot' },
])('$name', ({ first, second, poison, actor, target, shoot }) => {
  const g = setup(game(), first, second, 6).night({ poison });
  expect(g.state.lovers?.isThirdParty).toBe(false);
  if (poison === 11) {
    expect(death(g, 11)?.causes).toContain('poison');
    exile(g, actor);
    expect(g.events.findLast(e => e.type === 'cupid.lover_death')?.payload).toMatchObject({ actor: 5, target: 7, seat: 7 });
  }
  expectLoverDeath(g, actor, target, shoot);
});
it.each([[1, 'wolf', 5, 6], [6, 'good', 5, 7], [5, 'third_party', 1, 5], [11, 'third_party', 1, 5]] as const)
('暗恋 %i 号随其有效胜利阵营 %s，目标不会知情', (target, faction, first, second) => {
  const g = setup(game(), first, second, target);
  expect(effectiveFaction(new Ctx(g.state), 12)).toBe(faction);
  expect(event(g, 12, 'admirer.target')?.payload).toEqual({ target });
  expect(event(g, target, 'admirer.target')).toBeUndefined();
});

it('旧局封锁仍禁技能和挡刀毒，连封及狼妃受恐惧按原规则处理', () => {
  const g = game();
  delete g.state.rules.values['time_wolf.reflectSkills'];
  setup(g, 5, 6, 7).night({ kill: 5, poison: 5, actions: { time_wolf_seal: { targetSeat: 5 } } });
  expect(g.alive()).toContain(5);
  expect(roleData(g.state.players[5], 'witch').poison).toBe(false);
  expect(event(g, 5, 'time_wolf.sealed')).toBeDefined();
  expect(event(g, 5, 'seer.result')).toBeUndefined();
  g.toNight().untilTool('time_wolf_seal');
  expect(g.act(3, 'time_wolf_seal', { targetSeat: 5 })).toBeDefined();
  g.ok(3, 'time_wolf_skip').night().toNight().untilTool('nightmare_fear').ok(2, 'nightmare_fear', { targetSeat: 3 }).night();
  expect(event(g, 3, 'nightmare.feared')).toBeDefined();
  expect(event(g, 1, 'nightmare.wolf_feared')?.payload).toEqual({});
  expect(g.events.some(e => e.day === 3 && ['wolf.kill.result', 'time_wolf.seal'].includes(e.type))).toBe(false);
});

it('乌鸦首轮加票形成平票，PK 不再加票并禁止连续标记', () => {
  const g = setup(game(), 8, 9, 7).night({ actions: { crow_curse: { targetSeat: 5 } } }).toVote();
  savedAction(g, 1, 'vote', { targetSeat: 5 });
  g.vote(seat => [2, 3].includes(seat) ? 6 : null);
  const first = g.events.findLast(e => e.type === 'vote.result')!;
  expect(first.payload).toMatchObject({ round: 1, outcome: 'pk', bonusVotes: [{ source: 'crow', target: 5, weight: 1 }] });
  expect(first.text).not.toMatch(/(?<!\d)0号/);
  expect((first.payload.ballots as { voter: number }[]).every(b => b.voter !== 0)).toBe(true);
  expect(first.payload.rows).toEqual(expect.arrayContaining([expect.objectContaining({ target: 5, weight: 2 }), expect.objectContaining({ target: 6, weight: 2 })]));
  g.toVote().vote(seat => seat === 1 ? 5 : seat === 2 ? 6 : null);
  const pk = g.events.findLast(e => e.type === 'vote.result')!;
  expect(pk.payload.round).toBe(2);
  expect(pk.payload.bonusVotes ?? []).toEqual([]);
  expect(pk.payload.rows).toEqual(expect.arrayContaining([expect.objectContaining({ target: 5, weight: 1 }), expect.objectContaining({ target: 6, weight: 1 })]));
  expect(g.alive()).toEqual(expect.arrayContaining([5, 6]));
  g.untilTool('crow_curse');
  expect(g.state.day).toBe(2);
  expect(g.act(10, 'crow_curse', { targetSeat: 5 })).toBeDefined();
});

it.each([10, 12])('%i 人版型关系私密、封锁与读档重放', size => {
  const g = game(size);
  const cupid = size === 12 ? 11 : 9, admirer = size === 12 ? 12 : 10, partner = size === 12 ? 5 : 4;
  expect(g.state.rules.values.winCondition).toBe('city');
  expect(g.state.players).toHaveLength(size);
  expect(buildRuleCard(g.state.rules)).toContain('丘比特');
  g.untilTool('cupid_link');
  savedAction(g, cupid, 'cupid_link', { firstSeat: 1, secondSeat: partner });
  g.untilTool('admirer_choose').ok(admirer, 'admirer_choose', { targetSeat: 1 });
  for (const [seat, other] of [[1, partner], [partner, 1]]) {
    expect(event(g, seat, 'cupid.lovers')?.payload).toEqual({ partner: other, isThirdParty: true });
    expect(g.view(seat).me?.knownIdentities?.some(k => k.seat === other && k.kind === 'role')).toBeFalsy();
    expect(g.view(seat).me?.knownRelationships).toEqual([{ kind: 'lover', partner: other, isThirdParty: true }]);
  }
  expect(event(g, admirer, 'admirer.target')?.payload).toEqual({ target: 1 });
  expect(g.view(cupid).me?.knownRelationships).toEqual([{ kind: 'cupid', firstSeat: 1, secondSeat: partner, isThirdParty: true }]);
  expect(g.view(admirer).me?.knownRelationships).toEqual([{ kind: 'admirer', target: 1 }]);
  expect(g.view(2).me?.knownRelationships ?? []).toEqual([]);
  for (const view of [g.view(2), g.spectator()]) expect(view.events.some(e => ['cupid.lovers', 'admirer.target'].includes(e.type))).toBe(false);
  g.untilTool('nightmare_skip');
  savedAction(g, 2, 'nightmare_skip', {});
  const witch = partner + 1, crow = size - 2;
  g.night({ kill: 2, inspect: 2, poison: 2, actions: { time_wolf_seal: { targetSeat: 2 }, dream_catch: { target: 2 }, crow_curse: { targetSeat: 2 } } });
  expect(event(g, partner, 'seer.result')?.payload).toEqual({ target: partner, result: 'good' });
  expect([death(g, 2)?.causes, death(g, witch)?.causes]).toEqual([['wolf'], ['poison']]);
  expect(g.state.crowCurse).toEqual({ day: 1, target: crow, selectedTarget: 2 });
  expect(g.view(witch).events.some(e => e.type === 'time_wolf.reflected' || e.type === 'time_wolf.sealed')).toBe(false);
  g.toVote().ok(1, 'vote', { targetSeat: 3 });
  savedAction(g, 3, 'vote', { targetSeat: 1 });
  g.until(x => !!x.state.result);
  expectReplay(g);
  expect(g.events.map(e => e.seq)).toEqual(g.events.map((_, i) => i + 1));
});

it('同夜情侣各自死亡保留各自死因，不重复殉情', () => {
  const g = setup(game(), 5, 7, 6).night({ kill: 5, poison: 7 });
  expect({ causes: [death(g, 5)?.causes, death(g, 7)?.causes], links: g.events.filter(e => e.type === 'cupid.lover_death').length, shoot: g.hasTool('hunter_shoot') })
    .toEqual({ causes: [['wolf'], ['poison']], links: 0, shoot: false });
});

it('情侣和丘比特出局后仍存活的第三方暗恋者阻止提前判胜', () => {
  const g = setup(game(), 1, 5, 1).night({ kill: 5, poison: 11 });
  expect([death(g, 1)?.via, death(g, 5)?.via, death(g, 11)?.via]).toEqual(['lover', 'night', 'night']);
  expect(effectiveFaction(new Ctx(g.state), 12)).toBe('third_party');
  exileWolves(g, [2, 3, 4], () => expect(g.state.result).toBeNull());

  expect(g.alive()).toContain(12);
  expect(g.state.result).toBeNull();
});

it.each([['good', false], ['wolf', false], ['wolf', true]] as const)('暗恋者随 %s 阵营实际赢得终局（经由丘比特 %s）', (faction, followsCupid) => {
  const g = followsCupid ? setup(game(), 1, 2, 11) : setup(game(), 8, 9, faction === 'good' ? 6 : 1);
  if (faction === 'good') {
    g.night({ poison: 2 });
    exileWolves(g, [3, 4, 1]);

  } else {
    const victims = followsCupid ? [6, 7, 8, 5, 9, 10, 11, 12] : [6, 7, 8, 5, 11, 10, 12];
    for (const victim of victims) {
      g.night({ kill: victim });
      if (victim === 10) {
        expect(g.alive()).toEqual(expect.arrayContaining(followsCupid ? [3, 11, 12] : [1, 12]));
        expect(g.state.result).toBeNull();
      }
      if (victim !== 12 && !g.state.result) g.toVote().vote(() => null);
    }
  }
  expectWinners(g, faction, followsCupid ? [11, 12] : [12]);
  if (followsCupid) expect(g.view(11).me?.personalResult).toEqual({ factionName: '狼人阵营', won: true });

  if (faction === 'wolf') expect(death(g, 12)).toMatchObject({ via: 'night', causes: ['wolf'] });
  expectReplay(g);
});

it('乌鸦额外一票在首轮直接决定放逐', () => {
  const g = setup(game(), 8, 9, 7).night({ actions: { crow_curse: { targetSeat: 5 } } });
  g.toVote().vote(seat => seat === 1 ? 5 : seat === 2 ? 6 : null);
  expect(g.events.findLast(e => e.type === 'vote.result')?.payload).toMatchObject({ round: 1, outcome: 'exile', seat: 5, bonusVotes: [{ source: 'crow', target: 5, weight: 1 }] });
  expect(death(g, 5)?.via).toBe('exile');
});

it.each(['good', 'wolf'] as const)('第三方全部出局后恢复 %s 阵营胜负判定', faction => {
  const g = setup(game(), 1, 5, 6).night({ kill: 5, poison: 11 });
  expect([1, 5, 11].every(seat => !g.alive().includes(seat))).toBe(true);
  expect(g.state.result).toBeNull();
  if (faction === 'good') {
    exileWolves(g, [2, 3, 4]);

  } else {
    for (const victim of [6, 7, 8, 9, 10, 12]) {
      g.toVote().vote(() => null);
      g.night({ kill: victim });
    }
  }
  expect(g.state.result?.winner).toBe(faction);
  expectReplay(g);
});
