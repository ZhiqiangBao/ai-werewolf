// Cue timing and visual wrapping share phrase boundaries. Offsets are
// UTF-16 indices, like Intl.Segmenter and the caption's source spelling.
const opening = /[（(「『《【〈〔〖〘〚“‘\[]$/u;
export const leadingPunctuation = /^[，。！？；、,.!?;:：）」』》”’)\]】〉〕〗〙〛…]+/u;
const paired = /（[^（）]{1,20}）|\([^()]{1,24}\)|「[^「」]{1,16}」|『[^『』]{1,16}』|【[^【】]{1,16}】|“[^“”]{1,20}”/gu;
const identifiers = /(?:\b(?:seats?|players?)\s+#?\d+(?:['’]s)?\b|\d+(?:\.\d+)?\s*(?:votes?\b|[号號番票])|[零〇一二两三四五六七八九十百]+(?:点[零一二三四五六七八九]+)?[号號番票]|[a-z0-9]+(?:[_.’'-][a-z0-9]+)*)/giu;
const seatVote = /\d+[号號番]\s*\d+(?:\.\d+)?\s*[票]/gu;
const roles = /预言家|狼人|女巫|守卫|猎人|丘比特|占い師|人狼|霊媒師/gu;

export function captionBreaks(text: string, locale: string, wrapSeatLists = false): Set<number> {
  const breaks = new Set<number>();
  for (const part of new Intl.Segmenter(locale, { granularity: 'word' }).segment(text)) {
    const offset = part.index;
    if (!offset || opening.test(text.slice(0, offset).trimEnd()) || leadingPunctuation.test(text.slice(offset).trimStart())) continue;
    breaks.add(offset);
  }
  for (const pattern of [identifiers, seatVote, paired, roles]) {
    for (const match of text.matchAll(pattern)) {
      let start = match.index;
      // "5号（预言家）" and "4票（2号、3号）" are single referents.
      if (pattern === paired && /(?:[号號番票]|预言家|占い師)\s*$/u.test(text.slice(0, start))) {
        while (start > 0 && /\s/u.test(text[start - 1])) start--;
        breaks.delete(start);
      }
      for (let i = start + 1; i < match.index + match[0].length; i++) breaks.delete(i);
    }
  }
  if (wrapSeatLists) {
    // Keep a printed roster in one pair of brackets, on its own line if needed.
    const lists = /[（(](?:\s*\d+\s*[号號番]?\s*[、,，]\s*)+\d+\s*[号號番]?\s*[）)]/gu;
    for (const list of text.matchAll(lists)) {
      if (list.index > 0) breaks.add(list.index);
      for (let i = list.index + 1; i < list.index + list[0].length; i++) breaks.delete(i);
    }
  }
  return breaks;
}

/** A provider word can start with the preceding sentence's punctuation. Keep its
 * original timing while placing that punctuation next to the printed words it closes. */
export function attachCaptionPunctuation<T extends { text: string; end_time: number }>(sourceWords: readonly T[]): T[] {
  const words: T[] = [];
  for (const word of sourceWords) {
    if (!word.text) continue;
    const previous = words.at(-1);
    const suffix = previous ? word.text.match(leadingPunctuation)?.[0] ?? '' : '';
    if (suffix && previous) previous.text += suffix;
    const rest = word.text.slice(suffix.length);
    if (rest) words.push({ ...word, text: rest });
    else if (previous) previous.end_time = word.end_time;
  }
  return words;
}

export function clauseEnd(text: string) {
  return /[。！？.!?][）」』”’)]*$/u.test(text.trimEnd()) ? 2 : /[，、；：,:;][）」』”’)]*$/u.test(text.trimEnd()) ? 1 : 0;
}
