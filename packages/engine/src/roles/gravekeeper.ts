import { isNightFeared, notifyNightBlocked } from '../night-block';
import type { Ctx } from '../context';
import { gameText } from '@werewolf/protocol';
import { roleData } from '../role-data';
import { seatLabel } from '../text';
import type { RoleModule } from '../types';

function notifyGravekeepers(ctx: Ctx): void {
  const day = ctx.state.day - 1;
  if (day < 1) return;
  const exile = ctx.state.deaths.find((death) => death.day === day && death.via === 'exile');
  for (const seat of ctx.seatsOf('gravekeeper')) {
    if (isNightFeared(ctx, seat)) { notifyNightBlocked(ctx, seat, false); continue; }
    if (!exile) {
      (roleData(ctx.player(seat), 'gravekeeper').noExileDays ??= []).push(day);
      ctx.priv([seat], 'gravekeeper.none', gameText(ctx.rules.locale, '第{0}天没有玩家被放逐出局。', day), { day });
      continue;
    }
    const alignment = ctx.roleOf(exile.seat).faction;
    const label = gameText(ctx.rules.locale, alignment === 'wolf' ? '狼人阵营' : '好人阵营');
    roleData(ctx.player(seat), 'gravekeeper').records.push({ day, target: exile.seat, alignment });
    ctx.priv([seat], 'gravekeeper.result', gameText(ctx.rules.locale, '第{0}天被放逐的{1}属于{2}。', day, seatLabel(exile.seat, ctx.rules.locale), label),
      { day, target: exile.seat, alignment });
  }
}

export const gravekeeper: RoleModule = {
  id: 'gravekeeper', name: '守墓人', faction: 'good', category: 'god', maxPerGame: 1,
  summary: '每夜获知上一白天被放逐玩家的真实阵营；无人被放逐时也会获知。',
  setup(ctx, seats) {
    for (const seat of seats) Object.assign(roleData(ctx.player(seat), 'gravekeeper'), { records: [], noExileDays: [] });
  },
  nightStart(ctx) {
    if (!ctx.rules.roles.includes('nightmare')) notifyGravekeepers(ctx);
  },
  steps: { 'gravekeeper.notice': { run: notifyGravekeepers } },
  knowledge(ctx, seat) {
    return roleData(ctx.player(seat), 'gravekeeper').records.map((record) => ({ seat: record.target, kind: 'alignment', alignment: record.alignment, source: 'autopsy' }));
  },
  appendix(ctx, seat) {
    const { records, noExileDays = [] } = roleData(ctx.player(seat), 'gravekeeper');
    const locale = ctx.rules.locale;
    const entries = [
      ...records.map((record) => ({ day: record.day, text: gameText(locale, '第{0}天 {1}={2}', record.day,
        seatLabel(record.target, locale), gameText(locale, record.alignment === 'wolf' ? '狼人阵营' : '好人阵营')) })),
      ...noExileDays.map((day) => ({ day, text: gameText(locale, '第{0}天无人被放逐出局', day) })),
    ].sort((a, b) => a.day - b.day);
    return [entries.length ? gameText(locale, '你的验尸记录：{0}。', entries.map((entry) => entry.text).join('；'))
      : gameText(locale, '你还没有验尸记录。')];
  },
  ruleCard(rules) {
    return [gameText(rules.locale, '守墓人：从第2夜起，法官自动私下告知上一白天因放逐投票出局玩家的真实阵营，不告知具体身份；无人被放逐出局时也会告知。自爆、决斗及白痴翻牌未出局不算放逐出局。')];
  },
};
