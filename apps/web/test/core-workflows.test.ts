import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { projectGod } from '../../../packages/engine/src/index';
import { DEAL12, TestGame } from '../../../packages/engine/test/harness';
import { mockAdapter } from '../../../packages/llm/src/index';
import { MemoryStore, RoomManager, SecretBox } from '../../../packages/session/src/index';
import { seatIdentity } from '../src/game-ui';
import { ToolForm } from '../src/components/TaskPanel';
import { I18nProvider } from '../src/i18n';
import type { GameEvent, RoomBrief } from '@werewolf/protocol';
import { VoteChart } from '../src/components/VoteChart';
import { EventLog } from '../src/components/EventLog';
import { SeatInspector, SeatRing } from '../src/components/SeatRing';
import { IdentityCard } from '../src/components/Cards';
import { SkillAnimation } from '../src/components/SkillAnimation';
import type { SkillEffectKind } from '../../../packages/protocol/src/skill-effects';
import { relicPosition } from '../src/relic-sprite';
import { lobbyPhase } from '../src/lobby-phase';
import { SpeechPlaybackController } from '../src/speech-playback';
import type { SpeechOutputEvents } from '../src/speech-output';
import { GodPanel } from '../src/components/GodPanel';
import { skillEffectForEvent } from '../../../packages/protocol/src/skill-effects';
import { replay as replayVideo } from '../../../scripts/video/replay';
import { buildHostedVideoScript } from '../src/video';

beforeEach(() => vi.stubGlobal('localStorage', { getItem: () => 'zh-CN' }));
afterEach(() => vi.unstubAllGlobals());

it('房主身份表、头像和座位详情显示实际模型名，非房主视图不包含私有模型名', async () => {
  const manager = new RoomManager({ store: new MemoryStore(), secrets: SecretBox.ephemeral(), tickMs: 0, adapters: { openai_compatible: mockAdapter } });
  try {
    const { roomId, hostToken } = manager.createRoom();
    const model = 'MyGateway/Qwen4-35B-A3B';
    const { tokens } = manager.updateSetup(roomId, hostToken, { aiPacingMs: 3000, seats: [
      { seat: 1, controller: 'human', adapter: 'openai_compatible', model: 'hidden-human-config' },
      { seat: 2, adapter: 'mock', model: 'hidden-mock-config' },
      { seat: 3, adapter: 'openai_compatible', baseUrl: 'https://api.openai.com/v1', model, apiProtocol: 'responses' },
    ] });
    manager.participate(roomId, tokens.seats[0].token, { ready: true });
    manager.start(roomId, hostToken);
    manager.control(roomId, hostToken, 'pause');
    const { room, projection } = manager.view(roomId, hostToken);
    if (!projection || !('god' in projection)) throw new Error('房主应取得对局投影');
    const html = renderToStaticMarkup(createElement(I18nProvider, null, createElement(GodPanel, { room, projection, catalog: null })));
    expect(html).toContain('<th>座位</th><th>模型</th><th>身份</th>');
    const rows = html.split('<tbody>')[1].split('</tr>');
    expect(rows[0]).toContain('</td><td class="muted">真人</td>');
    expect(rows[1]).toContain('</td><td class="muted">模拟玩家</td>');
    expect(rows[2]).toContain(`</td><td class="muted">${model}</td>`);
    expect(html).not.toContain('hidden-');
    const ring = renderToStaticMarkup(createElement(I18nProvider, null, createElement(SeatRing, { room, projection, catalog: null, effectScope: 'labels' })));
    expect(ring).toContain(`class="seat-control" title="${model}">${model}</span>`);
    const detail = renderToStaticMarkup(createElement(I18nProvider, null, createElement(SeatInspector, { room, selected: projection.seats[2], onClose() {} })));
    expect(detail).toContain(` · ${model}</span>`);
    for (const token of [tokens.spectator, ...tokens.seats.slice(0, 3).map((entry) => entry.token)]) {
      expect(manager.view(roomId, token).room.seats.every((seat) => !Object.hasOwn(seat, 'model'))).toBe(true);
    }
  } finally {
    manager.dispose();
    await manager.whenDisposed();
  }
});

function identityFixture(viewer: 'seat' | 'spectator' = 'spectator') {
  const game = new TestGame({ deal: DEAL12, values: { 'sheriff.enabled': false } });
  game.night({ kill: null, inspect: 8 });
  const spectator = game.spectator(), seer = game.view(5), god = projectGod(game.state, game.events);
  const room: RoomBrief = { roomId: 'test', viewer, status: 'running', paused: false, presetName: '', seats: spectator.seats.map(({ seat, name }) => ({ seat, name, controller: 'human' })) };
  return { spectator, seer, god, room };
}

it('页面按角色视角展示身份，并按房间语言展示可选行动', () => {
  const { seer, spectator, god } = identityFixture();
  expect(seatIdentity(seer, seer.seats[7], god.god.roles)).toMatchObject({ name: '好人', source: 'inspection' });
  expect(seatIdentity(seer, seer.seats[5], god.god.roles)).toEqual({});
  expect(spectator.seats.every((seat) => !seatIdentity(spectator, seat, god.god.roles).name)).toBe(true);
  vi.stubGlobal('localStorage', { getItem: () => 'ja' });
  const tool = { name: 'choose', title: 'Choose target', description: '', params: [{ name: 'target', label: 'Target', kind: 'seat' as const, options: [1, 2], nullable: true }] };
  const html = renderToStaticMarkup(createElement(I18nProvider, null, createElement(ToolForm, { tool, busy: true, locale: 'en', onSubmit: () => {} })));
  expect(html).toContain('Player 1');
  expect(html).toContain('送信中');
});

it.each(['shoot', 'hold', 'hold-revealed', 'explode'])('狼王 %s 的亮牌及出局按实际事件进入座位牌和回放', (outcome) => {
  const deal = ['miracle_merchant', 'wolf_king', 'werewolf', 'villager', 'villager', 'villager'];
  const game = new TestGame({ preset: 'merchant12', deal, toolsetVersion: 2, values: {
    'sheriff.enabled': false, 'hunter.declineReveals': outcome === 'hold-revealed',
  } });
  game.ok(1, 'merchant_gift_inspect', { targetSeat: 4 });
  game.untilTool('lucky_inspect');
  game.ok(4, 'lucky_inspect', { targetSeat: 3 });
  if (outcome === 'explode') {
    game.until((g) => !!g.pending?.speechWindow);
    game.ok(2, 'wolf_explode');
  } else {
    game.untilTool('vote');
    for (const seat of game.waiting()) game.ok(seat, 'vote', { targetSeat: 2 });
    if (outcome === 'shoot') game.ok(2, 'wolf_king_shoot', { targetSeat: 5 });
    else game.ok(2, 'wolf_king_hold_fire');
  }
  const role = outcome === 'hold' ? undefined : 'wolf_king';
  for (const view of [game.view(4), game.spectator()]) {
    expect(seatIdentity(view, view.seats[1]).role).toBe(role);
  }
  const god = projectGod(game.state, game.events);
  const room: RoomBrief = { roomId: 'merchant', viewer: 'host', status: 'running', paused: false,
    presetName: god.presetName, seats: god.seats.map(({ seat, name }) => ({ seat, name, controller: 'human' })) };
  expect(() => buildHostedVideoScript(god, { ...room, viewer: 'spectator' })).toThrow();
  const script = buildHostedVideoScript(god, room);
  const night = script.chapters.find((chapter) => chapter.phase === 'night')!;
  expect(night.entries.find((entry) => entry.type === 'merchant.gift')).toMatchObject({ visibility: 'private',
    data: { target: 4, skill: 'seer', round: { roundKind: 'merchant', actionKind: 'gift', actorSeatId: 1, targetSeatId: 4 } } });
  expect(night.entries.find((entry) => entry.type === 'lucky.inspect')).toMatchObject({ visibility: 'private',
    data: { round: { roundKind: 'lucky', roundId: 'night-1-lucky-4', actorSeatId: 4, targetSeatId: 3 } } });
  expect(script.events.find((event) => event.type === 'merchant.gift.received')?.data).toEqual({ skill: 'seer', activeFromNight: 1 });
  const publicTape = { ...script, perspective: 'public', events: script.events.filter((event) => event.audience === 'public') };
  const terminalEvent = publicTape.events.find((event) => outcome === 'explode' ? event.type === 'explode'
    : outcome === 'shoot' ? event.type === 'wolf_king.shot' : event.type === 'wolf_king.decline');
  const state = replayVideo(publicTape, terminalEvent?.sourceSeq ?? Infinity);
  expect(state.revealed.get(2)).toBe(role);
  if (terminalEvent) expect(replayVideo(publicTape, terminalEvent.sourceSeq - 1).revealed.has(2)).toBe(false);
  if (outcome === 'shoot') {
    expect(state.alive.has(5)).toBe(false);
    expect(state.deaths.get(5)).toEqual(['shot']);
    const shot = game.events.find((event) => event.type === 'wolf_king.shot')!;
    expect(skillEffectForEvent(shot, { kind: 'spectator' }, shot.seq)).toMatchObject({ target: 5, kind: 'shot' });
  }
});


it('米勒山谷的公开亮牌从对应的死讯与放逐公告开始', () => {
  const deal = ['werewolf', 'werewolf', 'seer', ...Array<string>(5).fill('villager')];
  const game = new TestGame({ preset: 'miller8', deal });
  game.night({ inspect: 6, kill: 4 });
  game.toVote();
  game.vote({ 1: 5, 2: 5 });
  const god = projectGod(game.state, game.events);
  const script = buildHostedVideoScript(god, { roomId: 'miller', viewer: 'host', status: 'running', paused: false,
    presetName: god.presetName, seats: god.seats.map(({ seat, name }) => ({ seat, name, controller: 'human' })) });
  const publicTape = { ...script, perspective: 'public', events: script.events.filter((event) => event.audience === 'public') };
  for (const [type, seat] of [['dawn', 4], ['vote.result', 5]] as const) {
    const event = publicTape.events.find((fact) => fact.type === type)!;
    const viewer = game.spectator();
    expect(seatIdentity(viewer, viewer.seats[seat - 1]).role).toBe('villager');
    expect(replayVideo(publicTape, event.sourceSeq - 1).revealed.has(seat)).toBe(false);
    expect(replayVideo(publicTape, event.sourceSeq).revealed.get(seat)).toBe('villager');
  }
});

it('三种视角仅高亮实际朗读的记录，停止后不保留高亮', () => {
  const events: GameEvent[] = [1, 2].map((seq) => ({ seq, day: 1, phase: 'day', type: 'speech', audience: 'public', text: `发言${seq}`, payload: { seat: seq, content: `发言${seq}` } }));
  for (const mode of ['god', 'seat', 'spectator'] as const) {
    const render = (playingSeq?: number) => renderToStaticMarkup(createElement(I18nProvider, null, createElement(EventLog, { events, seats: [], mode, locale: 'zh-CN', onRead: vi.fn(), playingSeq })));
    expect(render()).not.toContain('is-playing');
    expect(render(1).match(/is-playing/g)).toHaveLength(1);
    expect(render(1).match(/ghost speech-read/g)).toHaveLength(1);
    expect(render(1).match(/正在朗读/g)).toHaveLength(1);
    expect(render(99)).not.toContain('is-playing');
  }
});

it('票型展示使用当轮票重，旧记录缺明细时保留结论', () => {
  const event = { seq: 1, day: 1, phase: 'day', type: 'vote.result', audience: 'public', text: '旧记录结论', payload: {} } as GameEvent;
  expect(renderToStaticMarkup(createElement(VoteChart, { event }))).toContain('旧记录结论');
  const vote = { ...event, payload: { kind: 'exile', round: 2, sheriff: 2, rows: [{ target: 3, weight: 3, voters: [1, 2] }], ballots: [{ voter: 1, weight: 1 }, { voter: 2, weight: 2 }], abstain: [4] } };
  const html = renderToStaticMarkup(createElement(VoteChart, { event: vote }));
  expect(html).toContain('放逐 PK 投票');
  expect(html).toContain('×2');
  expect(html).toContain('弃票：4号');
});


it('大厅与筹备默认白天，保留明确选择的夜景', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  expect(lobbyPhase()).toBe('day');
  vi.stubGlobal('localStorage', { getItem: () => 'night' });
  expect(lobbyPhase()).toBe('night');
  vi.stubGlobal('localStorage', { getItem: () => { throw Error('unavailable'); } });
  expect(lobbyPhase()).toBe('day');
});


it('跳过播放项后沿队列继续，旧音频的延迟回调不会跳过下一条', () => {
  const callbacks: SpeechOutputEvents[] = [];
  const played: number[] = [];
  const player = new SpeechPlaybackController(() => {});
  player.setSource(() => ({ play: async (item, _rate, events) => { played.push(item.seq); callbacks.push(events); }, stop: () => {}, pause: () => {}, resume: async () => {}, setRate: () => {} }));
  const first = { seq: 1, seat: 1, text: '第一条' }, second = { seq: 2, seat: 2, text: '第二条' };
  player.sync([first]); player.start([first]); player.sync([first, second]);
  expect(player.snapshot().playing).toBe(false);
  callbacks[0].ready();
  expect(player.snapshot().playing).toBe(true);
  player.skip();
  expect(played).toEqual([1, 2]);
  callbacks[0].ended();
  expect(player.snapshot().current?.seq).toBe(2);
  expect(player.snapshot().playing).toBe(false);
  callbacks[1].ready();
  player.setDecision({ id: 'turn' });
  expect(player.snapshot().playing).toBe(false);
  player.stop();
  expect(player.snapshot().current).toBeNull();
  player.dispose();
});


it('夜间阶段公告作为同一阶段的标题，不额外重复为一条卡片', () => {
  const events: GameEvent[] = [
    { seq: 1, day: 1, phase: 'night', type: 'notice', audience: 'public', text: '已进入夜晚', payload: {} },
    { seq: 2, day: 1, phase: 'night', type: 'phase', audience: 'public', text: '第1夜，天黑请闭眼。', payload: { phase: 'night' } },
  ];
  const html = renderToStaticMarkup(createElement(I18nProvider, null, createElement(EventLog, { events, seats: [], mode: 'spectator', locale: 'zh-CN' })));
  expect(html.match(/第1夜，天黑请闭眼。/g)).toHaveLength(1);
  expect(html).toContain('已进入夜晚');
  expect(html.match(/class="log-divider night"/g)).toHaveLength(1);
});


it('三视角只在具体身份获准时显示头像身份牌，公开揭示后才出现', () => {
  expect(relicPosition(0, 4, 3)).toBe('0% 0%');
  expect(relicPosition(11, 4, 3)).toBe('100% 100%');
  const { spectator, seer, god, room } = identityFixture();
  const render = (projection: typeof spectator) => renderToStaticMarkup(createElement(I18nProvider, null, createElement(SeatRing, { projection, room, roles: god.god.roles, catalog: null, effectScope: 'test' })));
  const speech: GameEvent = { seq: 9998, day: 1, phase: 'day', type: 'speech', audience: 'public', text: '请听2号和8号说完。', payload: { seat: 3, content: '请听2号和8号说完。' } };
  const publicHtml = render({ ...spectator, events: [...spectator.events, speech] });
  expect(publicHtml).not.toMatch(/role-relic|身份隐藏|table-caption|\bmentioned\b|请听2号和8号说完/);
  expect(publicHtml).toContain('class="day-label"');
  expect(publicHtml.match(/class="seat-number"/g)).toHaveLength(12);
  const seerHtml = render(seer);
  expect(seerHtml.match(/class="role-relic-art"/g)).toHaveLength(1);
  expect(seerHtml).toContain('background-position:100% 0%');
  expect(seerHtml).not.toContain('好人'); // Alignment-only inspection is not a role.
  expect(render(god).match(/class="role-relic-art"/g)).toHaveLength(12);

  const revealed = { ...spectator, seats: spectator.seats.map((s) => s.seat === 8 ? { ...s, revealedRole: 'idiot', revealedRoleName: '白痴' } : s), events: [...spectator.events, { seq: 9999, day: 1, phase: 'day' as const, type: 'idiot.flip', audience: 'public' as const, text: '8号翻牌', payload: { seat: 8 } }] };
  const revealedHtml = render(revealed);
  expect(revealedHtml.match(/class="role-relic-art"/g)).toHaveLength(1);
  expect(revealedHtml).toContain('白痴');
});

it('席位详情和旧数据未知身份不生成图标、标签或隐藏身份提示', () => {
  const { seer, god, room } = identityFixture('seat');
  const selected = seer.seats[7];
  const detail = (identity: ReturnType<typeof seatIdentity>) => renderToStaticMarkup(createElement(I18nProvider, null, createElement(SeatInspector, { selected, identity, room, locale: 'zh-CN', onClose: () => {} })));
  for (const identity of [{}, seatIdentity(seer, selected), { role: 'unknown', name: '身份隐藏' }]) {
    const html = detail(identity);
    expect(html).toContain(selected.name);
    expect(html).not.toContain('身份隐藏');
    expect(html).not.toContain('好人');
    expect(html.match(/<svg/g)).toHaveLength(1); // only the close control
  }
  const known = detail({ role: 'idiot', name: '白痴', source: 'public' });
  expect(known).toContain('白痴');
  expect(known.match(/<svg/g)).toHaveLength(2);
  const unknownMe = { ...seer.me!, role: 'unknown', roleName: '身份隐藏' };
  expect(renderToStaticMarkup(createElement(IdentityCard, { me: unknownMe, catalog: null }))).toBe('');
  const unknownGod = { ...god, god: { ...god.god, roles: god.god.roles.map((role, index) => index === 0 ? { ...role, role: 'unknown', roleName: '身份隐藏', factionName: '未知阵营' } : role) } };
  const godHtml = renderToStaticMarkup(createElement(I18nProvider, null, createElement(GodPanel, { projection: unknownGod, room, catalog: null })));
  expect(godHtml).not.toContain('身份隐藏');
  expect(godHtml).not.toContain('未知阵营');
});


it('九类技能使用各自的图格，减少动态时仍显示静态素材', () => {
  const kinds: SkillEffectKind[] = ['guard', 'inspect', 'poison', 'shot', 'wolf', 'mimic', 'heal', 'gift', 'badge'];
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
  kinds.forEach((kind, index) => {
    const html = renderToStaticMarkup(createElement(SkillAnimation, { kind, mobileMirror: true }));
    // Guard holds its 100 ms impact cel from the 3×2 sheet and the portrait edge; the rest keep one cell of the 3×3 sheets.
    expect(html).toContain(`background-position:${kind === 'guard' ? relicPosition(1, 3, 2) : relicPosition(index, 3, 3)}`);
    expect(html).toContain('visibility:visible');
    expect(html.includes('skill-guard-motion mobile-mirrored')).toBe(kind === 'guard');
    expect(html.includes('<svg')).toBe(kind === 'guard');
  });
});
