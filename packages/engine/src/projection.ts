import { gameText, localizeTool } from '@werewolf/protocol';
import type { GameEvent, GodProjection, MeInfo, Projection, Seat, SeatInfo, Viewer } from '@werewolf/protocol';
import { Ctx } from './context';
import { effectiveFaction } from './flow/win';
import { getRole, interruptsIn } from './registry';
import { buildRuleCard } from './rulecard';
import { categoryName, factionName, seatLabel } from './text';
import type { GameState } from './types';
import { migrateGameState, UnsupportedRoleDataVersion } from './role-data';
import { getAbility } from './abilities';
import { seatTasksComplete } from './participation';
import { interruptTool } from './tools';

const visibleTo = (seat: Seat) => (e: GameEvent) =>
  e.audience === 'public' || (Array.isArray(e.audience) && e.audience.includes(seat));

/** 按视角重新编号：保留全局序号会让人从序号空档数出隐藏事件的条数。 */
const renumber = (events: GameEvent[]) => events.map((e, i) => ({ ...e, seq: i + 1 }));

function seatsInfo(state: GameState, publicActor: Seat | undefined): SeatInfo[] {
  const showRoles = !!state.result && state.result.reveal !== false;
  return state.players.map((p) => {
    const info: SeatInfo = { seat: p.seat, name: p.name, alive: p.alive, sheriff: state.sheriff === p.seat };
    if (p.revealed || showRoles) {
      info.revealedRole = showRoles ? p.role : (p.revealedAs ?? p.role);
      info.revealedRoleName = gameText(state.rules.locale, getRole(info.revealedRole).name);
    }
    if (publicActor === p.seat) info.active = true;
    return info;
  });
}

/** 出局公告和下一条公开事实之间，旁观者不能从遗言、警徽或私下询问的先后辨认狼王。 */
function publicTurn(state: GameState, events: GameEvent[], viewer: Viewer) {
  const pending = state.pending;
  if (pending && viewer.kind !== 'god' && state.rules.roles.includes('wolf_king') &&
      !(viewer.kind === 'seat' && pending.actors.includes(viewer.seat))) {
    const last = events.findLast((event) => event.audience === 'public');
    const deathAnnounced = last && (last.type === 'exile' || last.type === 'explode' || last.type === 'hunter.shot' ||
      (last.type === 'dawn' && Array.isArray(last.payload.deaths) && last.payload.deaths.length > 0));
    if (deathAnnounced && !state.players.some((p) => p.revealed && (p.revealedAs ?? p.role) === 'wolf_king')) {
      return { stage: gameText(state.rules.locale, '法官结算中'), actor: undefined };
    }
  }
  return { stage: pending?.publicStage ?? state.stage, actor: pending?.publicActor };
}

function base(state: GameState, events: GameEvent[], viewer: Viewer): Projection {
  const turn = publicTurn(state, events, viewer);
  return {
    viewer,
    locale: state.rules.locale ?? 'zh-CN',
    gameId: state.id,
    version: viewer.kind === 'god' ? state.seq : events.length,
    status: state.result ? 'ended' : 'running',
    day: state.day,
    phase: state.phase,
    stage: turn.stage,
    presetName: state.rules.presetName,
    ruleCard: buildRuleCard(state.rules),
    seats: seatsInfo(state, turn.actor),
    events,
    task: null,
    interrupts: [],
    ...(state.result ? { result: state.result } : {}),
  };
}

/** 身份附录：座位号、身份、该身份的私密记录、当前合法工具。只读取该座位有权知道的信息。 */
export function buildAppendix(state: GameState, seat: Seat): string {
  try { state = migrateGameState(state); }
  catch (error) {
    if (!(error instanceof UnsupportedRoleDataVersion)) throw error;
    return gameText(state.rules.locale, '此存档包含当前引擎不支持的私有数据版本；保留原记录，仅可查看历史。');
  }
  const ctx = new Ctx(state);
  const p = ctx.player(seat);
  const mod = ctx.roleOf(seat);
  const lines = [
    gameText(state.rules.locale, "你是 {0}号{1}，身份：{2}（{3} · {4}）。", seat, p.name === `${seat}号` ? '' : `「${p.name}」`, gameText(state.rules.locale, mod.name), factionName(mod.faction, state.rules.locale), categoryName(mod.category, state.rules.locale)),
    gameText(state.rules.locale, "技能：{0}", gameText(state.rules.locale, mod.summary)),
    ...(mod.appendix?.(ctx, seat) ?? []),
  ];
  const lovers = state.lovers;
  if (lovers?.seats.includes(seat)) {
    const [first, second] = lovers.seats;
    lines.push(gameText(state.rules.locale, '你的情侣是{0}；{1}。', seatLabel(seat === first ? second : first, state.rules.locale),
      lovers.isThirdParty ? gameText(state.rules.locale, '你们组成第三方阵营') : gameText(state.rules.locale, '你们不组成第三方阵营')));
  }
  for (const instance of p.abilities ?? []) {
    for (const line of getAbility(instance.definition).appendix?.(ctx, seat, instance) ?? []) if (!lines.includes(line)) lines.push(line);
  }
  if (state.sheriff === seat) lines.push(gameText(state.rules.locale, "你是警长：放逐投票记 1.5 票，白天由你选择发言方向并最后发言。"));
  if (!p.alive) lines.push(gameText(state.rules.locale, "你已出局。除了法官单独询问的出局职责（遗言、开枪、警徽），你只接收公开信息。"));
  return lines.join('\n');
}

function knownRelationships(state: GameState, seat: Seat): NonNullable<MeInfo['knownRelationships']> {
  const facts: NonNullable<MeInfo['knownRelationships']> = [];
  const lovers = state.lovers;
  if (lovers) {
    const [firstSeat, secondSeat] = lovers.seats;
    if (seat === lovers.cupid) {
      facts.push({ kind: 'cupid', firstSeat, secondSeat, isThirdParty: lovers.isThirdParty });
    }
    if (seat === firstSeat || seat === secondSeat) {
      facts.push({ kind: 'lover', partner: seat === firstSeat ? secondSeat : firstSeat, isThirdParty: lovers.isThirdParty });
    }
  }
  if (state.admirer?.seat === seat) {
    facts.push({ kind: 'admirer', target: state.admirer.target });
  }
  return facts;
}

export function projectSeat(state: GameState, events: GameEvent[], seat: Seat): Projection {
  let dataReadable = true;
  try { state = migrateGameState(state); }
  catch (error) {
    if (!(error instanceof UnsupportedRoleDataVersion)) throw error;
    dataReadable = false;
  }
  const ctx = new Ctx(state);
  const p = ctx.player(seat);
  const mod = ctx.roleOf(seat);
  const proj = base(state, renumber(events.filter(visibleTo(seat))), { kind: 'seat', seat });
  const teammates =
    mod.wolfTeam && ctx.opt<boolean>('wolf.knowTeammates') ? ctx.wolfTeam(false).filter((x) => x !== seat) : undefined;
  const knowledge = dataReadable ? mod.knowledge?.(ctx, seat) ?? [] : [];
  const relationships = dataReadable ? knownRelationships(state, seat) : [];
  const abilityKnowledge = dataReadable ? (p.abilities ?? []).flatMap((a) => getAbility(a.definition).knowledge?.(ctx, seat, a) ?? []) : [];
  // 仅消费公开决斗结果，不从终局复盘推导其他身份。
  const publicAlignments = events.flatMap((event) => {
    if (event.audience !== 'public' || (event.type !== 'knight.duel.wolf' && event.type !== 'knight.duel.good')) return [];
    const target = event.payload.target;
    const alignment = event.payload.alignment;
    if (typeof target !== 'number' || (alignment !== 'good' && alignment !== 'wolf')) return [];
    return [{ seat: target, kind: 'alignment' as const, alignment: alignment as 'good' | 'wolf', source: 'public' as const }];
  });
  proj.me = {
    seat,
    name: p.name,
    role: p.role,
    roleName: gameText(state.rules.locale, mod.name),
    faction: mod.faction,
    factionName: factionName(mod.faction, state.rules.locale),
    alive: p.alive,
    ...(dataReadable ? { canStop: seatTasksComplete(state, seat) } : {}),
    ...(teammates ? { teammates } : {}),
    ...(relationships.length ? { knownRelationships: relationships } : {}),
    knownIdentities: [
      ...(teammates ?? []).map((teammate) => ({ seat: teammate, kind: 'alignment' as const, alignment: 'wolf' as const, source: 'teammate' as const })),
      ...knowledge,
      ...abilityKnowledge.filter((fact) => !knowledge.some((known) => JSON.stringify(known) === JSON.stringify(fact))),
      ...publicAlignments.filter((fact) => ![...knowledge, ...abilityKnowledge].some((known) => known.seat === fact.seat && known.kind === 'role')),
    ],
    appendix: buildAppendix(state, seat),
  };
  if (dataReadable && state.result && state.result.reveal !== false && state.result.winner !== 'draw'
      && (state.lovers || state.admirer)) {
    const faction = effectiveFaction(ctx, seat);
    proj.me.personalResult = {
      factionName: factionName(faction, state.rules.locale),
      won: faction === state.result.winner,
    };
  }
  const d = state.pending;
  if (dataReadable && d && d.actors.includes(seat)) {
    proj.task = {
      decisionId: d.id,
      title: d.title,
      prompt: d.prompts[seat],
      tools: d.tools[seat],
      simultaneous: d.simultaneous,
      submitted: !!d.submissions[seat],
      ...(d.acks[seat] ? { submittedText: d.acks[seat] } : {}),
    };
  }
  if (dataReadable && !state.result) {
    const taskTools = new Set(proj.task && !proj.task.submitted ? proj.task.tools.map((t) => t.name) : []);
    proj.interrupts = interruptsIn(state.rules)
      .filter((i) => !taskTools.has(i.tool) && i.available(ctx, seat))
      .flatMap((i) => {
        const tool = interruptTool(ctx, i, seat);
        return tool ? [localizeTool(tool, state.rules.locale)] : [];
      });
    if (proj.interrupts.length && d) proj.actionWindowId = d.id;
  }
  return proj;
}

export function projectSpectator(state: GameState, events: GameEvent[]): Projection {
  return base(state, renumber(events.filter((e) => e.audience === 'public')), { kind: 'spectator' });
}

export function projectGod(state: GameState, events: GameEvent[]): GodProjection {
  const proj = base(state, events, { kind: 'god' }) as GodProjection;
  const d = state.pending;
  proj.god = {
    seed: state.seed,
    roles: state.players.map((p) => {
      const mod = getRole(p.role);
      return { seat: p.seat, role: p.role, roleName: gameText(state.rules.locale, mod.name), factionName: factionName(mod.faction, state.rules.locale), alive: p.alive };
    }),
    pending: d
      ? {
          decisionId: d.id,
          title: d.title,
          actors: d.actors.map((s) => ({ seat: s, submitted: !!d.submissions[s], tools: d.tools[s].map((t) => t.name) })),
        }
      : null,
  };
  return proj;
}
