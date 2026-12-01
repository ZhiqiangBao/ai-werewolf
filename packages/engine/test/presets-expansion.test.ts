import { expect, it } from 'vitest';
import { buildRuleCard, buildRules, createGame, Ctx, migrateGameState, replay, seatTools, validateRules } from '../src/index';
import { evaluateWin } from '../src/flow/win';
import { DEAL12, lastPublic, TestGame } from './harness';

const DARK_DEAL = ['werewolf', 'werewolf', 'seer', 'guard', 'villager', 'villager'];

it('dark6 uses its full-elimination rules through night, vote and review', () => {
  const rules = buildRules('dark6');
  expect(validateRules(rules)).toEqual([]);
  expect(rules).toMatchObject({ playerCount: 6, nightOrder: ['guard', 'werewolf', 'seer'], toolsetVersion: 2, electionVersion: 4 });
  const card = buildRuleCard(rules);
  expect(card).toContain('屠城');
  expect(card).toContain('守卫 → 狼人 → 预言家');
  expect(card).not.toMatch(/屠边|同守同救|警长/);

  const game = new TestGame({ preset: 'dark6', deal: DARK_DEAL, electionVersion: 4 });
  game.night({ guard: 4, kill: 4, inspect: 1 });
  expect(lastPublic(game, 'dawn')?.payload.deaths).toEqual([]);
  expect(game.view(3).me?.knownIdentities).toEqual([{ seat: 1, kind: 'alignment', alignment: 'wolf', source: 'inspection' }]);
  expect(game.spectator().events.some((event) => event.type === 'seer.result')).toBe(false);
  game.toVote();
  game.vote({ 1: 5, 2: 5 });
  expect(game.spectator().seats[4]).toMatchObject({ alive: false });
  expect(game.spectator().seats[4].revealedRole).toBeUndefined();
  game.toNight();
  game.state = migrateGameState(JSON.parse(JSON.stringify(game.state)));
  expect(game.act(4, 'guard_protect', { target: 4 })).toBeDefined();
  game.night({ kill: 6 });
  expect(game.state.result).toBeNull();
  expect(game.spectator().seats[5]).toMatchObject({ alive: false });
  expect(game.view(3).seats[5].revealedRole).toBeUndefined();
  game.untilTool('speak');
  game.ok(1, 'wolf_explode');
  expect(game.spectator().seats.filter((seat) => seat.revealedRole).map((seat) => seat.seat)).toEqual([1]);
  game.toNight();
  game.night();
  game.toVote();
  game.vote({ 3: 2, 4: 2 });
  expect(game.state.result?.winner).toBe('good');
  expect(game.spectator().seats.map((seat) => seat.revealedRole)).toEqual(DARK_DEAL);
  expect(game.events.some((event) => event.type.startsWith('sheriff.'))).toBe(false);
  expect(replay(game.options, game.actions)).toEqual({ state: game.state, events: game.events });
});

it('dark6 wolves must eliminate all four good players', () => {
  const game = new TestGame({ preset: 'dark6', deal: DARK_DEAL });
  const ctx = new Ctx(game.state);
  game.removeSeats(3, 5, 6);
  expect(evaluateWin(ctx)).toBeNull();
  game.removeSeats(4);
  expect(evaluateWin(ctx)?.winner).toBe('wolf');
});

const MILLER_DEAL = ['werewolf', 'werewolf', 'seer', 'villager', 'villager', 'villager', 'villager', 'villager'];

it.each([[1, 'werewolf', '狼人', 'wolf'], [4, 'villager', '平民', 'good']])('miller8 privately inspects seat %i as %s', (target, role, roleName, result) => {
  const game = new TestGame({ preset: 'miller8', deal: MILLER_DEAL, toolsetVersion: 2 });
  expect(game.state.rules.nightOrder).toEqual(['seer', 'werewolf']);
  expect(game.pending?.step.type).toBe('night:seer');
  const catalog = seatTools(game.state, 3);
  expect(catalog.map((tool) => tool.name)).toEqual(expect.arrayContaining(['seer_inspect', 'seer_skip']));
  expect(catalog.find((tool) => tool.name === 'seer_inspect')?.description).toContain('具体身份');
  game.ok(3, 'seer_inspect', { targetSeat: target });
  expect(game.pending?.step.type).toBe('wolf.discuss');
  expect(game.view(3).events.find((event) => event.type === 'seer.result')).toMatchObject({ audience: [3], payload: { target, result, role, roleName } });
  expect(game.view(3).me?.knownIdentities).toContainEqual({ seat: target, kind: 'role', role, roleName, source: 'inspection' });
  expect(game.view(3).me?.appendix).toContain(roleName);
  for (const view of [game.view(5), game.spectator()]) expect(view.events.some((event) => event.type === 'seer.result')).toBe(false);
  game.until((current) => current.state.phase === 'day');
  expect(seatTools(game.state, 3)).toEqual(catalog);
  expect(game.events.some((event) => event.type.startsWith('sheriff.'))).toBe(false);
  expect(game.view(1).interrupts.some((tool) => tool.name === 'wolf_explode')).toBe(false);
  game.toNight();
  expect(seatTools(game.state, 3)).toEqual(catalog);
  expect(replay(game.options, game.actions)).toEqual({ state: game.state, events: game.events });
});

it('miller8 announces night and exile roles only when deaths are public', () => {
  const game = new TestGame({ preset: 'miller8', deal: MILLER_DEAL, values: { 'sheriff.enabled': true, 'sheriff.timing': 'before_announcement' } });
  game.night({ inspect: 1, kill: 4 });
  expect(game.state.pendingDeaths?.deaths.map((death) => death.seat)).toEqual([4]);
  expect(lastPublic(game, 'dawn')).toBeUndefined();
  for (const view of [game.view(3), game.view(5), game.spectator()]) {
    expect(view.seats[3].alive).toBe(true);
    expect(view.seats[3].revealedRole).toBeUndefined();
  }
  game.noElection();
  expect(lastPublic(game, 'dawn')?.payload.revealedRoles).toEqual([{ seat: 4, role: 'villager', roleName: '平民' }]);
  for (const view of [game.view(3), game.view(5), game.spectator()]) expect(view.seats[3]).toMatchObject({ alive: false, revealedRole: 'villager' });
  game.toVote();
  game.vote({ 3: 5, 6: 5 });
  expect(lastPublic(game, 'exile')?.payload).toMatchObject({ seat: 5, role: 'villager', roleName: '平民' });
  for (const view of [game.view(3), game.spectator()]) expect(view.seats[4]).toMatchObject({ alive: false, revealedRole: 'villager' });
  expect(replay(game.options, game.actions)).toEqual({ state: game.state, events: game.events });
});

it('miller8 ties end the day without PK and wolves win only after all good players die', () => {
  const game = new TestGame({ preset: 'miller8', deal: MILLER_DEAL });
  game.night({ inspect: 1 });
  game.toVote();
  game.vote({ 1: 4, 2: 4, 3: 5, 6: 5 });
  expect(lastPublic(game, 'vote.result')?.payload).toMatchObject({ round: 1, outcome: 'none' });
  expect(game.state.day).toBe(2);
  expect(game.alive()).toHaveLength(8);
  expect(game.events.some((event) => event.type === 'speech' && event.payload.kind === 'pk')).toBe(false);
  expect(game.events.filter((event) => event.type === 'vote.result')).toHaveLength(1);
  const ctx = new Ctx(game.state);
  game.removeSeats(3, 4, 5, 6, 7);
  expect(evaluateWin(ctx)).toBeNull();
  game.removeSeats(8);
  expect(evaluateWin(ctx)?.winner).toBe('wolf');
});

it('standard12 legacy rules without the four new options can submit and replay', () => {
  const game = new TestGame({ deal: DEAL12 });
  const defaults = structuredClone(game.options);
  for (const key of ['death.revealRole', 'vote.tiePolicy', 'seer.nightOrder', 'seer.inspectMode']) delete game.options.rules.values[key];
  expect(validateRules(game.options.rules)).toEqual([]);
  const initial = createGame(game.options);
  game.state = initial.state;
  game.events = initial.events;
  game.night({ inspect: 1, kill: 9 });
  expect(game.view(5).me?.knownIdentities?.[0]).toMatchObject({ kind: 'alignment', alignment: 'wolf' });
  expect(game.spectator().seats[8].revealedRole).toBeUndefined();
  expect(replay(game.options, game.actions)).toEqual({ state: game.state, events: game.events });
  const current = replay(defaults, game.actions);
  expect(current.events).toEqual(game.events);
  current.state.rules.values = game.state.rules.values;
  expect(current.state).toEqual(game.state);
});
