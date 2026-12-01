import { expect, it } from 'vitest';
import { buildRuleCard, buildRules, Ctx, migrateGameState, replay, validateRules } from '../src/index';
import { evaluateWin } from '../src/flow/win';
import { lastPublic, TestGame } from './harness';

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
