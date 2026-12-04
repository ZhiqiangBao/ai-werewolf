import { expect, it } from 'vitest';
import { buildRuleCard, buildRules } from '@werewolf/engine';
import { replay } from '../../../scripts/video/replay';
import { completeHosting } from '../../../scripts/video/hosting';
import { allRoleRules } from '../../../scripts/video/rule-cards';
import { buildClips, type Fact, type Script } from '../../../scripts/video/project';
import { assertPlayerSources } from '../../../scripts/video/integrity';
import { buildHostedVideoScript } from '../../../apps/web/src/video';
import { projectGod } from '../../engine/src';
import { TestGame } from '../../engine/test/harness';
import type { GameEvent, RoomBrief } from '@werewolf/protocol';
import {
  authorizedSeatModelLabel,
  buildVideoScript,
  deriveWarReportAndResources,
  extractSeatMentions,
  formatModelShortName,
  normalizeVoteResult,
  summarizeModelRoster,
  videoChaptersFromEvents,
} from '@werewolf/protocol';
import { publicationMetadata, withPublicationDetails } from '../../../scripts/video/publish-copy';
import { loadScript } from '../../../scripts/video/project';
import { buildPlayerVideo } from '../src/player-video';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

it('对局视频按事件顺序复盘并生成对应规则卡和主持词', () => {
  const vote: Fact = { sourceSeq: 9, type: 'vote.result', data: { kind: 'exile', rows: [{ target: 4, weight: 3 }], outcome: 'exile', seat: 4, conclusion: '4号被投票放逐。' }, phase: 'day', day: 1, audience: 'public', spoken: true, text: '' };
  const script: Script = { roomId: 'fixture', perspective: 'god', presetName: '', status: 'ended',
    cast: ['werewolf', 'seer', 'witch', 'hunter'].map((role, i) => ({ seat: i + 1, role, name: String(i + 1), roleName: role, factionName: '', voiceKey: `seat-${i + 1}` })),
    events: [vote], chapters: [{ day: 1, phase: 'day', title: '第一天', entries: [{ sourceSeq: 9, type: 'vote.result', speaker: '法官', voiceKey: 'judge', text: '4号出局。', visibility: 'public', data: vote.data }] }], result: null,
    ruleCard: buildRuleCard(buildRules('classic9')) };
  const hosted = completeHosting(script, { ...script, chapters: [] });
  const [invitation, result] = hosted.chapters[0].entries;
  expect(invitation.text).not.toContain('4号');
  expect(replay(hosted, invitation.data.replayThrough).alive.has(4)).toBe(true);
  expect(replay(hosted, result.sourceSeq).alive.has(4)).toBe(false);
  expect(hosted.events).toEqual(script.events);
  expect(allRoleRules(script).find((card) => card.role === 'witch')?.text).toContain('有一瓶解药和一瓶毒药');
});

it.each([
  ['zh-CN', 'en', 1, '不能选择自己或狼队友作为刀口。', '并列时取座位号较小者。'],
  ['en', 'ja', 2, 'Players cannot target themselves or wolf teammates.', 'a second vote is held'],
  ['ja', 'zh-CN', 2, '自分や人狼の仲間は襲撃先に選べない。', '再投票し'],
] as const)('狼王版型的视频公开技能卡读取 %s 对局的狼队规则', (locale, uiLocale, killRounds, targetRule, tieRule) => {
  const rules = buildRules('merchant12', { 'wolf.allowTeammateTarget': false, 'wolf.killRounds': killRounds }, { locale });
  const script: Script = {
    roomId: 'fixture', perspective: 'player', presetName: '', status: 'ended',
    locale, uiLocale, cast: [], publicRoles: rules.roles, events: [], chapters: [], result: null,
    ruleCard: buildRuleCard(rules),
  };
  const wolf = allRoleRules(script).find((card) => card.role === 'werewolf');
  expect(wolf?.text).toContain(targetRule);
  expect(wolf?.text).toContain(tieRule);
});

it('网页导出的上帝剪辑稿按旧房间事实主持，重新导入可还原配音前的章节', () => {
  const game = new TestGame({ preset: 'mirror12', deal: ['awakened_wolf', 'werewolf', 'werewolf', 'werewolf', 'mirror_maiden', 'witch', 'hunter', 'guard', 'villager', 'villager', 'villager', 'villager'] });
  const events: GameEvent[] = [
    { seq: 1, day: 6, phase: 'night', type: 'phase', audience: 'public', text: '天黑。', payload: {} },
    { seq: 2, day: 6, phase: 'night', type: 'mirror.result', audience: [1], text: '魔镜结果。', payload: { target: 12 } },
    { seq: 3, day: 6, phase: 'night', type: 'awakened.knife', audience: [1], text: '刀人。', payload: { target: 2 } },
    { seq: 4, day: 6, phase: 'day', type: 'speech', audience: 'public', text: '记录', payload: { seat: 2, content: '这是玩家原话。' } },
    { seq: 5, day: 6, phase: 'day', type: 'action.fallback', audience: [1], text: '', payload: {} },
    { seq: 6, day: 6, phase: 'day', type: 'speech.order', audience: 'public', text: '从2号开始。', payload: { direction: 'clockwise', order: [2, 3] } },
    { seq: 7, day: 6, phase: 'day', type: 'exile', audience: 'public', text: '已合并播报。', payload: { seat: 2, announced: true } },
    { seq: 8, day: 7, phase: 'night', type: 'guard.skip', audience: [8], text: '守卫选择空守。', payload: {} },
  ];
  const room: RoomBrief = { roomId: 'fixture', status: 'ended', paused: false, viewer: 'host', presetName: '', seats: [] };
  const projection = projectGod(game.state, events);
  const hosted = buildHostedVideoScript(projection, room);
  const script = JSON.parse(JSON.stringify(hosted)) as typeof hosted;
  expect(script.chapters).toStrictEqual(hosted.chapters);
  const lines = script.chapters.flatMap((chapter) => chapter.entries);
  expect(lines.filter((entry) => entry.type === 'hosting.choice').map((entry) => [entry.voiceKey, entry.text])).toEqual([
    ['seat-1', '我使用模仿魔镜，目标是12号。'], ['seat-1', '我今晚刀2号。'], ['seat-8', '今晚空守。'],
  ]);
  expect(lines.some((entry) => entry.text === '觉醒隐狼请睁眼。')).toBe(true);
  expect(lines.some((entry) => entry.text === '狼人请闭眼。')).toBe(true);
  expect(lines.find((entry) => entry.type === 'speech')?.text).toBe('这是玩家原话。');
  expect(script.hosting).toEqual({ version: 1, fallbackSeqs: [6] });
  expect(script.events.find((event) => event.sourceSeq === 6)?.data.systemFallback).toBeUndefined();
  const restored = videoChaptersFromEvents(script.events, script.locale, new Set(script.hosting.fallbackSeqs));
  expect(restored).toEqual(buildVideoScript(projection, room).chapters);
  expect(restored.flatMap((chapter) => chapter.entries).find((entry) => entry.type === 'speech.order')?.data.systemFallback).toBe(true);
  expect(restored.flatMap((chapter) => chapter.entries).some((entry) => entry.type === 'exile')).toBe(false);
});

it('上帝配音稿按真实选择分配席位声线，每轮女巫不用药只说一次', () => {
  const game = new TestGame({ preset: 'merchant12' });
  const event = (seq: number, day: number, type: string, audience: GameEvent['audience'], payload: GameEvent['payload'] = {}, phase: GameEvent['phase'] = 'night'): GameEvent =>
    ({ seq, day, phase, type, audience, payload, text: type });
  const events = [
    event(1, 1, 'merchant.wait', [4]),
    event(2, 1, 'witch.knife', [9], { knife: 9 }),
    event(3, 1, 'witch.no_save', [9], { target: 9 }),
    event(4, 1, 'witch.no_poison', [9]),
    event(5, 2, 'merchant.gift', [4], { target: 11, skill: 'guard' }),
    event(6, 2, 'merchant.gift.received', [11], { skill: 'guard' }),
    event(7, 2, 'lucky.skip', [11], { skill: 'guard' }),
    event(8, 2, 'witch.no_save', [9]),
    event(9, 2, 'witch.poison', [9], { target: 3 }),
    event(10, 3, 'lucky.guard', [11], { target: 11 }),
    event(11, 3, 'action.fallback', [9]),
    event(12, 3, 'witch.no_save', [9]),
    event(13, 3, 'witch.no_poison', [9]),
    event(14, 3, 'witch.save', [9], { target: 6 }),
    event(15, 3, 'witch.no_poison', [9]),
    event(16, 3, 'hunter.decline', [7], {}, 'day'),
    event(17, 3, 'hunter.decline', 'public', { seat: 7 }, 'day'),
    event(18, 3, 'judge', [11], { step: 'badge.duty' }, 'day'),
    event(19, 3, 'badge.tear', 'public', { from: 11 }, 'day'),
    event(20, 3, 'badge.tear', 'public', { from: 2 }, 'day'),
    event(21, 3, 'action.fallback', [6], {}, 'day'),
    event(22, 3, 'vote.result', 'public', { ballots: [{ voter: 6, target: null }, { voter: 8, target: 3 }], rows: [] }, 'day'),
  ];
  const room: RoomBrief = { roomId: 'choices', status: 'ended', paused: false, viewer: 'host', presetName: '', seats: [] };
  const projection = projectGod(game.state, events);
  const source = buildVideoScript(projection, room);
  const script = buildHostedVideoScript(projection, room);
  const clips = buildClips(script);
  const choices = clips.filter((clip) => clip.type === 'hosting.choice');

  expect(choices.map((clip) => [clip.sourceSeq, clip.voiceKey, clip.text])).toEqual([
    [1, 'seat-4', '今晚先等等，保留交易机会。'],
    [4, 'seat-9', '今晚不用药。'],
    [5, 'seat-4', '我把守护送给11号。'],
    [7, 'seat-11', '我先留着守护。'],
    [9, 'seat-9', '我用毒药毒3号。'],
    [10, 'seat-11', '我守护11号。'],
    [14, 'seat-9', '我用解药救6号。'],
    [16, 'seat-7', '我放弃开枪。'],
    [19, 'seat-11', '我撕掉警徽。'],
    [22, 'seat-8', '我投3号。'],
  ]);
  expect(clips.filter((clip) => clip.voiceKey === 'judge' && ['witch.no_save', 'witch.no_poison', 'witch.save', 'witch.poison'].includes(clip.type)).map((clip) => clip.text))
    .toEqual(['女巫请闭眼。', '女巫请闭眼。', '女巫请闭眼。', '女巫请闭眼。']);
  expect(script.events).toEqual(source.events);
  expect(() => assertPlayerSources(source, script, clips)).not.toThrow();
  expect(() => assertPlayerSources(source, script, [{ ...choices[0], seat: 9, voiceKey: 'seat-9' }])).toThrow(/wrong actor/);
  const altered = { ...source, chapters: source.chapters.map((chapter) => ({
    ...chapter, entries: chapter.entries.map((entry) => entry.type === 'merchant.gift' ? { ...entry, data: { ...entry.data, target: 8 } } : entry),
  })) };
  expect(completeHosting(altered, altered).chapters.flatMap((chapter) => chapter.entries)
    .find((entry) => entry.sourceSeq === 5 && entry.type === 'hosting.choice')?.text).toBe('我把守护送给11号。');
});

it('完整模型名、票型归一化、席号提及与回放状态兼容新旧导出', async () => {
  expect(formatModelShortName('openai/gpt-6.2-sol')).toBe('openai/gpt-6.2-sol');
  expect(formatModelShortName('https://api.example.com/v1')).toBeNull();
  expect(formatModelShortName('sk-testsecret123456')).toBeNull();
  for (const name of ['Local/My-Model-vNext', 'Qwen&&Gemma', 'gpt-6.2-sol-private-deployment']) expect(formatModelShortName(name)).toBe(name);
  expect(summarizeModelRoster([
    { controller: 'ai', model: 'deepseek-v4-flash-0731' },
    { controller: 'ai', model: 'deepseek-v4.1-flash-1017' },
  ])).toMatchObject({ kind: 'multi-model', models: ['deepseek-v4-flash-0731', 'deepseek-v4.1-flash-1017'], sharedModel: null });
  expect(authorizedSeatModelLabel({ controller: 'ai', adapter: 'mock', model: 'gpt-6.2-sol' }, true)).toBeNull();
  expect(authorizedSeatModelLabel({ controller: 'ai', adapter: 'openai_compatible', model: 'gpt-6.2-sol' }, false)).toBeNull();
  expect(summarizeModelRoster([
    { controller: 'ai', adapter: 'openai_compatible', model: 'qwen4-max-preview' },
    { controller: 'ai', adapter: 'openai_compatible', model: 'qwen4-max-preview' },
  ]).kind).toBe('same-model');

  const vote = normalizeVoteResult({
    kind: 'exile',
    round: 2,
    sheriff: 12,
    rows: [
      { target: 8, weight: 3, voters: [12, 2] },
      { target: 3, weight: 3, voters: [3, 4, 5] },
      { target: 4, weight: 1, voters: [6] },
      { target: 5, weight: 1, voters: [7] },
      { target: 9, weight: 1, voters: [8] },
    ],
    ballots: [{ voter: 12, target: 8, weight: 2 }, { voter: 2, target: 8, weight: 1 }],
    abstain: [10],
    outcome: 'pk',
    conclusion: '8号与3号平票进入PK。',
  });
  expect(vote).toMatchObject({ isRunoff: true, isTie: true, compact: true, abstain: [10] });
  expect(vote.rows.map((r) => r.target)).toEqual([3, 8, 4, 5, 9]);
  expect(vote.rows[1].voters.find((v) => v.seat === 12)).toMatchObject({ isSheriff: true, weight: 2, nonDefaultWeight: true });
  expect(normalizeVoteResult({ conclusion: '旧记录结论。' }).hasDetails).toBe(false);
  expect(normalizeVoteResult({ sheriff: 12, rows: [{ target: 8, weight: 2.5, voters: [12, 2] }] }).rows[0].voters)
    .toEqual([{ seat: 2, weight: null, isSheriff: false, nonDefaultWeight: false }, { seat: 12, weight: null, isSheriff: true, nonDefaultWeight: false }]);

  expect(extractSeatMentions('第2天1.5票，十二号归8，7号称4号和15号是查杀，Seat 11 和 6番', [1, 2, 4, 6, 7, 8, 11, 12]).seats)
    .toEqual([12, 7, 4, 11, 6]);

  const game = new TestGame({ preset: 'classic9', deal: ['werewolf', 'werewolf', 'werewolf', 'seer', 'witch', 'hunter', 'villager', 'villager', 'villager'] });
  const events: GameEvent[] = [
    { seq: 1, day: 1, phase: 'night', type: 'witch.save', audience: [5], text: '女巫救人。', payload: { target: 2 } },
    { seq: 2, day: 1, phase: 'day', type: 'sheriff.elected', audience: 'public', text: '3号当选警长。', payload: { seat: 3 } },
    { seq: 3, day: 1, phase: 'day', type: 'speech', audience: 'public', text: '', payload: { seat: 7, content: '8号是查杀' } },
    { seq: 4, day: 1, phase: 'day', type: 'vote.result', audience: 'public', text: '4号翻牌白痴。', payload: { kind: 'exile', round: 1, sheriff: 3, rows: [], ballots: [], abstain: [], outcome: 'revealed', seat: 4, conclusion: '4号翻牌存活。' } },
    { seq: 5, day: 1, phase: 'day', type: 'idiot.flip', audience: 'public', text: '4号翻牌。', payload: { seat: 4, role: 'idiot', announced: true } },
    { seq: 6, day: 1, phase: 'day', type: 'hunter.shot', audience: 'public', text: '6号开枪带走2号。', payload: { shooter: 6, target: 2, role: 'hunter' } },
  ];
  const pScript = buildVideoScript(projectGod(game.state, events), { roomId: 'r1', status: 'ended', paused: false, viewer: 'host', presetName: '九人', seats: game.state.players.map((p) => ({ seat: p.seat, name: p.name, controller: 'ai', model: 'gpt-6.2-sol' })), publicModelLabels: false });
  expect(pScript.cast.every((c) => c.modelLabel === 'gpt-6.2-sol')).toBe(true);
  const publicRoom: RoomBrief = { roomId: 'r1', status: 'ended', paused: false, viewer: 'host', presetName: '九人', publicModelLabels: true,
    seats: game.state.players.map((p) => ({ seat: p.seat, name: p.name, controller: 'ai', model: 'gpt-6.2-sol', ...(p.seat === 1 ? { modelLabel: 'gpt-6.2-sol' } : {}) })) };
  const publicCast = buildVideoScript(projectGod(game.state, events), publicRoom).cast;
  expect(publicCast.every(c => c.modelLabel === 'gpt-6.2-sol')).toBe(true);
  expect(buildVideoScript(projectGod(game.state, events), { ...publicRoom, publicModelLabels: false }).cast[0].modelLabel).toBe('gpt-6.2-sol');
  const playerState = replay({ ...pScript, perspective: 'player', playerSeat: 7, cast: pScript.cast.map((c) => c.seat === 7 ? c : { ...c, role: 'unknown' }), publicRoles: game.state.rules.roles, events: pScript.events.filter((e) => e.audience === 'public') } as any, 6);
  expect(playerState.sheriff).toBe(3);
  expect(playerState.revealed.get(4)).toBe('idiot');
  expect(playerState.revealed.get(6)).toBe('hunter');
  expect(playerState.revealed.has(8)).toBe(false);
  expect(playerState.resources.witch.known).toBe(false);
  expect(playerState.warReport.filter((w) => w.type === 'idiot.flip')).toHaveLength(0);

  const meta = publicationMetadata({ seats: [{ seat: 1, controller: 'ai', adapter: 'mock', model: 'ignored' }] }, { roomId: 'r1', ruleCard: '规则', cast: [{ seat: 1, name: '1号', role: 'villager', roleName: '平民', factionName: '好人', voiceKey: 'seat-1' }] });
  expect(meta.seats[0].model).toBeNull();
  expect(withPublicationDetails('# 标题\nx\n# 简介\ny', meta)).toContain('未记录');

  const configuredRoom = { seats: [{ seat: 1, controller: 'ai', model: 'openai/gpt-6.2-sol' }] };
  const bareCast = [{ seat: 1, name: '1号', role: 'villager', roleName: '平民', factionName: '好人', voiceKey: 'seat-1' }];
  const baseMetadata = { roomId: 'r1', ruleCard: '规则', cast: bareCast };
  expect(publicationMetadata(configuredRoom, { ...baseMetadata, perspective: 'player', version: 1 }).seats[0].model).toBe('openai/gpt-6.2-sol');
  expect(publicationMetadata(configuredRoom, { ...baseMetadata, perspective: 'player', version: 2, publicModelLabels: true }).seats[0].model).toBe('openai/gpt-6.2-sol');
  expect(publicationMetadata(configuredRoom, { ...baseMetadata, perspective: 'god', version: 2, publicModelLabels: false }).seats[0].model).toBe('openai/gpt-6.2-sol');
  expect(publicationMetadata(configuredRoom, { ...baseMetadata, perspective: 'god', version: 1 }).seats[0].model).toBe('openai/gpt-6.2-sol');
  const permitted = { ...baseMetadata, perspective: 'player', version: 2, publicModelLabels: true, cast: [{ ...bareCast[0], controller: 'ai', modelLabel: 'gpt-6.2-astra' }] };
  expect(publicationMetadata(configuredRoom, permitted).seats[0].model).toBe('gpt-6.2-astra');
  expect(publicationMetadata(configuredRoom, { ...permitted, publicModelLabels: false }).seats[0].model).toBe('gpt-6.2-astra');
  expect(publicationMetadata(configuredRoom, { ...permitted, perspective: 'god', publicModelLabels: false }).seats[0].model).toBe('gpt-6.2-astra');
  expect(publicationMetadata(configuredRoom, { ...permitted, cast: [{ ...permitted.cast[0], modelLabel: 'Customer/Custom' }] }).seats[0].model).toBe('Customer/Custom');

  const facts: Fact[] = [
    { sourceSeq: 1, day: 1, phase: 'night', type: 'witch.poison', audience: [5], spoken: true, text: '女巫私有毒药', data: { target: 2 } },
    { sourceSeq: 2, day: 1, phase: 'night', type: 'awakened.mimic', audience: [6], spoken: true, text: '隐狼私有模仿', data: { target: 3, role: 'seer' } },
    { sourceSeq: 3, day: 1, phase: 'day', type: 'speech', audience: 'public', spoken: true, text: '', data: { seat: 7, content: '3号是查杀' } },
  ];
  const visible = deriveWarReportAndResources(facts, { perspective: 'player', playerSeat: 7, castRoles: [{ seat: 7, role: 'villager' }], publicRoles: ['witch', 'awakened_wolf'], validSeats: [3, 7] });
  expect(visible.warReport).toEqual([]); expect(visible.quotes).toHaveLength(1); expect(visible.resources.witch.known).toBe(false);
  expect(visible.resources.firstRoleTriggers.has('awakened_wolf')).toBe(false);
  expect(JSON.stringify(visible)).not.toMatch(/女巫私有毒药|隐狼私有模仿/);

  const tmp = mkdtempSync(join(process.cwd(), 'data', 'test-tmp-'));
  try {
    mkdirSync(join(tmp, 'rooms'), { recursive: true });
    mkdirSync(join(tmp, 'exports'), { recursive: true });
    const rec = { id: 'v1room', status: 'ended', paused: false, avatarStyle: 'storybook', createdAt: 1, hostToken: 'h', spectatorToken: 's', seatTokens: [], presetId: 'classic9', ruleValues: {}, humanTimeoutSec: 90, aiPacingMs: 1200, seats: game.state.players.map((p) => ({ seat: p.seat, name: p.name, controller: 'ai', adapter: 'mock', baseUrl: '', model: '', apiKeyEnc: null, apiKeyMask: null, temperature: 0.7, style: 'calm', persona: '', toolMode: 'tools', timeoutSec: 90 })), seed: null, rules: game.state.rules, state: { ...game.state, result: { winner: 'good', winnerName: '好人', reason: 'ok' } }, events, actions: [], deadlines: {} } as any;
    writeFileSync(join(tmp, 'rooms', 'v1room.json'), JSON.stringify(rec));
    const v1 = buildPlayerVideo(rec, 'v1room', 7, { version: 1 });
    rec.seats[0] = { ...rec.seats[0], adapter: 'openai_compatible', model: 'openai/gpt-6.2-sol' };
    rec.seats[1] = { ...rec.seats[1], adapter: 'openai_compatible', model: 'gpt-6.2-sol-customer-secret' };
    rec.publicModelLabels = false;
    const allowedRoster = buildPlayerVideo(rec, 'v1room', 7).cast;
    expect(allowedRoster[0].modelLabel).toBe('openai/gpt-6.2-sol');
    expect(allowedRoster[1].modelLabel).toBe('gpt-6.2-sol-customer-secret');
    const exported = join(tmp, 'exports', 'v1room-player-7-video-script.json');
    writeFileSync(join(tmp, 'rooms', 'v1room.json'), JSON.stringify(rec));
    const current = buildPlayerVideo(rec, 'v1room', 7);
    writeFileSync(exported, JSON.stringify({ ...current, publicModelLabels: false, cast: current.cast.map(({ modelLabel, ...seat }) => seat) }));
    expect((await loadScript({ roomId: 'v1room', dataDir: tmp, playerSeat: 7 })).cast[0].modelLabel).toBe(rec.seats[0].model);
    writeFileSync(exported, JSON.stringify(v1));
    await expect(loadScript({ roomId: 'v1room', dataDir: tmp, playerSeat: 7 })).resolves.toMatchObject({ version: 1, playerSeat: 7 });
    writeFileSync(join(tmp, 'exports', 'v1room-player-7-video-script.json'), JSON.stringify({ ...v1, cast: v1.cast.map((c) => ({ ...c, role: 'seer' })) }));
    await expect(loadScript({ roomId: 'v1room', dataDir: tmp, playerSeat: 7 })).rejects.toThrow();
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
