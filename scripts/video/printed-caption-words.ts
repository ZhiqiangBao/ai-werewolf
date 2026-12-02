import { attachCaptionPunctuation } from './caption-breaks';
import { spokenText } from './project';
import type { Word } from './qwen';

/** Times are milliseconds from the source alignment, never interpolated. */
export type TimedWord = Word;

/**
 * Recover the printed script from sourceCaptionWords. A cut is allowed only
 * where both an original-text prefix and an input word end at the same point
 * in the exact pronunciation. Transformed spans (including numbers) therefore
 * retain the first and last real word boundaries rather than fabricated times.
 */
export function printedCaptionWords(words: readonly TimedWord[], printedText: string, locale: string): TimedWord[] {
  const joined = words.map((word) => word.text).join('');
  const normal = spokenText(printedText, locale);
  const expanded = new Intl.Locale(locale).language === 'en' ? spokenText(printedText, locale, true) : normal;
  const useExpanded = joined !== normal && joined === expanded;
  const expected = useExpanded ? expanded : normal;
  if (joined !== expected) throw Error('Printed text does not match the aligned spoken text');
  if (!words.length) {
    if (printedText) throw Error('Missing source word timestamps');
    return [];
  }

  let previous: TimedWord | undefined;
  for (const word of words) {
    if (!word.text || !Number.isFinite(word.begin_time) || !Number.isFinite(word.end_time) || word.begin_time < 0 || word.end_time <= word.begin_time ||
        (previous && (word.begin_time < previous.begin_time || word.end_time < previous.end_time))) {
      throw Error('Invalid or out-of-order source word timestamps');
    }
    previous = word;
  }

  // Grapheme boundaries keep combining marks, emoji sequences and punctuation
  // intact. Number interiors cannot be cut even if a partial reading happens
  // to share a prefix with the full number (for example 2 and 20 in Chinese).
  const segments = [...new Intl.Segmenter(locale, { granularity: 'grapheme' }).segment(printedText)].map((item) => item.segment);
  const digits = (value: string | undefined) => !!value && /^[0-9]$/.test(value);
  const positions = new Map<number, number>();
  const bracketStarts = new Set<number>(), bracketEnds = new Set<number>();
  if (new Intl.Locale(locale).language === 'zh') {
    for (const match of printedText.matchAll(/【([^】]+)】/g)) {
      bracketStarts.add(match.index);
      bracketEnds.add(match.index + match[0].length - 1);
    }
  }
  let prefix = '', sourceIndex = 0;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    prefix += bracketStarts.has(sourceIndex) ? '' : bracketEnds.has(sourceIndex) ? '。' : segment;
    sourceIndex += segment.length;
    const left = segments[i], right = segments[i + 1];
    const insideNumber = (digits(left) && (digits(right) || (right === '.' && digits(segments[i + 2])))) ||
      (left === '.' && digits(segments[i - 1]) && digits(right));
    if (insideNumber) continue;
    const reading = spokenText(prefix, locale, useExpanded);
    if (expected.startsWith(reading)) positions.set([...reading].length, i + 1);
  }

  const result: TimedWord[] = [];
  let spokenOffset = 0, printedOffset = 0, first: TimedWord | undefined;
  for (const word of words) {
    first ??= word;
    spokenOffset += [...word.text].length;
    const end = positions.get(spokenOffset);
    if (end === undefined || end <= printedOffset) continue;
    result.push({ text: segments.slice(printedOffset, end).join(''), begin_time: first.begin_time, end_time: word.end_time });
    printedOffset = end;
    first = undefined;
  }
  if (first || printedOffset !== segments.length || result.map((word) => word.text).join('') !== printedText) {
    throw Error('Printed text cannot be aligned to source word boundaries');
  }
  return attachCaptionPunctuation(result);
}
