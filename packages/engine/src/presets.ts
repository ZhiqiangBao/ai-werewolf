import type { PresetDef } from './types';

const times = (role: string, n: number) => Array.from({ length: n }, () => role);

/** 版型只是数据：人数由身份列表长度决定，流程差异只来自身份列表和规则开关。 */
export const BUILTIN_PRESETS: PresetDef[] = [
  {
    id: 'cupid12', version: 1, name: '十二人丘比特奇缘',
    description: '狼王、噩梦之影、蚀时狼妃、狼巫，预言家、女巫、猎人、白痴、摄梦人、乌鸦、丘比特、暗恋者。屠城，有警长。',
    roles: ['wolf_king', 'nightmare', 'time_wolf_queen', 'wolf_witch', 'seer', 'witch', 'hunter', 'idiot', 'dream_catcher', 'crow', 'cupid', 'admirer'],
    overrides: { winCondition: 'city', 'sheriff.enabled': true, 'witch.selfSave': 'never' }, tag: '进阶',
  },
  {
    id: 'cupid10', version: 1, name: '十人丘比特奇缘',
    description: '狼王、噩梦之影、蚀时狼妃，预言家、女巫、猎人、摄梦人、乌鸦、丘比特、暗恋者。屠城，有警长。',
    roles: ['wolf_king', 'nightmare', 'time_wolf_queen', 'seer', 'witch', 'hunter', 'dream_catcher', 'crow', 'cupid', 'admirer'],
    overrides: { winCondition: 'city', 'sheriff.enabled': true, 'witch.selfSave': 'never' }, tag: '进阶',
  },
  {
    id: 'pure_white_shadow12', version: 1, name: '十二人纯白夜影',
    description: '狼人 ×3、狼巫、平民 ×4，纯白之女、女巫、猎人、守卫。精准查验与互相查杀，屠边，有警长。',
    roles: [...times('werewolf', 3), 'wolf_witch', 'pure_white_maiden', 'witch', 'hunter', 'guard', ...times('villager', 4)],
    overrides: { winCondition: 'side', 'sheriff.enabled': true, 'witch.selfSave': 'never', 'resolve.guardAndSaveKills': true }, tag: '进阶',
  },
  {
    id: 'blood_moon_hunter12', version: 1, name: '十二人赤月猎魔人',
    description: '狼人 ×3、赤月使徒、平民 ×4，预言家、女巫、猎魔人、白痴。赤月封印与猎魔狩猎，屠边，有警长。',
    roles: [...times('werewolf', 3), 'blood_moon_apostle', 'seer', 'witch', 'demon_hunter', 'idiot', ...times('villager', 4)],
    overrides: { winCondition: 'side', 'sheriff.enabled': true, 'witch.selfSave': 'never' }, tag: '进阶',
  },
  {
    id: 'nightmare12', version: 1, name: '十二人噩梦之影',
    description: '狼人 ×3、噩梦之影、平民 ×4，预言家、女巫、猎人、摄梦人。恐惧封锁与梦游连带，屠边，有警长。',
    roles: [...times('werewolf', 3), 'nightmare', 'seer', 'witch', 'hunter', 'dream_catcher', ...times('villager', 4)],
    overrides: { winCondition: 'side', 'sheriff.enabled': true, 'witch.selfSave': 'never' }, tag: '进阶',
  },
  {
    id: 'gargoyle_gravekeeper12', version: 1, name: '十二人石像鬼守墓人',
    description: '狼人 ×3、石像鬼、平民 ×4，预言家、女巫、猎人、守墓人。独立查验接刀与放逐验尸，屠边，有警长。',
    roles: [...times('werewolf', 3), 'gargoyle', 'seer', 'witch', 'hunter', 'gravekeeper', ...times('villager', 4)],
    overrides: { winCondition: 'side', 'sheriff.enabled': true, 'witch.selfSave': 'never' }, tag: '进阶',
  },
  {
    id: 'wolf_king_dream12', version: 1, name: '十二人狼王摄梦人',
    description: '狼人 ×3、狼王、平民 ×4，预言家、女巫、猎人、摄梦人。梦游保护与狼王开枪，屠边，有警长。',
    roles: [...times('werewolf', 3), 'wolf_king', 'seer', 'witch', 'hunter', 'dream_catcher', ...times('villager', 4)],
    overrides: { winCondition: 'side', 'sheriff.enabled': true, 'witch.selfSave': 'never' }, tag: '进阶',
  },
  {
    id: 'wolf_beauty_knight12', version: 1, name: '十二人狼美人骑士',
    description: '狼人 ×3、狼美人、平民 ×4，预言家、女巫、骑士、守卫。魅惑殉情与骑士决斗，屠边，有警长。',
    roles: [...times('werewolf', 3), 'wolf_beauty', 'seer', 'witch', 'knight', 'guard', ...times('villager', 4)],
    overrides: { winCondition: 'side', 'sheriff.enabled': true, 'witch.selfSave': 'never', 'resolve.guardAndSaveKills': true }, tag: '进阶',
  },
  {
    id: 'mirror12',
    version: 1,
    name: '十二人镜隐迷踪',
    description: '狼人 ×3、觉醒隐狼、平民 ×4，魔镜少女、女巫、猎人、守卫。精确查验与延迟模仿，屠边，有警长。',
    roles: [...times('werewolf', 3), 'awakened_wolf', 'mirror_maiden', 'witch', 'hunter', 'guard', ...times('villager', 4)],
    overrides: { 'witch.selfSave': 'never' },
    tag: '进阶',
  },
  {
    id: 'merchant12',
    version: 1,
    name: '十二人奇迹商人',
    description: '狼人 ×3、狼王、平民 ×4，奇迹商人、预言家、女巫、守卫。一次赠礼与狼王开枪，屠边，有警长。',
    roles: [...times('werewolf', 3), 'wolf_king', 'miracle_merchant', 'seer', 'witch', 'guard', ...times('villager', 4)],
    overrides: { 'witch.selfSave': 'never' },
    tag: '进阶',
  },
  {
    id: 'standard12',
    name: '十二人预女猎守',
    description: '狼人 ×4、平民 ×4，预言家、女巫、猎人、守卫。屠边，有警长。',
    roles: [...times('werewolf', 4), 'seer', 'witch', 'hunter', 'guard', ...times('villager', 4)],
    tag: '标准',
  },
  {
    id: 'classic9',
    name: '九人经典（预女猎）',
    description: '狼人 ×3、平民 ×3，预言家、女巫、猎人。屠边，有警长。',
    roles: [...times('werewolf', 3), 'seer', 'witch', 'hunter', ...times('villager', 3)],
    tag: '标准',
  },
  {
    id: 'idiot12',
    name: '十二人预女猎白',
    description: '狼人 ×4、平民 ×4，预言家、女巫、猎人、白痴。屠边，有警长。',
    roles: [...times('werewolf', 4), 'seer', 'witch', 'hunter', 'idiot', ...times('villager', 4)],
    tag: '标准',
  },
  {
    id: 'dark6',
    version: 1,
    name: '六人暗牌场',
    description: '狼人 ×2、平民 ×2，预言家、守卫。无警长，屠城，暗牌局。',
    roles: [...times('werewolf', 2), 'seer', 'guard', ...times('villager', 2)],
    overrides: { winCondition: 'city', 'sheriff.enabled': false, 'guard.allowSelf': true, 'guard.noConsecutive': true },
    tag: '标准',
  },
  {
    id: 'miller8',
    version: 1,
    name: '八人米勒山谷基础局',
    description: '狼人 ×2、平民 ×5，预言家。屠城，无警长、无自爆，查验和出局通报显示具体身份，放逐平票不出局。',
    roles: [...times('werewolf', 2), 'seer', ...times('villager', 5)],
    overrides: {
      winCondition: 'city', 'sheriff.enabled': false, 'explode.enabled': false,
      'seer.nightOrder': 'before_wolf', 'seer.inspectMode': 'role', 'death.revealRole': true, 'vote.tiePolicy': 'no_exile',
    },
    tag: '标准',
  },
  {
    id: 'fast10',
    version: 1,
    name: '十人速推场',
    description: '狼人 ×3、平民 ×4，预言家、女巫、猎人。屠边，无警长，女巫仅首夜可自救。',
    roles: [...times('werewolf', 3), 'seer', 'witch', 'hunter', ...times('villager', 4)],
    overrides: { winCondition: 'side', 'sheriff.enabled': false, 'witch.selfSave': 'first_night', 'death.revealRole': false },
    tag: '标准',
  },
  {
    id: 'wolf_king_guard12',
    version: 1,
    name: '十二人狼王守卫',
    description: '狼人 ×3、狼王、平民 ×4，预言家、女巫、猎人、守卫。双枪连锁与同守同救，屠边，有警长。',
    roles: [...times('werewolf', 3), 'wolf_king', 'seer', 'witch', 'hunter', 'guard', ...times('villager', 4)],
    overrides: { 'witch.selfSave': 'never' },
    tag: '进阶',
  },
  {
    id: 'white_wolf_king12',
    version: 1,
    name: '十二人白狼王守卫',
    description: '狼人 ×3、白狼王、平民 ×4，预言家、女巫、猎人、守卫。白狼王可在白天自爆带人，屠边，有警长。',
    roles: [...times('werewolf', 3), 'white_wolf_king', 'seer', 'witch', 'hunter', 'guard', ...times('villager', 4)],
    overrides: { 'witch.selfSave': 'never' },
    tag: '进阶',
  },
];

export const DEFAULT_PRESET = 'standard12';
