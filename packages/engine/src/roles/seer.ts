import { isNightBlocked, notifyNightBlocked, reflectSealedSkill } from '../night-block';
import { roleData } from '../role-data';
import { gameText } from '@werewolf/protocol';
import type { ToolSpec } from '@werewolf/protocol';
import type { Seat } from '@werewolf/protocol';
import { seatLabel } from '../text';
import { seatParam } from '../tools';
import type { RoleModule } from '../types';
import { INSPECTION_PRIVACY_RULE } from './inspection';
import type { Ctx } from '../context';
import { getRole } from '../registry';

export function inspectAlignment(ctx: Ctx, target: Seat): 'good' | 'wolf' {
  const mod = ctx.roleOf(target);
  return mod.inspectAs ?? mod.faction;
}

export const seer: RoleModule = {
  id: 'seer',
  tools: ({ seats, rules }) => [seerTool(seats, rules.locale, rules.inspectionVersion === 2, rules.values['seer.inspectMode'] === 'role')],
  name: '预言家',
  faction: 'good',
  category: 'god',
  maxPerGame: 1,
  summary: '每晚查验一名其他存活玩家，结果只区分好人或狼人。',
  nightPhase: { id: 'seer', order: 30 },
  options: [
    {
      key: 'seer.nightOrder', group: '预言家', label: '预言家行动顺序', type: 'choice', default: 'after_wolf', editable: false, optionalInLegacy: true,
      choices: [{ value: 'after_wolf', label: '狼人之后行动' }, { value: 'before_wolf', label: '狼人之前行动' }],
    },
    {
      key: 'seer.inspectMode', group: '预言家', label: '预言家查验方式', type: 'choice', default: 'alignment', editable: false, optionalInLegacy: true,
      choices: [{ value: 'alignment', label: '查验阵营（好人／狼人）' }, { value: 'role', label: '查验具体身份' }],
    },
  ],

  ruleCard(rules) {
    const exact = rules.values['seer.inspectMode'] === 'role';
    const privacy = gameText(rules.locale, INSPECTION_PRIVACY_RULE);
    if (exact) return [gameText(rules.locale, rules.inspectionVersion === 2
      ? '预言家：每晚可以查验一名其他存活玩家的具体身份，也可以空验；可以重复查验。{0}'
      : '预言家：每晚查验一名其他存活玩家的具体身份；可以重复查验。{0}', privacy)];
    return [gameText(rules.locale, rules.inspectionVersion === 2 ? "预言家：每晚可以查验一名其他存活玩家，也可以空验；结果只区分好人或狼人，不返回具体身份；可以重复查验。{0}" : "预言家：每晚查验一名其他存活玩家，结果只区分好人或狼人，不返回具体身份；可以重复查验。{0}", privacy)];
  },

  setup(ctx, seats) {
    for (const s of seats) roleData(ctx.player(s), 'seer').checks = [];
  },

  knowledge(ctx, seat) {
    return roleData(ctx.player(seat), 'seer').checks.map((check) => check.role
      ? { seat: check.target, kind: 'role', role: check.role, roleName: inspectionLabel(ctx.rules.locale, check.result, check.role), source: 'inspection' }
      : { seat: check.target, kind: 'alignment', alignment: check.result, source: 'inspection' });
  },

  appendix(ctx, seat) {
    const checks = roleData(ctx.player(seat), 'seer').checks;
    if (!checks.length) return [gameText(ctx.rules.locale, "你的查验记录：暂无。")];
    return [
      gameText(ctx.rules.locale, "你的查验记录：{0}。", checks.map((c) => gameText(ctx.rules.locale, "第{0}夜 {1}={2}", c.night, seatLabel(c.target, ctx.rules.locale), inspectionLabel(ctx.rules.locale, c.result, c.role))).join('；')),
    ];
  },

  steps: {
    'night:seer': {
      run(ctx, step) {
        const seers = ctx.seatsOf('seer').filter((seat) => {
          if (!isNightBlocked(ctx, seat)) return true;
          notifyNightBlocked(ctx, seat);
          return false;
        });
        if (!seers.length) return;
        ctx.ask({
          step,
          actors: seers,
          tools: (seat) => [
            {
              name: 'seer_inspect',
              title: gameText(ctx.rules.locale, ctx.opt('seer.inspectMode') === 'role' ? '查验具体身份' : "查验"),
              description: gameText(ctx.rules.locale, ctx.opt('seer.inspectMode') === 'role'
                ? '查验一名其他存活玩家，立刻得知其具体身份。' : "查验一名其他存活玩家，立刻得知他是好人还是狼人。"),
              params: [seatParam('target', gameText(ctx.rules.locale, "查验目标"), ctx.alive().filter((x) => x !== seat), ctx.rules.inspectionVersion === 2 ? gameText(ctx.rules.locale, '本夜不查验') : undefined)],
            },
          ],
          prompt: () => gameText(ctx.rules.locale, "请选择今晚要查验的玩家。"),
          title: gameText(ctx.rules.locale, "第{0}夜 · 预言家", ctx.state.day),
          publicStage: gameText(ctx.rules.locale, "夜晚"),
        });
      },
      validate(ctx, _step, seat, call) {
        if (call.args.target === seat) return { code: 'TARGET_SELF_FORBIDDEN', reason: gameText(ctx.rules.locale, "预言家不能查验自己") };
        return null;
      },
      decide(ctx, _step, subs) {
        const night = ctx.state.night;
        for (const [seatKey, call] of Object.entries(subs)) {
          const seat = Number(seatKey);
          const selected = call.args.target as Seat | null;
          if (selected === null) {
            ctx.priv([seat], 'seer.skip', gameText(ctx.rules.locale, "本夜没有查验。"), {});
            night?.lines.push(gameText(ctx.rules.locale, "预言家（{0}）未查验", seatLabel(seat, ctx.rules.locale)));
            continue;
          }
          const target = reflectSealedSkill(ctx, seat, selected);
          const result = inspectAlignment(ctx, target);
          const mod = ctx.roleOf(target);
          const role = ctx.opt('seer.inspectMode') === 'role' ? mod.inspectRole?.(ctx, target) ?? mod.id : undefined;
          const label = inspectionLabel(ctx.rules.locale, result, role);
          roleData(ctx.player(seat), 'seer').checks.push({ night: ctx.state.day, target, result, ...(role ? { role } : {}) });
          ctx.priv([seat], 'seer.result', gameText(ctx.rules.locale, role ? '查验结果：{0}的身份是{1}。' : "查验结果：{0}是{1}。", seatLabel(target, ctx.rules.locale), label),
            { target, result, ...(role ? { role, roleName: label } : {}) });
          night?.lines.push(gameText(ctx.rules.locale, "预言家（{0}）查验 {1}：{2}", seatLabel(seat, ctx.rules.locale), seatLabel(target, ctx.rules.locale), label));
        }
      },
      fallback: (ctx) => ({ tool: 'seer_inspect', args: { target: null } }),
    },
  },
};

function inspectionLabel(locale: string | undefined, result: 'good' | 'wolf', role?: string): string {
  return gameText(locale, role ? getRole(role).name : result === 'wolf' ? '狼人' : '好人');
}

function seerTool(seats: Seat[], locale: string | undefined, allowSkip: boolean, exact: boolean): ToolSpec {
  return {
    name: 'seer_inspect',
    title: gameText(locale, exact ? '查验具体身份' : "查验"),
    description: gameText(locale, exact
      ? '查验 target 指定玩家的具体身份。填写目标座位号，例如 {"target":3}。'
      : "查验 target 指定的玩家，获得好人或狼人结果。填写目标座位号，例如 {\"target\":3}。"),
    params: [seatParam('target', gameText(locale, "查验目标"), seats, allowSkip ? gameText(locale, '本夜不查验') : undefined)],
  };
}
