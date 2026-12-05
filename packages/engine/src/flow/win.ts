import { gameText } from '@werewolf/protocol';
import type { GameResult, Seat } from '@werewolf/protocol';
import type { Ctx } from '../context';
import { factionName } from '../text';

export type VictoryFaction = 'good' | 'wolf' | 'third_party';

/** 胜利归属独立于底牌、狼队通信和查验表现。暗恋目标死亡不解除归属。 */
export function effectiveFaction(ctx: Ctx, seat: Seat): VictoryFaction {
  const { lovers, admirer } = ctx.state;
  const thirdParty = (other: Seat) => lovers?.isThirdParty && (lovers.cupid === other || lovers.seats.includes(other));
  if (thirdParty(seat)) return 'third_party';
  const target = admirer?.seat === seat ? admirer.target : seat;
  if (thirdParty(target)) return 'third_party';
  const factionSeat = ctx.rules.cupidVictoryVersion === 2 && lovers?.cupid === target ? lovers.seats[0] : target;
  return ctx.roleOf(factionSeat).faction;
}

/** 新版在死亡批次及各项出局职责前检查；旧版在技能处理后检查。双方同时满足时好人优先。 */
export function evaluateWin(ctx: Ctx, pendingDeaths?: ReadonlyMap<Seat, unknown>): GameResult | null {
  if (ctx.state.lovers?.isThirdParty) {
    const living = new Set(ctx.alive().filter(seat => !pendingDeaths?.has(seat)).map(seat => effectiveFaction(ctx, seat)));
    if (living.size > 1) return null;
    const winner: VictoryFaction = living.has('third_party') ? 'third_party' : living.has('wolf') ? 'wolf' : 'good';
    const reason = living.size === 0 ? '本批全部出局，按同批判定优先级好人获胜。'
      : winner === 'third_party' ? '场上仅剩第三方阵营成员。'
      : winner === 'wolf' ? '好人与第三方阵营均已出局。' : '狼人与第三方阵营均已出局。';
    return { winner, winnerName: factionName(winner, ctx.rules.locale), reason: gameText(ctx.rules.locale, reason) };
  }
  // 无第三方时，屠城和屠边按底牌判定。丘比特和暗恋者的个人胜负在终局另行结算。
  const players = ctx.state.players.map((p) => ({ p, mod: ctx.roleOf(p.seat) }));
  const alive = players.filter((x) => x.p.alive && !pendingDeaths?.has(x.p.seat));
  if (!alive.some((x) => x.mod.faction === 'wolf')) {
    return { winner: 'good', winnerName: gameText(ctx.rules.locale, "好人阵营"), reason: gameText(ctx.rules.locale, "所有狼人出局。") };
  }
  if (ctx.opt<string>('winCondition') === 'side') {
    const gods = players.filter((x) => x.mod.category === 'god');
    if (gods.length && !alive.some((x) => x.mod.category === 'god')) {
      return { winner: 'wolf', winnerName: gameText(ctx.rules.locale, "狼人阵营"), reason: gameText(ctx.rules.locale, "所有神职出局（屠边）。") };
    }
    const villagers = players.filter((x) => x.mod.category === 'villager');
    if (villagers.length && !alive.some((x) => x.mod.category === 'villager')) {
      return { winner: 'wolf', winnerName: gameText(ctx.rules.locale, "狼人阵营"), reason: gameText(ctx.rules.locale, "所有平民出局（屠边）。") };
    }
  } else if (!alive.some((x) => x.mod.faction === 'good')) {
    return { winner: 'wolf', winnerName: gameText(ctx.rules.locale, "狼人阵营"), reason: gameText(ctx.rules.locale, "所有好人出局（屠城）。") };
  }
  return null;
}
