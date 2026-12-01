import { expect, it } from 'vitest';
import { TestGame } from './harness';

it('保留一夜后，幸运儿守护附录同时显示前夜与本夜的禁选目标', () => {
  const deal = ['miracle_merchant', 'seer', 'villager', 'witch', 'guard', 'wolf_king',
    'villager', 'villager', 'villager', 'werewolf', 'werewolf', 'werewolf'];
  const game = new TestGame({ preset: 'merchant12', toolsetVersion: 2, deal, values: { 'sheriff.enabled': false } });
  game.ok(1, 'merchant_gift_guard', { targetSeat: 5 });
  game.ok(5, 'guard_protect', { targetSeat: 3 });
  game.untilTool('lucky_skip');
  game.ok(5, 'lucky_skip');
  game.toNight();
  expect(game.view(5).me?.appendix).toContain('第2夜禁守座位：3号');
  game.ok(5, 'guard_protect', { targetSeat: 7 });
  game.untilTool('lucky_guard');
  const param = game.toolsOf(5).find((tool) => tool.name === 'lucky_guard')?.params[0];
  expect(param?.kind === 'seat' && param.options).not.toContain(3);
  expect(param?.kind === 'seat' && param.options).not.toContain(7);
  expect(game.view(5).me?.appendix).toContain('第2夜禁守座位：3号、7号');
});
