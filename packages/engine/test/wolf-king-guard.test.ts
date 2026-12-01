import { expect, it } from 'vitest';
import { buildRules, replay, submit } from '../src/index';
import { lastPublic, TestGame } from './harness';

const deal = ['hunter', 'wolf_king', 'werewolf', 'werewolf', 'werewolf', 'seer', 'witch', 'guard', 'villager', 'villager', 'villager', 'villager'];
const gameOf = (values = {}) => new TestGame({ preset: 'wolf_king_guard12', deal, values, deathResolutionVersion: 2 });

it.each([[1, 2, 'hunter', 'wolf_king'], [2, 1, 'wolf_king', 'hunter']] as const)('放逐 %s 后双向连枪、恢复与重放', (first, second, firstRole, secondRole) => {
  const game = gameOf({ 'sheriff.enabled': false });
  expect(buildRules('wolf_king_guard12').roles.sort()).toEqual([...deal].sort());
  game.night();
  game.toVote();
  game.vote({ 3: first, 4: first });
  game.ok(first, `${firstRole}_shoot`, { target: second });
  expect(game.hasTool(`${secondRole}_shoot`)).toBe(true);
  for (const view of [game.view(9), game.spectator()]) expect(view.stage).toBe('法官结算中');
  const saved = JSON.parse(JSON.stringify(game.state));
  const resumed = submit(saved, { seat: second, call: { tool: `${secondRole}_shoot`, args: { target: 9 } } });
  const before = game.events.length;
  game.ok(second, `${secondRole}_shoot`, { target: 9 });
  expect(resumed).toEqual({ state: game.state, events: game.events.slice(before) });
  expect(game.state.deaths.map(({ seat, via, shooterVia, batch, lastWords }) => ({ seat, via, shooterVia, batch, lastWords }))).toEqual([
    { seat: first, via: 'exile', shooterVia: undefined, batch: 1, lastWords: true },
    { seat: second, via: 'shot', shooterVia: 'exile', batch: 1, lastWords: true },
    { seat: 9, via: 'shot', shooterVia: 'exile', batch: 1, lastWords: true },
  ]);
  expect(lastPublic(game, `${firstRole}.shot`)?.payload).toMatchObject({ shooter: first, target: second, role: firstRole });
  expect(lastPublic(game, `${secondRole}.shot`)?.payload).toMatchObject({ shooter: second, target: 9, role: secondRole });
  expect(replay(game.options, game.actions)).toEqual({ state: game.state, events: game.events });
});

it.each([[1, 'hunter'], [2, 'wolf_king']] as const)('同守同救出局的 %s 可开枪', (target, role) => {
  const game = gameOf({ 'sheriff.enabled': false });
  game.night({ guard: target, kill: target, save: true });
  expect(game.state.deaths.find((death) => death.seat === target)?.causes).toEqual(['guard_and_save']);
  expect(game.hasTool(`${role}_shoot`)).toBe(true);
});

it.each([[1, 'hunter'], [2, 'wolf_king']] as const)('刀毒同中时 %s 不能开枪', (target, role) => {
  const game = gameOf({ 'sheriff.enabled': false });
  game.night({ kill: target, poison: target });
  expect(game.state.deaths.find((death) => death.seat === target)?.causes).toEqual(['wolf', 'poison']);
  expect(game.events.some((event) => event.type === 'judge' && event.payload.step === `${role}.shoot`)).toBe(false);
});

it('同批两枪按座位排序，首枪致胜取消下一枪', () => {
  const game = gameOf({ 'sheriff.timing': 'before_announcement' });
  game.night({ kill: 1 });
  game.state.pendingDeaths!.deaths.push({ seat: 2, causes: ['wolf'] });
  game.removeSeats(4, 5);
  game.noElection();
  expect(game.waiting()).toEqual([1]);
  expect(game.hasTool('hunter_shoot')).toBe(true);
  game.ok(1, 'hunter_shoot', { target: 3 });
  expect(game.state.result?.winner).toBe('good');
  expect(game.events.some((event) => event.type === 'judge' && event.payload.step === 'wolf_king.shoot')).toBe(false);
});

it('第二夜连枪继承夜间时机且没有遗言', () => {
  const game = gameOf({ 'sheriff.enabled': false });
  game.night();
  game.toNight();
  game.night({ kill: 1 });
  game.ok(1, 'hunter_shoot', { target: 2 });
  game.ok(2, 'wolf_king_shoot', { target: 9 });
  expect(game.state.deaths.map(({ seat, via, shooterVia, day, batch, lastWords }) => ({ seat, via, shooterVia, day, batch, lastWords }))).toEqual([
    { seat: 1, via: 'night', shooterVia: undefined, day: 2, batch: 1, lastWords: false },
    { seat: 2, via: 'shot', shooterVia: 'night', day: 2, batch: 1, lastWords: false },
    { seat: 9, via: 'shot', shooterVia: 'night', day: 2, batch: 1, lastWords: false },
  ]);
  expect(replay(game.options, game.actions)).toEqual({ state: game.state, events: game.events });
});
