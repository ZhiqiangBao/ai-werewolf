import { isNightBlocked, notifyNightBlocked, reflectSealedSkill } from '../night-block';
import { gameText } from '@werewolf/protocol';
import type { Seat, ToolSpec } from '@werewolf/protocol';
import type { Ctx } from '../context';
import { roleData } from '../role-data';
import { seatLabel } from '../text';
import { seatParam } from '../tools';
import type { RoleModule } from '../types';

export function dreamCatchTool(targets: Seat[], locale?: string): ToolSpec {
  return {
    name: 'dream_catch',
    title: gameText(locale, '选择梦游者'),
    description: gameText(locale, '选择一名其他存活玩家成为今晚的梦游者。'),
    params: [seatParam('target', gameText(locale, '梦游目标'), targets)],
  };
}

/** 原生与复制能力共用夜间事实；每份能力独立维护上次选择。 */
export function applyDream(ctx: Ctx, actor: Seat, target: Seat, previous: { night: number; target: Seat } | null, native = false): void {
  const night = ctx.state.night;
  if (!night) throw new Error('摄梦行动缺少夜晚状态');
  if (previous?.night === night.n - 1 && previous.target === target) {
    night.attacks.push({ target, kind: 'dream_repeat', by: [actor] });
  } else {
    night.protections.push({ target, kind: 'dream', blocks: ['wolf', 'poison'], by: actor });
  }
  if (native) night.dreamTarget = target;
  else (night.dreamLinks ??= []).push({ actor, target });
}

export const dreamCatcher: RoleModule = {
  id: 'dream_catcher',
  name: '摄梦人',
  faction: 'good',
  category: 'god',
  maxPerGame: 1,
  copiedAbility: 'dream',
  summary: '每夜选择一名其他存活玩家梦游；连续两夜选择同一人会使其出局。',
  nightPhase: { id: 'dream_catcher', order: 12 },
  tools: ({ seat, seats, rules }) => [dreamCatchTool(seats.filter((target) => target !== seat), rules.locale)],
  setup(ctx, seats) {
    for (const seat of seats) Object.assign(roleData(ctx.player(seat), 'dream_catcher'), { lastTarget: null, prevTarget: null, log: [] });
  },
  nightStart(ctx) {
    for (const seat of ctx.seatsOf('dream_catcher')) {
      const data = roleData(ctx.player(seat), 'dream_catcher');
      const previous = data.log.at(-1);
      data.prevTarget = previous?.night === ctx.state.day - 1 ? previous.target : null;
    }
  },
  appendix(ctx, seat) {
    const { log, prevTarget } = roleData(ctx.player(seat), 'dream_catcher');
    const locale = ctx.rules.locale;
    const latest = log.at(-1);
    const previous = ctx.state.phase === 'night' ? prevTarget : latest?.night === ctx.state.day ? latest.target : null;
    const entries = log.map((entry) => gameText(locale, '第{0}夜 {1}', entry.night, seatLabel(entry.target, locale)));
    return [
      entries.length ? gameText(locale, '你的梦游记录：{0}。', entries.join('；')) : gameText(locale, '你还没有梦游记录。'),
      previous !== null
        ? gameText(locale, '上一夜的梦游者是{0}。', seatLabel(previous, locale))
        : gameText(locale, '上一夜没有梦游记录。'),
      gameText(locale, '连续两夜选择同一名梦游者会使其出局；你夜间出局时当夜梦游者也会出局。梦死的猎人与狼王不能开枪。'),
    ];
  },
  ruleCard(rules) {
    return [
      gameText(rules.locale, '摄梦人：从首夜起，每夜必须选择一名其他存活玩家梦游；梦游者当夜免疫狼刀与毒药。'),
      gameText(rules.locale, '连续两夜选择同一梦游者时，该人当夜出局，不能被守护或解药救回；连梦当夜不提供梦游保护。'),
      gameText(rules.locale, '摄梦人夜间出局时，当夜梦游者也出局；白天出局不连带。'),
      gameText(rules.locale, '出局原因包含连梦或梦游连带时，猎人与狼王不能开枪，即使同时受到狼刀或其他伤害也不能开枪。'),
    ];
  },
  steps: {
    'night:dream_catcher': {
      run(ctx, step) {
        const alive = ctx.alive();
        const actors = ctx.seatsOf('dream_catcher').filter((seat) => {
          if (isNightBlocked(ctx, seat)) {
            const data = roleData(ctx.player(seat), 'dream_catcher');
            data.lastTarget = null;
            data.prevTarget = null;
            notifyNightBlocked(ctx, seat);
            return false;
          }
          return alive.some((target) => target !== seat);
        });
        if (!actors.length) return;
        ctx.ask({
          step, actors,
          tools: (seat) => [dreamCatchTool(alive.filter((target) => target !== seat), ctx.rules.locale)],
          prompt: () => gameText(ctx.rules.locale, '请选择今晚梦游的其他存活玩家。'),
          title: gameText(ctx.rules.locale, '第{0}夜 · 摄梦人', ctx.state.day),
          publicStage: gameText(ctx.rules.locale, '夜晚'),
        });
      },
      decide(ctx, _step, subs) {
        for (const [key, call] of Object.entries(subs)) {
          const actor = Number(key);
          const target = call.args.target as Seat;
          const data = roleData(ctx.player(actor), 'dream_catcher');
          const previous = data.prevTarget === null ? null : { night: ctx.state.day - 1, target: data.prevTarget };
          ctx.priv([actor], 'dream_catcher.dream', gameText(ctx.rules.locale, '你选择{0}成为今晚的梦游者。', seatLabel(target, ctx.rules.locale)), { target }, {
            roundKind: 'dream_catcher', roundId: `night-${ctx.state.day}-dream_catcher`, actionKind: 'dream', actorSeatId: actor, targetSeatId: target,
          });
          ctx.state.night!.lines.push(gameText(ctx.rules.locale, '摄梦人（{0}）选择{1}梦游', seatLabel(actor, ctx.rules.locale), seatLabel(target, ctx.rules.locale)));
          const dreamTarget = reflectSealedSkill(ctx, actor, target);
          data.lastTarget = dreamTarget === actor ? null : dreamTarget;
          if (data.lastTarget !== null) {
            applyDream(ctx, actor, dreamTarget, previous, true);
            data.log.push({ night: ctx.state.day, target: dreamTarget });
          }
        }
      },
      fallback(ctx, _step, seat) {
        const previous = roleData(ctx.player(seat), 'dream_catcher').prevTarget;
        const targets = ctx.alive().filter((target) => target !== seat);
        const target = targets.find((candidate) => candidate !== previous) ?? targets[0];
        return { tool: 'dream_catch', args: { target } };
      },
    },
  },
};
