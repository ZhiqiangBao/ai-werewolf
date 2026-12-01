/** 画面文案注册表；只处理程序标签，不改写对局事实、原话或配音。 */
export interface VideoLanguage { id: string; fallback?: string; messages: Readonly<Record<string, string>> }
/** ISO 639-2/T language tag for the recorded audio. */
export function videoAudioLanguage(locale?: string): string {
  try { return ({ zh: 'zho', en: 'eng', ja: 'jpn' } as Record<string, string>)[new Intl.Locale(locale ?? 'zh-CN').language] ?? 'und'; }
  catch { return 'und'; }
}
const packs = new Map<string, VideoLanguage>();
export function registerVideoLanguage(pack: VideoLanguage): void {
  if (Intl.getCanonicalLocales(pack.id)[0] !== pack.id || packs.has(pack.id) || (pack.fallback && !packs.has(pack.fallback))) throw Error(`Invalid video language: ${pack.id}`);
  const slots = (s: string) => [...s.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort().join(',');
  for (const [key, value] of Object.entries(pack.messages)) if (typeof value !== 'string' || slots(key) !== slots(value)) throw Error(`Invalid video translation: ${key}`);
  packs.set(pack.id, Object.freeze({ ...pack, messages: Object.freeze(Object.assign(Object.create(null), pack.messages)) }));
}
export function videoLocale(source?: string, override = process.env.VIDEO_LOCALE): string {
  const locale = override || source || systemVideoLocale();
  if (!packs.has(locale)) throw Error(`Unsupported video language: ${locale}`);
  return locale;
}
function supportedSystemLocale(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const language = new Intl.Locale(raw.replace(/\..*$/, '').replace(/_/g, '-')).language.toLowerCase();
    return language === 'zh' ? 'zh-CN' : language === 'ja' ? 'ja' : language === 'en' ? 'en' : undefined;
  } catch { return undefined; }
}
/** Resolve the host OS/process locale to one of the registered video UI packs. */
export function systemVideoLocale(): string {
  for (const raw of [process.env.LC_ALL, process.env.LC_MESSAGES, process.env.LANG, Intl.DateTimeFormat().resolvedOptions().locale]) {
    const locale = supportedSystemLocale(raw);
    if (locale) return locale;
  }
  return 'en';
}
/** The video UI language comes from an explicit UI bridge, then the recorded UI binding, then the host system locale. */
export function videoUiLocale(recordedUiLocale?: string, override = process.env.VIDEO_LOCALE): string {
  return videoLocale(recordedUiLocale, override);
}
export function videoText(locale: string, key: string, ...values: unknown[]): string {
  let pack = packs.get(locale);
  if (!pack) throw Error(`Unsupported video language: ${locale}`);
  let value: string | undefined;
  while (pack) { value = Object.hasOwn(pack.messages, key) ? pack.messages[key] : undefined; if (value !== undefined || !pack.fallback) break; pack = packs.get(pack.fallback); }
  return (value ?? key).replace(/\{(\d+)\}/g, (match, n: string) => Number(n) < values.length ? String(values[Number(n)]) : match);
}
export function videoChapter(locale: string, day: number, phase: string, fallback: string): string {
  return day > 0 && (phase === 'day' || phase === 'night') ? videoText(locale, phase === 'day' ? '第{0}天' : '第{0}夜', day) : fallback;
}
const roles: Record<string, string> = {
  werewolf: '狼人', wolf_king: '狼王', white_wolf_king: '白狼王', wolf_beauty: '狼美人',
  knight: '骑士', dream_catcher: '摄梦人', gargoyle: '石像鬼', gravekeeper: '守墓人', nightmare: '噩梦之影', blood_moon_apostle: '赤月使徒', demon_hunter: '猎魔人', wolf_witch: '狼巫', pure_white_maiden: '纯白之女', cupid: '丘比特', admirer: '暗恋者', time_wolf_queen: '蚀时狼妃', crow: '乌鸦', miracle_merchant: '奇迹商人', seer: '预言家', witch: '女巫', guard: '守卫',
  hunter: '猎人', villager: '平民', idiot: '白痴', awakened_wolf: '觉醒隐狼', mirror_maiden: '魔镜少女',
};
export function videoRole(locale: string, role: string, fallback: string): string { return Object.hasOwn(roles, role) ? videoText(locale, roles[role]) : fallback; }
registerVideoLanguage({ id: 'zh-CN', messages: { '查验结果：狼人': '狼人', '查验结果：好人': '好人' } });
registerVideoLanguage({ id: 'en', fallback: 'zh-CN', messages: {
  '丘比特':'Cupid', '暗恋者':'Admirer', '蚀时狼妃':'Time Wolf Queen', '乌鸦':'Crow', '情侣殉情':'Lovers', '乌鸦额外票 {0}':'Crow bonus {0}', '暗恋对象':'Admired seat', '封锁目标':'Sealed seat', '标记目标':'Marked seat',
  '我将{0}号和{1}号连成情侣。':'I link seats {0} and {1} as lovers.', '我暗恋{0}号。':'I admire seat {0}.', '我封锁{0}号。':'I seal seat {0}.', '今晚不封锁。':'I do not seal anyone tonight.', '我标记{0}号。':'I mark seat {0}.', '今晚不标记。':'I do not mark anyone tonight.',
  '丘比特请睁眼，请选择两名情侣。':'Cupid, open your eyes and choose two lovers.', '丘比特请闭眼。':'Cupid, close your eyes.', '暗恋者请睁眼，请选择暗恋对象。':'Admirer, open your eyes and choose someone to admire.', '暗恋者请闭眼。':'Admirer, close your eyes.', '蚀时狼妃请睁眼，请选择封锁目标或跳过。':'Time Wolf Queen, open your eyes and choose someone to seal, or pass.', '蚀时狼妃请闭眼。':'Time Wolf Queen, close your eyes.', '乌鸦请睁眼，请选择标记目标或跳过。':'Crow, open your eyes and choose someone to mark, or pass.', '乌鸦请闭眼。':'Crow, close your eyes.',
  '狼巫':'Wolf Witch', '纯白之女':'Pure White Maiden', '纯白':'Pure White', '狼巫请睁眼，请选择查验目标或跳过。':'Wolf Witch, open your eyes and choose someone to inspect, or pass.', '狼巫请闭眼。':'Wolf Witch, close your eyes.', '纯白之女请睁眼，请选择查验目标或跳过。':'Pure White Maiden, open your eyes and choose someone to inspect, or pass.', '纯白之女请闭眼。':'Pure White Maiden, close your eyes.',
  '赤月使徒':'Blood Moon Apostle', '猎魔人':'Demon Hunter', '猎魔':'Hunt', '狩猎目标':'Hunt target', '我狩猎{0}号。':'I hunt seat {0}.', '今晚不狩猎。':'I do not hunt tonight.', '猎魔人请睁眼，请选择狩猎目标或跳过。':'Demon Hunter, open your eyes and choose someone to hunt, or pass.', '猎魔人请闭眼。':'Demon Hunter, close your eyes.',
  '噩梦之影':'Nightmare', '恐惧目标':'Fear target', '我恐惧{0}号。':'I frighten seat {0}.', '今晚不恐惧。':'I do not frighten anyone tonight.', '噩梦之影请睁眼，请选择恐惧目标或跳过。':'Nightmare, open your eyes and choose someone to frighten, or pass.', '噩梦之影请闭眼。':'Nightmare, close your eyes.',
  '石像鬼':'Gargoyle', '守墓人':'Gravekeeper', '验尸目标':'Autopsy target', '石像鬼请睁眼，请选择查验目标或跳过。':'Gargoyle, open your eyes and choose someone to inspect, or pass.', '石像鬼请睁眼，请提交今晚的攻击目标。':'Gargoyle, open your eyes and choose tonight’s attack.', '石像鬼请闭眼。':'Gargoyle, close your eyes.',
  '摄梦人':'Dream Catcher', '梦死':'Dream death', '梦游目标':'Dream target', '我选择{0}号梦游。':'I choose seat {0} to sleepwalk.', '摄梦人请睁眼，请选择梦游目标。':'Dream Catcher, open your eyes and choose a sleepwalker.', '摄梦人请闭眼。':'Dream Catcher, close your eyes.',
  '{0}号 连带 {1}号殉情':'Seat {0} takes seat {1} down', '{0}号 决斗出局':'Seat {0} eliminated in a duel',
  '狼美人':'Wolf Beauty', '骑士':'Knight', '殉情':'Taken down', '决斗':'Duel', '魅惑目标':'Charm target', '殉情目标':'Taken down', '决斗目标':'Duel target',
  '我魅惑{0}号。':'I charm seat {0}.', '我向{0}号发起决斗。':'I challenge seat {0} to a duel.', '狼美人请睁眼，请选择魅惑目标。':'Wolf Beauty, open your eyes and choose someone to charm.', '狼美人请闭眼。':'Wolf Beauty, close your eyes.',
  '白狼王': 'White Wolf King', '自爆带走': 'Taken out', '我带走{0}号。': 'I take out seat {0}.',
  '幸运儿':'Lucky One', '查验':'inspection', '守护':'protection', '技能':'ability',
  '{0}号成为幸运儿，获得一次{1}。':'Seat {0} became the Lucky One and received one use of {1}.',
  '奇迹商人请睁眼。':'Miracle Merchant, open your eyes.', '幸运儿请睁眼。':'Lucky One, open your eyes.',
  '奇迹商人请闭眼。':'Miracle Merchant, close your eyes.', '幸运儿请闭眼。':'Lucky One, close your eyes.', '系统托管。':'Automatic action. ',
  '奇迹商人{0}号选择等待。':'Miracle Merchant at seat {0} waits.', '奇迹商人{0}号向{1}号赠予{2}。':'Miracle Merchant at seat {0} gifts {2} to seat {1}.',
  '幸运儿{0}号保留{1}。':'Lucky One at seat {0} saves {1}.', '幸运儿{0}号查验{1}号，结果是{2}。':'Lucky One at seat {0} inspects seat {1}: {2}.',
  '幸运儿{0}号对{1}号使用{2}。':'Lucky One at seat {0} uses {2} on seat {1}.',

  '身份未知':'Unknown', '准备':'Setup', '终局':'Final', '出局':'OUT', '投票者':'Voters', '玩家':'Player', '行动':'Action', '解说':'Narrator', '{0}号玩家视角':'Seat {0} view', '本人身份 · 自动循环滚动':'Your role · scrolling', '本人身份默认简介（zh-CN）':'Default role summary (zh-CN)', '存活 {0} 人':'Alive {0}', '开枪目标':'Shot target',
  '狼王':'Wolf King', '奇迹商人':'Miracle Merchant', '反噬':'Backfire', '第{0}天':'Day {0}', '第{0}夜':'Night {0}', '狼人':'Werewolf', '预言家':'Seer', '女巫':'Witch', '守卫':'Guard', '猎人':'Hunter', '平民':'Villager', '白痴':'Idiot', '觉醒隐狼':'Awakened Hidden Wolf', '魔镜少女':'Mirror Maiden',
  '放逐':'Exile', '毒药':'Poison', '狼刀':'Wolf', '猎枪':'Shot', '自爆':'Reveal', '同守同救':'Clash', '夜晚':'Night', '其他':'Other',
  '退水':'Withdrew', '上警':'Candidate', '发言中':'Speaking', '守护目标':'Guarded', '查验目标':'Inspected', '使用解药':'Saved', '使用毒药':'Poisoned', '狼刀目标':'Wolf target', '警长投票':'Sheriff vote', '放逐投票':'Exile vote', '{0}号':'Seat {0}', '{0} 票':'{0} votes',
  '终局 · {0}获胜':'Final · {0} wins', '胜利阵营':'Winning team', '{0}号 · {1}':'Seat {0} · {1}', '上帝解说':'Commentator', '法官播报':'Judge', '对局已结束':'Match ended', '系统托管 · 非模型自主发言':'Automatic action · not model speech', '行动转述 · 依据对局记录':'Action summary · match record', '狼队密谈 · 上帝观众可见':'Wolf chat · god view', '正在发言':'Speaking', '请投票 · 结果尚未公布':'Vote · result pending', '对局进行中':'Match in progress',
  '月影议事厅':'Moonshadow Hall', 'AI 狼人杀':'AI Werewolf', '上帝视角 · 非连续节选样品':'God view · selected sample', '上帝视角 · 完整对局':'God view · full match', '本局技能卡':'Match abilities', '全部身份 · 自动循环滚动':'All roles · scrolling', '来自本局规则 · 连续滚动不随发言重置':'Match rules · continuous scroll', '存活 {0} 人     狼人 {1}     好人 {2}':'Alive {0}   Wolves {1}   Good {2}', '对局 {0}  ·  {1}人物':'Match {0} · {1}', 'AI 配音 · 画面修改样品':'AI voice · sample', 'AI 配音 · 对局实录':'AI voice · match record',
  '系统托管':'Auto', '行动转述':'Summary', '狼队密谈':'Wolf chat', '全知视角':'God view', '警长补充投票':'Sheriff runoff', '投票':'Vote', '发言':'Discussion', '节选':'Excerpt', '法官':'Judge', '流程主持':'Moderator', '{0} · {1}人':'{0} · {1} players', '警徽与警长':'Sheriff and badge', '规则正文原语言：{0}':'Rule text language: {0}', '默认身份简介（zh-CN）：':'Default role summary (zh-CN): ',
  '日式校园':'Campus', '童话绘本':'Storybook', '中式古风':'Classical Chinese', '剑与魔法':'Fantasy', '现代都市':'Urban', '未来科技':'Futuristic',
  '最近战报':'Recent report', '资源与状态':'Resources & state', '解药仍有':'Antidote ready', '解药已用':'Antidote used', '毒药仍有':'Poison ready', '毒药已用':'Poison used', '首夜尚无已公布事件':'No public events yet on Night 1', '本局身份配置':'Match roles', '规则短释':'Ability note', '角色首现说明':'Role first seen', '本轮声称':'Claim quote', '神职':'Power', '好人':'Good', '狼人 {0} · 神职 {1} · 平民 {2}':'Wolves {0} · Power {1} · Villagers {2}', '存活 {0} 人 · 狼人 {1} · 神职 {2} · 平民 {3}':'Alive {0} · Wolves {1} · Power {2} · Villagers {3}', '被提及':'Mentioned', '已有回应':'Responded', '无人投票或全员弃票':'No votes or all abstained', '全员弃票':'All abstained', '弃票：{0}':'Abstain: {0}', '并列平票':'Tied vote', '共 {0} 人得票':'{0} candidates received votes', '白痴翻牌':'Idiot revealed', '已用':'Used', '仍有':'Ready', '仅记{0}票':'{0} votes', '警长':'Sheriff', '第{0}夜 · 首夜':'Night {0}', '暂无警长':'No Sheriff', '警长 {0}号':'Sheriff #{0}', '平票 PK':'Runoff tie', '未知模型':'Model hidden', '首夜安全':'Peaceful night', '平安夜':'Peaceful night', '昨晚 {0} 人倒牌':'{0} fell last night', '昨夜 {0}号倒牌':'Seat {0} fell last night', '{0}号 被放逐':'Seat {0} exiled', '{0}号 开枪带走 {1}号':'Seat {0} shoots #{1}', '{0}号 狼人自爆':'Seat {0} explodes', '警徽移交 {0}号':'Badge passed to #{0}', '警徽撕毁':'Badge torn', '对局结束':'Match ended', '多席并列':'Multi-mention'
} });
registerVideoLanguage({ id: 'ja', fallback: 'zh-CN', messages: {
  '丘比特':'キューピッド', '暗恋者':'片想いの人', '蚀时狼妃':'時蝕の狼妃', '乌鸦':'カラス', '情侣殉情':'恋人の道連れ', '乌鸦额外票 {0}':'カラス追加票 {0}', '暗恋对象':'片想い相手', '封锁目标':'封鎖対象', '标记目标':'印の対象',
  '我将{0}号和{1}号连成情侣。':'{0}番と{1}番を恋人にします。', '我暗恋{0}号。':'{0}番に片想いします。', '我封锁{0}号。':'{0}番を封鎖します。', '今晚不封锁。':'今夜は封鎖しません。', '我标记{0}号。':'{0}番に印をつけます。', '今晚不标记。':'今夜は印をつけません。',
  '丘比特请睁眼，请选择两名情侣。':'キューピッドは目を開け、恋人を二人選んでください。', '丘比特请闭眼。':'キューピッドは目を閉じてください。', '暗恋者请睁眼，请选择暗恋对象。':'片想いの人は目を開け、相手を選んでください。', '暗恋者请闭眼。':'片想いの人は目を閉じてください。', '蚀时狼妃请睁眼，请选择封锁目标或跳过。':'時蝕の狼妃は目を開け、封鎖する相手を選ぶか見送ってください。', '蚀时狼妃请闭眼。':'時蝕の狼妃は目を閉じてください。', '乌鸦请睁眼，请选择标记目标或跳过。':'カラスは目を開け、印をつける相手を選ぶか見送ってください。', '乌鸦请闭眼。':'カラスは目を閉じてください。',
  '狼巫':'狼の魔女', '纯白之女':'純白の乙女', '纯白':'純白', '狼巫请睁眼，请选择查验目标或跳过。':'狼の魔女は目を開け、調べる相手を選ぶか見送ってください。', '狼巫请闭眼。':'狼の魔女は目を閉じてください。', '纯白之女请睁眼，请选择查验目标或跳过。':'純白の乙女は目を開け、調べる相手を選ぶか見送ってください。', '纯白之女请闭眼。':'純白の乙女は目を閉じてください。',
  '赤月使徒':'赤月の使徒', '猎魔人':'悪魔狩人', '猎魔':'悪魔狩り', '狩猎目标':'狩猟対象', '我狩猎{0}号。':'{0}番を狩ります。', '今晚不狩猎。':'今夜は狩りません。', '猎魔人请睁眼，请选择狩猎目标或跳过。':'悪魔狩人は目を開け、狩る相手を選ぶか見送ってください。', '猎魔人请闭眼。':'悪魔狩人は目を閉じてください。',
  '噩梦之影':'ナイトメア', '恐惧目标':'恐怖対象', '我恐惧{0}号。':'{0}番を恐怖させます。', '今晚不恐惧。':'今夜は恐怖させません。', '噩梦之影请睁眼，请选择恐惧目标或跳过。':'ナイトメアは目を開け、恐怖させる相手を選ぶか見送ってください。', '噩梦之影请闭眼。':'ナイトメアは目を閉じてください。',
  '石像鬼':'ガーゴイル', '守墓人':'墓守', '验尸目标':'検死対象', '石像鬼请睁眼，请选择查验目标或跳过。':'ガーゴイルは目を開け、調べる相手を選ぶか見送ってください。', '石像鬼请睁眼，请提交今晚的攻击目标。':'ガーゴイルは目を開け、今夜の襲撃先を選んでください。', '石像鬼请闭眼。':'ガーゴイルは目を閉じてください。',
  '摄梦人':'夢守', '梦死':'夢死', '梦游目标':'夢遊対象', '我选择{0}号梦游。':'{0}番を夢遊させます。', '摄梦人请睁眼，请选择梦游目标。':'夢守は目を開け、夢遊させる相手を選んでください。', '摄梦人请闭眼。':'夢守は目を閉じてください。',
  '{0}号 连带 {1}号殉情':'{0}番が{1}番を道連れ', '{0}号 决斗出局':'{0}番が決闘で脱落',
  '狼美人':'狼美人', '骑士':'決闘騎士', '殉情':'道連れ', '决斗':'決闘', '魅惑目标':'魅了対象', '殉情目标':'道連れ対象', '决斗目标':'決闘対象',
  '我魅惑{0}号。':'{0}番を魅了します。', '我向{0}号发起决斗。':'{0}番に決闘を挑みます。', '狼美人请睁眼，请选择魅惑目标。':'狼美人は目を開け、魅了する相手を選んでください。', '狼美人请闭眼。':'狼美人は目を閉じてください。',
  '白狼王': '白狼王', '自爆带走': '自爆の道連れ', '我带走{0}号。': '{0}番を道連れにします。',
  '幸运儿':'幸運者', '查验':'占い', '守护':'護衛', '技能':'能力',
  '{0}号成为幸运儿，获得一次{1}。':'{0}番は幸運者となり、{1}を1回獲得しました。',
  '奇迹商人请睁眼。':'奇跡の商人は目を開けてください。', '幸运儿请睁眼。':'幸運者は目を開けてください。',
  '奇迹商人请闭眼。':'奇跡の商人は目を閉じてください。', '幸运儿请闭眼。':'幸運者は目を閉じてください。', '系统托管。':'自動行動です。',
  '奇迹商人{0}号选择等待。':'奇跡の商人{0}番は待機を選びました。', '奇迹商人{0}号向{1}号赠予{2}。':'奇跡の商人{0}番は{1}番に{2}を贈りました。',
  '幸运儿{0}号保留{1}。':'幸運者{0}番は{1}を温存しました。', '幸运儿{0}号查验{1}号，结果是{2}。':'幸運者{0}番が{1}番を占い、結果は{2}でした。',
  '幸运儿{0}号对{1}号使用{2}。':'幸運者{0}番は{1}番に{2}を使いました。',

  '身份未知':'不明', '准备':'準備', '终局':'終局', '出局':'退場', '投票者':'投票者', '玩家':'プレイヤー', '行动':'行動', '解说':'解説', '{0}号玩家视角':'{0}番視点', '本人身份 · 自动循环滚动':'自分の役職 · 自動スクロール', '本人身份默认简介（zh-CN）':'既定の役職説明（zh-CN）', '存活 {0} 人':'生存 {0}人', '开枪目标':'射撃対象',
  '狼王':'人狼王', '奇迹商人':'奇跡の商人', '反噬':'反動', '第{0}天':'{0}日目', '第{0}夜':'{0}夜目', '狼人':'人狼', '预言家':'占い師', '女巫':'魔女', '守卫':'騎士', '猎人':'猟師', '平民':'村人', '白痴':'愚者', '觉醒隐狼':'覚醒隠狼', '魔镜少女':'鏡の少女',
  '放逐':'追放', '毒药':'毒', '狼刀':'襲撃', '猎枪':'射撃', '自爆':'自白', '同守同救':'護衛＋薬', '夜晚':'夜間', '其他':'その他',
  '退水':'辞退', '上警':'立候補', '发言中':'発言中', '守护目标':'守護対象', '查验目标':'占い対象', '使用解药':'救済', '使用毒药':'毒使用', '狼刀目标':'襲撃対象', '警长投票':'警長投票', '放逐投票':'追放投票', '{0}号':'{0}番', '{0} 票':'{0}票',
  '终局 · {0}获胜':'終局 · {0}の勝利', '胜利阵营':'勝利陣営', '{0}号 · {1}':'{0}番 · {1}', '上帝解说':'全知解説', '法官播报':'司会', '对局已结束':'対局終了', '系统托管 · 非模型自主发言':'自動行動 · モデルの発言ではありません', '行动转述 · 依据对局记录':'行動要約 · 対局記録より', '狼队密谈 · 上帝观众可见':'人狼の密談 · 全知視点', '正在发言':'発言中', '请投票 · 结果尚未公布':'投票中 · 結果未発表', '对局进行中':'対局中',
  '月影议事厅':'月影議事堂', 'AI 狼人杀':'AI人狼', '上帝视角 · 非连续节选样品':'全知視点 · 抜粋サンプル', '上帝视角 · 完整对局':'全知視点 · 全対局', '本局技能卡':'対局の能力カード', '全部身份 · 自动循环滚动':'全役職 · 自動スクロール', '来自本局规则 · 连续滚动不随发言重置':'対局ルール · 連続スクロール', '存活 {0} 人     狼人 {1}     好人 {2}':'生存 {0}人   人狼 {1}   善良 {2}', '对局 {0}  ·  {1}人物':'対局 {0} · {1}', 'AI 配音 · 画面修改样品':'AI音声 · サンプル', 'AI 配音 · 对局实录':'AI音声 · 対局記録',
  '系统托管':'自動', '行动转述':'行動要約', '狼队密谈':'人狼の密談', '全知视角':'全知視点', '警长补充投票':'警長再投票', '投票':'投票', '发言':'議論', '节选':'抜粋', '法官':'司会', '流程主持':'進行役', '{0} · {1}人':'{0} · {1}人', '警徽与警长':'警徽と警長', '规则正文原语言：{0}':'ルール本文の原語：{0}', '默认身份简介（zh-CN）：':'既定の役職説明（zh-CN）：',
  '日式校园':'学園', '童话绘本':'絵本', '中式古风':'中国古風', '剑与魔法':'ファンタジー', '现代都市':'現代都市', '未来科技':'未来',
  '最近战报':'直近の戦況', '资源与状态':'能力と状況', '解药仍有':'救済あり', '解药已用':'救済済', '毒药仍有':'毒薬あり', '毒药已用':'毒薬済', '首夜尚无已公布事件':'第1夜・公開出来事なし', '本局身份配置':'配役構成', '规则短释':'能力メモ', '角色首现说明':'役職初登場', '本轮声称':'発言主張', '神职':'役職', '好人':'善良', '狼人 {0} · 神职 {1} · 平民 {2}':'人狼 {0}・役職 {1}・村人 {2}', '存活 {0} 人 · 狼人 {1} · 神职 {2} · 平民 {3}':'生存 {0}人・人狼 {1}・役職 {2}・村人 {3}', '被提及':'言及対象', '已有回应':'応答済み', '无人投票或全员弃票':'投票なし／全員棄権', '全员弃票':'全員棄権', '弃票：{0}':'棄権：{0}', '并列平票':'同数決選', '共 {0} 人得票':'{0}名に投票', '白痴翻牌':'愚者公開', '已用':'使用済', '仍有':'残あり', '仅记{0}票':'{0}票', '警长':'警長', '第{0}夜 · 首夜':'第{0}夜', '暂无警长':'警長なし', '警长 {0}号':'警長 {0}番', '平票 PK':'同数決選', '未知模型':'モデル非公開', '首夜安全':'平和な夜', '平安夜':'平和な夜', '昨晚 {0} 人倒牌':'昨夜 {0}名脱落', '昨夜 {0}号倒牌':'昨夜 {0}番脱落', '{0}号 被放逐':'{0}番 追放', '{0}号 开枪带走 {1}号':'{0}番が{1}番を射撃', '{0}号 狼人自爆':'{0}番 自爆', '警徽移交 {0}号':'警徽→{0}番', '警徽撕毁':'警徽破棄', '对局结束':'対局終了', '多席并列':'複数言及'
} });

// 视频主持衔接基于结构化事实，不翻译事件原文或玩家发言。
const hostingTranslations: readonly (readonly [string, string, string])[] = [
  ['第{0}夜，天黑请闭眼。','Night {0}. Night falls; everyone, close your eyes.','第{0}夜です。夜になりました。皆さん、目を閉じてください。'],
  ['第{0}天，天亮了，所有玩家请睁眼。','Day {0}. Dawn breaks; everyone, open your eyes.','第{0}日です。朝になりました。皆さん、目を開けてください。'],
  ['守卫请睁眼，请选择今晚守护的玩家，也可以空守。','Guard, open your eyes. Choose someone to protect tonight, or protect nobody.','騎士は目を開け、今夜護衛する人を選んでください。護衛しないこともできます。'],
  ['今晚空守。','I protect nobody tonight.','今夜は護衛しません。'], ['我守护{0}号。','I protect seat {0}.','{0}番を護衛します。'],
  ['确认空守。守卫请闭眼。','No protection confirmed. Guard, close your eyes.','護衛なしを確認しました。騎士は目を閉じてください。'],
  ['确认守护{0}号。守卫请闭眼。','Protection of seat {0} confirmed. Guard, close your eyes.','{0}番の護衛を確認しました。騎士は目を閉じてください。'],
  ['狼人请睁眼，确认同伴。请商量今晚的击杀目标。','Werewolves, open your eyes and identify your teammates. Discuss tonight’s target.','人狼は目を開け、仲間を確認し、今夜の襲撃先を話し合ってください。'],
  ['狼人请睁眼。','Werewolves, open your eyes.','人狼は目を開けてください。'], ['狼人请确认今晚的击杀目标。','Werewolves, confirm tonight’s target.','人狼は今夜の襲撃先を確認してください。'],
  ['确认刀口{0}号。狼人请闭眼。','Attack on seat {0} confirmed. Werewolves, close your eyes.','{0}番への襲撃を確認しました。人狼は目を閉じてください。'],
  ['确认今晚空刀。狼人请闭眼。','No attack confirmed. Werewolves, close your eyes.','今夜は襲撃なしと確認しました。人狼は目を閉じてください。'],
  ['觉醒隐狼请睁眼。','Awakened Hidden Wolf, open your eyes.','覚醒隠狼は目を開けてください。'],
  ['觉醒隐狼请提交本夜行动。','Awakened Hidden Wolf, submit tonight’s action.','覚醒隠狼は今夜の行動を提出してください。'],
  ['觉醒隐狼请闭眼。','Awakened Hidden Wolf, close your eyes.','覚醒隠狼は目を閉じてください。'],
  ['我模仿{0}号。','I mimic seat {0}.','{0}番を模倣します。'],
  ['我使用{0}，目标是{1}号。','I use {0} on seat {1}.','{0}を使い、対象は{1}番です。'],
  ['模仿毒药','copied poison','模倣した毒薬'],
  ['增强守护','enhanced protection','強化護衛'],
  ['额外爪击','extra claw','追加の爪撃'],
  ['模仿魔镜','copied mirror inspection','模倣した鏡占い'],
  ['本夜不发动技能。','I do not use an ability tonight.','今夜は能力を使いません。'],
  ['狼人请睁眼，请提交今晚的攻击目标。','Werewolves, open your eyes and submit tonight’s attack target.','人狼は目を開け、今夜の襲撃先を提出してください。'],
  ['我今晚刀{0}号。','I attack seat {0} tonight.','今夜は{0}番を襲撃します。'],
  ['我今晚空刀。','I attack nobody tonight.','今夜は襲撃しません。'],
  ['狼人请闭眼。','Werewolves, close your eyes.','人狼は目を閉じてください。'],
  ['{0}号狼人','seat {0} werewolf','{0}番の人狼'],
  ['系统托管，{0}号的攻击目标记为{1}号。','Automatic action: seat {0}’s attack target is recorded as seat {1}.','自動処理：{0}番の襲撃先は{1}番として記録しました。'],
  ['系统托管，{0}号今晚空刀。','Automatic action: seat {0} attacks nobody tonight.','自動処理：{0}番は今夜襲撃しません。'],
  ['系统托管，{0}号本夜不发动技能。','Automatic action: seat {0} uses no ability tonight.','自動処理：{0}番は今夜能力を使いません。'],
  ['预言家请睁眼，请选择今晚要查验的一名玩家。','Seer, open your eyes and choose a player to inspect tonight.','占い師は目を開け、今夜占う人を選んでください。'],
  ['本夜不查验。','I will not inspect anyone tonight.','今夜は占いません。'], ['我查验{0}号。','I inspect seat {0}.','{0}番を占います。'],
  ['本夜没有查验。预言家请闭眼。','No inspection tonight. Seer, close your eyes.','今夜の占いはありません。占い師は目を閉じてください。'],
  ['你查验的{0}号是{1}。预言家请闭眼。','Seat {0}, whom you inspected, is {1}. Seer, close your eyes.','占った{0}番は{1}です。占い師は目を閉じてください。'],
  ['查验结果：狼人','a werewolf','人狼'], ['查验结果：好人','good','善良'],
  ['女巫请睁眼。今晚被狼人袭击的是{0}号，是否使用解药？你也可以选择使用毒药，或不用药。','Witch, open your eyes. Seat {0} was attacked tonight. Will you use the antidote? You may instead use poison or neither potion.','魔女は目を開けてください。今夜襲撃されたのは{0}番です。解毒薬を使いますか。毒を使うか、何も使わないこともできます。'],
  ['女巫请睁眼。今晚没有刀口？你也可以选择使用毒药，或不用药。','Witch, open your eyes. There was no attack tonight. You may use poison or neither potion.','魔女は目を開けてください。今夜の襲撃はありません。毒を使うか、何も使わないことができます。'],
  ['女巫请睁眼，请决定今晚是否使用剩余药剂。','Witch, open your eyes and decide whether to use a remaining potion tonight.','魔女は目を開け、今夜残っている薬を使うか決めてください。'],
  ['我用解药救{0}号。','I use the antidote on seat {0}.','{0}番に解毒薬を使います。'], ['我用毒药毒{0}号。','I poison seat {0}.','{0}番に毒を使います。'], ['今晚不用药。','I use no potion tonight.','今夜は薬を使いません。'],
  ['女巫请睁眼。','Witch, open your eyes.','魔女は目を開けてください。'],
  ['女巫请闭眼。','Witch, close your eyes.','魔女は目を閉じてください。'],
  ['今晚受到狼人攻击的玩家：{0}。','The werewolves attacked {0} tonight.','今夜人狼に襲撃されたのは{0}です。'],
  ['今晚无人受到狼人攻击。','The werewolves attacked nobody tonight.','今夜は誰も人狼に襲撃されていません。'],
  ['确认对{0}号使用解药。','Antidote on seat {0} confirmed.','{0}番への解毒薬を確認しました。'],
  ['确认对{0}号使用解药。女巫请闭眼。','Antidote on seat {0} confirmed. Witch, close your eyes.','{0}番への解毒薬を確認しました。魔女は目を閉じてください。'],
  ['确认对{0}号使用毒药。女巫请闭眼。','Poison on seat {0} confirmed. Witch, close your eyes.','{0}番への毒を確認しました。魔女は目を閉じてください。'],
  ['确认不用药。女巫请闭眼。','No potion confirmed. Witch, close your eyes.','薬を使わないことを確認しました。魔女は目を閉じてください。'],
  ['现在开始警长竞选，有意竞选警长的玩家请上警。','The Sheriff election begins. Players wishing to run, please register.','警長選挙を始めます。立候補する人は登録してください。'],
  ['上警的玩家有{0}。','The candidates are {0}.','立候補者は{0}です。'],
  ['警上发言从{0}号开始，{1}依次发言。','Campaign speeches start with seat {0} and proceed {1}.','選挙演説は{0}番から{1}に進みます。'],
  ['顺时针','clockwise','時計回り'], ['逆时针','counterclockwise','反時計回り'],
  ['请{0}号警长选择发言方向。','Sheriff in seat {0}, choose the speaking direction.','警長の{0}番は発言方向を選んでください。'],
  ['我选{0}，从{1}号开始。','I choose {0}, starting with seat {1}.','{0}を選び、{1}番から始めます。'],
  ['今晚先等等，保留交易机会。','I’ll wait tonight and save my trade.','今夜は待機して、取引は取っておきます。'],
  ['我把{0}送给{1}号。','I give {0} to seat {1}.','{1}番に{0}を贈ります。'],
  ['我先留着{0}。','I’ll save my {0} for later.','{0}は取っておきます。'],
  ['我用查验看{0}号。','I use my inspection on seat {0}.','占いで{0}番を調べます。'],
  ['我用魔镜查验{0}号。','I use my mirror to inspect seat {0}.','魔鏡で{0}番を調べます。'],
  ['查验结果是{0}。','The inspection result is {0}.','占いの結果は{0}です。'],
  ['我对{0}号开枪。','I shoot seat {0}.','{0}番を撃ちます。'],
  ['我放弃开枪。','I won’t shoot.','発砲しません。'],
  ['我把警徽交给{0}号。','I pass the badge to seat {0}.','警徽を{0}番に渡します。'],
  ['我撕掉警徽。','I tear up the badge.','警徽を破棄します。'],
  ['我上警。','I’m running for Sheriff.','警長に立候補します。'],
  ['我退水。','I withdraw from the election.','立候補を取り下げます。'],
  ['我自爆。','I reveal myself as a werewolf.','自爆します。'],
  ['我投{0}号。','I vote for seat {0}.','{0}番に投票します。'],
  ['我弃票。','I abstain.','棄権します。'],
  ['从{0}号开始，{1}依次发言。','Speaking begins with seat {0} and proceeds {1}.','{0}番から{1}に発言します。'],
  ['{0}号警长最后发言。','The Sheriff in seat {0} speaks last.','警長の{0}番が最後に発言します。'],
  ['PK发言结束。','Runoff speeches are over. ','決選発言は終了しました。'], ['发言结束。','Speeches are over. ','発言は終了しました。'],
  ['现在进行警长投票，请有投票资格的玩家投给支持的候选人。三、二、一，请投票。','Now the Sheriff ballot begins. Eligible voters, choose a candidate. Three, two, one, vote.','警長投票を行います。投票資格のある人は支持する候補者に投票してください。3、2、1、投票してください。'],
  ['现在进行放逐投票，请有投票资格的存活玩家选择放逐目标。三、二、一，请投票。','Now the exile ballot begins. Eligible living players, choose a target. Three, two, one, vote.','追放投票を行います。投票資格のある生存者は追放先を選んでください。3、2、1、投票してください。'],
  ['投票结果：{0}。','Vote results: {0}. ','投票結果：{0}。'], ['{0}号{1}票','seat {0}: {1} votes','{0}番{1}票'], ['没有有效票','no valid votes','有効票なし'], ['{0}弃票。','{0} abstained. ','{0}は棄権しました。'],
  ['，',', ','、'], ['、',', ','、'],
];
for (const [index, id] of [[1, 'en'], [2, 'ja']] as const) {
  const pack = packs.get(id)!;
  const messages = Object.assign(Object.create(null), pack.messages);
  const slots = (s: string) => [...s.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort().join(',');
  for (const row of hostingTranslations) {
    if (slots(row[0]) !== slots(row[index])) throw Error(`Invalid video translation: ${row[0]}`);
    messages[row[0]] = row[index];
  }
  packs.set(id, Object.freeze({ ...pack, messages: Object.freeze(messages) }));
}
