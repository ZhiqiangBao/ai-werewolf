import { gameText } from '@werewolf/protocol';
import type { Seat } from '@werewolf/protocol';
import { seatLabel, seatList } from '../text';
import type { ResolutionRow, StepHandler } from '../types';
import { abilityAction, abilityNightSteps, activateAbilities } from '../abilities';
import { resolveGuardAndSave } from '../roles/guard';
import { applyWolfBeautyPoisonCharm } from '../roles/wolf-beauty';

const CAUSE_LABEL: Record<string, string> = {
  wolf: '狼刀',
  charm: '殉情出局',
  wolf_witch: '狼巫查杀',
  pure_white: '纯白查杀',
  poison: '毒药',
  guard_and_save: '同守同救',
  merchant_backfire: '商人反噬',
  dream_repeat: '连梦出局',
  dream_link: '梦游连带',
  hunt: '猎魔狩猎',
  hunt_backfire: '猎魔反噬',
};

export const nightSteps: Record<string, StepHandler> = {
  'night.start': {
    run(ctx) {
      const s = ctx.state;
      const maxDays = ctx.opt<number>('limits.maxDays');
      const resolvingDeferred = s.deferredExile?.resolveOnDay === s.day + 1;
      if (s.phase !== 'setup' && s.day >= maxDays && !resolvingDeferred) {
        ctx.pushFront({ type: 'game.end', winner: 'draw', reason: gameText(ctx.rules.locale, "超过 {0} 个白天仍未分出胜负。", maxDays) });
        return;
      }
      s.day = s.phase === 'setup' ? 1 : s.day + 1;
      s.phase = 'night';
      s.stage = gameText(ctx.rules.locale, "第{0}夜", s.day);
      s.night = { n: s.day, attacks: [], protections: [], lines: [] };
      delete s.dawnDreams;
      s.dayState = { direction: null, firstSpeaker: null, anchor: null, electionToday: false };
      ctx.pub('phase', gameText(ctx.rules.locale, "第{0}夜，天黑请闭眼。", s.day), { phase: 'night' });
      for (const mod of ctx.modulesInGame()) mod.nightStart?.(ctx);
      ctx.pushFront(
        ...s.rules.nightOrder.flatMap((id) => [
          { type: `night:${id}` },
          ...(id === 'nightmare' && s.rules.roles.includes('gravekeeper') ? [{ type: 'gravekeeper.notice' }] : []),
        ]),
        { type: 'night:abilities' },
        { type: 'night.resolve' },
        { type: 'day.start' },
      );
    },
  },

  /** 守卫、落刀、查验、用药都结束后一次结算。攻击被对应种类的保护挡住；身份模块可以修正（例如同守同救）。 */
  'night.resolve': {
    run(ctx) {
      const s = ctx.state;
      const night = s.night;
      if (!night) throw new Error(gameText(ctx.rules.locale, "night.resolve 缺少夜晚状态"));
      const rows: ResolutionRow[] = night.attacks.map((attack) => {
        const blockers = night.protections.filter((p) => p.target === attack.target && p.blocks.includes(attack.kind));
        return { attack, blockers, blocked: blockers.length > 0, causes: [attack.kind] };
      });
      for (const mod of ctx.modulesInGame()) mod.resolveNight?.(ctx, rows);
      resolveGuardAndSave(ctx, rows);

      const byTarget = new Map<Seat, Set<string>>();
      for (const r of rows) {
        if (r.blocked) continue;
        const set = byTarget.get(r.attack.target) ?? new Set<string>();
        for (const c of r.causes) set.add(c);
        byTarget.set(r.attack.target, set);
      }
      // 一梦同死可继续传播：目标也可能是本夜已行动的另一名摄梦能力持有者。
      const nativeDreamer = ctx.seatsOf('dream_catcher', false)[0];
      const links = [...(night.dreamLinks ?? [])];
      if (nativeDreamer !== undefined && night.dreamTarget !== undefined) links.push({ actor: nativeDreamer, target: night.dreamTarget });
      const linked = new Set<{ actor: Seat; target: Seat }>();
      const propagateDreamDeaths = () => {
        let changed = true;
        while (changed) {
          changed = false;
          for (const link of links) {
            if (linked.has(link) || !byTarget.has(link.actor) || !ctx.isAlive(link.target)) continue;
            linked.add(link);
            const causes = byTarget.get(link.target) ?? new Set<string>();
            const wasDead = byTarget.has(link.target);
            causes.add('dream_link');
            byTarget.set(link.target, causes);
            night.lines.push(gameText(ctx.rules.locale, '摄梦者（{0}）夜间出局，连带{1}梦游出局', seatLabel(link.actor, ctx.rules.locale), seatLabel(link.target, ctx.rules.locale)));
            if (!wasDead) changed = true;
          }
        }
      };
      propagateDreamDeaths();
      if (applyWolfBeautyPoisonCharm(ctx, byTarget)) propagateDreamDeaths();
      const deaths = [...byTarget.entries()]
        .filter(([seat]) => ctx.isAlive(seat))
        .map(([seat, causes]) => ({ seat, causes: [...causes], ...(night.feared === seat || night.sealedSeat === seat ? { shotBlocked: true } : {}) }))
        .sort((a, b) => a.seat - b.seat);

      s.pendingDeaths = { night: night.n, deaths, knife: night.knife ?? null };
      if (ctx.opt<boolean>('dream.protectAgainstDawnShot') && links.length && deaths.length) {
        const protectedSeats = night.protections.filter(p => p.kind === 'dream').map(p => p.target);
        s.dawnDreams = { night: night.n, protectedSeats, links };
      }
      const summary = deaths.length
        ? deaths.map((d) => `${seatLabel(d.seat, ctx.rules.locale)}（${d.causes.map((c) => gameText(ctx.rules.locale, CAUSE_LABEL[c] ?? c)).join('+')}）`).join('、')
        : gameText(ctx.rules.locale, "无人出局");
      night.lines.push(gameText(ctx.rules.locale, "结算：{0}", summary));
      s.history.nights.push({ n: night.n, lines: [...night.lines], deaths: deaths.map((d) => d.seat) });
      ctx.god('night.resolution', gameText(ctx.rules.locale, "第{0}夜结算：{1}", night.n, summary), {
        rows: rows.map((r) => ({ ...r.attack, blocked: r.blocked, blockers: r.blockers.map((b) => b.kind), causes: r.causes })),
        deaths,
      });
      for (const mod of ctx.modulesInGame()) mod.afterNight?.(ctx);
      activateAbilities(ctx);
      s.night = null;
    },
  },
  'night:abilities': {
    run(ctx) { ctx.pushFront(...abilityNightSteps(ctx, ctx.alive().filter((seat) => ctx.player(seat).role !== 'awakened_wolf'))); },
  },
  'ability.act': abilityAction,
};

export const describeDeaths = (seats: Seat[], locale: string | undefined = 'zh-CN'): string => (seats.length ? seatList(seats, locale) : gameText(locale, "无"));
