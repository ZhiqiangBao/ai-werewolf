import { expect, it } from 'vitest';
import { replay, seatTools, submit } from '../src/index';
import { lastPublic, TestGame } from './harness';

const deal = ['white_wolf_king', 'werewolf', 'werewolf', 'werewolf', 'seer', 'witch', 'hunter', 'guard', 'villager', 'villager', 'villager', 'villager'];
const gameOf = (values: Record<string, unknown> = {}) => new TestGame({ preset: 'white_wolf_king12', deal, toolsetVersion: 2, electionVersion: 4, values });
const night = (game: TestGame, kill?: number, guard?: number, save = false, poison?: number) => game.until((g) => g.state.phase === 'day', (_seat, tools) => {
  const has = (name: string) => tools.some((tool) => tool.name === name);
  if (guard && has('guard_protect')) return { tool: 'guard_protect', args: { targetSeat: guard } };
  if (kill && has('wolf_kill')) return { tool: 'wolf_kill', args: { targetSeat: kill } };
  if (save && has('witch_save')) return { tool: 'witch_save', args: {} };
  if (poison && has('witch_poison')) return { tool: 'witch_poison', args: { targetSeat: poison } };
});
const noSheriff = { 'sheriff.enabled': false };

it.each(['interrupt', 'speaker_only', 'between_speeches'])('白狼王在 %s 模式自爆带走猎人并可重放', (mode) => {
  const game = gameOf({ ...noSheriff, 'explode.window': mode });
  const catalog = seatTools(game.state, 1);
  expect(catalog.map((tool) => tool.name)).toEqual(expect.arrayContaining(['white_wolf_king_explode', 'wolf_explode']));
  night(game);
  game.until((g) => mode === 'interrupt' ? g.view(1).interrupts.some((tool) => tool.name === 'white_wolf_king_explode')
    : mode === 'speaker_only' ? g.waiting().includes(1) && g.hasTool('white_wolf_king_explode')
    : g.waiting().includes(1) && g.pending?.step.type === 'explode.window');
  expect(seatTools(game.state, 1)).toEqual(catalog);
  const saved = JSON.parse(JSON.stringify(game.state));
  const menu = mode === 'interrupt' ? game.view(1).interrupts : game.toolsOf(1);
  const take = menu.find((tool) => tool.name === 'white_wolf_king_explode')!;
  const input = { seat: 1, call: { tool: take.name, args: { [take.params[0].name]: 7 } } };
  const restored = submit(saved, input);
  const before = game.events.length;
  game.ok(1, input.call.tool, input.call.args);
  if (mode === 'between_speeches') for (const seat of game.waiting()) game.ok(seat, 'wolf_decline_explode');
  else expect(restored).toEqual({ state: game.state, events: game.events.slice(before) });
  expect(lastPublic(game, 'explode')?.payload).toMatchObject({ seat: 1, role: 'white_wolf_king' });
  expect(lastPublic(game, 'white_wolf_king.take')?.payload).toMatchObject({ actor: 1, target: 7 });
  expect(game.state.deaths.find((death) => death.seat === 7)).toMatchObject({ via: 'white_wolf_king', causes: ['white_wolf_king'], lastWords: false });
  expect(game.hasTool('hunter_shoot')).toBe(false);
  expect(replay(game.options, game.actions)).toEqual({ state: game.state, events: game.events });
});

it('白狼王可以只自爆，不带走目标', () => {
  const game = gameOf(noSheriff);
  night(game);
  game.until((g) => g.view(1).interrupts.some((tool) => tool.name === 'wolf_explode'));
  game.ok(1, 'wolf_explode');
  expect(game.state.deaths.map((death) => death.seat)).toEqual([1]);
  expect(lastPublic(game, 'white_wolf_king.take')).toBeUndefined();
});

it.each(['exile', 'poison', 'shot', 'guard_and_save'])('白狼王因 %s 出局不能带人', (cause) => {
  const game = gameOf(noSheriff);
  night(game, cause === 'shot' ? 7 : cause === 'guard_and_save' ? 1 : undefined, cause === 'guard_and_save' ? 1 : undefined, cause === 'guard_and_save', cause === 'poison' ? 1 : undefined);
  if (cause === 'shot') game.ok(7, 'hunter_shoot', { targetSeat: 1 });
  if (cause === 'exile') { game.toVote(); for (const seat of game.waiting()) game.ok(seat, 'vote', { targetSeat: seat === 1 ? 9 : 1 }); }
  expect(game.state.deaths.some((death) => death.seat === 1)).toBe(true);
  expect(lastPublic(game, 'white_wolf_king.take')).toBeUndefined();
  expect(game.hasTool('white_wolf_king_explode')).toBe(false);
});

it('警上带走已被刀的猎人，延期续投再爆吞徽，报名和投票禁止自爆', () => {
  const game = gameOf();
  night(game, 7);
  expect(game.pending?.step.type).toBe('sheriff.signup');
  expect(game.act(1, 'white_wolf_king_explode', { targetSeat: 7 })?.code).toBe('TOOL_NOT_LEGAL');
  for (const seat of game.waiting()) game.ok(seat, [1, 7, 9, 10].includes(seat) ? 'sheriff_signup' : 'sheriff_stay_off');
  game.until((g) => g.pending?.step.kind === 'campaign');
  game.ok(1, 'white_wolf_king_explode', { targetSeat: 7 });
  expect(game.state.deaths.filter((death) => death.seat === 7)).toMatchObject([{ causes: ['wolf', 'white_wolf_king'], lastWords: false }]);
  expect(game.hasTool('hunter_shoot')).toBe(false);
  game.until((g) => g.state.phase === 'night' && g.state.day === 2);
  night(game);
  expect(lastPublic(game, 'sheriff.resume')?.payload).toMatchObject({ candidates: [9, 10] });
  for (const seat of game.waiting()) game.ok(seat, seat === 2 ? 'wolf_explode' : 'wolf_decline_explode');
  expect(lastPublic(game, 'sheriff.lost')).toBeDefined();
  expect(replay(game.options, game.actions)).toEqual({ state: game.state, events: game.events });
  const vote = gameOf(noSheriff);
  night(vote); vote.toVote();
  expect(vote.act(1, 'white_wolf_king_explode', { targetSeat: 7 })?.code).toBe('TOOL_NOT_LEGAL');
});

it('最后一狼带走最后一神时好人优先', () => {
  const game = gameOf(noSheriff);
  night(game);
  game.until((g) => g.view(1).interrupts.some((tool) => tool.name === 'white_wolf_king_explode'));
  game.removeSeats(2, 3, 4, 5, 6, 8);
  game.ok(1, 'white_wolf_king_explode', { targetSeat: 7 });
  expect(game.state.result?.winner).toBe('good');
});
