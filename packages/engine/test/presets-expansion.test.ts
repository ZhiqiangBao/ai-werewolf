import { expect, it } from 'vitest';
import { buildRuleCard, buildRules, createGame, Ctx, migrateGameState, replay, seatTools, validateRules } from '../src/index';
import { evaluateWin } from '../src/flow/win';
import { DEAL12, lastPublic, TestGame } from './harness';

const DARK_DEAL = ['werewolf', 'werewolf', 'seer', 'guard', 'villager', 'villager'];
const MILLER_DEAL = ['werewolf', 'werewolf', 'seer', 'villager', 'villager', 'villager', 'villager', 'villager'];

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

it.each([['dark6', DARK_DEAL], ['miller8', MILLER_DEAL]] as const)('%s wolves must eliminate every good player', (preset, deal) => {
  const game = new TestGame({ preset, deal });
  const ctx = new Ctx(game.state);
  game.removeSeats(...game.alive().slice(2, -1));
  expect(evaluateWin(ctx)).toBeNull();
  game.removeSeats(deal.length);
  expect(evaluateWin(ctx)?.winner).toBe('wolf');
});

it.each([[1, 'werewolf', '狼人', 'wolf'], [4, 'villager', '平民', 'good']])('miller8 privately inspects seat %i as %s', (target, role, roleName, result) => {
  const game = new TestGame({ preset: 'miller8', deal: MILLER_DEAL, toolsetVersion: 2 });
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
  expect(game.state.deaths.find((death) => death.seat === 4)?.lastWords).toBe(false);
  for (const view of [game.view(3), game.view(5), game.spectator()]) expect(view.seats[3]).toMatchObject({ alive: false, revealedRole: 'villager' });
  game.toVote();
  game.vote({ 3: 5, 6: 5 });
  expect(lastPublic(game, 'exile')?.payload).toMatchObject({ seat: 5, role: 'villager', roleName: '平民' });
  expect(game.state.deaths.find((death) => death.seat === 5)?.lastWords).toBe(false);
  for (const view of [game.view(3), game.spectator()]) expect(view.seats[4]).toMatchObject({ alive: false, revealedRole: 'villager' });
  expect(replay(game.options, game.actions)).toEqual({ state: game.state, events: game.events });
});

it.each([5, null])('miller8 wolf disagreement (%s) and the first daytime tie leave all seats alive', secondTarget => {
  const game = new TestGame({ preset: 'miller8', deal: MILLER_DEAL }).untilTool('wolf_kill');
  game.ok(1, 'wolf_kill', { target: 4 }).ok(2, 'wolf_kill', { target: secondTarget });
  expect(game.hasTool('wolf_kill')).toBe(false);
  game.night();
  game.toVote();
  game.vote({ 1: 4, 2: 4, 3: 5, 6: 5 });
  expect(lastPublic(game, 'vote.result')?.payload).toMatchObject({ round: 1, outcome: 'none' });
  expect(game.state.day).toBe(2);
  expect(game.alive()).toHaveLength(8);
  expect(game.events.some((event) => event.type === 'speech' && event.payload.kind === 'pk')).toBe(false);
  expect(game.events.filter((event) => event.type === 'vote.result')).toHaveLength(1);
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

const FAST_DEAL = ['werewolf', 'werewolf', 'werewolf', 'seer', 'witch', 'hunter', ...Array<string>(4).fill('villager')];

it('fast10 has ten seats and checks each edge independently', () => {
  const rules = buildRules('fast10');
  expect(validateRules(rules)).toEqual([]);
  expect(rules).toMatchObject({ playerCount: 10, values: { winCondition: 'side', 'sheriff.enabled': false, 'death.revealRole': false, 'vote.tiePolicy': 'pk' } });
  expect(buildRuleCard(rules)).not.toContain('警长');
  for (const [winner, dead] of [['wolf', [4, 5, 6]], ['wolf', [7, 8, 9, 10]], ['good', [1, 2, 3]]] as const) {
    const game = new TestGame({ preset: 'fast10', deal: FAST_DEAL });
    game.removeSeats(...dead);
    expect(evaluateWin(new Ctx(game.state))?.winner).toBe(winner);
  }
});

it.each([1, 2])('fast10 self-save on night %i', (night) => {
  const game = new TestGame({ preset: 'fast10', deal: FAST_DEAL });
  if (night === 2) {
    game.night();
    game.toNight();
  }
  game.untilTool('wolf_kill');
  for (const seat of game.waiting()) game.ok(seat, 'wolf_kill', { target: 5 });
  game.untilTool('witch_act');
  expect(game.toolsOf(5)[0].params.some((param) => param.name === 'save')).toBe(night === 1);
  const error = game.act(5, 'witch_act', { save: true, poisonTarget: night === 1 ? 6 : null });
  expect(error?.code).toBe(night === 1 ? 'SAME_NIGHT_BOTH_POTIONS' : 'CANNOT_SELF_SAVE');
  game.ok(5, 'witch_act', { save: night === 1, poisonTarget: null });
  expect(game.alive().includes(5)).toBe(night === 1);
  expect(replay(game.options, game.actions)).toEqual({ state: game.state, events: game.events });
});

it.each(['knife', 'exile', 'poison'])('fast10 hunter after %s', (cause) => {
  const game = new TestGame({ preset: 'fast10', deal: FAST_DEAL });
  game.night({ kill: cause === 'knife' ? 6 : null, poison: cause === 'poison' ? 6 : null });
  if (cause === 'exile') {
    game.toVote();
    game.vote({ 1: 6, 2: 6 });
  }
  expect(game.hasTool('hunter_shoot')).toBe(cause !== 'poison');
  expect(game.spectator().seats[5].revealedRole).toBeUndefined();
  if (cause !== 'poison') game.ok(6, 'hunter_shoot', { target: 1 });
  expect(game.spectator().seats[5].revealedRole).toBe(cause === 'poison' ? undefined : 'hunter');
});
