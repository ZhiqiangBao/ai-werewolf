import { baseGameLanguage, gameText, isEnglishGameLocale } from '@werewolf/protocol';
import type { RuleSet } from '@werewolf/protocol';
import { getRole, modulesIn } from './registry';
import type { RoleModule } from './types';

const CATEGORY_ORDER: Record<string, number> = { wolf: 0, villager: 1, god: 2 };

function naturalList(items: readonly string[], locale: string | undefined, conjunction = 'and'): string {
  if (!isEnglishGameLocale(locale)) return items.join('、');
  if (items.length < 2) return items[0] ?? '';
  const first = items[0] ?? '';
  const last = items[items.length - 1] ?? '';
  return items.length === 2 ? `${first} ${conjunction} ${last}` : `${items.slice(0, -1).join(', ')}, ${conjunction} ${last}`;
}

function composition(rules: RuleSet): string {
  const counts = new Map<string, number>();
  for (const r of rules.roles) counts.set(r, (counts.get(r) ?? 0) + 1);
  const names = [...counts.entries()]
    .map(([id, n]) => ({ mod: getRole(id), n }))
    .sort((a, b) => (CATEGORY_ORDER[a.mod.category] ?? 9) - (CATEGORY_ORDER[b.mod.category] ?? 9))
    .map(({ mod, n }) => (n > 1 ? `${gameText(rules.locale, mod.name)} ×${n}` : gameText(rules.locale, mod.name)));
  return naturalList(names, rules.locale);
}

/** 公共规则卡：所有座位收到完全相同的文字，只由规则对象和身份模块生成。 */
export function buildRuleCard(rules: RuleSet): string {
  const v = rules.values;
  const mods = modulesIn(rules);
  const phaseOwner = new Map<string, RoleModule>();
  const phaseNames = new Map<string, string>();
  for (const m of mods) {
    if (m.nightPhase) { phaseOwner.set(m.nightPhase.id, m); phaseNames.set(m.nightPhase.id, gameText(rules.locale, m.name)); }
    for (const phase of m.nightPhases ?? []) {
      if (phase.shared) continue;
      phaseOwner.set(phase.id, m);
      phaseNames.set(phase.id, gameText(rules.locale, phase.name));
    }
  }
  const gods = mods.filter((m) => m.category === 'god').map((m) => gameText(rules.locale, m.name));
  const hasHunter = mods.some((m) => m.id === 'hunter');
  const hunterShotVersion = rules.hunterShotVersion;
  const unifiedAwakenedNight = rules.awakenedNightVersion === 2 || rules.awakenedNightVersion === 3;
  const canExplode = mods.some((m) => m.canExplode) && v['explode.enabled'] === true;
  const sheriff = v['sheriff.enabled'] === true;
  const noExileOnTie = v['vote.tiePolicy'] === 'no_exile';
  const electionExplosionPolicy = v['sheriff.explodeInElection'];
  const electionNightCanMerge = sheriff && canExplode && electionExplosionPolicy === 'postpone_vote' &&
    (v['sheriff.timing'] === 'before_announcement' || (rules.electionVersion ?? 1) >= 2);
  const electionNightStaysSeparate = sheriff && canExplode && electionExplosionPolicy !== 'postpone_vote' &&
    v['sheriff.timing'] === 'before_announcement';
  const has = (id: string) => rules.roles.includes(id);
  const hasWhiteWolfKing = has('white_wolf_king');
  const hasSharedWolfTeam = has('wolf_king') || hasWhiteWolfKing || has('wolf_beauty') || has('nightmare') || has('blood_moon_apostle') || has('wolf_witch') || has('time_wolf_queen');
  const nightOrderNames = rules.nightOrder.map((id) => {
    if (unifiedAwakenedNight && (id === 'awakened_mimic' || id === 'awakened')) return gameText(rules.locale, "觉醒隐狼模仿或发动已学技能");
    if (id === 'werewolf' && hasSharedWolfTeam) return gameText(rules.locale, '狼队');
    return phaseNames.get(id) ?? (id === 'werewolf' ? gameText(rules.locale, "狼人") : id);
  });
  if (has('miracle_merchant')) nightOrderNames.push(gameText(rules.locale, '幸运儿技能'));
  const canHunterBeShot = hasHunter && (has('awakened_wolf') || has('wolf_king')) && hunterShotVersion === 2 && rules.deathResolutionVersion === 2;
  const causes: string[] = [];
  const attackBlockers = [
    ...(has('guard') ? [gameText(rules.locale, "守卫的保护")] : []),
    ...(has('dream_catcher') ? [gameText(rules.locale, "摄梦的保护")] : []),
    ...(has('miracle_merchant') ? [gameText(rules.locale, "幸运儿的守护")] : []),
    ...(has('awakened_wolf') && has('guard') ? [gameText(rules.locale, "模仿守卫的保护")] : []),
    ...(has('witch') ? [gameText(rules.locale, "女巫的解药")] : []),
  ];
  const hasWolfAttack = has('werewolf') || hasSharedWolfTeam || mods.some((mod) => mod.soloWolfKnife);
  if (hasWolfAttack) causes.push(attackBlockers.length
    ? gameText(rules.locale, "狼人选择攻击玩家，且攻击未被{0}阻止时，该玩家出局。", naturalList(attackBlockers, rules.locale, 'or'))
    : gameText(rules.locale, "狼人选择攻击玩家时，该玩家出局。"));
  if (has('witch')) causes.push(has('dream_catcher')
    ? gameText(rules.locale, has('awakened_wolf') ? '女巫或模仿女巫使用毒药，且毒药未被本局可用的防护挡住时，目标出局。' : '女巫使用毒药，且毒药未被摄梦保护挡住时，目标出局。')
    : has('awakened_wolf')
    ? gameText(rules.locale, has('guard')
      ? "女巫或模仿女巫使用毒药，且毒药未被本局可用的防护挡住时，目标出局。"
      : "女巫或模仿女巫使用毒药时，目标出局。")
    : gameText(rules.locale, "女巫使用毒药时，目标出局。"));
  if (has('miracle_merchant')) {
    causes.push(gameText(rules.locale, has('dream_catcher') ? '幸运儿使用毒药，且毒药未被摄梦保护挡住时，目标出局。' : '幸运儿使用毒药时，目标出局。'));
    causes.push(gameText(rules.locale, "奇迹商人向狼人赠予技能后，商人因反噬出局；守护和解药不能阻止反噬。"));
  }
  if (has('wolf_king')) causes.push(gameText(rules.locale, "狼王获准并实际开枪后，被击中的玩家出局。"));
  causes.push(gameText(rules.locale, "白天放逐投票确定并由法官确认的玩家出局。"));
  if (canExplode) causes.push(gameText(rules.locale, "狼人按本局允许的时机自爆后立即出局。"));
  const hasGuardAndSaveOut = (has('guard') || has('miracle_merchant')) && has('witch') && v['resolve.guardAndSaveKills'] === true;
  const guardAndSaveActorsText = has('miracle_merchant')
    ? gameText(rules.locale, has('guard') && has('awakened_wolf') ? "守卫、模仿守卫或幸运儿" : has('guard') ? "守卫或幸运儿" : "幸运儿")
    : has('awakened_wolf') && has('guard')
    ? gameText(rules.locale, "守卫或模仿守卫")
    : gameText(rules.locale, "守卫");
  const canHunterCauseShot = hasHunter && (
    (hasWolfAttack && v['hunter.shootOnKnife'] === true) ||
    v['hunter.shootOnVote'] === true ||
    ((has('witch') || has('miracle_merchant')) && v['hunter.shootOnPoison'] === true) ||
    (hasGuardAndSaveOut && v['hunter.shootOnGuardAndSave'] === true) ||
    canHunterBeShot
  );
  if (has('wolf_beauty')) causes.push(gameText(rules.locale, v['wolf_beauty.poisonCharm']
    ? '狼美人被毒或被放逐且胜负未分时，当夜被魅惑的存活目标殉情出局。'
    : '狼美人被放逐且胜负未分时，当夜被魅惑的存活目标殉情出局。'));
  if (has('dream_catcher')) causes.push(gameText(rules.locale, '摄梦人连续两夜选择同一梦游者，或摄梦人夜间出局时，其当夜梦游者出局。'));
  if (has('dream_catcher') && has('witch')) causes.push(gameText(rules.locale, '梦游保护与女巫解药同时作用于刀口时，解药照常消耗，梦游保护本身不触发同守同救。'));
  if (has('dream_catcher') && hasGuardAndSaveOut) causes.push(gameText(rules.locale, '若同一刀口另有守卫或本局适用的守护与解药同时作用，仍按同守同救规则出局；连梦不提供梦游保护。'));
  if (has('wolf_witch')) causes.push(gameText(rules.locale, '从第2夜起，狼巫查验纯白之女时令其出局；守护和解药不能阻止。'));
  if (has('pure_white_maiden')) causes.push(gameText(rules.locale, '从第2夜起，纯白之女查验狼人阵营时令目标出局；守护和解药不能阻止。'));
  if (has('cupid')) causes.push(gameText(rules.locale, '胜负未分时，情侣一方出局会令存活的另一方殉情出局。'));
  if (has('demon_hunter')) causes.push(gameText(rules.locale, '猎魔人狩猎狼人阵营时目标出局，狩猎好人阵营时猎魔人反噬出局。'));
  if (has('knight')) causes.push(gameText(rules.locale, '骑士发起决斗时，狼人目标或决斗失败的骑士出局。'));
  if (canHunterCauseShot) causes.push(gameText(rules.locale, "猎人获准并实际开枪后，被击中的玩家出局。"));
  const sentenceSeparator = isEnglishGameLocale(rules.locale) ? ' ' : '';
  const resumeOrder = (rules.electionVersion ?? 1) >= 2
    ? gameText(rules.locale, rules.deathResolutionVersion === 2
      ? "先确认是否有狼人再次自爆，再按原报名、退出竞选情况和投票轮次直接续投，不重新报名或发言；警长选举结束或被自爆中断后，才通报昨夜出局结算情况并判定胜负，胜负未分才处理出局技能。夜间将出局的玩家仍保留当时的竞选资格，不提前排除。"
      : "先确认是否有狼人再次自爆，再按原报名、退出竞选情况和投票轮次直接续投，不重新报名或发言；警长选举结束或被自爆中断后，才通报昨夜出局结算情况并处理出局职责。夜间将出局的玩家仍保留当时的竞选资格，不提前排除。")
    : gameText(rules.locale, rules.deathResolutionVersion === 2
      ? "先通报昨夜出局结算情况并判定胜负，胜负未分才处理出局技能，再按原报名、退出竞选情况和投票轮次直接续投，不重新报名或发言。"
      : "先通报昨夜出局结算情况并处理出局职责，再按原报名、退出竞选情况和投票轮次直接续投，不重新报名或发言。");
  const L: string[] = [];

  L.push(gameText(rules.locale, "【本局规则 · {0}】", rules.presetName));
  L.push(gameText(rules.locale, "## 身份与阵营"));
  L.push(gameText(rules.locale, "· 本局 {0} 人：{1}。配置公开，每个座位的身份随机发放、不公开。", rules.playerCount, composition(rules)));
  if (gods.length) L.push(gameText(rules.locale, "· 神职指平民和狼人以外的特殊身份；本局神职包括{0}。", naturalList(gods, rules.locale)));
  else L.push(gameText(rules.locale, "· 本局没有神职身份。"));
  L.push(gameText(rules.locale, "· 你的目标是帮助自己真实身份所属的阵营获胜。平民和神职属于好人阵营，狼人属于狼人阵营。发言声称和查验表现都不改变真实身份或所属阵营。"));

  L.push(gameText(rules.locale, "## 出局"));
  L.push(gameText(rules.locale, "· 出局是指法官确认一名玩家不再参加白天讨论、投票和夜间行动；尚未出局的玩家称为存活玩家。获准的出局职责按下文处理。"));
  L.push(gameText(rules.locale, "· 本局可能造成出局的情况："));
  for (const cause of causes) L.push(`  - ${cause}`);
  if (hasGuardAndSaveOut) L.push(gameText(rules.locale, "  - {0}当晚守护，且女巫同时救治同一名狼人攻击目标时（同守同救），该玩家仍会出局。", guardAndSaveActorsText));
  if (has('idiot')) L.push(gameText(rules.locale, "· 白痴例外：首次被放逐时翻牌并留在场上；之后再次被放逐才出局。"));
  L.push(gameText(rules.locale, v['death.revealRole'] === true
    ? '· 法官在夜间行动结束后统一结算，天亮通报夜间出局时公开出局者身份。无人出局则宣布平安夜。放逐确认时也公开出局者身份。'
    : "· 夜间行动全部结束后，法官统一计算攻击、守护和用药结果。被狼人选为攻击目标不等于已经出局。通常在法官通报昨夜出局结算情况时确认夜间出局；公布出局名单，无人出局则宣布平安夜。通报不公开出局原因或身份，规则要求公开时除外。"));
  if (electionNightCanMerge) L.push(gameText(rules.locale, "· 若警长竞选自爆时昨夜出局结算情况尚未通报，法官先通报夜间出局，再将这些出局与自爆一并纳入同一次胜负判定。"));
  if (electionNightStaysSeparate) L.push(gameText(rules.locale, "· 若警长竞选自爆时昨夜出局结算情况尚未通报，先单独结算自爆者；仅对局仍继续时才另行通报并结算夜间出局。"));
  L.push(gameText(rules.locale, "· 出局不等于所在阵营失败；玩家最终以真实身份所属阵营的胜负作为自己的胜负。"));

  L.push(gameText(rules.locale, "## 胜负与结算"));
  L.push(
    has('cupid') || has('admirer')
      ? gameText(rules.locale, '· 同阵营情侣维持原阵营，暗恋者个人胜负随对象归属；没有第三方时按本局普通规则判定阵营胜负。')
      : v.winCondition === 'side'
      ? gameText(rules.locale, "· 好人阵营：所有狼人阵营成员出局即获胜。狼人阵营：所有平民出局，或所有神职（{0}）出局即获胜（屠边）。", naturalList(gods, rules.locale, 'or'))
      : gameText(rules.locale, "· 好人阵营：所有狼人阵营成员出局即获胜。狼人阵营：所有好人出局即获胜（屠城）。"),
  );
  if (has('cupid')) L.push(gameText(rules.locale, '· 人狼恋成立时，只要第三方仍有存活者，好人和狼人都不能获胜；仅剩第三方存活时第三方获胜。第三方全部出局后按好人、狼人存活情况判胜；同时满足时依次为好人、第三方、狼人优先。'));
   L.push(gameText(rules.locale, rules.deathResolutionVersion === 2
     ? sheriff
       ? "· 每次确认新的出局后，先判定胜负；同一时点确认多人出局时，先让这些出局一并生效，再统一判定胜负。胜负已分则立即结束，不再处理出局技能、警徽或遗言；胜负未分才处理符合条件的出局技能。若技能造成新的出局，先判定胜负，胜负未分再继续结算；仍未分才处理警徽，最后由有遗言资格者发表遗言。双方同时满足胜利条件时，好人优先。"
       : "· 每次确认新的出局后，先判定胜负；同一时点确认多人出局时，先让这些出局一并生效，再统一判定胜负。胜负已分则立即结束，不再处理出局技能或遗言；胜负未分才处理符合条件的出局技能。若技能造成新的出局，先判定胜负，胜负未分再继续结算；最后由有遗言资格者发表遗言。双方同时满足胜利条件时，好人优先。"
     : "· 胜负结算：先处理本次出局触发的技能及其引发的后续出局，再判定胜负；双方同时满足胜利条件时，好人优先。"));

  L.push(gameText(rules.locale, "## 夜晚与身份技能"));
  L.push(gameText(rules.locale, "· 第 N 夜在第 N 天之前；夜间的「今晚」指本夜，第 N 天的「昨夜」指第 N 夜、「今晚」指第 N+1 夜。"));
  L.push(
    gameText(rules.locale, "· 夜间行动顺序：{0}。某身份没有可以行动的玩家时，法官不再询问该身份。", nightOrderNames.join(' → ')),
  );
  if (hasWolfAttack) L.push(gameText(rules.locale, "· 狼人的攻击不会取消目标当夜尚未完成的行动。"));
  if (has('gravekeeper')) L.push(gameText(rules.locale, has('nightmare')
    ? '· 从第2夜起，守墓人于恐惧结算后自动收到上一日放逐阵营通知，无需提交；被恐惧时不会收到验尸结果。'
    : '· 从第2夜起，守墓人的上一日放逐阵营通知在开夜时自动发送，先于夜间主动行动，无需提交。'));
  if (has('witch')) L.push(gameText(rules.locale, has('awakened_wolf')
    ? "· 女巫或模仿女巫的毒药不会取消目标当夜尚未完成的行动。"
    : "· 女巫的毒药不会取消目标当夜尚未完成的行动。"));
  if (has('wolf_witch') && has('pure_white_maiden')) L.push(gameText(rules.locale, '· 狼巫与纯白之女同夜互验时，查杀不取消对方当夜行动，统一结算出局。'));
  const describedNightRoles = new Set<RoleModule>();
  for (const phaseId of rules.nightOrder) {
    const mod = phaseOwner.get(phaseId);
    if (hasSharedWolfTeam && phaseId === 'werewolf') {
      const recognitionRule = rules.nightmareRecognitionVersion === 2
        ? '· 首夜狼队第一次睁眼时互认，随后按当夜规则行动。'
        : '· 狼队成员互知队友座位，共同参与狼队夜间行动。';
      L.push(gameText(rules.locale, v['wolf.knowTeammates']
        ? recognitionRule
        : '· 狼队：开局不提供队友名单；当夜参与狼队行动的玩家会看到彼此座位和投刀选择。'));
      L.push(gameText(rules.locale, Number(v['wolf.discussRounds']) > 0
        ? '· 多名狼队成员存活时，按座位号依次密谈 {0} 轮；只剩一人时直接提交刀口。'
        : '· 狼队不进行密谈，直接提交刀口。', Number(v['wolf.discussRounds'])));
      L.push(gameText(rules.locale, '· 当夜参与的存活狼队成员同时秘密提交刀口；提交结束后，各自选择及最终刀口只向参与者公开。'));
      if (v['wolf.allowEmpty']) L.push(gameText(rules.locale, '· 可以空刀，空刀不计票；所有参与者均空刀才没有刀口。'));
      L.push(gameText(rules.locale, v['wolf.allowTeammateTarget'] ? '· 可选择自己或存活队友作为刀口。' : '· 不能选择自己或狼队友作为刀口。'));
      L.push(gameText(rules.locale, Number(v['wolf.killRounds']) > 1
        ? '· 得票最多的玩家成为刀口；并列时向参与狼队成员公布选择并重投一次，仍并列取座位号较小者。'
        : '· 得票最多的玩家成为刀口；并列时取座位号较小者。'));
      continue;
    }
    if (mod && !describedNightRoles.has(mod)) {
      describedNightRoles.add(mod);
      for (const line of mod.ruleCard?.(rules) ?? []) L.push(`· ${line}`);
    }
  }
  if (has('miracle_merchant')) {
    L.push(gameText(rules.locale, '· 常规身份行动结束后，拥有未使用获赐技能的幸运儿行动，然后统一结算夜间结果。'));
    L.push(gameText(rules.locale, '· 奇迹商人：从首夜起，每晚可等待或向一名其他存活玩家赠予一次查验、毒药或守护。整局仅能赠予一次，等待保留机会；选中狼人同样消耗机会并使商人反噬出局。'));
    L.push(gameText(rules.locale, '· 获赐的好人私下成为幸运儿，保留原身份与阵营；获赐平民仍计入平民。狼人不会收到赠予通知或技能。'));
    L.push(gameText(rules.locale, '· 幸运儿从获赐当夜起，可在本职行动结束后使用一次获赐技能，或跳过留待以后存活的夜晚。查验和毒药只能选择其他存活玩家；守护可选择自己，只阻挡当夜狼刀。'));
    L.push(gameText(rules.locale, '· 同一玩家同夜的本职和获赐查验不能选同一目标；两次毒药不能选同一目标；两次守护不能选同一目标。不同玩家的选择互不公开，也可以选择同一目标。'));
    if (v['guard.noConsecutive']) L.push(gameText(rules.locale, '· 守卫获赐守护时，两次守护都不能选择本人前一夜实际守过的目标；前一夜空守或跳过不产生禁守目标。'));
  }
  if (has('time_wolf_queen') && !v['time_wolf.reflectSkills']) L.push(gameText(rules.locale, '· 蚀时封锁狼队成员时，该成员当夜不能参与密谈或落刀；其他未被封锁的狼队成员仍可行动。'));
  if (has('gargoyle')) L.push(gameText(rules.locale, '· 普通狼队与石像鬼互不知晓身份；石像鬼接刀前不参与普通狼队行动。'));
  if (has('blood_moon_apostle')) for (const line of getRole('blood_moon_apostle').ruleCard?.(rules) ?? []) L.push(`· ${line}`);
  if (has('wolf_beauty')) L.push(gameText(rules.locale, '· 狼美人参与狼队行动，但不能自爆。'));
  if (has('wolf_beauty')) {
    L.push(gameText(rules.locale, v['wolf_beauty.poisonCharm']
      ? '· 狼美人被毒且胜负未分时触发夜间殉情。被放逐且胜负未分时也触发。死于狼刀、同守同救或决斗时不触发。'
      : '· 狼美人仅在被放逐且胜负未分时触发殉情；死于狼刀、毒药、同守同救或决斗时不触发。'));
    if (hasHunter) {
      if (v['wolf_beauty.charmOnHunterShot']) L.push(gameText(rules.locale, '· 狼美人被猎人射中且胜负未分时，当夜被魅惑的存活目标殉情。'));
      L.push(gameText(rules.locale, '· 猎人被狼美人连带殉情时不能开枪。'));
    }
  }
  if (has('knight') && has('wolf_king')) L.push(gameText(rules.locale, '· 狼王被骑士决斗出局时不能开枪。'));
  if (has('knight') && hasHunter) L.push(gameText(rules.locale, '· 骑士与猎人决斗时，猎人作为好人存活，骑士出局；猎人不会获得开枪机会。'));
  if (has('knight') && sheriff) L.push(gameText(rules.locale, '· 骑士决斗造成警长出局时先判定胜负；胜负未分才由出局警长移交或撕毁警徽，再继续后续流程。'));

  if (has('wolf_king')) {
    if (hasHunter && canHunterBeShot) L.push(gameText(rules.locale, '· 本局狼王开枪采用 WPL 判例。'));
    L.push(gameText(rules.locale, has('dream_catcher')
      ? '· 狼王：被放逐、死于狼刀或同守同救时，若胜负未分，法官私下询问本人是否向一名存活玩家开枪；死因包含毒药、自爆、连梦或梦游连带时不能开枪，即使同时包含可开枪的死因也不能开枪。'
      : '· 狼王：被放逐、死于狼刀或同守同救时，若胜负未分，法官私下询问本人是否向一名存活玩家开枪；死因包含毒药或自爆时不能开枪。'));
    if (hasHunter && hunterShotVersion === 2 && rules.deathResolutionVersion === 2) L.push(gameText(rules.locale, '· 狼王被猎人开枪带走时，也可能在胜负未分且不含禁枪死因时开枪。'));
    L.push(gameText(rules.locale, v['hunter.declineReveals'] ? '· 狼王开枪或放弃时均公开狼王身份。' : '· 狼王开枪公开狼王身份及目标；放弃不公开身份。'));
    if (canExplode) L.push(gameText(rules.locale, '· 狼王可以按本局自爆窗口自爆，公开狼王身份且不能开枪。'));
  }
  if (hasWhiteWolfKing) {
    L.push(gameText(rules.locale, '· 白狼王参与狼队行动。被放逐、夜里出局或中枪时，白狼王没有出局技能。'));
    if (canExplode) L.push(gameText(rules.locale, '· 白狼王可在本局允许的窗口只自爆，或自爆并带走一名其他存活玩家。自爆时亮出白狼王牌。被带走者没有遗言，猎人被带走时不能开枪。胜负未分时，出局警长照常处理警徽。'));
  }
  const dayRoles = mods.filter((m) => !m.nightPhase && !m.nightPhases?.length && m.ruleCard);
  if (dayRoles.length || has('villager')) {
    L.push(gameText(rules.locale, "· 其他身份技能"));
    if (has('villager')) L.push(gameText(rules.locale, has('miracle_merchant') ? "· 平民：本职没有夜间技能，但获赐后可以使用幸运儿技能。" : "· 平民：没有夜间技能。"));
    for (const m of dayRoles) for (const line of m.ruleCard?.(rules) ?? []) L.push(`· ${line}`);
  }

  if (sheriff) {
    L.push(gameText(rules.locale, "## 警长竞选"));
    const timing =
      v['sheriff.timing'] === 'before_announcement'
        ? gameText(rules.locale, "第 1 天先竞选，再通报昨夜出局结算情况；夜间将出局的玩家公布前仍可按当时资格参与竞选，其资格不代表已确认存活。")
        : gameText(rules.locale, "第 1 天先通报昨夜出局结算情况、完成首夜遗言，再竞选警长。");
    const voters = v['sheriff.withdrawnCanVote']
      ? gameText(rules.locale, "未报名竞选的玩家和退出竞选的玩家投票")
      : gameText(rules.locale, "只有未报名竞选的玩家投票（报名竞选过的玩家包括退出竞选者都不能投）");
    const explodeRule = !canExplode || !sheriff
      ? ''
      : v['sheriff.explodeInElection'] === 'postpone_vote'
        ? v['sheriff.timing'] === 'before_announcement'
          ? gameText(rules.locale, rules.deathResolutionVersion === 2
              ? "首次竞选自爆后先公布昨夜出局结算情况并判定胜负；胜负未分才继续处理猎枪等出局职责；再由有遗言资格的自爆者和夜间出局者按本局规则遗言并入夜。若对局仍未结束，竞选才延期至次日，{0}续投前存活狼人可再次选择自爆；再次自爆后本局不再选出警长。已公布出局或退出竞选者不能参选；原本没有报名的玩家仍保留投票资格；平票按规则处理。"
              : "首次竞选自爆后先公布昨夜出局结算情况、处理猎枪等出局职责；胜负未分时，由有遗言资格的自爆者和夜间出局者按本局规则遗言，随后入夜。竞选延期至次日，{0}续投前存活狼人可再次选择自爆；再次自爆后本局不再选出警长。已公布出局或退出竞选者不能参选；原本没有报名的玩家仍保留投票资格；平票按规则处理。", resumeOrder)
          : gameText(rules.locale, rules.deathResolutionVersion === 2
              ? "首次竞选自爆后判定自爆造成出局后的胜负；胜负未分才处理猎枪等出局职责，再由符合本局遗言资格的自爆者按规则遗言并入夜。若对局仍未结束，竞选才延期至次日，{0}续投前存活狼人可再次选择自爆；再次自爆后本局不再选出警长。已公布出局或退出竞选者不能参选；原本没有报名的玩家仍保留投票资格；平票按规则处理。"
              : "首次竞选自爆后处理猎枪等出局职责；胜负未分时，由符合本局遗言资格的自爆者按规则遗言并入夜。竞选延期至次日，{0}续投前存活狼人可再次选择自爆；再次自爆后本局不再选出警长。已公布出局或退出竞选者不能参选；原本没有报名的玩家仍保留投票资格；平票按规则处理。", resumeOrder)
      : v['sheriff.explodeInElection'] === 'postpone'
         ? gameText(rules.locale, "竞选尚未选出警长时有狼人自爆，竞选推迟到下一个白天；续选时保留未退出且仍存活的原候选人，候选人多于一名时重新进行竞选发言。若再次自爆，本局不再选出警长。")
        : gameText(rules.locale, "竞选尚未选出警长时有狼人自爆，本局不再选出警长。");
    L.push(
      gameText(rules.locale, "· 警长竞选：{0}有竞选资格的玩家同时选择是否报名竞选；无人报名或全员报名则本局没有警长，只有一名候选人时直接当选。", timing) +
        sentenceSeparator +
        gameText(rules.locale, "候选人从随机起点、按随机方向依次竞选发言；候选人可以退出竞选。") +
        ((rules.electionVersion ?? 1) >= 3 ? sentenceSeparator + gameText(rules.locale, "普通竞选发言期间可在他人发言时退出竞选，但不能插话或打断。发言结束后未退出者同时最终确认去留，确认不可修改、超时默认继续；确认完公布退出者并投票。平票候选人的补充发言和投票时不能退出竞选。") : ''),
    );
     L.push(gameText(rules.locale, "· 警长投票：{0}。符合资格的投票人同时秘密提交，每人 1 票，票齐后公开谁投给谁{1}。最高票并列时，并列候选人依次补充发言，之后除并列候选人外的其他存活玩家再投一次。再次平票、没有可投票的玩家或没有有效票时，本局没有警长。", voters, v['vote.allowAbstain'] ? gameText(rules.locale, "，可以弃票") : ''));
    if (explodeRule) L.push(gameText(rules.locale, "· 竞选自爆：{0}", ((rules.electionVersion ?? 1) >= 4 ? gameText(rules.locale, '以下续选规则适用于已经完成报名的竞选。') : '') + explodeRule));
  }
  L.push(gameText(rules.locale, sheriff ? "## 警徽、白天发言与放逐" : "## 白天发言与放逐"));
  if (sheriff) L.push(gameText(rules.locale, noExileOnTie
    ? '· 警徽：任何阵营均可竞选警长。放逐投票中警长有效票计 1.5 票，其他玩家的有效票各计 1 票。警长出局后可向存活玩家移交警徽或撕毁。移交不转移身份技能或私密记录。'
    : "· 警徽：警长是竞选职务，任何阵营均可竞选，不代表阵营。放逐首轮和放逐平票后的再次投票中，警长有效票均计 1.5 票，其他玩家的有效票各计 1 票；如果警长是放逐平票后参与补充发言的并列玩家之一，则不能参加该轮投票。出局后由警长本人向存活玩家移交或撕毁警徽；移交不转移身份技能或私密记录。"));
  L.push(gameText(rules.locale, "· 每个白天的普通讨论都在昨夜出局结算情况通报并完成相应结算后开始。") + (sheriff && canExplode && v['sheriff.explodeInElection'] === 'postpone_vote' ? sentenceSeparator + ((rules.electionVersion ?? 1) >= 2 ? gameText(rules.locale, (rules.electionVersion ?? 1) >= 4 ? '已完成报名的延期续选优先于通报：有候选人时先确认是否自爆；无人参选则直接结束，只有一人则直接当选，其他情况续投。选举结束或被自爆中断后，再通报昨夜出局结算情况。' : "延期续选时，警长选举优先于通报：先确认是否自爆并续投；选举结束或被自爆中断后，再通报昨夜出局结算情况。") : gameText(rules.locale, "延期后直接继续警长选举时，也先通报昨夜出局结算情况再续投。")) : ''));
  const anchor = v['speech.anchor'] === 'knife_first'
    ? gameText(rules.locale, "法官先检查狼人选择的攻击目标：若该目标昨夜出局，就以该目标为发言依据；若该目标没有出局，就从其他昨夜出局玩家中选择座位号最小者作为发言依据")
    : gameText(rules.locale, "法官从昨夜出局玩家中随机选择一人作为发言依据");
  if (sheriff) L.push(gameText(rules.locale, "· 有警长时的白天发言顺序：警长选择顺时针（座位号增大）或逆时针（座位号减小）；从警长座位之后沿所选方向遇到的第一名存活玩家开始，存活玩家依次发言，警长最后发言。"));
  L.push(gameText(rules.locale, sheriff
    ? "· 没有警长时的白天发言顺序：法官随机选择并公布顺时针或逆时针方向。昨夜有人出局时，{0}；法官沿所选方向从发言依据座位之后寻找第一名存活玩家作为起点。昨夜无人出局时，法官从存活玩家中随机选择起点。"
    : "· 白天发言顺序：法官随机选择并公布顺时针或逆时针方向。昨夜有人出局时，{0}；法官沿所选方向从发言依据座位之后寻找第一名存活玩家作为起点。昨夜无人出局时，法官从存活玩家中随机选择起点。", anchor));
  L.push(gameText(rules.locale, sheriff
    ? "· 白天普通讨论按法官公布顺序逐一进行；玩家说完自己的发言后，法官立即点名下一名玩家；全部玩家各说完一次后进入投票；平票补充发言、警长竞选发言和遗言另由法官点名。"
    : noExileOnTie
      ? '· 白天普通讨论按法官公布顺序逐一进行。全部玩家各说完一次后进入投票，遗言另由法官点名。'
      : "· 白天普通讨论按法官公布顺序逐一进行；玩家说完自己的发言后，法官立即点名下一名玩家；全部玩家各说完一次后进入投票；平票补充发言和遗言另由法官点名。"));
  L.push(gameText(rules.locale, "· 放逐投票：存活玩家同时秘密投票，票齐后公开谁投了谁{0}{1}，超时未投记为弃票。", v['vote.allowSelf'] ? gameText(rules.locale, "，可以投自己") : gameText(rules.locale, "，不能投自己"), v['vote.allowAbstain'] ? gameText(rules.locale, "，可以弃票") : ''));
  L.push(gameText(rules.locale, has('idiot')
    ? "· 放逐结果：最高票玩家被放逐并出局；如果最高票玩家是白痴，按上文白痴例外处理。"
    : "· 放逐结果：最高票玩家被放逐并出局。"));
  L.push(gameText(rules.locale, noExileOnTie
    ? '· 最高票并列时，今天无人出局，不进行补充发言或再次投票。'
    : "· 最高票并列时，并列玩家依次补充发言，其他存活玩家在并列玩家中再投一次（正在补充发言的玩家不能投票）；再次平票、没有可投票的玩家或没有有效票时，当天无人因这次放逐投票出局。"));
  if (canExplode) {
    const electionCanPostpone = sheriff && (v['sheriff.explodeInElection'] === 'postpone_vote' || v['sheriff.explodeInElection'] === 'postpone');
    L.push(gameText(rules.locale, electionCanPostpone ? "## 自爆与延期竞选" : "## 自爆"));
    const badgeOnExplosion = sheriff ? gameText(rules.locale, "若自爆者是警长，先由本人选择移交或撕毁警徽；") : '';
    const window =
      v['explode.window'] === 'interrupt'
        ? gameText(rules.locale, sheriff
          ? "普通狼人可以在竞选发言、白天发言、平票后的补充发言及非自爆结算的遗言期间随时自爆；自爆结算产生的遗言不开放再次自爆。"
          : "普通狼人可以在白天发言、平票后的补充发言及非自爆结算的遗言期间随时自爆；自爆结算产生的遗言不开放再次自爆。")
        : v['explode.window'] === 'between_speeches'
          ? gameText(rules.locale, sheriff
            ? "每段发言（含竞选、平票后的补充发言及非自爆结算的遗言）开始之前，存活普通狼人可以选择自爆；多人同时选择时由座位号最小者自爆，自爆结算产生的遗言不再询问自爆。"
            : "每段白天发言（含平票后的补充发言及非自爆结算的遗言）开始之前，存活普通狼人可以选择自爆；多人同时选择时由座位号最小者自爆，自爆结算产生的遗言不再询问自爆。")
          : gameText(rules.locale, sheriff
            ? "普通狼人只能在轮到自己发言（竞选、白天、平票后的补充发言，不含遗言）时选择自爆。"
            : "普通狼人只能在轮到自己白天发言或平票后的补充发言时选择自爆。");
    const wolfWindow = hasSharedWolfTeam && sheriff
      ? gameText(rules.locale, v['explode.window'] === 'interrupt' ? '存活狼队成员可以在竞选发言、白天发言、平票补充发言及非自爆结算的遗言期间随时自爆；自爆结算产生的遗言不开放再次自爆。' : v['explode.window'] === 'between_speeches' ? '每段发言（含竞选、平票补充发言及非自爆结算的遗言）开始前询问存活狼队成员是否自爆；多人同时选择时由座位号最小者自爆，自爆结算产生的遗言不再询问自爆。' : '存活狼队成员只能在轮到自己发言（竞选、白天、平票补充发言，不含遗言）时自爆。')
      : window;
    const eligibleWolfWindow = has('wolf_beauty') && sheriff
      ? gameText(rules.locale, v['explode.window'] === 'interrupt'
        ? '可自爆的存活狼队成员可以在竞选发言、白天发言、平票补充发言及非自爆结算的遗言期间随时自爆；自爆结算产生的遗言不开放再次自爆。'
        : v['explode.window'] === 'between_speeches'
          ? '每段发言（含竞选、平票补充发言及非自爆结算的遗言）开始前询问可自爆的存活狼队成员是否自爆；多人同时选择时由座位号最小者自爆，自爆结算产生的遗言不再询问自爆。'
          : '可自爆的存活狼队成员只能在轮到自己发言（竞选、白天、平票补充发言，不含遗言）时自爆。')
      : has('wolf_beauty')
        ? gameText(rules.locale, v['explode.window'] === 'interrupt'
          ? '可自爆的存活狼队成员可以在白天发言、平票补充发言及非自爆结算的遗言期间随时自爆；自爆结算产生的遗言不开放再次自爆。'
          : v['explode.window'] === 'between_speeches'
            ? '每段白天发言（含平票补充发言及非自爆结算的遗言）开始前询问可自爆的存活狼队成员是否自爆；多人同时选择时由座位号最小者自爆，自爆结算产生的遗言不再询问自爆。'
            : '可自爆的存活狼队成员只能在轮到自己白天发言或平票补充发言时自爆。')
        : wolfWindow;
    if ((rules.electionVersion ?? 1) >= 4 && sheriff) L.push(gameText(rules.locale, '警长报名期间不能自爆。') + (electionCanPostpone ? gameText(rules.locale, '报名开始前若在遗言阶段自爆，竞选延期至下一个白天重新报名。') : ''));
    L.push(
      gameText(rules.locale, rules.deathResolutionVersion === 2
        ? "· 自爆：{0}投票进行中不能自爆。自爆者立刻出局并公开狼人身份；胜负判定优先。当天剩余的发言、竞选和投票取消。仅胜负未分时才继续处理后续事项：{1}有遗言资格者再按本局规则发表遗言，之后进入黑夜。"
        : "· 自爆：{0}投票进行中不能自爆。自爆者立刻出局并公开狼人身份；{1}由符合本局遗言资格且胜负未分的玩家发表遗言。", eligibleWolfWindow, badgeOnExplosion) +
        (rules.deathResolutionVersion === 2 ? '' : sentenceSeparator + gameText(rules.locale, "当天剩余的发言、竞选和投票取消；若对局仍继续，随后进入黑夜。")),
    );
  }
  const hasLastWords = (k: string) => (v[`lastWords.${k}`] ? gameText(rules.locale, "有") : gameText(rules.locale, "没有"));
  const words = [
    gameText(rules.locale, "第 1 夜出局{0}遗言", hasLastWords('firstNight')),
    gameText(rules.locale, "第 2 夜起夜里出局{0}遗言", hasLastWords('laterNight')),
    gameText(rules.locale, "被放逐{0}遗言", hasLastWords('exile')),
  ];
  if (canExplode) words.push(gameText(rules.locale, "自爆{0}遗言", hasLastWords('explode')));
  if (has('wolf_king')) {
    const shooter = gameText(rules.locale, hasHunter ? '猎人或狼王' : '狼王');
    words.push(gameText(rules.locale, '被{0}开枪带走的人以连枪最初出局者为准：其第 1 夜出局时{1}遗言，第 2 夜起在夜里出局时{2}遗言，被放逐时{3}遗言',
      shooter, hasLastWords('shotAfterFirstNight'), hasLastWords('shotAfterLaterNight'), hasLastWords('shotAfterVote')));
  } else if (hasHunter) {
    words.push(
      gameText(rules.locale, "被猎人带走的人：猎人第 1 夜出局时{0}遗言，猎人第 2 夜起在夜里出局时{1}遗言，猎人被放逐时{2}遗言", hasLastWords('shotAfterFirstNight'), hasLastWords('shotAfterLaterNight'), hasLastWords('shotAfterVote')),
    );
  }
  L.push(gameText(rules.locale, "## 遗言与复盘"));
  const explosionWords = electionNightCanMerge
    ? gameText(rules.locale, "警长竞选中自爆与尚未通报的昨夜出局结算情况合并处理时，自爆者先遗言，其余有资格者按座位号从小到大。")
    : '';
  const baseLocale = baseGameLanguage(rules.locale).id;
  const lastWordsSeparator = isEnglishGameLocale(rules.locale) ? '; ' : baseLocale === 'ja' ? '、' : '；';
  L.push(gameText(rules.locale, "· 遗言：{0}。多人遗言按座位号从小到大。{1}胜负已分后不再发表遗言。", words.join(lastWordsSeparator), explosionWords));

  L.push(gameText(rules.locale, "· 发言里声称的身份，法官不证实也不否认。"));
  L.push(gameText(rules.locale, "· 游戏结束后复盘，公开每个座位的身份和每晚的行动。"));
  return L.join('\n');
}
