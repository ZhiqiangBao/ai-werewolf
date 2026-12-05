import { expect, it } from 'vitest';
import { buildVideoScript, type RoomBrief } from '@werewolf/protocol';
import { projectGod, replay, seatTools, submit } from '../src/index';
import { seatIdentity } from '../../../apps/web/src/game-ui';
import { replay as videoReplay } from '../../../scripts/video/replay';
import { DEAL12, lastPublic, TestGame, type NightPlan } from './harness';

const game = (sheriff = false, specialWolf = 'werewolf', ninth = 'villager', knightDuelVersion?: 1) => new TestGame({
  preset: 'wolf_beauty_knight12', toolsetVersion: 2, electionVersion: 4, knightDuelVersion, values: { 'sheriff.enabled': sheriff },
  deal: DEAL12.with(0, 'wolf_beauty').with(1, specialWolf).with(6, 'knight').with(8, ninth),
});
const charm = 'wolf_beauty_charm', duel = 'knight_duel';
const room: RoomBrief = { roomId: 'test', status: 'running', paused: false, viewer: 'host', presetName: '狼美人骑士', seats: [] };
const death = (g: TestGame, seat: number) => g.state.deaths.find((d) => d.seat === seat);
const night = (g: TestGame, plan: NightPlan = {}) => g.night({ ...plan, actions: { [charm]: { target: 9 } } });
const hasDuel = (g: TestGame) => g.view(7).interrupts.some((tool) => tool.name === duel);
const play = (g: TestGame, tool: string, seat: number, targetSeat: number) =>
  g.until(x => x.hasTool(tool) || (tool === duel && hasDuel(x))).ok(seat, tool, { targetSeat });
const signup = (g: TestGame, ...seats: number[]) => g.waiting().forEach(s => g.ok(s, seats.includes(s) ? 'sheriff_signup' : 'sheriff_stay_off'));
const vote = (g: TestGame, pick = (voter: number): number => voter === 1 ? 10 : 1) => g.toVote().vote(pick);

function checkReveal(g: TestGame, actor: number, role: string, victim: number, via: string) {
  const view = g.spectator(), movie = videoReplay(buildVideoScript(projectGod(g.state, g.events), room), Infinity);
  expect(seatIdentity(view, view.seats.find(s => s.seat === actor)!)).toMatchObject({ role, source: 'public' });
  expect([movie.revealed.get(actor), movie.deaths.get(victim)]).toEqual([role, [via]]);
}

it.each(['警长殉情', '连夜魅惑猎人', '公开亮牌', '末狼先判胜'])('狼美人参狼禁爆、私密魅惑与放逐：%s', variant => {
  const sheriff = variant === '警长殉情', repeat = variant === '连夜魅惑猎人', last = variant === '末狼先判胜';
  const g = game(sheriff, 'werewolf', repeat ? 'hunter' : 'villager'), catalog = seatTools(g.state, 1);
  expect(catalog.map(t => t.name).filter(name => name.startsWith('wolf_explode'))).toEqual([]);
  for (const tool of ['wolf_discuss', 'wolf_kill', charm]) {
    g.untilTool(tool);
    if (tool === 'wolf_kill') expect(g.act(2, tool, { targetSeat: 1 })).toBeDefined();
    expect([catalog.some(t => t.name === tool), g.waiting().includes(1)]).toEqual([true, true]);
  }
  expect(g.act(1, charm, { targetSeat: 1 })?.code).toBe('TARGET_SELF_FORBIDDEN');
  night(g);
  if (sheriff) signup(g, 9);
  if (repeat) night(g.toNight());
  for (const view of [g.view(1), g.view(2), g.view(9), g.spectator()]) {
    const own = view.me?.seat === 1, picks = view.events.filter(e => e.type === 'wolf_beauty.charm.pick');
    expect(picks.map(e => e.payload.target)).toEqual(own ? repeat ? [9, 9] : [9] : []);
    expect(JSON.stringify(view.me?.appendix ?? []).includes('第1夜 9号')).toBe(own);
  }
  expect(seatTools(g.state, 1)).toEqual(catalog);
  if (last) g.removeSeats(2, 3, 4);
  vote(g);
  if (last) {
    expect([g.state.result?.winner, death(g, 9), lastPublic(g, 'wolf_beauty.charm')]).toEqual(['good', undefined, undefined]);
    return;
  }
  checkReveal(g, 1, 'wolf_beauty', 9, 'charm');
  expect(lastPublic(g, 'wolf_beauty.charm')?.payload).toMatchObject({ actor: 1, target: 9, role: 'wolf_beauty' });
  expect(death(g, 9)).toMatchObject({ via: 'charm', causes: ['charm'], lastWords: false, batch: death(g, 1)?.batch });
  if (sheriff) {
    expect([g.state.sheriff, g.pending?.step.type]).toEqual([9, 'badge.duty']);
    g.ok(9, 'badge_tear');
    expect(g.state.sheriff).toBeNull();
  } else expect([g.hasTool('hunter_shoot'), lastPublic(g, 'hunter.shot')]).toEqual([false, undefined]);
});

it.each([
  ['poison', { poison: 1 }, true], ['poison', { poison: 1 }, false],
  ['wolf', { kill: 1 }, false], ['guard_and_save', { guard: 1, kill: 1, save: true }, false], ['duel', {}, false],
] as const)('狼美人死因 %s 与夜间殉情预期 %s', (cause, choices, followsCharm) => {
  const g = game(false, 'werewolf', 'hunter');
  if (cause === 'poison' && !followsCharm) delete g.state.rules.values['wolf_beauty.poisonCharm'];
  if ('kill' in choices) delete g.state.rules.values['wolf_beauty.blockWolfKnife'];
  night(g, choices);
  if (cause === 'duel') play(g, duel, 7, 1);
  expect(death(g, 1)).toMatchObject({ via: cause === 'duel' ? 'duel' : 'night', causes: [cause] });
  expect(lastPublic(g, 'wolf_beauty.charm')).toBeUndefined();
  if (followsCharm) {
    expect(death(g, 9)).toMatchObject({ via: 'night', causes: ['charm'], batch: death(g, 1)?.batch, lastWords: false });
    expect([lastPublic(g, 'dawn')?.payload.deaths, g.hasTool('hunter_shoot')]).toEqual([[1, 9], false]);
    expect(g.spectator().seats.find(s => s.seat === 1)?.revealedRole).toBeUndefined();
  } else expect(death(g, 9)).toBeUndefined();
});

it('自定义阵容中狼美人被猎人射中，当夜魅惑对象同批殉情', () => {
  const g = game(false, 'werewolf', 'hunter').night({ kill: 9, actions: { [charm]: { target: 10 } } });
  g.ok(9, 'hunter_shoot', { targetSeat: 1 });
  expect(death(g, 10)).toMatchObject({ via: 'charm', lastWords: false, batch: death(g, 1)?.batch });
  checkReveal(g, 1, 'wolf_beauty', 10, 'charm');
});

it.each([
  ['别人在发言时决斗狼美人', 1], ['投票前决斗普通狼', 2], ['狼王禁枪', 2], ['最后一狼', 1], ['别人在发言时决斗好人', 9], ['骑士警长决斗好人', 9],
] as const)('骑士决斗：%s', (opponent, target) => {
  const sheriff = opponent === '骑士警长决斗好人', good = target === 9, last = opponent === '最后一狼';
  const victim = good ? 7 : target, g = night(game(sheriff, opponent === '狼王禁枪' ? 'wolf_king' : 'werewolf'));
  const catalog = seatTools(g.state, 7);
  if (sheriff) { signup(g, 7); expect(hasDuel(g)).toBe(true); }
  if (last) g.removeSeats(2, 3, 4);
  g.until(x => opponent.startsWith('投票前') ? x.pending?.step.type === 'exile.prepare'
    : x.pending?.step.kind === 'discussion' && x.waiting().includes(7) === !opponent.startsWith('别人'));
  const original = g.pending!, speaker = original.actors[0], offer = g.view(7);
  expect(offer.actionWindowId).toBe(original.id);
  expect(g.spectator().interrupts).toEqual([]);
  const duelTarget = offer.interrupts.find((tool) => tool.name === duel)!.params[0].name;
  expect(g.act(7, duel, { targetSeat: 7 })?.code).toBe('TARGET_SELF_FORBIDDEN');
  g.ok(7, duel, { [duelTarget]: target });
  expect(seatTools(g.state, 7)).toEqual(catalog);
  expect(death(g, victim)).toMatchObject({ via: 'duel', causes: ['duel'], lastWords: false });
  expect(lastPublic(g, 'knight.duel')?.payload).toMatchObject({ actor: 7, target, role: 'knight' });
  expect(lastPublic(g, good ? 'knight.duel.good' : 'knight.duel.wolf')?.payload).toMatchObject({ target, seat: victim });
  checkReveal(g, 7, 'knight', victim, 'duel');
  if (!good) {
    expect(g.state).toMatchObject(last ? { result: { winner: 'good' } } : { phase: 'night', day: 2 });
    expect(g.events.filter(e => e.type === 'vote.result' && e.payload.kind === 'exile')).toEqual([]);
    expect([lastPublic(g, 'wolf_beauty.charm'), lastPublic(g, 'wolf_king.shot'), g.hasTool('wolf_king_shoot')]).toEqual([undefined, undefined, false]);
    return;
  }
  expect(g.alive()).toContain(target);
  if (sheriff) {
    expect([g.state.sheriff, g.pending?.step.type]).toEqual([7, 'badge.duty']);
    g.ok(7, 'badge_transfer', { recipientSeat: 10 });
    expect(g.toVote().state.sheriff).toBe(10);
  } else {
    expect(g.pending).toMatchObject({ step: original.step, actors: [speaker] });
    const oldSpeech = { tool: 'speak', args: { content: '已被打断的行动' } };
    expect(submit(g.state, { seat: speaker, decisionId: original.id, call: oldSpeech }).error?.code).toBe('STALE_DECISION');
    g.ok(speaker, 'speak', { content: '继续发言' });
    expect(lastPublic(g, 'speech')?.payload).toMatchObject({ seat: speaker, content: '继续发言' });
  }
  vote(g);
  expect(lastPublic(g, 'vote.result')?.payload).toMatchObject({ kind: 'exile', outcome: 'exile', seat: 1 });
});

it.each(['campaign', 'exile.vote', 'pk', 'lastwords'])('骑士在 %s 环节不可决斗', kind => {
  const g = night(game(kind === 'campaign'), kind === 'lastwords' ? { kill: 9 } : {});
  if (kind === 'campaign') signup(g, 7, 9);
  if (kind === 'pk') vote(g, s => s <= 6 ? 7 : 9);
  g.until(x => x.pending?.step.kind === kind || x.pending?.step.type === kind);
  expect(hasDuel(g) || g.toolsOf(7).some(t => t.name === duel)).toBe(false);
  expect(g.act(7, duel, { targetSeat: 1 })?.code).toMatch(/^(TOOL_NOT_LEGAL|NOT_YOUR_TURN)$/);
});

it.each([undefined, 1] as const)('魅惑和决斗后读档续局，与完整重放逐事件一致（旧版 %s）', (legacy) => {
  const g = game(false, 'werewolf', 'villager', legacy);
  if (legacy) { delete g.options.rules.knightDuelVersion; delete g.state.rules.knightDuelVersion; }
  for (const [tool, seat] of [[charm, 1], [duel, 7]] as const) {
    play(g, tool, seat, 9);
    const saved = JSON.parse(JSON.stringify(g.state)), before = g.events.length;
    g.auto(g.waiting()[0]);
    expect(submit(saved, g.actions.at(-1)!)).toEqual({ state: g.state, events: g.events.slice(before) });
  }
  g.until(x => !!x.state.result);
  expect(replay(g.options, g.actions)).toEqual({ state: g.state, events: g.events });
  expect(g.events.map(e => e.seq)).toEqual(g.events.map((_, i) => i + 1));
});
