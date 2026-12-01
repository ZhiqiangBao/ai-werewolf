import { extractSeatMentions } from './mentions';

export interface WarReportFactInput {
  sourceSeq: number;
  day: number;
  phase: string;
  type: string;
  audience: 'public' | number[];
  spoken?: boolean;
  text: string;
  data: Record<string, unknown>;
}

export interface WarReportItem {
  sourceSeq: number;
  day: number;
  phase: string;
  type: string;
  provenance: 'judge' | 'private' | 'system';
  summary: string;
  triggerRole?: string;
}

export interface AttributedQuote {
  sourceSeq: number;
  speakerSeat: number;
  text: string;
  mentionedSeats: number[];
}

export interface DerivedResources {
  witch: {
    known: boolean;
    hasAntidote?: boolean;
    hasPoison?: boolean;
  };
  guard: {
    known: boolean;
    lastProtected: number | null;
  };
  merchant: {
    known: boolean;
    gifted: { target: number; skill: string } | null;
    waitedNights: number;
  };
  inspections: {
    sourceSeq: number;
    day: number;
    actor: number;
    target: number;
    result: string;
    kind?: 'autopsy';
  }[];
  charm?: { day: number; target: number };
  dream?: { day: number; target: number };
  fear?: { day: number; target: number };
  hunt?: { day: number; target: number };
  duel?: { target: number; outcome?: 'wolf' | 'good' };
  firstRoleTriggers: Map<string, number>;
}

const CLAIM_RE = /查杀|金水|银水|预言家|女巫|守卫|猎人|白痴|白狼王|狼王|狼美人|骑士|摄梦人|石像鬼|守墓人|噩梦之影|猎魔人|赤月使徒|狼巫|纯白之女|丘比特|暗恋者|蚀时狼妃|乌鸦|第三方|奇迹商人|checked|seer|witch|guard|hunter|wolf|\bknight\b|\bdream catcher\b|\bgargoyle\b|\bgravekeeper\b|\bnightmare\b|\bdemon hunter\b|\bblood moon apostle\b|\bpure white maiden\b|\bcupid\b|\badmirer\b|\btime wolf queen\b|\bcrow\b|\bthird party\b|占い|魔女|騎士|猟師|夢守|ガーゴイル|墓守|ナイトメア|悪魔狩人|赤月の使徒|純白の乙女|キューピッド|片想いの人|時蝕の狼妃|カラス/i;

function triggerRoleForEvent(type: string, data: Record<string, unknown>): string | undefined {
  switch (type) {
    case 'guard.protect':
    case 'guard.skip':
      return 'guard';
    case 'seer.result':
    case 'seer.skip':
      return 'seer';
    case 'witch.save':
    case 'witch.poison':
    case 'witch.no_save':
    case 'witch.no_poison':
      return 'witch';
    case 'merchant.gift':
    case 'merchant.wait':
    case 'merchant.gift.received':
      return 'miracle_merchant';
    case 'mirror.result':
    case 'mirror.skip':
      return 'mirror_maiden';
    case 'hunter.shot':
    case 'hunter.decline':
      return 'hunter';
    case 'wolf_king.shot':
    case 'wolf_king.decline':
      return 'wolf_king';
    case 'white_wolf_king.take':
      return 'white_wolf_king';
    case 'wolf_beauty.charm.pick':
    case 'wolf_beauty.charm':
      return 'wolf_beauty';
    case 'dream_catcher.dream':
      return 'dream_catcher';
    case 'nightmare.fear':
    case 'nightmare.skip':
      return 'nightmare';
    case 'demon_hunter.hunt':
    case 'demon_hunter.skip':
      return 'demon_hunter';
    case 'blood_moon.defer':
      return 'blood_moon_apostle';
    case 'vote.result':
      return data.kind === 'exile' && data.outcome === 'deferred' && data.role === 'blood_moon_apostle' ? 'blood_moon_apostle' : undefined;
    case 'gargoyle.result':
    case 'gargoyle.skip':
    case 'gargoyle.inherit':
    case 'gargoyle.knife':
      return 'gargoyle';
    case 'wolf_witch.result':
    case 'wolf_witch.skip':
      return 'wolf_witch';
    case 'pure_white.result':
    case 'pure_white.skip':
      return 'pure_white_maiden';
    case 'cupid.link':
      return 'cupid';
    case 'admirer.target':
      return 'admirer';
    case 'time_wolf.seal':
    case 'time_wolf.skip':
      return 'time_wolf_queen';
    case 'crow.mark':
    case 'crow.skip':
    case 'crow.curse':
      return 'crow';
    case 'gravekeeper.result':
    case 'gravekeeper.none':
      return 'gravekeeper';
    case 'knight.duel':
    case 'knight.duel.wolf':
    case 'knight.duel.good':
      return 'knight';
    case 'idiot.flip':
      return 'idiot';
    case 'awakened.inherit':
    case 'awakened.activated':
    case 'awakened.mimic':
    case 'awakened.dream':
    case 'awakened.skill':
      return 'awakened_wolf';
    default:
      if (type === 'explode' && typeof data.role === 'string') return data.role;
      return undefined;
  }
}

/**
 * 仅从当前视角已获准的事件序列派生战报、署名引语和可用资源，绝不推测未授权隐蔽信息。
 */
export function deriveWarReportAndResources(
  events: readonly WarReportFactInput[],
  options: {
    perspective: 'god' | 'player' | 'spectator';
    playerSeat?: number;
    castRoles?: readonly { seat: number; role: string }[];
    publicRoles?: readonly string[];
    validSeats?: readonly number[];
  },
): {
  warReport: WarReportItem[];
  resources: DerivedResources;
  quotes: AttributedQuote[];
} {
  const validSeats = options.validSeats ?? (options.castRoles?.map((c) => c.seat) ?? []);
  const roleSet = new Set<string>([
    ...(options.publicRoles ?? []),
    ...(options.castRoles?.map((c) => c.role).filter((r) => r !== 'unknown') ?? []),
  ]);
  const playerRole = options.playerSeat !== undefined
    ? options.castRoles?.find((c) => c.seat === options.playerSeat)?.role
    : undefined;

  const isGod = options.perspective === 'god';
  const witchAuthorized = roleSet.has('witch') && (isGod || playerRole === 'witch');
  const guardAuthorized = roleSet.has('guard') && (isGod || playerRole === 'guard');
  const merchantAuthorized = roleSet.has('miracle_merchant') && (isGod || playerRole === 'miracle_merchant');

  let hasAntidote = true;
  let hasPoison = true;
  let lastProtected: number | null = null;
  let gifted: { target: number; skill: string } | null = null;
  let waitedNights = 0;
  const inspections: DerivedResources['inspections'] = [];
  let charm: DerivedResources['charm'];
  let dream: DerivedResources['dream'];
  let fear: DerivedResources['fear'];
  let hunt: DerivedResources['hunt'];
  let duel: DerivedResources['duel'];
  const firstRoleTriggers = new Map<string, number>();
  const warReport: WarReportItem[] = [];
  const quotes: AttributedQuote[] = [];

  for (const e of events) {
    // Defense in depth: caller projections normally filter first, but never
    // derive visible facts from an event addressed to another seat.
    if (!isGod && e.audience !== 'public' &&
        (options.perspective !== 'player' || options.playerSeat === undefined || !Array.isArray(e.audience) || !e.audience.includes(options.playerSeat))) continue;
    const p = e.data ?? {};
    const triggerRole = triggerRoleForEvent(e.type, p);
    if (triggerRole && !firstRoleTriggers.has(triggerRole)) {
      firstRoleTriggers.set(triggerRole, e.sourceSeq);
    }

    if (e.type === 'speech') {
      const seat = typeof p.seat === 'number' ? p.seat : undefined;
      const content = typeof p.content === 'string' ? p.content : '';
      if (seat !== undefined && content && CLAIM_RE.test(content)) {
        const mentionedSeats = extractSeatMentions(content, validSeats).seats;
        quotes.push({ sourceSeq: e.sourceSeq, speakerSeat: seat, text: content, mentionedSeats });
      }
      continue;
    }

    if (e.type === 'witch.save') hasAntidote = false;
    if (e.type === 'witch.poison') hasPoison = false;
    if (e.type === 'guard.protect' && typeof p.target === 'number') lastProtected = p.target;
    if (e.type === 'guard.skip') lastProtected = null;
    if (e.type === 'merchant.gift' && typeof p.target === 'number' && typeof p.skill === 'string') {
      gifted = { target: p.target, skill: p.skill };
    }
    if (e.type === 'merchant.wait') waitedNights++;
    if (e.type === 'wolf_beauty.charm.pick' && typeof p.target === 'number') charm = { day: e.day, target: p.target };
    if ((e.type === 'dream_catcher.dream' || e.type === 'awakened.dream') && typeof p.target === 'number') dream = { day: e.day, target: p.target };
    if (e.type === 'nightmare.fear' && typeof p.target === 'number') fear = { day: e.day, target: p.target };
    if (e.type === 'nightmare.skip') fear = undefined;
    if (e.type === 'demon_hunter.hunt' && typeof p.target === 'number') hunt = { day: e.day, target: p.target };
    if (e.type === 'demon_hunter.skip') hunt = undefined;
    if (e.type === 'knight.duel' && typeof p.target === 'number') duel = { target: p.target };
    if ((e.type === 'knight.duel.wolf' || e.type === 'knight.duel.good') && typeof p.target === 'number') {
      duel = { target: p.target, outcome: e.type === 'knight.duel.wolf' ? 'wolf' : 'good' };
    }

    if ((e.type === 'seer.result' || e.type === 'lucky.inspect') && typeof p.target === 'number' && typeof p.result === 'string') {
      const actor = Array.isArray(e.audience) && e.audience.length === 1 ? e.audience[0] : (options.playerSeat ?? 0);
      inspections.push({ sourceSeq: e.sourceSeq, day: e.day, actor, target: p.target, result: e.type === 'seer.result' && typeof p.roleName === 'string' ? p.roleName : p.result });
    }
    if (e.type === 'mirror.result' && typeof p.target === 'number' && typeof p.roleName === 'string') {
      const actor = Array.isArray(e.audience) && e.audience.length === 1 ? e.audience[0] : (options.playerSeat ?? 0);
      inspections.push({ sourceSeq: e.sourceSeq, day: e.day, actor, target: p.target, result: p.roleName });
    }
    if (['gargoyle.result', 'wolf_witch.result', 'pure_white.result'].includes(e.type) && typeof p.target === 'number' && typeof p.roleName === 'string') {
      const actor = Array.isArray(e.audience) && e.audience.length === 1 ? e.audience[0] : (options.playerSeat ?? 0);
      inspections.push({ sourceSeq: e.sourceSeq, day: e.day, actor, target: p.target, result: p.roleName });
    }
    if (e.type === 'gravekeeper.result' && typeof p.target === 'number' && (p.alignment === 'wolf' || p.alignment === 'good')) {
      const actor = Array.isArray(e.audience) && e.audience.length === 1 ? e.audience[0] : (options.playerSeat ?? 0);
      inspections.push({ sourceSeq: e.sourceSeq, day: e.day, actor, target: p.target, result: p.alignment, kind: 'autopsy' });
    }

    // Skip non-fact or merged-announcement duplicates so each outcome is recorded once.
    if (e.spoken === false && ['exile', 'idiot.flip', 'badge.lost', 'blood_moon.defer'].includes(e.type)) continue;
    if (['game.start', 'phase', 'sheriff.start', 'sheriff.order', 'sheriff.withdraw.window', 'speech.order', 'wolf.chat', 'night.resolution', 'review', 'game.decided', 'witch.knife', 'witch.targets', 'witch.no_save', 'witch.no_poison', 'witch.idle', 'guard.skip', 'seer.skip', 'mirror.skip', 'lucky.skip', 'awakened.skip', 'awakened.wait'].includes(e.type)) {
      continue;
    }

    const fallbackSeats = Array.isArray(p.fallbackSeats) ? p.fallbackSeats : [];
    const provenance: WarReportItem['provenance'] = fallbackSeats.length > 0
      ? 'system'
      : e.audience === 'public'
        ? 'judge'
        : 'private';

    const summary = e.text.replace(/\s+/g, ' ').trim();
    if (!summary) continue;

    warReport.push({
      sourceSeq: e.sourceSeq,
      day: e.day,
      phase: e.phase,
      type: e.type,
      provenance,
      summary,
      ...(triggerRole ? { triggerRole } : {}),
    });
  }

  return {
    warReport,
    resources: {
      witch: witchAuthorized ? { known: true, hasAntidote, hasPoison } : { known: false },
      guard: guardAuthorized ? { known: true, lastProtected } : { known: false, lastProtected: null },
      merchant: merchantAuthorized ? { known: true, gifted, waitedNights } : { known: false, gifted: null, waitedNights: 0 },
      inspections,
      ...(charm ? { charm } : {}),
      ...(dream ? { dream } : {}),
      ...(fear ? { fear } : {}),
      ...(hunt ? { hunt } : {}),
      ...(duel ? { duel } : {}),
      firstRoleTriggers,
    },
    quotes,
  };
}
