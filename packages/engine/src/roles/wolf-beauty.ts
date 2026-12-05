import { notifyNightBlocked } from '../night-block';
import { gameText } from '@werewolf/protocol';
import type { Seat, ToolSpec } from '@werewolf/protocol';
import type { Ctx } from '../context';
import { roleData } from '../role-data';
import { seatLabel } from '../text';
import { seatParam } from '../tools';
import type { RoleModule } from '../types';
import { evaluateWin } from '../flow/win';
import { werewolf } from './werewolf';

export function wolfBeautyCharmTool(targets: Seat[], locale?: string): ToolSpec {
  return {
    name: 'wolf_beauty_charm',
    title: gameText(locale, '魅惑'),
    description: gameText(locale, '选择一名其他存活玩家魅惑。'),
    params: [seatParam('target', gameText(locale, '魅惑目标'), targets)],
  };
}

/** 在公布夜间死讯前处理魅惑，保留此前独立成立的死因和胜负。 */
export function applyWolfBeautyPoisonCharm(ctx: Ctx, deaths: Map<Seat, Set<string>>): boolean {
  if (!ctx.rules.values['wolf_beauty.poisonCharm']) return false;
  const beauty = ctx.seatsOf('wolf_beauty')[0];
  if (beauty === undefined || !deaths.get(beauty)?.has('poison')) return false;
  const charm = roleData(ctx.player(beauty), 'wolf_beauty').charmed;
  if (charm?.night !== ctx.state.day || !ctx.isAlive(charm.target) || deaths.has(charm.target) || evaluateWin(ctx, deaths)) return false;

  deaths.set(charm.target, new Set(['charm']));
  const text = gameText(ctx.rules.locale, '狼美人（{0}）被毒，连带{1}殉情出局。', seatLabel(beauty, ctx.rules.locale), seatLabel(charm.target, ctx.rules.locale));
  ctx.state.night!.lines.push(text);
  ctx.god('wolf_beauty.poison_charm', text, { actor: beauty, target: charm.target });
  return true;
}

export const wolfBeauty: RoleModule = {
  id: 'wolf_beauty',
  name: '狼美人',
  faction: 'wolf',
  category: 'wolf',
  maxPerGame: 1,
  inspectAs: 'wolf',
  wolfTeam: true,
  canExplode: false,
  summary: '参与狼队行动，每夜魅惑一名其他玩家。出局时可能连带目标殉情，不能自爆。',
  options: [
    { key: 'wolf_beauty.poisonCharm', group: '狼美人', label: '狼美人被毒时触发殉情', type: 'boolean', default: false, editable: false, optionalInLegacy: true },
    { key: 'wolf_beauty.charmOnHunterShot', group: '狼美人', label: '狼美人被猎人射中时触发殉情', type: 'boolean', default: false, editable: false, optionalInLegacy: true },
    { key: 'wolf_beauty.blockWolfKnife', group: '狼美人', label: '狼刀不能指定狼美人', type: 'boolean', default: false, editable: false, optionalInLegacy: true },
  ],
  nightPhase: { id: 'wolf_beauty', order: 22 },
  nightPhases: [{ id: 'werewolf', order: 20, name: '狼队' }],
  tools(context) {
    const wolfTools = werewolf.tools!(context).filter((tool) =>
      tool.name !== 'wolf_explode' && tool.name !== 'wolf_explode_decision');
    const targets = context.seats.filter((seat) => seat !== context.seat);
    return [...wolfTools, wolfBeautyCharmTool(targets, context.rules.locale)];
  },
  setup(ctx, seats) {
    for (const seat of seats) Object.assign(roleData(ctx.player(seat), 'wolf_beauty'), { charmed: null, history: [] });
    // 其他狼队模块可能已在本次开局发送过名单；不依赖角色注册表的具体组合。
    if (!ctx.events.some((event) => event.type === 'wolf.team')) werewolf.setup?.(ctx, seats);
  },
  nightStart(ctx) {
    for (const seat of ctx.seatsOf('wolf_beauty')) roleData(ctx.player(seat), 'wolf_beauty').charmed = null;
  },
  appendix(ctx, seat) {
    const locale = ctx.rules.locale;
    const history = roleData(ctx.player(seat), 'wolf_beauty').history;
    const records = history.map((entry) => gameText(locale, '第{0}夜 {1}', entry.night, seatLabel(entry.target, locale)));
    return [
      ...(werewolf.appendix?.(ctx, seat) ?? []),
      gameText(locale, ctx.rules.values['wolf_beauty.poisonCharm']
        ? '你不能自爆。胜负未分时，被毒出局或被放逐都会连带当夜魅惑的存活目标。'
        : '你不能自爆；只有被放逐且胜负未分时，才会连带当夜魅惑的存活目标殉情。'),
      ...(ctx.rules.values['wolf_beauty.charmOnHunterShot'] && ctx.rules.roles.includes('hunter')
        ? [gameText(locale, '胜负未分时，被猎人射中也会连带当夜魅惑的存活目标。')] : []),
      records.length ? gameText(locale, '你的魅惑记录：{0}。', records.join('；')) : gameText(locale, '你还没有魅惑记录。'),
    ];
  },
  ruleCard(rules) {
    if (rules.values['wolf_beauty.poisonCharm']) return [
      gameText(rules.locale, '狼美人：参加狼队密谈和落刀，但不能自爆。每夜必须魅惑一名其他存活玩家，可以连续魅惑同一人。被毒出局且胜负未分时，当夜魅惑的存活目标一同出局，与夜间死讯一同公布，不公开狼美人身份或殉情关系。被放逐且胜负未分时公开身份并连带目标殉情。因狼刀、同守同救或骑士决斗出局时不触发殉情。仅因殉情出局者没有遗言。'),
      ...(rules.values['wolf_beauty.charmOnHunterShot'] && rules.roles.includes('hunter')
        ? [gameText(rules.locale, '胜负未分时，被猎人射中也会连带当夜魅惑的存活目标。')] : []),
    ];
    return [gameText(rules.locale, '狼美人：参加狼队密谈和落刀，但不能自爆。每夜必须魅惑一名其他存活玩家，可以连续魅惑同一人。被放逐且胜负未分时，若当夜魅惑的目标仍存活，则公开身份并连带目标殉情；其他死因不触发殉情。殉情者没有遗言。')];
  },
  onDeath(ctx, death) {
    const charm = roleData(ctx.player(death.seat), 'wolf_beauty').charmed;
    const hunterShot = ctx.rules.values['wolf_beauty.charmOnHunterShot'] === true && death.via === 'shot' &&
      death.by !== undefined && ctx.player(death.by).revealedAs === 'hunter';
    if ((death.via !== 'exile' && !hunterShot) || charm?.night !== ctx.state.day) return [];
    if (!ctx.isAlive(charm.target) || evaluateWin(ctx)) return [];
    return [{ type: 'wolf_beauty.charm', seat: death.seat, target: charm.target, batch: death.batch, ...(hunterShot ? { hunterShot } : {}) }];
  },
  steps: {
    'night:wolf_beauty': {
      run(ctx, step) {
        const alive = ctx.alive();
        const actors = ctx.seatsOf('wolf_beauty').filter((seat) => {
          if (ctx.state.night?.sealedSeat === seat) { notifyNightBlocked(ctx, seat); return false; }
          return alive.some((target) => target !== seat);
        });
        if (!actors.length) return;
        ctx.ask({
          step,
          actors,
          tools: (seat) => [wolfBeautyCharmTool(alive.filter((target) => target !== seat), ctx.rules.locale)],
          prompt: () => gameText(ctx.rules.locale, '请选择今晚魅惑的其他存活玩家。'),
          title: gameText(ctx.rules.locale, '第{0}夜 · 狼美人', ctx.state.day),
          publicStage: gameText(ctx.rules.locale, '夜晚'),
        });
      },
      decide(ctx, _step, subs) {
        for (const [key, call] of Object.entries(subs)) {
          const seat = Number(key);
          const target = call.args.target as Seat;
          const data = roleData(ctx.player(seat), 'wolf_beauty');
          data.charmed = { night: ctx.state.day, target };
          data.history.push(data.charmed);
          const receipt = gameText(ctx.rules.locale, '你今晚魅惑了{0}。', seatLabel(target, ctx.rules.locale));
          ctx.priv([seat], 'wolf_beauty.charm.pick', receipt, { target }, {
            roundKind: 'wolf_beauty', roundId: `night-${ctx.state.day}-wolf_beauty`,
            actionKind: 'charm', actorSeatId: seat, targetSeatId: target,
          });
          ctx.state.night?.lines.push(gameText(ctx.rules.locale, '狼美人（{0}）魅惑{1}', seatLabel(seat, ctx.rules.locale), seatLabel(target, ctx.rules.locale)));
        }
      },
      fallback: (ctx, _step, seat) => ({ tool: 'wolf_beauty_charm', args: { target: ctx.alive().find((target) => target !== seat) } }),
    },
    'wolf_beauty.charm': {
      run(ctx, step) {
        if (evaluateWin(ctx)) return;
        const seat = step.seat as Seat;
        const target = step.target as Seat;
        if (!ctx.isAlive(target)) return;
        const player = ctx.player(seat);
        player.revealed = true;
        player.revealedAs = 'wolf_beauty';
        ctx.kill(target, { via: 'charm', causes: ['charm'], by: seat, batch: step.batch as number });
        const text = gameText(ctx.rules.locale, step.hunterShot
          ? '狼美人（{0}）被猎人射中，连带{1}殉情出局。'
          : '狼美人（{0}）被放逐，连带{1}殉情出局。', seatLabel(seat, ctx.rules.locale), seatLabel(target, ctx.rules.locale));
        ctx.pub('wolf_beauty.charm', text, { actor: seat, target, role: 'wolf_beauty' });
      },
    },
  },
};
