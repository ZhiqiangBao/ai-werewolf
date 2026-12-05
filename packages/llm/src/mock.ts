import type { ParamSpec, Projection, Seat, ToolCall, ToolSpec } from '@werewolf/protocol';
import { exposeAction, gameText, simulationTools } from '@werewolf/protocol';
import type { Adapter, DecideRequest, DecideResult } from './types';

type Rand = () => number;

function seeded(text: string): Rand {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: Rand, list: T[]): T => list[Math.floor(r() * list.length)];
const last = <T>(list: T[]): T | undefined => list[list.length - 1];

interface Check {
  night: number;
  target: Seat;
  wolf: boolean;
}

/** 模拟玩家只读取自己的投影：公开发言、私密记录和身份说明。 */
interface Knowledge {
  me: Seat;
  role: string;
  isWolf: boolean;
  wolves: Seat[];
  alive: Seat[];
  checks: Check[];
  claimedSeers: Seat[];
  accused: Seat[];
  knife: Seat | null;
}

function know(p: Projection): Knowledge {
  const me = p.me!;
  const isWolf = me.faction === 'wolf';
  const checks: Check[] = [];
  const claimedSeers: Seat[] = [];
  const accused: Seat[] = [];
  const knownWolves: Seat[] = [];
  let knife: Seat | null = null;
  for (const e of p.events) {
    if (e.type === 'seer.result') {
      checks.push({ night: e.day, target: e.payload.target as Seat, wolf: e.payload.result === 'wolf' });
    } else if (e.type === 'gargoyle.result' && Array.isArray(e.audience) && e.audience.includes(me.seat) && e.payload.role === 'werewolf' && typeof e.payload.target === 'number') {
      knownWolves.push(e.payload.target);
    } else if (e.type === 'witch.knife' && e.day === p.day) {
      knife = (e.payload.knife as Seat | null) ?? null;
    } else if (e.type === 'speech' && e.audience === 'public') {
      const content = String(e.payload.content ?? '');
      const speaker = e.payload.seat as Seat;
      if (content.includes('我是预言家')) claimedSeers.push(speaker);
      for (const m of content.matchAll(/查验\s*(\d+)号，是狼人/g)) accused.push(Number(m[1]));
    }
  }
  const alive = p.seats.filter((s) => s.alive).map((s) => s.seat);
  return {
    me: me.seat,
    role: me.role,
    isWolf,
    wolves: isWolf ? [me.seat, ...(me.teammates ?? []), ...knownWolves] : [],
    alive,
    checks,
    claimedSeers: claimedSeers.filter((s) => alive.includes(s)),
    accused: accused.filter((s) => alive.includes(s)),
    knife,
  };
}

const optionsOf = (spec: ToolSpec, name: string): Seat[] => {
  const p = spec.params.find((x) => x.name === name);
  return p?.kind === 'seat' || p?.kind === 'seats' ? p.options : [];
};

const cleared = (k: Knowledge, s: Seat) => k.checks.some((c) => c.target === s && !c.wolf);

/** 狼队在同一夜用同一个种子挑刀口，保证意见一致。 */
function wolfTarget(k: Knowledge, p: Projection, options: Seat[]): Seat | null {
  const r = seeded(`${p.gameId}:${p.day}:kill`);
  const good = options.filter((s) => !k.wolves.includes(s));
  if (!good.length) return null;
  const seers = k.claimedSeers.filter((s) => good.includes(s));
  if (seers.length && r() < 0.7) return seers[0];
  return pick(r, good);
}

function voteTarget(k: Knowledge, options: Seat[], r: Rand): Seat | null {
  if (k.isWolf) {
    const good = options.filter((s) => !k.wolves.includes(s));
    const seers = k.claimedSeers.filter((s) => good.includes(s));
    if (seers.length && r() < 0.6) return last(seers)!;
    return good.length ? pick(r, good) : null;
  }
  const mine = k.checks.filter((c) => c.wolf && options.includes(c.target));
  if (mine.length) return mine[0].target;
  const accused = k.accused.filter((s) => options.includes(s) && s !== k.me && !cleared(k, s));
  if (accused.length && r() < 0.8) return last(accused)!;
  const others = options.filter((s) => s !== k.me && !cleared(k, s));
  return others.length ? pick(r, others) : null;
}

function speechKind(p: Projection): 'lastwords' | 'campaign' | 'pk' | 'discussion' {
  const title = p.task?.title ?? '';
  if (title.includes('遗言')) return 'lastwords';
  if (title.includes('竞选')) return 'campaign';
  if (title.includes('PK')) return 'pk';
  return 'discussion';
}

function seerReport(k: Knowledge): string {
  if (!k.checks.length) return '我是预言家，还没有查验结果。';
  const lines = k.checks.map((c) => `第${c.night}夜查验 ${c.target}号，是${c.wolf ? '狼人' : '好人'}`);
  const wolf = k.checks.find((c) => c.wolf && k.alive.includes(c.target));
  return `我是预言家。${lines.join('；')}。${wolf ? `请大家跟我投 ${wolf.target}号。` : ''}`;
}

function speech(k: Knowledge, p: Projection, r: Rand): string {
  const kind = speechKind(p);
  const others = k.alive.filter((s) => s !== k.me);
  const suspect = () => {
    const pool = k.isWolf ? others.filter((s) => !k.wolves.includes(s)) : others.filter((s) => !cleared(k, s));
    return pool.length ? pick(r, pool) : null;
  };
  if (k.role === 'seer') return kind === 'pk' ? `${seerReport(k)}我是真预言家，请不要出我。` : seerReport(k);
  if (k.role === 'pure_white_maiden') {
    const result = p.events.findLast((event) => event.type === 'pure_white.result' && Array.isArray(event.audience) && event.audience.includes(k.me));
    if (result && typeof result.payload.target === 'number' && typeof result.payload.roleName === 'string') {
      return gameText(p.locale, '我是纯白之女。第{0}夜查验{1}号，身份表现是{2}。', result.day, result.payload.target, result.payload.roleName);
    }
  }
  if (k.role === 'gravekeeper') {
    const result = p.events.findLast((event) =>
      (event.type === 'gravekeeper.result' || event.type === 'gravekeeper.none') &&
      event.payload.day === p.day - 1 && Array.isArray(event.audience) && event.audience.includes(k.me));
    if (result?.type === 'gravekeeper.none') {
      return gameText(p.locale, '我是守墓人。第{0}天无人因放逐投票出局。', result.payload.day);
    }
    if (result && typeof result.payload.target === 'number' && (result.payload.alignment === 'good' || result.payload.alignment === 'wolf')) {
      return gameText(p.locale, '我是守墓人。第{0}天放逐的{1}号属于{2}阵营。', result.payload.day, result.payload.target, gameText(p.locale, result.payload.alignment === 'wolf' ? '狼人' : '好人'));
    }
  }

  if (kind === 'campaign') {
    return pick(r, ['我上警，我是好人，拿到警徽我会认真归票。', '我是好人，想拿警徽带队，大家可以听听我的思路。', '上警是想多一个发言位，我会给出明确的站边。']);
  }
  if (kind === 'pk') return '我是好人，请大家不要出我，我的发言前后一致。';

  // 狼人在第一天有时悍跳预言家。
  const fakeClaim = k.isWolf && p.day === 1 && kind === 'discussion' && seeded(`${p.gameId}:${k.me}:claim`)() < 0.25;
  if (fakeClaim) {
    const t = suspect();
    if (t !== null) return `我是预言家。第1夜查验 ${t}号，是狼人。今天请大家跟我投 ${t}号。`;
  }
  if (kind === 'lastwords') {
    const t = suspect();
    return t === null ? '我是好人，出局了，大家加油。' : `我是好人，出局了。大家多注意 ${t}号。`;
  }
  if (!k.isWolf) {
    const accused = k.accused.filter((s) => s !== k.me && !cleared(k, s));
    if (accused.length) return `我是好人。场上有预言家报了查杀，我暂时相信这个查验，今天先出 ${last(accused)}号。`;
  } else {
    const seer = k.claimedSeers.find((s) => !k.wolves.includes(s));
    if (seer !== undefined) return `我是好人。${seer}号这个预言家我不认，像是悍跳，大家想清楚再投。`;
  }
  const t = suspect();
  const opener = pick(r, ['我说两句。', '听了前面的发言，', '简单聊一下。', '']);
  if (t === null) return `${opener}我是好人，暂时没有明确的怀疑对象。`;
  return `${opener}我是好人。${t}号的发言${pick(r, ['有点飘', '站边很奇怪', '没有给出有用的信息'])}，${pick(r, ['我先把他放进狼坑。', '大家可以多关注他。', '今天可以考虑他。'])}`;
}

function randomArgs(spec: ToolSpec, r: Rand): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  for (const p of spec.params as ParamSpec[]) {
    switch (p.kind) {
      case 'seat':
        args[p.name] = p.options.length ? pick(r, p.options) : null;
        break;
      case 'seats':
        args[p.name] = [...p.options].sort(() => r() - 0.5).slice(0, p.min);
        break;
      case 'boolean':
        args[p.name] = r() < 0.5;
        break;
      case 'text':
        args[p.name] = p.minLength > 0 ? '好的。' : '';
        break;
      case 'choice':
        args[p.name] = pick(r, p.options).value;
        break;
    }
  }
  return args;
}

/** 用投影做出一次合法行动。行动必须合法，发言可以模板化。 */
function legacyMockDecision(p: Projection, tools: ToolSpec[]): ToolCall {
  const k = know(p);
  const r = seeded(`${p.gameId}:${p.task?.decisionId}:${k.me}:${p.version}`);
  const has = (name: string) => tools.find((t) => t.name === name);

  const speak = has('speak');
  const duel = has('knight_duel');
  if (speak && duel && r() < 0.08) {
    // 幸运儿查验和公开翻牌也可能洗白一个席位，不能只看预言家私密事件。
    const knownGood = new Set(p.me?.knownIdentities?.flatMap(fact =>
      fact.kind === 'alignment' && fact.alignment === 'good' ? [fact.seat] : []));
    for (const event of p.events) {
      if (event.audience === 'public' && event.type === 'idiot.flip' && typeof event.payload.seat === 'number') {
        knownGood.add(event.payload.seat);
      }
    }
    const targets = optionsOf(duel, 'target').filter((seat) => !knownGood.has(seat) && !cleared(k, seat));
    if (targets.length) return { tool: duel.name, args: { target: pick(r, targets) } };
  }
  const whiteWolf = has('white_wolf_king_explode');
  if (whiteWolf && (speak || has('wolf_explode_decision')) && r() < 0.02) {
    const targets = optionsOf(whiteWolf, 'target').filter((seat) => !k.wolves.includes(seat));
    const target = k.claimedSeers.find((seat) => targets.includes(seat)) ?? (targets.length ? pick(r, targets) : null);
    if (target !== null) return { tool: whiteWolf.name, args: { target } };
  }
  if (speak) {
    if (has('wolf_explode') && r() < 0.02) return { tool: 'wolf_explode', args: {} };
    if (has('sheriff_withdraw') && k.role !== 'seer' && r() < 0.1) return { tool: 'sheriff_withdraw', args: { content: '' } };
    return { tool: 'speak', args: { content: speech(k, p, r) } };
  }

  const spec = tools[0];
  switch (spec.name) {
    case 'cupid_link': {
      const firstOptions = optionsOf(spec, 'firstSeat');
      const secondOptions = optionsOf(spec, 'secondSeat');
      const eligible = firstOptions.filter((seat) => secondOptions.some((second) => second !== seat));
      const firstSeat = pick(r, eligible);
      return { tool: spec.name, args: { firstSeat, secondSeat: pick(r, secondOptions.filter((seat) => seat !== firstSeat)) } };
    }
    case 'admirer_choose': {
      const options = optionsOf(spec, 'targetSeat');
      return { tool: spec.name, args: { targetSeat: pick(r, options) } };
    }
    case 'time_wolf_seal':
    case 'crow_curse': {
      const options = optionsOf(spec, 'targetSeat');
      const targets = spec.name === 'time_wolf_seal' ? options.filter((seat) => !k.wolves.includes(seat)) : options;
      return { tool: spec.name, args: { targetSeat: targets.length ? pick(r, targets) : null } };
    }
    case 'merchant_gift': {
      const targets = optionsOf(spec, 'target');
      const skill = spec.params.find((param) => param.name === 'skill');
      if (!targets.length || skill?.kind !== 'choice' || !skill.options.length || r() < 0.25) {
        return has('merchant_wait') ? { tool: 'merchant_wait', args: {} }
          : { tool: spec.name, args: { target: null, skill: null } };
      }
      return { tool: spec.name, args: { target: pick(r, targets), skill: pick(r, skill.options).value } };
    }
    case 'wolf_discuss': {
      const t = wolfTarget(k, p, k.alive);
      return { tool: spec.name, args: { content: t === null ? '今晚空刀吧。' : `今晚刀 ${t}号。` } };
    }
    case 'wolf_kill':
      return { tool: spec.name, args: { target: wolfTarget(k, p, optionsOf(spec, 'target')) } };
    case 'gargoyle_kill': {
      const options = optionsOf(spec, 'target');
      const target = wolfTarget(k, p, options);
      const canSkip = spec.params.some((param) => param.kind === 'seat' && param.name === 'target' && param.nullable);
      return { tool: spec.name, args: { target: target ?? (canSkip ? null : pick(r, options)) } };
    }
    case 'gargoyle_inspect': {
      const options = optionsOf(spec, 'target');
      return { tool: spec.name, args: { target: options.length ? pick(r, options) : null } };
    }
    case 'wolf_witch_inspect':
    case 'pure_white_inspect': {
      const options = optionsOf(spec, 'targetSeat');
      const resultType = spec.name === 'wolf_witch_inspect' ? 'wolf_witch.result' : 'pure_white.result';
      const checked = new Set(p.events.filter((event) => event.type === resultType && Array.isArray(event.audience) && event.audience.includes(k.me)).map((event) => event.payload.target));
      const fresh = options.filter((seat) => !checked.has(seat));
      return { tool: spec.name, args: { targetSeat: options.length ? pick(r, fresh.length ? fresh : options) : null } };
    }
    case 'wolf_beauty_charm': {
      const options = optionsOf(spec, 'target');
      const targets = options.filter((seat) => !k.wolves.includes(seat));
      return { tool: spec.name, args: { target: pick(r, targets.length ? targets : options) } };
    }
    case 'nightmare_fear': {
      const targets = optionsOf(spec, 'target').filter((seat) => !k.wolves.includes(seat));
      return { tool: spec.name, args: { target: targets.length ? pick(r, targets) : null } };
    }
    case 'demon_hunter_hunt': {
      const options = optionsOf(spec, 'target');
      const knownWolf = p.me?.knownIdentities?.findLast((fact) => fact.kind === 'alignment' && fact.alignment === 'wolf' && options.includes(fact.seat));
      const accused = k.accused.filter((seat) => options.includes(seat) && !cleared(k, seat));
      return { tool: spec.name, args: { target: knownWolf?.seat ?? last(accused) ?? null } };
    }
    case 'dream_catch': {
      const options = optionsOf(spec, 'target');
      const previous = p.events.findLast((event) => event.type === 'dream_catcher.dream' && event.day === p.day - 1 && Array.isArray(event.audience) && event.audience.includes(k.me));
      const fresh = options.filter((seat) => seat !== previous?.payload.target);
      return { tool: spec.name, args: { target: pick(r, fresh.length ? fresh : options) } };
    }
    case 'awakened_dream': {
      const options = optionsOf(spec, 'targetSeat');
      const previous = p.events.findLast((event) => event.type === 'awakened.dream' && event.day === p.day - 1 && Array.isArray(event.audience) && event.audience.includes(k.me));
      const fresh = options.filter((seat) => seat !== previous?.payload.target);
      return { tool: spec.name, args: { targetSeat: pick(r, fresh.length ? fresh : options) } };
    }
    case 'seer_inspect': {
      const options = optionsOf(spec, 'target');
      const fresh = options.filter((s) => !k.checks.some((c) => c.target === s));
      const claimers = k.claimedSeers.filter((s) => fresh.includes(s));
      return { tool: spec.name, args: { target: claimers.length ? claimers[0] : pick(r, fresh.length ? fresh : options) } };
    }
    case 'witch_act': {
      const saveOptions = optionsOf(spec, 'saveTarget');
      if (saveOptions.length) {
        const claimedSeer = saveOptions.find((seat) => k.claimedSeers.includes(seat));
        const saveTarget = p.day === 1 || claimedSeer !== undefined || r() < 0.4 ? claimedSeer ?? pick(r, saveOptions) : null;
        const accused = k.accused.filter((seat) => optionsOf(spec, 'poisonTarget').includes(seat));
        const poisonTarget = saveTarget === null && accused.length && r() < 0.5 ? last(accused)! : null;
        return { tool: spec.name, args: { saveTarget, poisonTarget } };
      }
      const canSave = spec.params.some((x) => x.name === 'save');
      const save = canSave && (p.day === 1 || (k.knife !== null && k.claimedSeers.includes(k.knife)) || r() < 0.4);
      const poisonOptions = optionsOf(spec, 'poisonTarget');
      const accused = k.accused.filter((s) => poisonOptions.includes(s));
      const poison = !save && accused.length && r() < 0.5 ? last(accused)! : null;
      return { tool: spec.name, args: { ...(canSave ? { save } : {}), poisonTarget: poison } };
    }
    case 'guard_protect': {
      const options = optionsOf(spec, 'target');
      const seer = k.claimedSeers.find((s) => s !== k.me && options.includes(s));
      if (seer !== undefined && r() < 0.7) return { tool: spec.name, args: { target: seer } };
      return { tool: spec.name, args: { target: r() < 0.3 || !options.length ? null : pick(r, options) } };
    }
    case 'wolf_king_shoot':
    case 'hunter_shoot': {
      const options = optionsOf(spec, 'target');
      const accused = k.accused.filter((s) => options.includes(s) && !cleared(k, s));
      if (accused.length && r() < 0.8) return { tool: spec.name, args: { target: last(accused)! } };
      return { tool: spec.name, args: { target: r() < 0.4 && options.length ? pick(r, options) : null } };
    }
    case 'vote':
    case 'sheriff_vote': {
      const options = optionsOf(spec, 'target');
      const abstain = spec.params.some((p) => p.kind === 'seat' && p.name === 'target' && p.nullable);
      if (abstain && r() < 0.05) return { tool: spec.name, args: { target: null } };
      if (spec.name === 'sheriff_vote') {
        const preferred = k.isWolf ? options.filter((s) => k.wolves.includes(s)) : k.claimedSeers.filter((s) => options.includes(s));
        if (preferred.length && r() < 0.7) return { tool: spec.name, args: { target: pick(r, preferred) } };
      }
      return { tool: spec.name, args: { target: voteTarget(k, options, r) ?? (abstain ? null : options[0]) } };
    }
    case 'sheriff_signup':
      return { tool: spec.name, args: { run: r() < (k.role === 'seer' ? 0.8 : 0.3) } };
    case 'set_speak_direction':
      return { tool: spec.name, args: { direction: r() < 0.5 ? 'clockwise' : 'counterclockwise' } };
    case 'badge_dispose': {
      const options = optionsOf(spec, 'target');
      if (k.isWolf) {
        const mate = options.find((s) => k.wolves.includes(s));
        return { tool: spec.name, args: { target: mate ?? null } };
      }
      const trusted = options.filter((s) => !k.accused.includes(s));
      const seer = k.claimedSeers.find((s) => trusted.includes(s));
      return { tool: spec.name, args: { target: seer ?? (trusted.length ? pick(r, trusted) : null) } };
    }
    case 'white_wolf_king_explode': {
      const options = optionsOf(spec, 'target');
      const targets = options.filter((seat) => !k.wolves.includes(seat));
      const target = k.claimedSeers.find((seat) => targets.includes(seat)) ?? pick(r, targets.length ? targets : options);
      return { tool: spec.name, args: { target } };
    }
    case 'wolf_explode_decision':
      return { tool: spec.name, args: { explode: r() < 0.02 } };
    default:
      return { tool: spec.name, args: randomArgs(spec, r) };
  }
}

export const mockAdapter: Adapter = {
  async decide(req: DecideRequest): Promise<DecideResult> {
    if (req.toolChoice === 'auto') {
      return { ok: true, assistant: { role: 'assistant', content: '' }, toolCallIds: [], latencyMs: 0 };
    }
    if (!req.projection) return { ok: false, error: '模拟玩家需要座位投影', toolCallIds: [], latencyMs: 0, fatal: true };
    const legal = req.projection.task && !req.projection.task.submitted
      ? [...req.projection.task.tools, ...req.projection.interrupts.filter((tool) => tool.name === 'knight_duel')]
      : req.tools;
    const call = mockDecision(req.projection, legal);
    return {
      ok: true,
      call,
      assistant: { role: 'assistant', content: JSON.stringify(call) },
      toolCallIds: [],
      latencyMs: 0,
    };
  },
};

export function mockDecision(p: Projection, tools: ToolSpec[]): ToolCall {
  if (!tools.some((t) => t.operation)) return legacyMockDecision(p, tools);
  const call = legacyMockDecision(p, simulationTools(tools));
  return exposeAction(call, tools);
}
