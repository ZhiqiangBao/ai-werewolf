import { gameText } from '@werewolf/protocol';
import { actionMenu, eventPurpose, gameRecordEvents, type GameEvent, type Seat, type ToolSpec } from '@werewolf/protocol';
import { migrateTranscript, type TranscriptMessage } from '@werewolf/llm';

/** 旁听轮次调用了工具时，原样退回。不执行。 */
export const NOT_TOOL_TURN = '不是你的轮次，请勿调用工具';

export interface SeatThread {
  locale?: string;
  formatVersion?: 2;
  seat: Seat;
  /** 已经写进对话的最后一条事件序号。 */
  seen: number;
  /** 当前这个决策的结尾已经写过，就不再写第二条。 */
  cueFor?: string;
  messages: TranscriptMessage[];
}

/** 旧 Chat 消息仅转换结构，不重放历史工具、不读取其他座位，也不改消息文本。 */
export function migrateThread(thread: SeatThread): SeatThread {
  if (thread.formatVersion !== 2) {
    thread.messages = migrateTranscript(thread.messages);
    thread.formatVersion = 2;
  }
  return thread;
}

/** 写结尾时用。下一步是谁、是什么。 */
export interface TurnHint {
  locale?: string;
  nextSeat: number | null;
  nextStep: string | null;
  /** 同步这一条时，如果它就是当前行动，用行动结尾，不用「不要调用工具」。 */
  cue?: ActionCue | null;
}

/** 这一步要不要单独补一句法官提示。发言的结尾已经写在上一条里时不必再补。 */
export interface ActionCue {
  locale?: string;
  allowedTools?: Record<number, ToolSpec[]>;
  /** 非本人发言时的当前行动许可，不包含局势或身份提示。 */
  interruptTools?: Record<number, ToolSpec[]>;
  id: string;
  afterSeq?: number;
  step: string;
  kind: string | null;
  actors: number[];
  prompts: Record<number, string>;
  tool: string;
  /** 投票、上警：每个座位都写一句，结尾按他能不能动。夜间技能只写给行动者。 */
  broadcast: boolean;
}

const visible = (e: GameEvent, seat: Seat) =>
  e.audience === 'public' || (Array.isArray(e.audience) && e.audience.includes(seat));

const TOOL_TAIL: Record<string, string> = {
  sheriff_signup: '你现在可以使用上警与否工具。',
  guard_protect: '你现在可以使用守护工具。',
  seer_inspect: '你现在可以使用查验工具。',
  witch_act: '你现在可以使用用药工具。',
  wolf_kill: '你现在可以使用落刀工具。',
  vote: '你现在可以使用投票工具。',
  sheriff_vote: '你现在可以使用投票工具。',
  set_speak_direction: '你现在可以使用选择发言方向的工具。',
  badge_dispose: '你现在可以使用处理警徽工具。',
  hunter_shoot: '你现在可以使用开枪工具。',
  sheriff_withdraw: '你现在可以使用退水工具。',
  wolf_explode: '你现在可以使用自爆工具。',
  wolf_explode_decision: '你现在可以使用自爆工具。',
};

const INVITE: Record<string, string> = {
  'sheriff.order': 'campaign',
  'sheriff.pk': 'sheriff_pk',
  'speech.order': 'discussion',
  'vote.pk': 'pk',
};

/** 这条公开消息后面就是发言。警长票型若判定为 PK，和发言邀请是同一条。 */
function inviteKind(e: GameEvent): string | null {
  const named = INVITE[e.type];
  if (named) return named;
  if (e.type === 'vote.result' && e.payload.outcome === 'pk') return e.payload.kind === 'sheriff' ? 'sheriff_pk' : 'pk';
  return null;
}

function speechKind(e: GameEvent): string {
  return typeof e.payload.kind === 'string' ? e.payload.kind : 'discussion';
}

/** 警上发言、白天发言、遗言、狼队密谈。name 仍是座位号。 */
function speechMark(e: GameEvent, speaker: number, locale: string | undefined = 'zh-CN'): string {
  if (e.type === 'wolf.chat') return gameText(locale, "第{0}夜{1}号狼队密谈", e.day, speaker);
  const kind = speechKind(e);
  if (kind === 'campaign') return gameText(locale, "警上{0}号发言", speaker);
  if (kind === 'sheriff_pk') return gameText(locale, "警上{0}号PK发言", speaker);
  if (kind === 'lastwords') return gameText(locale, "第{0}天{1}号遗言", e.day, speaker);
  if (kind === 'pk') return gameText(locale, "第{0}天{1}号PK发言", e.day, speaker);
  return gameText(locale, "第{0}天{1}号发言", e.day, speaker);
}

/** 这条消息的结尾。轮到这个座位，就告诉他可以用什么；不是他，就让他停。 */
export function turnSuffix(kind: string, yours: boolean, wolf = false, locale: string | undefined = 'zh-CN'): string {
  if (wolf) {
    return yours ? gameText(locale, "接下来是你的发言轮次，可以调用狼队密谈工具。") : gameText(locale, "不是你的发言轮次，不要调用工具。");
  }
  if (kind === 'campaign' || kind === 'sheriff_pk') {
    return yours ? gameText(locale, "接下来是你的发言轮次，请选择本轮允许的一个工具调用。") : gameText(locale, "不是你的发言轮次，不可以调用。");
  }
  if (kind === 'discussion' || kind === 'pk' || kind === 'lastwords' || kind === 'speech') {
    return yours ? gameText(locale, "接下来是你的发言轮次，可以使用工具。") : gameText(locale, "不是你的发言轮次，不要调用工具。");
  }
  return yours ? (gameText(locale, TOOL_TAIL[kind] ?? '你现在可以使用工具。')) : gameText(locale, "不要调用工具。");
}

function firstSeat(e: GameEvent): number | null {
  if (typeof e.payload.first === 'number') return e.payload.first;
  const order = e.payload.order;
  if (Array.isArray(order) && typeof order[0] === 'number') return order[0];
  return null;
}

function lastUser(messages: TranscriptMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user' && m.content) return m.content;
  }
  return '';
}

function alreadySaid(prior: TranscriptMessage[], content: string): boolean {
  const quoted = JSON.stringify(content);
  for (let i = prior.length - 1; i >= 0; i--) {
    const m = prior[i];
    if (m.role === 'tool') {
      if (m.content === content) return true;
      continue;
    }
    if (m.role !== 'assistant') break;
    if (m.content === content || (m.content ?? '').includes(quoted)) return true;
    if ((m.calls ?? []).some((c) => c.arguments.includes(quoted))) return true;
    break;
  }
  return false;
}

/**
 * 别人的发言追加为用户消息，结尾写这个座位下一步能不能动。
 * 自己的回复已经在末尾时，不再写一遍。
 */
export function eventToMessage(
  e: GameEvent,
  me: Seat,
  prior: TranscriptMessage[],
  hint: TurnHint,
  latestTalk: boolean,
): TranscriptMessage | null {
  if (e.payload.announced === true || eventPurpose(e) === 'diagnostic' || e.type === 'awakened.identity') return null;
  const content = e.payload.content;
  const speaker = e.payload.seat;
  if ((e.type === 'speech' || e.type === 'wolf.chat') && typeof content === 'string' && typeof speaker === 'number') {
    if (speaker === me) {
      if (alreadySaid(prior, content)) return null;
      return { role: 'assistant', content };
    }
    const wolf = e.type === 'wolf.chat';
    const yours =
      latestTalk &&
      hint.nextSeat === me &&
      ((wolf && hint.nextStep === 'wolf.discuss') || (!wolf && hint.nextStep === 'speech'));
    const tail = latestTalk && hint.cue && (yours || hint.cue.interruptTools?.[me]?.length)
      ? cueTail(hint.cue, me) : '';
    const body = gameText(hint.locale, "{0}（玩家原话）：\n「{1}」", speechMark(e, speaker, hint.locale), content);
    return { role: 'user', name: String(speaker), content: tail ? `${body}\n${tail}` : body };
  }
  const invite = inviteKind(e);
  if (invite) {
    const first = firstSeat(e);
    const yours = latestTalk && first === me && hint.nextStep === 'speech' && hint.nextSeat === me;
    const who = latestTalk && first && hint.nextStep === 'speech' && hint.nextSeat === first ? gameText(hint.locale, "有请{0}号玩家发言。", first) : '';
    const tail = latestTalk && hint.cue && (yours || hint.cue.interruptTools?.[me]?.length)
      ? cueTail(hint.cue, me) : turnSuffix(invite, yours, undefined, hint.locale);
    return { role: 'user', name: 'judge', content: gameText(hint.locale, "法官：{0}{1}\n{2}", e.text, who, tail) };
  }
  const opened = openAction(e, me, hint);
  if (opened) return opened;
  if (e.type === 'judge') {
    const cue = hint.cue;
    if (cue && e.payload.step === cue.step &&
        (e.payload.decisionId ? e.payload.decisionId === cue.id : e.seq === cue.afterSeq)) {
      const actor = cue.actors.includes(me);
      const prompt = (actor ? cue.prompts[me] : e.text) || e.text;
      return { role: 'user', name: 'judge', content: gameText(hint.locale, "法官：{0}\n{1}", prompt, cueTail(cue, me)) };
    }
    // 过期问话不是新事实，不能把「轮到你」与「不要调用」一起重播。
    return null;
  }
  const fact = ['witch.knife', 'witch.targets', 'sheriff.start', 'wolf.kill.split'].includes(e.type) ? gameRecordEvents([e], hint.locale)[0]?.text ?? e.text : e.text;
  const tail = hint.cue?.interruptTools?.[me]?.length && e.seq >= (hint.cue.afterSeq ?? 0)
    ? cueTail(hint.cue, me) : gameText(hint.locale, "不要调用工具。");
  return { role: 'user', name: 'judge', content: gameText(hint.locale, "法官：{0}\n{1}", fact, tail) };
}

/** 这条事件就是当前行动。写成一句，带上能不能用工具，不再先停再追问。 */
function openAction(e: GameEvent, me: Seat, hint: TurnHint): TranscriptMessage | null {
  const cue = hint.cue;
  if (!cue) return null;
  if (e.payload.decisionId ? e.payload.decisionId !== cue.id : e.seq !== cue.afterSeq) return null;
  const match =
    ((e.type === 'witch.knife' || e.type === 'witch.targets') && cue.step === 'night:witch') ||
    (e.type === 'sheriff.start' && cue.step === 'sheriff.signup') ||
    (e.type === 'wolf.kill.split' && cue.step === 'wolf.kill');
  if (!match) return null;
  const actor = cue.actors.includes(me);
  if (!actor && !(cue.broadcast && e.type === 'sheriff.start')) return null;
  const prompt = (actor ? cue.prompts[me] : Object.values(cue.prompts).find(Boolean)) || e.text;
  return { role: 'user', name: 'judge', content: gameText(hint.locale, "法官：{0}\n{1}", prompt, cueTail(cue, me)) };
}

/** 把该座位还没见过、且不超过 maxSeq 的事件接在对话后面。系统消息只在第一句写入，之后不改。 */
export function syncThread(
  thread: SeatThread,
  events: GameEvent[],
  system: TranscriptMessage,
  hint: TurnHint = { nextSeat: null, nextStep: null },
  maxSeq = Number.POSITIVE_INFINITY,
): void {
  if (!thread.messages.length) thread.messages.push(system);
  const start = thread.messages.length;
  const previousUser = thread.messages.findLast((m) => m.role === 'user');
  // 当前决策的行动许可不能倒灌到尚未送完的历史消息里。
  const complete = !hint.cue?.afterSeq || maxSeq >= hint.cue.afterSeq;
  const turn = complete ? hint : { nextSeat: null, nextStep: null, cue: null, locale: hint.locale };
  const pending = events.filter((e) => e.seq > thread.seen && e.seq <= maxSeq);
  let lastTalk = -1;
  let lastNew = -1;
  for (const e of pending) {
    lastNew = e.seq;
    if ((e.type === 'speech' || e.type === 'wolf.chat') && visible(e, thread.seat)) lastTalk = e.seq;
  }
  for (const e of pending) {
    if (visible(e, thread.seat)) {
      const talk = e.seq === lastTalk;
      const invite = inviteKind(e) ? e.seq === lastNew && lastTalk < 0 : false;
      const msg = eventToMessage(e, thread.seat, thread.messages, turn, talk || invite);
      const prev = thread.messages.at(-1);
      // 同一次同步中送达发言与邀请，但保持玩家证词和法官指令各自的来源。
      const previousEvent = pending.findLast((p) => p.seq < e.seq && visible(p, thread.seat));
      const followsSpeech = previousEvent && (previousEvent.type === 'speech' || previousEvent.type === 'wolf.chat' || !!inviteKind(previousEvent));
      if (msg && e.type === 'judge' && e.payload.decisionId === turn.cue?.id && followsSpeech &&
          thread.messages.length > start && prev?.role === 'user') {
        const tail = turn.cue ? cueTail(turn.cue, thread.seat) : '';
        if (prev.name === 'judge') {
          const body = tail && prev.content.endsWith(tail) ? prev.content.slice(0, -tail.length).trimEnd() : prev.content.slice(0, prev.content.lastIndexOf('\n'));
          prev.content = `${body}\n${msg.content}`;
        } else {
          // Player text is opaque. Remove only the exact control suffix we appended.
          const suffix = `\n${tail}`;
          if (tail && prev.content.endsWith(suffix)) prev.content = prev.content.slice(0, -suffix.length);
          thread.messages.push(msg);
        }
      } else if (msg) thread.messages.push(msg);
    }
    thread.seen = e.seq;
  }
  if (complete && turn.cue?.actors.includes(thread.seat) &&
      thread.messages.findLast((m) => m.role === 'user') !== previousUser &&
      lastUser(thread.messages).endsWith(cueTail(turn.cue, thread.seat))) {
    thread.cueFor = turn.cue.id;
  }
}

/** 这条法官提示的结尾。行动者能用工具，其他人停。 */
export function cueTail(cue: ActionCue, seat: number): string {
  const actor = cue.actors.includes(seat);
  const interrupts = cue.interruptTools?.[seat] ?? [];
  if (!actor && interrupts.length) {
    return gameText(cue?.locale, "{0}\n当前不是你的发言轮次；可以选择上述即时行动，或继续旁听。", actionMenu(interrupts, cue?.locale));
  }
  const wolf = cue.step === 'wolf.discuss';
  const suffix = cue.step === 'speech' || wolf ? turnSuffix(wolf ? 'wolf' : (cue.kind ?? 'discussion'), actor, wolf, cue?.locale) : actor ? (gameText(cue.locale, TOOL_TAIL[cue.tool] ?? '你现在可以使用工具。')) : gameText(cue?.locale, "不要调用工具。");
  const menu = actor ? actionMenu([...(cue.allowedTools?.[seat] ?? []), ...interrupts], cue?.locale) : '';
  return menu ? gameText(cue?.locale, "{0}\n现在轮到你行动，请调用本轮菜单中的一个工具。", menu) : suffix;
}

/** 已收到当前决策的行动许可与此前消息。重试反馈不会撤销同一决策的许可。 */
export function readyToAct(thread: SeatThread, cue: ActionCue | null): boolean {
  return !!cue && cue.actors.includes(thread.seat) && thread.cueFor === cue.id &&
    thread.seen >= (cue.afterSeq ?? 0);
}

/**
 * 上一条的结尾已经说明能不能动，就不再加消息。
 * 否则补一句法官提示，工具说明写在这句的结尾。
 */
export function ensureCue(thread: SeatThread, cue: ActionCue | null): void {
  if (!cue) return;
  if (thread.seen < (cue.afterSeq ?? 0)) return;
  const actor = cue.actors.includes(thread.seat);
  if (thread.cueFor === cue.id && !actor) return;
  const spoken = cue.step === 'speech' || cue.step === 'wolf.discuss';
  const tail = cueTail(cue, thread.seat);
  const prev = lastUser(thread.messages);
  if (!actor && cue.interruptTools?.[thread.seat]?.some((tool) => tool.name === 'knight_duel')) {
    if (!prev.endsWith(tail)) thread.messages.push({ role: 'user', name: 'judge', content: gameText(cue.locale, '法官：{0}{1}', '', tail) });
    thread.cueFor = cue.id;
    return;
  }
  const body = (actor ? cue.prompts[thread.seat] : Object.values(cue.prompts).find(Boolean)) || '';
  if (actor && thread.cueFor === cue.id && prev.endsWith(tail)) return;
  if (!actor && (spoken || !cue.broadcast)) {
    thread.cueFor = cue.id;
    return;
  }
  if (!actor && body && prev.includes(body) && prev.endsWith(tail)) {
    thread.cueFor = cue.id;
    return;
  }
  if (!body) {
    thread.cueFor = cue.id;
    return;
  }
  const repeat = actor && thread.cueFor === cue.id && prev.includes(body);
  thread.messages.push({ role: 'user', name: 'judge', content: gameText(cue?.locale, "法官：{0}{1}", repeat ? '' : `${body}\n`, tail) });
  thread.cueFor = cue.id;
}

/** 行动成功后记在自己的上下文里。发言用原话，方便和广播去重。 */
export function ownLine(tool: string, args: Record<string, unknown>, locale: string | undefined = 'zh-CN'): string {
  if (typeof args.content === 'string' && args.content) return args.content;
  // These are receipts for the submitted action, not claims about its outcome.
  // Keep tool names and arguments unchanged in the assistant's native call.
  const seat = (target: number) => gameText(locale, '{0}号', target);
  if (tool === 'cupid_link' && typeof args.firstSeat === 'number' && typeof args.secondSeat === 'number') {
    return gameText(locale, '已提交将{0}与{1}连为情侣。', seat(args.firstSeat), seat(args.secondSeat));
  }
  const gifts: Record<string, string> = {
    merchant_gift_inspect: '已提交向 {0} 赠予查验。',
    merchant_gift_poison: '已提交向 {0} 赠予毒药。',
    merchant_gift_guard: '已提交向 {0} 赠予守护。',
  };
  const giftTool = tool === 'merchant_gift' && typeof args.skill === 'string'
    ? ({ seer: 'merchant_gift_inspect', poison: 'merchant_gift_poison', guard: 'merchant_gift_guard' } as Record<string, string>)[args.skill]
    : tool;
  const giftTarget = args.targetSeat ?? args.target;
  if (giftTool && Object.hasOwn(gifts, giftTool) && typeof giftTarget === 'number') return gameText(locale, gifts[giftTool], seat(giftTarget));
  if (tool === 'merchant_gift' && args.target === null) return gameText(locale, '已提交等待，保留交易机会。');
  if (tool === 'witch_save' && typeof args.targetSeat === 'number') {
    return gameText(locale, '已提交对 {0} 使用解药。', seat(args.targetSeat));
  }
  if (tool === 'witch_save_and_poison' && typeof args.saveTargetSeat === 'number' && typeof args.targetSeat === 'number') {
    return gameText(locale, '已提交对 {0} 使用解药，并对 {1} 使用毒药。', seat(args.saveTargetSeat), seat(args.targetSeat));
  }
  const noTarget: Record<string, string> = {
    witch_save: '已提交使用解药。', witch_skip: '已提交本夜不用药。',
    guard_skip: '已提交本夜空守。', wolf_empty_kill: '已提交空刀。',
    vote_abstain: '已提交放逐弃票。', sheriff_abstain: '已提交警长投票弃票。',
    hunter_hold_fire: '已提交放弃开枪。', badge_tear: '已提交撕毁警徽。',
    merchant_wait: '已提交等待，保留交易机会。', lucky_skip: '已提交保留幸运儿技能。',
    wolf_king_hold_fire: '已提交放弃开枪。',
    gargoyle_skip: '已提交本夜不查验。', gargoyle_empty_kill: '已提交空刀。',
    nightmare_skip: '已提交本夜不恐惧。',
    demon_hunter_skip: '已提交本夜不狩猎。',
    wolf_witch_skip: '已提交本夜不查验。', pure_white_skip: '已提交本夜不查验。',
    time_wolf_skip: '已提交本夜不封锁。', crow_skip: '已提交本夜不标记。',
  };
  if (Object.hasOwn(noTarget, tool)) return gameText(locale, noTarget[tool]);
  if (tool === 'witch_act') {
    const target = args.poisonTarget;
    if (typeof args.saveTarget === 'number') {
      return typeof target === 'number'
        ? gameText(locale, '已提交对 {0} 使用解药，并对 {1} 使用毒药。', seat(args.saveTarget), seat(target))
        : gameText(locale, '已提交对 {0} 使用解药。', seat(args.saveTarget));
    }
    if (typeof target === 'number') return gameText(locale, args.save === true ? '已提交使用解药并对 {0} 使用毒药。' : '已提交对 {0} 使用毒药。', gameText(locale, '{0}号', target));
    return gameText(locale, args.save === true ? '已提交使用解药。' : '已提交本夜不用药。');
  }
  if (args.target === null || args.targetSeat === null) {
    const legacySkip: Record<string, string> = {
      guard_protect: '已提交本夜空守。', wolf_kill: '已提交空刀。', vote: '已提交放逐弃票。',
      sheriff_vote: '已提交警长投票弃票。', hunter_shoot: '已提交放弃开枪。', wolf_king_shoot: '已提交放弃开枪。', badge_dispose: '已提交撕毁警徽。',
      gargoyle_inspect: '已提交本夜不查验。', gargoyle_kill: '已提交空刀。',
      nightmare_fear: '已提交本夜不恐惧。',
      demon_hunter_hunt: '已提交本夜不狩猎。',
      wolf_witch_inspect: '已提交本夜不查验。', pure_white_inspect: '已提交本夜不查验。',
      time_wolf_seal: '已提交本夜不封锁。', crow_curse: '已提交本夜不标记。',
    };
    if (Object.hasOwn(legacySkip, tool)) return gameText(locale, legacySkip[tool]);
  }
  const targetReceipts: Record<string, string> = {
    seer_inspect: '已提交查验 {0}。', guard_protect: '已提交守护 {0}。',
    witch_poison: '已提交对 {0} 使用毒药。', witch_save_and_poison: '已提交使用解药并对 {0} 使用毒药。',
    wolf_kill: '已提交刀 {0}。', vote: '已提交投票给 {0}。',
    sheriff_vote: '已提交警长投票给 {0}。', hunter_shoot: '已提交对 {0} 开枪。',
    badge_transfer: '已提交将警徽移交给 {0}。', badge_dispose: '已提交将警徽移交给 {0}。',
    lucky_inspect: '已提交对 {0} 使用幸运儿查验。', lucky_poison: '已提交对 {0} 使用幸运儿毒药。',
    lucky_guard: '已提交对 {0} 使用幸运儿守护。', wolf_king_shoot: '已提交对 {0} 开枪。',
    white_wolf_king_explode: '已提交自爆并带走 {0}。',
    wolf_beauty_charm: '已提交魅惑 {0}。',
    dream_catch: '已提交让 {0} 梦游。',
    awakened_dream: '已提交对 {0} 使用模仿摄梦。',
    gargoyle_inspect: '已提交查验 {0}。', gargoyle_kill: '已提交刀 {0}。',
    nightmare_fear: '已提交恐惧 {0}。',
    demon_hunter_hunt: '已提交狩猎 {0}。',
    wolf_witch_inspect: '已提交查验 {0}。', pure_white_inspect: '已提交查验 {0}。',
    admirer_choose: '已提交暗恋 {0}。', time_wolf_seal: '已提交封锁 {0}。', crow_curse: '已提交标记 {0}。',
    knight_duel: '已提交向 {0} 发起决斗。',
  };
  const target = args.targetSeat ?? args.candidateSeat ?? args.recipientSeat ?? args.target;
  if (Object.hasOwn(targetReceipts, tool) && typeof target === 'number') {
    return gameText(locale, targetReceipts[tool], gameText(locale, '{0}号', target));
  }
  if ('target' in args) return args.target == null ? gameText(locale, "{0}：放弃", tool) : gameText(locale, "{0}：{1}号", tool, args.target);
  for (const field of ['targetSeat', 'recipientSeat', 'candidateSeat']) if (field in args) return gameText(locale, "{0}：{1}号", tool, args[field]);
  if ('explode' in args) return args.explode ? gameText(locale, "自爆") : gameText(locale, "不自爆");
  return tool;
}

export function notToolTurnMessages(previous: { assistant?: TranscriptMessage; toolCallIds: string[] }, locale: string | undefined = 'zh-CN'): TranscriptMessage[] {
  if (!previous.assistant) return [{ role: 'user', content: gameText(locale, NOT_TOOL_TURN) }];
  const out: TranscriptMessage[] = [previous.assistant];
  if (previous.toolCallIds.length) {
    for (const id of previous.toolCallIds) out.push({ role: 'tool', callId: id, content: gameText(locale, NOT_TOOL_TURN), isError: true });
  } else out.push({ role: 'user', content: gameText(locale, NOT_TOOL_TURN) });
  return out;
}
