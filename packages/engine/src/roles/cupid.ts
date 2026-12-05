import { gameText } from '@werewolf/protocol';
import type { NightActionRound, Seat, ToolSpec } from '@werewolf/protocol';
import { err, seatParam } from '../tools';
import { seatLabel, seatList } from '../text';
import type { RoleModule } from '../types';

function linkTool(seats: Seat[], locale?: string): ToolSpec {
  return {
    name: 'cupid_link',
    title: gameText(locale, '连接情侣'),
    description: gameText(locale, '选择两名不同的其他存活玩家结为情侣。'),
    params: [
      seatParam('firstSeat', gameText(locale, '第一位情侣'), seats),
      seatParam('secondSeat', gameText(locale, '第二位情侣'), seats),
    ],
  };
}

export const cupid: RoleModule = {
  id: 'cupid',
  name: '丘比特',
  faction: 'good',
  category: 'god',
  maxPerGame: 1,
  summary: '首夜选择两名其他玩家成为情侣；人狼恋与丘比特组成第三方。',
  nightPhase: { id: 'cupid', order: 1 },
  tools: ({ seat, seats, rules }) => [linkTool(seats.filter((target) => target !== seat), rules.locale)],
  appendix(ctx, seat) {
    const lovers = ctx.state.lovers;
    return [lovers?.cupid === seat ? gameText(ctx.rules.locale, '你连接的情侣是{0}；{1}。', seatList(lovers.seats, ctx.rules.locale),
      lovers.isThirdParty ? gameText(ctx.rules.locale, '已形成第三方阵营') : gameText(ctx.rules.locale, '未形成第三方阵营'))
      : gameText(ctx.rules.locale, '首夜选择两名不同的其他玩家成为情侣。')];
  },
  ruleCard: (rules) => [gameText(rules.locale, '丘比特：首夜连接两名不同的其他存活玩家成为情侣；情侣私下得知彼此座位，不获知对方身份。'),
    gameText(rules.locale, rules.cupidVictoryVersion === 2
      ? '情侣一好一狼时，情侣和丘比特组成第三方阵营。同阵营时，丘比特随情侣结算个人胜负。双好人跟随好人，双狼人跟随狼人。'
      : '情侣一好一狼时，情侣和丘比特组成第三方阵营；同阵营情侣不改变各自胜负归属。'),
    gameText(rules.locale, '胜负未分时，一名情侣出局会令另一名存活情侣殉情；殉情没有遗言，也不能开枪。')],
  steps: {
    'night:cupid': {
      run(ctx, step) {
        if (ctx.state.day !== 1) return;
        const actors = ctx.seatsOf('cupid').filter((seat) => ctx.alive().filter((target) => target !== seat).length >= 2);
        if (!actors.length) return;
        ctx.ask({
          step,
          actors,
          tools: (seat) => [linkTool(ctx.alive().filter((target) => target !== seat), ctx.rules.locale)],
          prompt: () => gameText(ctx.rules.locale, '请选择两名不同的其他存活玩家结为情侣。'),
          title: gameText(ctx.rules.locale, '第1夜 · 丘比特连线'),
          publicStage: gameText(ctx.rules.locale, '夜晚'),
        });
      },
      validate(ctx, _step, _seat, call) {
        return call.args.firstSeat === call.args.secondSeat
          ? err('DUPLICATE_TARGET', gameText(ctx.rules.locale, '情侣必须是两名不同玩家')) : null;
      },
      decide(ctx, _step, subs) {
        for (const [raw, call] of Object.entries(subs)) {
          const actor = Number(raw);
          const firstSeat = call.args.firstSeat as Seat;
          const secondSeat = call.args.secondSeat as Seat;
          const isThirdParty = ctx.roleOf(firstSeat).faction !== ctx.roleOf(secondSeat).faction;
          ctx.state.lovers = { seats: [firstSeat, secondSeat], isThirdParty, cupid: actor };
          const round: NightActionRound = {
            roundKind: 'cupid',
            roundId: `night-${ctx.state.day}-cupid`,
            actionKind: 'skill',
            actorSeatId: actor,
            targetSeatId: null,
          };
          const result = isThirdParty
            ? gameText(ctx.rules.locale, '已形成第三方阵营')
            : gameText(ctx.rules.locale, '未形成第三方阵营');
          ctx.priv([actor], 'cupid.link',
            gameText(ctx.rules.locale, '你连接了{0}和{1}；{2}。', seatLabel(firstSeat, ctx.rules.locale), seatLabel(secondSeat, ctx.rules.locale), result),
            { firstSeat, secondSeat, isThirdParty }, round);
          for (const [seat, partner] of [[firstSeat, secondSeat], [secondSeat, firstSeat]]) {
            const status = isThirdParty
              ? gameText(ctx.rules.locale, '你们组成第三方阵营')
              : gameText(ctx.rules.locale, '你们不组成第三方阵营');
            ctx.priv([seat], 'cupid.lovers',
              gameText(ctx.rules.locale, '你的情侣是{0}；{1}。', seatLabel(partner, ctx.rules.locale), status),
              { partner, isThirdParty });
          }
          ctx.state.night!.lines.push(gameText(ctx.rules.locale, '丘比特（{0}）连接{1}和{2}', seatLabel(actor, ctx.rules.locale), seatLabel(firstSeat, ctx.rules.locale), seatLabel(secondSeat, ctx.rules.locale)));
        }
      },
      fallback(ctx, _step, seat) {
        const targets = ctx.alive().filter((target) => target !== seat);
        return { tool: 'cupid_link', args: { firstSeat: targets[0], secondSeat: targets[1] } };
      },
    },
  },
};
