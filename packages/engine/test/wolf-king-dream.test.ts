import { expect, it } from 'vitest';
import { buildRuleCard, buildRules, projectGod, replay, roleData, submit } from '../src/index';
import { DEAL12, lastPublic, TestGame } from './harness';

const game = (withGuard = false) => new TestGame({ preset: 'wolf_king_dream12', toolsetVersion: 2, electionVersion: 4,
  values: { 'sheriff.enabled': false }, deal: DEAL12.with(3, 'wolf_king').with(7, 'dream_catcher').with(4, withGuard ? 'guard' : 'seer') });
const dream = (target: number) => ({ dream_catch: { target } });
const death = (g: TestGame, seat: number) => g.state.deaths.find(d => d.seat === seat);
const exile = (g: TestGame, seat: number) => g.toVote().vote(voter => voter === seat ? 10 : seat);

it.each(['poison', 'save'])('梦游免疫狼刀与%s，解药仍正常消耗', mode => {
  const g = game().night({ actions: dream(9), kill: 9, ...(mode === 'poison' ? { poison: 9 } : { save: true }) });
  expect(g.alive()).toContain(9);
  expect(death(g, 9)).toBeUndefined();
  expect(roleData(g.state.players[5], 'witch')[mode === 'poison' ? 'poison' : 'antidote']).toBe(false);
  expect(projectGod(g.state, g.events).events.find(e => e.type === 'night.resolution')?.payload.deaths).toEqual([]);
});

it('连续梦游的目标即使同夜受到守护与解药仍出局', () => {
  const g = game(true).night({ actions: dream(9) }).toNight().night({ actions: dream(9), guard: 9, kill: 9, save: true });
  expect(death(g, 9)).toMatchObject({ via: 'night', causes: ['dream_repeat', 'guard_and_save'] });
});

it('首夜读档后连梦续局至终局，与完整重放一致', () => {
  const g = game().untilTool('dream_catch');
  expect(g.act(8, 'dream_catch', { targetSeat: 8 })?.code).toBe('TARGET_SELF_FORBIDDEN');
  g.ok(8, 'dream_catch', { targetSeat: 9 });
  const saved = JSON.parse(JSON.stringify(g.state)), before = g.events.length;
  g.state = JSON.parse(JSON.stringify(saved));
  g.auto(g.waiting()[0]);
  expect(submit(saved, g.actions.at(-1)!)).toEqual({ state: g.state, events: g.events.slice(before) });
  g.night().toNight().night({ actions: dream(9) });
  expect(death(g, 9)).toMatchObject({ via: 'night', causes: ['dream_repeat'] });
  expect(roleData(g.state.players[7], 'dream_catcher').log).toEqual([{ night: 1, target: 9 }, { night: 2, target: 9 }]);
  g.until(x => !!x.state.result);
  expect(replay(g.options, g.actions)).toEqual({ state: g.state, events: g.events });
  expect(g.events.map(e => e.seq)).toEqual(g.events.map((_, i) => i + 1));
});

it.each(['knife', 'poison', 'exile'])('摄梦人因 %s 出局时仅夜死连带梦游者', cause => {
  const g = game().night({ actions: dream(9), ...(cause === 'knife' ? { kill: 8 } : cause === 'poison' ? { poison: 8 } : {}) });
  if (cause === 'exile') exile(g, 8);
  expect(death(g, 8)).toMatchObject({ via: cause === 'exile' ? 'exile' : 'night', causes: [cause === 'knife' ? 'wolf' : cause] });
  if (cause === 'exile') expect(g.alive()).toContain(9);
  else expect(death(g, 9)).toMatchObject({ via: 'night', causes: ['dream_link'], batch: death(g, 8)?.batch });
});

const shotCases = ([['hunter', 7], ['wolf_king', 4]] as const).flatMap(([role, target]) =>
  (['repeat', 'link', 'compound', 'knife', 'exile'] as const).map(cause => ({ role, target, cause })));
it.each(shotCases)('$target 号 $role 因 $cause 出局的开枪边界', ({ target, role, cause }) => {
  const g = game();
  if (cause === 'repeat' || cause === 'compound') g.night({ actions: dream(target) }).toNight();
  const linked = cause === 'link' || cause === 'compound';
  g.night({ actions: dream(cause === 'knife' || cause === 'exile' ? 9 : target),
    ...(linked ? { poison: 8 } : {}), ...(cause === 'knife' || cause === 'compound' ? { kill: target } : {}) });
  if (cause === 'exile') exile(g, target);
  const causes = cause === 'compound' ? ['wolf', 'dream_repeat', 'dream_link']
    : [({ repeat: 'dream_repeat', link: 'dream_link', knife: 'wolf', exile: 'exile' } as const)[cause]];
  expect(death(g, target)?.causes.toSorted()).toEqual(causes.toSorted());
  expect(g.hasTool(`${role}_shoot`)).toBe(cause === 'knife' || cause === 'exile');
  if (cause === 'knife' || cause === 'exile') {
    g.state = JSON.parse(JSON.stringify(g.state));
    g.ok(target, `${role}_shoot`, { targetSeat: 9 });
    expect(death(g, 9)?.via).toBe(cause === 'knife' ? undefined : 'shot');
    expect(lastPublic(g, cause === 'knife' ? `${role}.shot_missed` : `${role}.shot`)?.payload).toMatchObject({ shooter: target });
  } else expect(lastPublic(g, `${role}.shot`)).toBeUndefined();
});

it('夜枪击中摄梦人，顺延梦游连带到原死亡批次', () => {
  const g = game().night({ actions: dream(9), kill: 7 }).ok(7, 'hunter_shoot', { targetSeat: 8 });
  expect(death(g, 9)).toMatchObject({ via: 'night', causes: ['dream_link'], batch: death(g, 7)?.batch });
  expect(lastPublic(g, 'dawn')?.payload).toEqual({ deaths: [9] });
});

it('梦游选择与夜间死因仅授权视角可见，规则卡及三语反映规则', () => {
  const g = game().night({ actions: dream(9), kill: 8 });
  expect(g.view(8).events.find(e => e.type === 'dream_catcher.dream')?.payload.target).toBe(9);
  expect(g.view(8).me?.appendix).toContain('第1夜 9号');
  expect(g.view(8).me?.appendix).toContain('连续两夜');
  for (const view of [g.view(1), g.view(9), g.spectator()]) {
    expect(view.events.some(e => e.type === 'dream_catcher.dream' || e.type === 'night.resolution')).toBe(false);
    expect(JSON.stringify(view.me?.appendix ?? [])).not.toContain('第1夜 9号');
    expect(JSON.stringify(view.events)).not.toMatch(/dream_link|dream_repeat/);
  }
  expect(projectGod(g.state, g.events).events.find(e => e.type === 'night.resolution')?.payload.deaths)
    .toEqual(expect.arrayContaining([expect.objectContaining({ seat: 9, causes: ['dream_link'] })]));
  for (const [locale, name, rule] of [['zh-CN', '摄梦人', '不能开枪'], ['en', 'Dream Catcher', 'cannot shoot'], ['ja', '夢守', '発砲できない']] as const) {
    const card = buildRuleCard(buildRules('wolf_king_dream12', {}, { locale }));
    expect(card).toContain(name);
    expect(card).toContain(rule);
  }
});
