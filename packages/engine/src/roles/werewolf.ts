import { gameText, isEnglishGameLocale } from '@werewolf/protocol';
import type { RuleSet, ToolSpec } from '@werewolf/protocol';
import type { Seat } from '@werewolf/protocol';
import type { Ctx } from '../context';
import { seatLabel, seatList } from '../text';
import { seatParam, textParam } from '../tools';
import type { RoleModule, Step } from '../types';
import { isUnifiedAwakenedNight } from '../rules';
import { askAwakenedKnife, decideAwakenedKnife, fallbackAwakenedKnife } from '../awakened-night';

type Pick = [Seat, Seat | null];

/** 蚀时只移除被封锁的当夜参与者，不改变队伍成员或触发接刀。 */
const activeWolfTeam = (ctx: Ctx): Seat[] => ctx.wolfTeam().filter((seat) => ctx.state.night?.sealedSeat !== seat);

const pickText = (picks: Pick[], locale: string | undefined = 'zh-CN') =>
  picks.map(([w, t]) => `${seatLabel(w, locale)}→${t === null ? gameText(locale, "空刀") : seatLabel(t, locale)}`).join(gameText(locale, '，'));

function isWolfBeautyKnifeBlocked(ctx: Ctx, target: Seat): boolean {
  return ctx.player(target).role === 'wolf_beauty' && ctx.opt<boolean>('wolf_beauty.blockWolfKnife');
}

export function wolfKillTargets(ctx: Ctx, inheritor?: Seat): Seat[] {
  const allowTeam = ctx.opt<boolean>('wolf.allowTeammateTarget');
  return ctx.alive().filter((target) => !isWolfBeautyKnifeBlocked(ctx, target) && (allowTeam || (target !== inheritor && !ctx.isWolfTeam(target))));
}

export function wolfKillFallbackTarget(ctx: Ctx, inheritor?: Seat): Seat | null {
  if (!isUnifiedAwakenedNight(ctx.rules.awakenedNightVersion) || ctx.opt<boolean>('wolf.allowEmpty')) return null;
  return wolfKillTargets(ctx, inheritor)[0] ?? null;
}

function announceWolfTeam(ctx: Ctx): void {
  const team = ctx.recognizedWolfTeam();
  if (!team?.length) return;
  ctx.priv(team, 'wolf.team', gameText(ctx.rules.locale, '狼队成员：{0}。', seatList(team, ctx.rules.locale)), { wolves: team });
}

export const werewolf: RoleModule = {
  copiedAbility: 'wolf',
  id: 'werewolf',
  tools: ({ seats, rules }) => wolfTools(seats, rules.values, rules.locale),
  name: '狼人',
  faction: 'wolf',
  category: 'wolf',
  maxPerGame: 8,
  summary: '夜间选择狼人的攻击目标；可以与队友讨论。',
  inspectAs: 'wolf',
  wolfTeam: true,
  canExplode: true,
  nightPhase: { id: 'werewolf', order: 20 },
  options: [
    { key: 'wolf.unanimousKill', group: '狼人', label: '狼队必须一致选择刀口', type: 'boolean', default: false, editable: false, optionalInLegacy: true },
    { key: 'wolf.knowTeammates', group: '狼人', label: '狼人互知队友', type: 'boolean', default: true, editable: false },
    { key: 'wolf.allowEmpty', group: '狼人', label: '可以空刀', type: 'boolean', default: true, editable: false },
    { key: 'wolf.allowTeammateTarget', group: '狼人', label: '可以自刀（刀狼队友或自己）', type: 'boolean', default: true, editable: true },
    { key: 'wolf.discussRounds', group: '狼人', label: '落刀前密谈轮数', type: 'number', default: 1, editable: false },
    {
      key: 'wolf.killRounds',
      group: '狼人',
      label: '落刀未过半时',
      type: 'choice',
      choices: [
        { value: 2, label: '公开各狼选择后重投一次，仍然并列则取座位号较小的目标' },
        { value: 1, label: '并列时取座位号较小的目标' },
      ],
      default: 2,
      editable: true,
      hint: '空刀不计票。只有所有狼人都空刀，当晚才是空刀。2 人刀同一座位、另外 2 人空刀，刀口成立。',
    },
  ],

  ruleCard(rules) {
    const v = rules.values;
    const sentenceSeparator = isEnglishGameLocale(rules.locale) ? ' ' : '';
    const discussionRounds = Number(v['wolf.discussRounds']);
    const unanimous = v['wolf.unanimousKill'] === true;
    const attackRules = unanimous
      ? [gameText(rules.locale, '所有参与的狼人必须选择同一存活目标才有刀口。选择不一致或有人空刀时，本夜没有刀口。')]
      : [
        gameText(rules.locale, '得票最高的玩家成为狼人的最终攻击目标，也称为刀口。'),
        Number(v['wolf.killRounds']) > 1
          ? gameText(rules.locale, '最高票并列时，法官只向当夜参与的狼人公布各自选择，狼人再投一次；再次并列时，选择座位号较小的玩家。')
          : gameText(rules.locale, '最高票并列时，选择座位号较小的玩家。'),
      ];
    return [
      gameText(rules.locale, "普通狼人：{0}。", v['wolf.knowTeammates']
        ? gameText(rules.locale, "本局普通狼人互相知道队友身份")
        : gameText(rules.locale, "开局不提供队友名单；夜间参与狼人会看到彼此座位和投刀选择，因此可以识别当夜参与的狼人")) + sentenceSeparator +
        (discussionRounds > 0
          ? gameText(rules.locale, "多名存活普通狼人时，按座位号依次讨论{0}轮；只剩一名时不密谈，直接提交攻击目标。", discussionRounds)
          : gameText(rules.locale, "多名存活普通狼人时不进行密谈，直接提交攻击目标；只剩一名时也直接提交。")),
      gameText(rules.locale, "当夜参与的存活普通狼人同时秘密提交攻击目标，提交期间看不到其他人的选择；提交后，每个人的选择和最终攻击目标只向当夜参与的狼人公开。"),
      ...(v['wolf.allowEmpty'] && !unanimous ? [gameText(rules.locale, "狼人可以选择不攻击，这种选择不计票。所有参与普通狼刀的玩家都选择不攻击时，普通狼刀没有目标。" )] : []),
      gameText(rules.locale, v['wolf.allowTeammateTarget']
        ? "可选目标必须是存活玩家，可以选择队友或自己。"
        : "可选目标必须是存活玩家，不能选择狼人队友或自己。"),
      ...(v['wolf_beauty.blockWolfKnife'] && rules.roles.includes('wolf_beauty')
        ? [gameText(rules.locale, '狼刀不能指定狼美人。')] : []),
      ...attackRules,
    ];
  },

  appendix(ctx, seat) {
    const team = ctx.recognizedWolfTeam();
    if (!team) return [];
    return [gameText(ctx.rules.locale, "狼队成员：{0}（含你自己）。目前存活：{1}。", seatList(team, ctx.rules.locale), seatList(team.filter((x) => ctx.isAlive(x)), ctx.rules.locale) || gameText(ctx.rules.locale, "无"))];
  },

  setup: announceWolfTeam,

  steps: {
    'night:werewolf': {
      run(ctx, step) {
        // 首次睁眼决定互认时点。失刀只跳过当夜密谈和袭击。
        if (ctx.rules.nightmareRecognitionVersion === 2 && !ctx.state.wolfTeamRecognized) {
          ctx.state.wolfTeamRecognized = true;
          announceWolfTeam(ctx);
        }
        const wolves = activeWolfTeam(ctx);
        const feared = ctx.state.night?.feared;
        if (feared !== null && feared !== undefined && ctx.roleOf(feared).faction === 'wolf') {
          ctx.state.night!.knife = null;
          if (wolves.length) ctx.priv(wolves, 'nightmare.wolf_feared', gameText(ctx.rules.locale, '狼队今晚受到恐惧，无法密谈或落刀。'), {});
          ctx.state.night!.lines.push(gameText(ctx.rules.locale, '狼队受到恐惧，本夜失去狼刀'));
          return;
        }
        if (step.awakenedKnife) { askAwakenedKnife(ctx, step); return; }
        if (!wolves.length) {
          if (ctx.wolfTeam().length) return;
          ctx.pushFront(...ctx.modulesInGame().flatMap((role) => role.soloWolfKnife?.(ctx) ?? []));
          return;
        }
        const steps: Step[] = [];
        if (wolves.length > 1) {
          const rounds = ctx.opt<number>('wolf.discussRounds');
          for (let r = 1; r <= rounds; r++) for (const w of wolves) steps.push({ type: 'wolf.discuss', seat: w, round: r });
        }
        steps.push({ type: 'wolf.kill', round: 1 });
        ctx.pushFront(...steps);
      },
      decide(ctx, step, subs) {
        if (step.awakenedKnife) decideAwakenedKnife(ctx, subs);
      },
      fallback(ctx, step, seat) {
        if (step.awakenedKnife) return fallbackAwakenedKnife(ctx, seat);
        return { tool: 'wolf_kill', args: { target: wolfKillFallbackTarget(ctx, seat) } };
      },
    },

    'wolf.discuss': {
      run(ctx, step) {
        const seat = step.seat as Seat;
        if (!ctx.isAlive(seat) || !activeWolfTeam(ctx).includes(seat)) return;
        ctx.ask({
          step,
          actors: [seat],
          tools: () => [
            {
              name: 'wolf_discuss',
              title: gameText(ctx.rules.locale, "狼人密谈"),
              description: gameText(ctx.rules.locale, "和狼队友商量今晚的刀口，只有当前存活的狼队友能看到。"),
              params: [textParam('content', gameText(ctx.rules.locale, "密谈内容"), 1, undefined)],
            },
          ],
          prompt: () => gameText(ctx.rules.locale, "轮到你在狼队频道发言，商量今晚刀谁、白天怎么打。"),
          title: gameText(ctx.rules.locale, "第{0}夜 · 狼人密谈", ctx.state.day),
          publicStage: gameText(ctx.rules.locale, "夜晚"),
        });
      },
      decide(ctx, step, subs) {
        const seat = step.seat as Seat;
        const content = String(subs[seat].args.content);
        ctx.priv(activeWolfTeam(ctx), 'wolf.chat', gameText(ctx.rules.locale, "{0}（狼队密谈）：{1}", seatLabel(seat, ctx.rules.locale), content), { seat, content });
      },
      fallback: (ctx) => ({ tool: 'wolf_discuss', args: { content: gameText(ctx.rules.locale, "过。") } }),
    },

    'wolf.kill': {
      run(ctx, step) {
        const wolves = activeWolfTeam(ctx);
        if (!wolves.length) return;
        const targets = wolfKillTargets(ctx);
        const allowEmpty = ctx.opt<boolean>('wolf.allowEmpty');
        const prev = step.previous as Pick[] | undefined;
        const prompt = ctx.opt<boolean>('wolf.unanimousKill')
          ? gameText(ctx.rules.locale, '请提交刀口。所有参与的狼人必须选择同一存活目标。选择不一致或有人空刀时，本夜没有刀口。')
          : ctx.rules.toolsetVersion === 2 && !allowEmpty
            ? gameText(ctx.rules.locale, '请提交刀口。本局不能选择空刀，得票最多的合法目标成为刀口。')
            : gameText(ctx.rules.locale, '请提交刀口。空刀不计票。只有所有狼人都空刀，今晚才是空刀；否则得票最多的座位成为刀口。');
        ctx.ask({
          step,
          actors: wolves,
          simultaneous: true,
          tools: () => [
            {
              name: 'wolf_kill',
              title: gameText(ctx.rules.locale, "落刀"),
              description: gameText(ctx.rules.locale, "提交今晚的刀口。所有存活狼人各提交一次，提交期间互相看不到。"),
              params: [seatParam('target', gameText(ctx.rules.locale, "刀口"), targets, allowEmpty ? gameText(ctx.rules.locale, "空刀") : undefined)],
            },
          ],
          prompt: () =>
            (prev ? gameText(ctx.rules.locale, "上一轮刀口并列（{0}），请重新选择。", pickText(prev, ctx.rules.locale)) : '') +
            prompt,
          title: gameText(ctx.rules.locale, "第{0}夜 · 落刀", ctx.state.day),
          publicStage: gameText(ctx.rules.locale, "夜晚"),
        });
      },
      ack: (_c, _s, _seat, call) =>
        call.args.target === null ? gameText(_c.rules.locale, "你选择了空刀。") : gameText(_c.rules.locale, "你选择刀 {0}。", seatLabel(call.args.target as Seat, _c.rules.locale)),
      validate(ctx, _step, _seat, call) {
        const t = call.args.target;
        if (typeof t !== 'number' || t < 1 || t > ctx.playerCount || !ctx.isAlive(t)) return null;
        if (isWolfBeautyKnifeBlocked(ctx, t)) {
          return { code: 'INVALID_ARGUMENT', reason: gameText(ctx.rules.locale, '狼刀不能指定狼美人。') };
        }
        if (ctx.isWolfTeam(t) && !ctx.opt<boolean>('wolf.allowTeammateTarget')) {
          return { code: 'INVALID_ARGUMENT', reason: gameText(ctx.rules.locale, "本局规则不允许刀狼队友") };
        }
        return null;
      },
      decide(ctx, step, subs) {
        const night = ctx.state.night;
        if (!night) throw new Error(gameText(ctx.rules.locale, "落刀缺少夜晚状态"));
        const wolves = Object.keys(subs).map(Number).sort((a, b) => a - b);
        const picks: Pick[] = wolves.map((w) => [w, (subs[w].args.target as Seat | null) ?? null]);
        const counts = new Map<number, number>();
        for (const [, t] of picks) if (t !== null) counts.set(t, (counts.get(t) ?? 0) + 1);
        const round = step.round as number;
        let knife: Seat | null = null;
        let tied = false;
        const unanimous = ctx.opt<boolean>('wolf.unanimousKill');
        if (unanimous) {
          knife = picks.every(([, target]) => target === picks[0][1]) ? picks[0][1] : null;
        } else if (counts.size === 0) {
          knife = null;
        } else {
          const top = Math.max(...counts.values());
          const leaders = [...counts.keys()].filter((seat) => counts.get(seat) === top);
          if (leaders.length > 1 && round < ctx.opt<number>('wolf.killRounds')) {
            ctx.priv(wolves, 'wolf.kill.split', gameText(ctx.rules.locale, "第{0}轮刀口并列（{1}），请重新选择。", round, pickText(picks, ctx.rules.locale)), { picks });
            ctx.pushFront({ type: 'wolf.kill', round: round + 1, previous: picks });
            return;
          }
          tied = leaders.length > 1;
          knife = tied ? Math.min(...leaders) : leaders[0];
        }
        night.knife = knife;
        if (knife !== null) night.attacks.push({ target: knife, kind: 'wolf', by: wolves });
        const outcome =
          knife === null
            ? gameText(ctx.rules.locale, unanimous ? '狼队未一致选择目标，今晚空刀' : '所有狼人都空刀，今晚空刀')
            : tied
              ? gameText(ctx.rules.locale, "刀口并列，取座位号较小的目标。今晚刀口：{0}", seatLabel(knife, ctx.rules.locale))
              : gameText(ctx.rules.locale, "今晚刀口：{0}", seatLabel(knife, ctx.rules.locale));
        ctx.priv(wolves, 'wolf.kill.result', gameText(ctx.rules.locale, '{0}（{1}）。', outcome, pickText(picks, ctx.rules.locale)), { picks, knife });
        night.lines.push(gameText(ctx.rules.locale, "狼人（{0}）{1}", seatList(wolves, ctx.rules.locale), knife === null ? gameText(ctx.rules.locale, "空刀") : gameText(ctx.rules.locale, "刀 {0}", seatLabel(knife, ctx.rules.locale))));
      },
      fallback: (ctx) => ({ tool: 'wolf_kill', args: { target: wolfKillFallbackTarget(ctx) } }),
    },
  },
};

function wolfTools(seats: Seat[], v: RuleSet['values'], locale: string | undefined = 'zh-CN'): ToolSpec[] {
  const tools: ToolSpec[] = [
    {
      name: 'wolf_discuss',
      title: gameText(locale, "狼人密谈"),
      description: gameText(locale, "发送狼人密谈内容。content 为非空字符串，例如 {\"content\":\"今晚建议刀3号。\"}。"),
      params: [textParam('content', gameText(locale, "密谈内容"), 1, undefined)],
    },
    {
      name: 'wolf_kill',
      title: gameText(locale, "落刀"),
      description: gameText(locale, "提交 target 指定的狼刀目标。填写目标座位号，例如 {\"target\":3}。{0}", v['wolf.allowEmpty'] === true ? gameText(locale, "传 null 表示空刀。") : ""),
      params: [seatParam('target', gameText(locale, "刀口"), seats, v['wolf.allowEmpty'] === true ? gameText(locale, "空刀") : undefined)],
    },
  ];
  if (v['explode.enabled'] !== true) return tools;
  tools.push(
    {
      name: 'wolf_explode',
      title: gameText(locale, "自爆"),
      description: gameText(locale, "自爆出局。无参数，填写 {}。"),
      params: [],
    },
    {
      name: 'wolf_explode_decision',
      title: gameText(locale, "是否自爆"),
      description: gameText(locale, "提交是否自爆。explode 为布尔值，true 表示自爆，false 表示不自爆，例如 {\"explode\":false}。"),
      params: [{ kind: 'boolean', name: 'explode', label: gameText(locale, "是否自爆"), trueLabel: gameText(locale, "自爆"), falseLabel: gameText(locale, "不自爆") }],
    },
  );
  return tools;
}
