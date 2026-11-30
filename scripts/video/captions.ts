import { extractCaptionKeywords } from '../../packages/protocol/src/mentions';
import { assFontName, measureVideoTextWidth } from './fonts';
import { landscapeLayout, tableCaptionY } from './geometry';
import type { VideoLayout } from './production-settings';

export interface CaptionCue {
  text: string;
  start: number;
  end: number;
  phase?: string;
  speech?: boolean;
}

export interface TimedWord {
  text: string;
  begin_time: number;
  end_time: number;
}

export interface AssFormatOptions {
  format?: 'horizontal' | 'vertical';
  layout?: VideoLayout;
  phase?: string;
  locale?: string;
  validSeats?: readonly number[];
  fontSize?: number;
  verticalCenterY?: number;
  speech?: boolean;
}

const CLOSING_AND_PUNCT_RE = /^[，。！？；、,.!?;:：）」「』》”’)\]】〉〕〗〙〛]+/;
const ONLY_CLOSING_RE = /^[，。！？；、,.!?;:：）」「』》”’)\]】〉〕〗〙〛]+$/;
const ATOMIC_TOKEN_RE = /(?:[Ss]eat|[Pp]layer)\s*#?\d{1,2}|\d{1,2}\s*[号番]|(?:[一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])号|\d+(?:\.\d+)?|[零一二两三四五六七八九十]+点[零一二三四五六七八九]+|[A-Za-z0-9]+[’'][A-Za-z]+|「[^」\n]{1,12}」|『[^』\n]{1,12}』|（[^）\n]{1,12}）|[A-Za-z0-9._:-]+/g;

function mustJoinWords(prevText: string, nextText: string): boolean {
  if (!prevText || !nextText) return false;
  if (ONLY_CLOSING_RE.test(nextText)) return true;
  if (/[\d一二两三四五六七八九十]$/.test(prevText) && /^[号番]/.test(nextText)) return true;
  if (/(?:\d\.|[零一二两三四五六七八九十]+点)$/.test(prevText) && /^[\d零一二三四五六七八九十]/.test(nextText)) return true;
  if (/\d$/.test(prevText) && /^\.\d/.test(nextText)) return true;
  if (/\b(?:[Ss]eat|[Pp]layer)$/.test(prevText) && /^\s*#?\d/.test(nextText)) return true;
  return false;
}

/**
 * 在不改写原文任何字形的前提下，将中文/日文词时分组为符合朗读断句的字幕块。
 * 保证闭括号与后置标点依附前文，不拆开 12号/十二号/1.5/十点五/Seat 4/7番 等原子词。
 */
export function groupCjkCaptionsFromWords(
  sourceWords: readonly TimedWord[],
  duration: number,
  options?: { maxChars?: number },
): { text: string; start: number; end: number }[] {
  const maxChars = options?.maxChars ?? 23;
  const captions: { text: string; start: number; end: number }[] = [];
  let text = '';
  let start = 0;
  let end = 0;

  const flush = () => {
    if (text.trim()) captions.push({ text, start, end: Math.min(duration, end + 0.12) });
    text = '';
  };

  for (let i = 0; i < sourceWords.length; i++) {
    const w = sourceWords[i];
    const leading = w.text.match(CLOSING_AND_PUNCT_RE)?.[0] ?? '';
    const gap = text ? w.begin_time / 1000 - end : 0;
    const joinedWithPrev = mustJoinWords(text, w.text);
    const nextW = sourceWords[i + 1];
    const nextIsClosing = nextW ? ONLY_CLOSING_RE.test(nextW.text) : false;

    if (
      text &&
      !joinedWithPrev &&
      !nextIsClosing &&
      (text.length >= maxChars || (leading && text.length >= 9) || gap > 0.55)
    ) {
      text += leading;
      flush();
      const rest = w.text.slice(leading.length);
      if (!rest) continue;
      start = Math.max(0, w.begin_time / 1000 - 0.06);
      text = rest;
      end = w.end_time / 1000;
      continue;
    }

    if (!w.text) continue;
    if (!text) start = Math.max(0, w.begin_time / 1000 - 0.06);
    text += w.text;
    end = w.end_time / 1000;
  }
  flush();
  return captions;
}

function tokenizeAtomicUnits(text: string): string[] {
  const units: string[] = [];
  const protectedRanges: { start: number; end: number }[] = [];
  ATOMIC_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATOMIC_TOKEN_RE.exec(text)) !== null) {
    protectedRanges.push({ start: m.index, end: m.index + m[0].length });
  }

  let i = 0;
  while (i < text.length) {
    const range = protectedRanges.find((r) => r.start === i);
    if (range) {
      let end = range.end;
      while (end < text.length && ONLY_CLOSING_RE.test(text[end])) end++;
      units.push(text.slice(i, end));
      i = end;
      continue;
    }
    let end = i + 1;
    while (end < text.length && ONLY_CLOSING_RE.test(text[end])) end++;
    units.push(text.slice(i, end));
    i = end;
  }
  return units;
}

/**
 * 按实际字宽将字幕排成最多两行，保持原字形不变且不在原子词与闭括号前换行。
 */
export function wrapCaptionLines(
  rawText: string,
  maxWidthPx: number,
  fontSize: number,
  locale = 'zh-CN',
): { lines: string[]; fontSize: number } {
  const clean = rawText.replace(/\r/g, '').replace(/\n+/g, ' ').trim();
  if (!clean) return { lines: [''], fontSize };

  let size = fontSize;
  const minSize = Math.max(28, Math.round(fontSize * 0.7));

  while (size >= minSize) {
    if (measureVideoTextWidth(clean, size, 'bodyBold', locale) <= maxWidthPx) {
      return { lines: [clean], fontSize: size };
    }
    const units = tokenizeAtomicUnits(clean);
    if (units.length >= 2) {
      let bestIdx = -1;
      let bestScore = Infinity;
      for (let k = 1; k < units.length; k++) {
        const left = units.slice(0, k).join('').trimEnd();
        const right = units.slice(k).join('').trimStart();
        if (!left || !right) continue;
        if (ONLY_CLOSING_RE.test(right[0])) continue;
        const w1 = measureVideoTextWidth(left, size, 'bodyBold', locale);
        const w2 = measureVideoTextWidth(right, size, 'bodyBold', locale);
        if (w1 > maxWidthPx || w2 > maxWidthPx) continue;
        const punctBonus = /[，。！？；、,.!?;:：]$/.test(left) ? -120 : 0;
        const score = Math.abs(w1 - w2) + punctBonus;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = k;
        }
      }
      if (bestIdx > 0) {
        const left = units.slice(0, bestIdx).join('').trimEnd();
        const right = units.slice(bestIdx).join('').trimStart();
        return { lines: [left, right], fontSize: size };
      }
    }
    size -= 4;
  }

  // Fallback at minimum font size: balanced midpoint split across atomic units.
  const units = tokenizeAtomicUnits(clean);
  if (units.length >= 2) {
    const mid = Math.max(1, Math.floor(units.length / 2));
    return {
      lines: [units.slice(0, mid).join('').trimEnd(), units.slice(mid).join('').trimStart()],
      fontSize: minSize,
    };
  }
  return { lines: [clean], fontSize: minSize };
}

function assTime(t: number): string {
  const n = Math.max(0, Math.round(t * 100));
  const seconds = Math.floor(n / 100);
  return `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}.${String(n % 100).padStart(2, '0')}`;
}

export function escapeAssText(s: string): string {
  return s.replace(/\\/g, '＼').replace(/[{}]/g, '').replace(/\n/g, '\\N');
}

/** Literal text for libass. U+2060 prevents source backslashes from becoming
 * ASS escapes; escaped opening braces cannot introduce override blocks. */
function escapeAssLiteral(s: string): string {
  return s.replace(/\\/g, '\\\u2060').replace(/{/g, '\\{{}').replace(/\n/g, '\\N');
}

function colorizeLineAss(
  line: string,
  validSeats: readonly number[],
  baseColorTag: string,
): string {
  if (!validSeats.length) return escapeAssLiteral(line);
  const spans = extractCaptionKeywords(line, validSeats);
  if (!spans.length) return escapeAssLiteral(line);

  let out = '';
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) out += escapeAssLiteral(line.slice(cursor, span.start));
    const color = span.kind === 'seat' ? '&H78C5E9&' : '&HFFE89A&';
    out += `{\\c${color}}${escapeAssLiteral(line.slice(span.start, span.end))}{\\c${baseColorTag}}`;
    cursor = span.end;
  }
  if (cursor < line.length) out += escapeAssLiteral(line.slice(cursor));
  return out;
}

export function formatAssDocument(cues: readonly CaptionCue[], options: AssFormatOptions = {}): string {
  const format = options.format ?? 'horizontal';
  const layout = options.layout ?? 'legacy';
  const phase = options.phase ?? 'night';
  const locale = options.locale ?? 'zh-CN';
  const validSeats = options.validSeats ?? [];

  if (format === 'horizontal' && layout === 'legacy') {
    const { caption } = landscapeLayout('legacy').subtitle;
    const right = 1920 - caption.x - caption.width;
    return `[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\nStyle: Night,Microsoft YaHei,36,&H00FFFFFF,&H000000FF,&H00351E10,&H90000000,-1,0,0,0,100,100,0,0,1,2,1,5,${caption.x},${right},0,1\nStyle: Day,Microsoft YaHei,36,&H00363E26,&H000000FF,&H00E7F5FB,&H00E7F5FB,-1,0,0,0,100,100,0,0,1,1,0,5,${caption.x},${right},0,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` +
      cues.map((c) => `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},${(c.phase ?? phase) === 'night' ? 'Night' : 'Day'},,0,0,0,,{\\an5\\pos(${caption.centerX},${caption.centerY})}${escapeAssText(c.text)}`).join('\n') + '\n';
  }

  const font = assFontName(locale, layout);
  if (format === 'vertical') {
    const fontSize = options.fontSize ?? (layout === 'war-report' ? 64 : 62);
    // Keep the dialogue inside the table composition and clear of platform controls.
    const centerX = layout === 'war-report' ? 490 : 540;
    const centerY = layout === 'war-report' ? options.verticalCenterY ?? 1080 : 1450;
    const maxWidth = layout === 'war-report' ? 840 : 900;
    const alignment = layout === 'war-report' ? 5 : 8;
    const wrapStyle = layout === 'war-report' ? 2 : 0;
    const baseColor = '&HE5F1F6&';

    const lines = cues.map((c) => {
      if (layout === 'legacy') {
        const clean = escapeAssText(c.text.replace(/\n+/g, ' '));
        return `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Default,,0,0,0,,{\\pos(${centerX},${centerY})}${clean}`;
      }
      const wrapped = wrapCaptionLines(c.text, maxWidth, fontSize, locale);
      const rendered = wrapped.lines.map((l) => colorizeLineAss(l, validSeats, baseColor)).join('\\N');
      const fsTag = wrapped.fontSize !== fontSize ? `\\fs${wrapped.fontSize}` : '';
      return `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Default,,0,0,0,,{\\an5${fsTag}\\pos(${centerX},${centerY})}${rendered}`;
    });

    return `[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nWrapStyle: ${wrapStyle}\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\nStyle: Default,${font},${fontSize},&H00E5F1F6,&H00FFFFFF,&H00121C18,&H80000000,-1,0,0,0,100,100,0,0,1,3.5,1.5,${alignment},60,160,0,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${lines.join('\n')}\n`;
  }

  // Horizontal war-report
  const { caption, fontSize: defaultFontSize } = landscapeLayout('war-report').subtitle;
  const fontSize = options.fontSize ?? defaultFontSize;
  const maxWidth = caption.width - 20;
  const baseColor = '&HE5F1F6&';

  const lines = cues.map((c) => {
    const wrapped = wrapCaptionLines(c.text, maxWidth, fontSize, locale);
    const rendered = wrapped.lines.map((l) => colorizeLineAss(l, validSeats, baseColor)).join('\\N');
    const fsTag = wrapped.fontSize !== fontSize ? `\\fs${wrapped.fontSize}` : '';
    const centerY = tableCaptionY(c.speech ?? options.speech ?? true);
    return `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},${(c.phase ?? phase) === 'night' ? 'Night' : 'Day'},,0,0,0,,{\\an5${fsTag}\\pos(${caption.centerX},${centerY})}${rendered}`;
  });

  return `[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\nStyle: Night,${font},${fontSize},&H00E5F1F6,&H000000FF,&H00141A22,&H88000000,-1,0,0,0,100,100,0,0,1,3,1,5,444,52,0,1\nStyle: Day,${font},${fontSize},&H00E5F1F6,&H000000FF,&H0016241F,&H88000000,-1,0,0,0,100,100,0,0,1,3,1,5,444,52,0,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${lines.join('\n')}\n`;
}

export function formatSrtDocument(cues: readonly { text: string; start: number; end: number }[]): string {
  const time = (t: number) => {
    const ms = Math.round(t * 1000);
    return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
  };
  return cues.map((c, i) => `${i + 1}\n${time(c.start)} --> ${time(c.end)}\n${c.text.replace(/\r/g, '').trim()}\n`).join('\n');
}
