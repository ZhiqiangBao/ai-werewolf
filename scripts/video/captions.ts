import { extractCaptionKeywords } from '../../packages/protocol/src/mentions';
import { attachCaptionPunctuation, captionBreaks, clauseEnd } from './caption-breaks';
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

/** Use the first and last real word times for each complete phrase. */
export function groupCjkCaptionsFromWords(
  sourceWords: readonly TimedWord[],
  duration: number,
  options: { maxChars?: number; locale?: string } = {},
): CaptionCue[] {
  const maxChars = options.maxChars ?? 23;
  const words = attachCaptionPunctuation(sourceWords);
  const text = words.map(w => w.text).join('');
  const legal = captionBreaks(text, options.locale ?? 'zh-CN');
  const offsets = [0];
  for (const word of words) offsets.push(offsets.at(-1)! + word.text.length);
  const cues: CaptionCue[] = [];
  for (let start = 0; start < words.length;) {
    let best = words.length, lowest = Infinity;
    for (let end = start + 1; end <= words.length; end++) {
      const offset = offsets[end];
      if (end !== words.length && !legal.has(offset)) continue;
      const length = offset - offsets[start];
      const phrase = text.slice(offsets[start], offset);
      const gap = end < words.length ? words[end].begin_time - words[end - 1].end_time : 0;
      const finish = end === words.length || gap > 550 || clauseEnd(phrase) === 2;
      const score = Math.abs(maxChars - length) + Math.max(0, length - maxChars) * 4
        - clauseEnd(phrase) * 4 - (finish ? maxChars : 0);
      if (score < lowest) { lowest = score; best = end; }
      if (finish || length > maxChars) break;
    }
    cues.push({
      text: text.slice(offsets[start], offsets[best]),
      start: Math.max(0, words[start].begin_time / 1000 - .06),
      end: Math.min(duration, words[best - 1].end_time / 1000 + .12),
    });
    start = best;
  }
  return cues;
}

/** Measure legal phrase boundaries at the actual rendering font and width. */
export function wrapCaptionLines(
  rawText: string,
  maxWidthPx: number,
  fontSize: number,
  locale = 'zh-CN',
): { lines: string[]; fontSize: number } {
  const text = rawText.replace(/\r?\n+/g, ' ').trim();
  const breaks = captionBreaks(text, locale, true);
  const minSize = Math.min(fontSize, Math.max(28, Math.round(fontSize * .7)));
  for (let size = fontSize; ; size = Math.max(minSize, size - 4)) {
    const width = (line: string) => measureVideoTextWidth(line, size, 'bodyBold', locale);
    if (width(text) <= maxWidthPx) return { lines: [text], fontSize: size };
    let best: string[] | undefined, lowest = Infinity;
    for (const cut of breaks) {
      const left = text.slice(0, cut).trimEnd(), right = text.slice(cut).trimStart();
      if (!left || !right) continue;
      const w1 = width(left), w2 = width(right);
      const overflow = Math.max(0, w1 - maxWidthPx, w2 - maxWidthPx);
      if (overflow && size > minSize) continue;
      const score = overflow * 12 + Math.abs(w1 - w2) - clauseEnd(left) * size;
      if (score < lowest) { best = [left, right]; lowest = score; }
    }
    if (best || size === minSize) {
      const lines = best ?? [text];
      const widest = Math.max(...lines.map(width));
      return { lines, fontSize: Math.max(1, Math.min(size, Math.floor(size * maxWidthPx / widest))) };
    }
  }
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
