export interface SeatMention {
  seat: number;
  start: number;
  end: number;
  text: string;
}

export interface MentionAnalysis {
  mentions: SeatMention[];
  seats: number[];
}

export type CaptionKeywordKind = 'seat' | 'role' | 'term';

export interface CaptionKeywordSpan {
  start: number;
  end: number;
  kind: CaptionKeywordKind;
  text: string;
  seat?: number;
}

const CN_DIGIT: Record<string, number> = {
  '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5,
  '六': 6, '七': 7, '八': 8, '九': 9,
};

function parseChineseSeatNumber(raw: string): number | null {
  if (!raw) return null;
  if (raw === '十') return 10;
  if (raw.length === 1) return CN_DIGIT[raw] ?? null;
  if (raw.includes('十')) {
    const [tensPart, onesPart] = raw.split('十');
    const tens = tensPart ? CN_DIGIT[tensPart] : 1;
    const ones = onesPart ? CN_DIGIT[onesPart] : 0;
    if (tens === undefined || ones === undefined) return null;
    return tens * 10 + ones;
  }
  return null;
}

function toSeatSet(validSeats: ReadonlySet<number> | readonly number[]): ReadonlySet<number> {
  return validSeats instanceof Set ? validSeats : new Set(validSeats);
}

/**
 * 仅在已获准展示的原话中提取明确席号（如 4号、十二号、Seat 4、7番），并用本局真实席位集合校验。
 * 跳过“第2天”“1.5票”、裸数字和含混指代。
 */
export function extractSeatMentions(
  text: string,
  validSeats: ReadonlySet<number> | readonly number[],
): MentionAnalysis {
  const valid = toSeatSet(validSeats);
  if (!text || !valid.size) return { mentions: [], seats: [] };

  const candidates: SeatMention[] = [];
  const patterns: { re: RegExp; parse: (m: RegExpExecArray) => number | null }[] = [
    {
      re: /(?<![.\d])(\d{1,2})\s*号/g,
      parse: (m) => Number(m[1]),
    },
    {
      re: /(?<![.\d])(\d{1,2})\s*番/g,
      parse: (m) => Number(m[1]),
    },
    {
      re: /\b(?:[Ss]eat|[Pp]layer)\s*#?(\d{1,2})\b/g,
      parse: (m) => Number(m[1]),
    },
    {
      re: /(?<![第点\d零一二两三四五六七八九十百千万])([一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])号/g,
      parse: (m) => parseChineseSeatNumber(m[1]),
    },
  ];

  for (const { re, parse } of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const seat = parse(m);
      if (seat !== null && Number.isInteger(seat) && valid.has(seat)) {
        candidates.push({ seat, start: m.index, end: m.index + m[0].length, text: m[0] });
      }
    }
  }

  candidates.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const mentions: SeatMention[] = [];
  const seats: number[] = [];
  let cursor = -1;
  for (const item of candidates) {
    if (item.start < cursor) continue;
    mentions.push(item);
    cursor = item.end;
    if (!seats.includes(item.seat)) seats.push(item.seat);
  }
  return { mentions, seats };
}

const ROLE_PATTERN =
  /预言家|女巫|守卫|猎人|白痴|狼美人|骑士|摄梦人|石像鬼|守墓人|噩梦之影|赤月使徒|猎魔人|狼巫|纯白之女|丘比特|暗恋者|蚀时狼妃|乌鸦|狼人|狼王|奇迹商人|觉醒隐狼|魔镜少女|幸运儿|平民|\b(?:Awakened Hidden Wolf|Miracle Merchant|Mirror Maiden|Wolf Beauty|Wolf King|Dream Catcher|Gargoyle|Gravekeeper|Nightmare|Blood Moon Apostle|Demon Hunter|Wolf Witch|Pure White Maiden|Time Wolf Queen|Cupid|Admirer|Crow|Lucky One|Werewolf|Villager|Seer|Witch|Guard|Hunter|Knight|Idiot)\b|占い師|奇跡の商人|覚醒隠狼|鏡の少女|狼美人|決闘騎士|夢守|ガーゴイル|墓守|ナイトメア|赤月の使徒|悪魔狩人|狼の魔女|純白の乙女|キューピッド|片想いの人|時蝕の狼妃|カラス|人狼王|人狼|魔女|騎士|猟師|愚者|幸運者|村人/gi;

const TERM_PATTERN =
  /归票|查杀|金水|银水|警徽流|警徽|自爆|退水|上警|平安夜|放逐|双死|\b(?:exile|sheriff|badge|checked good|checked wolf|abstain)\b|追放|警長|護衛|自白|棄権/gi;

/**
 * 为字幕提取克制的高亮关键词区间（席号、明确角色词、关键对局词），不改写原文字符。
 */
export function extractCaptionKeywords(
  text: string,
  validSeats: ReadonlySet<number> | readonly number[],
): CaptionKeywordSpan[] {
  if (!text) return [];
  const { mentions } = extractSeatMentions(text, validSeats);
  const candidates: CaptionKeywordSpan[] = mentions.map((m) => ({
    start: m.start,
    end: m.end,
    kind: 'seat',
    text: m.text,
    seat: m.seat,
  }));

  for (const [kind, pattern] of [['role', ROLE_PATTERN], ['term', TERM_PATTERN]] as const) {
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(text)) !== null) {
      candidates.push({ start: m.index, end: m.index + m[0].length, kind, text: m[0] });
    }
  }

  candidates.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    const rank = { seat: 0, role: 1, term: 2 } as const;
    return rank[a.kind] - rank[b.kind] || (b.end - b.start) - (a.end - a.start);
  });

  const spans: CaptionKeywordSpan[] = [];
  let cursor = -1;
  for (const item of candidates) {
    if (item.start < cursor) continue;
    spans.push(item);
    cursor = item.end;
  }
  return spans;
}
