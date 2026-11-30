import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { GlobalFonts, createCanvas } = require(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas');

interface FontCandidate { path: string; family: string }
type FontSlot = 'body' | 'bodyBold' | 'serifBold' | 'mono' | 'jp';

// Explicit files cover common installations without requiring fontconfig. On Linux,
// fontconfig also discovers system and per-user Noto/Source Han installations.
const FONT_CANDIDATES: Record<FontSlot, FontCandidate[]> = {
  body: [
    { path: 'C:/Windows/Fonts/Noto Sans SC (TrueType).otf', family: 'Noto Sans SC' },
    { path: 'C:/Windows/Fonts/NotoSansSC-VF.ttf', family: 'Noto Sans SC' },
    { path: 'C:/Windows/Fonts/msyh.ttc', family: 'Microsoft YaHei' },
    { path: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK SC' },
    { path: '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK SC' },
    { path: '/Library/Fonts/NotoSansSC-VF.ttf', family: 'Noto Sans SC' },
    { path: join(homedir(), 'Library/Fonts/NotoSansSC-VF.ttf'), family: 'Noto Sans SC' },
    { path: '/System/Library/Fonts/PingFang.ttc', family: 'PingFang SC' },
    { path: '/System/Library/Fonts/Hiragino Sans GB.ttc', family: 'Hiragino Sans GB' },
    { path: 'C:/Windows/Fonts/arial.ttf', family: 'Arial' },
  ],
  bodyBold: [
    { path: 'C:/Windows/Fonts/Noto Sans SC Bold (TrueType).otf', family: 'Noto Sans SC' },
    { path: 'C:/Windows/Fonts/Noto Sans SC Medium (TrueType).otf', family: 'Noto Sans SC' },
    { path: 'C:/Windows/Fonts/NotoSansSC-VF.ttf', family: 'Noto Sans SC' },
    { path: 'C:/Windows/Fonts/msyhbd.ttc', family: 'Microsoft YaHei' },
    { path: '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', family: 'Noto Sans CJK SC' },
    { path: '/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc', family: 'Noto Sans CJK SC' },
    { path: '/Library/Fonts/NotoSansSC-VF.ttf', family: 'Noto Sans SC' },
    { path: join(homedir(), 'Library/Fonts/NotoSansSC-VF.ttf'), family: 'Noto Sans SC' },
    { path: '/System/Library/Fonts/PingFang.ttc', family: 'PingFang SC' },
    { path: 'C:/Windows/Fonts/arialbd.ttf', family: 'Arial' },
  ],
  serifBold: [
    { path: 'C:/Windows/Fonts/NotoSerifSC-VF.ttf', family: 'Noto Serif SC' },
    { path: 'C:/Windows/Fonts/simsun.ttc', family: 'SimSun' },
    { path: '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc', family: 'Noto Serif CJK SC' },
    { path: '/Library/Fonts/NotoSerifSC-VF.ttf', family: 'Noto Serif SC' },
    { path: join(homedir(), 'Library/Fonts/NotoSerifSC-VF.ttf'), family: 'Noto Serif SC' },
    { path: '/System/Library/Fonts/Supplemental/Songti.ttc', family: 'Songti SC' },
  ],
  mono: [
    { path: 'C:/Windows/Fonts/CascadiaMono.ttf', family: 'Cascadia Mono' },
    { path: 'C:/Windows/Fonts/consolab.ttf', family: 'Consolas' },
    { path: '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf', family: 'DejaVu Sans Mono' },
    { path: '/System/Library/Fonts/Menlo.ttc', family: 'Menlo' },
  ],
  jp: [
    { path: 'C:/Windows/Fonts/NotoSansJP-Bold.otf', family: 'Noto Sans JP' },
    { path: 'C:/Windows/Fonts/YuGothB.ttc', family: 'Yu Gothic' },
    { path: 'C:/Windows/Fonts/meiryob.ttc', family: 'Meiryo' },
    // Prefer installed static bold faces: libass can select the Thin instance of
    // Noto's variable JP font even when ASS requests weight 700.
    { path: '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', family: 'Noto Sans CJK JP' },
    { path: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK JP' },
    { path: '/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc', family: 'Hiragino Sans' },
    { path: '/Library/Fonts/NotoSansJP-Bold.otf', family: 'Noto Sans JP' },
    { path: join(homedir(), 'Library/Fonts/NotoSansJP-Bold.otf'), family: 'Noto Sans JP' },
    { path: '/System/Library/Fonts/ヒラギノ角ゴシック W3.ttc', family: 'Hiragino Sans' },
    { path: '/System/Library/Fonts/PingFang.ttc', family: 'PingFang SC' },
  ],
};
const FC_QUERIES: Record<FontSlot, [string, RegExp][]> = {
  body: [['Noto Sans CJK SC', /Noto Sans CJK SC|Noto Sans SC/i], ['Source Han Sans SC', /Source Han Sans SC/i], ['WenQuanYi Zen Hei', /WenQuanYi Zen Hei/i]],
  bodyBold: [['Noto Sans CJK SC:style=Bold', /Noto Sans CJK SC|Noto Sans SC/i], ['Source Han Sans SC:style=Bold', /Source Han Sans SC/i]],
  serifBold: [['Noto Serif CJK SC:style=Bold', /Noto Serif CJK SC|Noto Serif SC/i], ['Source Han Serif SC:style=Bold', /Source Han Serif SC/i]],
  mono: [['Noto Sans Mono:style=Bold', /Noto Sans Mono/i], ['DejaVu Sans Mono:style=Bold', /DejaVu Sans Mono/i]],
  jp: [['Noto Sans CJK JP:style=Bold', /Noto Sans CJK JP/i], ['Source Han Sans JP:style=Bold', /Source Han Sans JP/i]],
};

let initialized = false;
const resolvedPaths: Partial<Record<FontSlot, FontCandidate>> = {};
const fallbackNotes: string[] = [];
function fontconfigCandidates(slot: FontSlot, generic = false): FontCandidate[] {
  if (process.platform !== 'linux') return [];
  const queries: [string, RegExp][] = generic ? [[slot === 'mono' ? 'monospace' : 'sans-serif', /./]] : FC_QUERIES[slot];
  return queries.flatMap(([query, accepted]) => {
    try {
      const output = execFileSync('fc-match', ['-f', '%{file}\n%{family[0]}\n', query], { encoding: 'utf8', timeout: 2000, windowsHide: true });
      const [path, family] = output.trim().split(/\r?\n/);
      return path && family && accepted.test(family) ? [{ path, family }] : [];
    } catch { return []; }
  });
}
function pickAndRegister(slot: FontSlot, alias: string): FontCandidate | undefined {
  const key = slot.replace(/[A-Z]/g, c => '_' + c).toUpperCase();
  const overridePath = process.env[`VIDEO_FONT_${key}_PATH`];
  const overrideFamily = process.env[`VIDEO_FONT_${key}_FAMILY`];
  if (!!overridePath !== !!overrideFamily || (overrideFamily && /[\r\n,{}]/u.test(overrideFamily))) throw Error(`Specify a valid VIDEO_FONT_${key}_PATH and VIDEO_FONT_${key}_FAMILY together`);
  if (overridePath && overrideFamily) {
    try {
      if (GlobalFonts.registerFromPath(overridePath, alias)) {
        fallbackNotes.push(`${slot}: explicit ${overridePath}; ensure FFmpeg can resolve ${overrideFamily}`);
        return { path: overridePath, family: overrideFamily };
      }
    } catch { /* Report the invalid override below. */ }
    throw Error(`Cannot load VIDEO_FONT_${key}_PATH: ${overridePath}`);
  }
  const candidates = [...fontconfigCandidates(slot), ...FONT_CANDIDATES[slot], ...(slot === 'jp' ? [] : fontconfigCandidates(slot, true))];
  for (const [index, candidate] of candidates.entries()) {
    if (!existsSync(candidate.path)) continue;
    try {
      if (!GlobalFonts.registerFromPath(candidate.path, alias)) continue;
    } catch { continue; }
    if (index > 0) fallbackNotes.push(`${slot}: selected ${candidate.path} (${candidate.family})`);
    if (['body', 'bodyBold', 'jp'].includes(slot) && !/Noto|Source Han|Microsoft YaHei|PingFang|Hiragino|WenQuanYi|Yu Gothic|Meiryo/i.test(candidate.family)) fallbackNotes.push(`${slot}: ${candidate.family} may lack Chinese or Japanese glyphs`);
    return candidate;
  }
  fallbackNotes.push(`${slot}: no usable font found; system generic fallback is not reproducible`);
  return undefined;
}

export function ensureVideoFonts(): void {
  if (initialized) return;
  const aliases: Record<FontSlot, string> = { body: 'VideoBody', bodyBold: 'VideoBodyBold', serifBold: 'VideoSerifBold', mono: 'VideoMono', jp: 'VideoJP' };
  for (const slot of Object.keys(aliases) as FontSlot[]) resolvedPaths[slot] = pickAndRegister(slot, aliases[slot]);
  const body = resolvedPaths.body?.path, bodyBold = resolvedPaths.bodyBold?.path;
  if (!body) throw Error('No usable video body font found; install a CJK font or configure VIDEO_FONT_BODY_PATH and VIDEO_FONT_BODY_FAMILY');
  if (body) GlobalFonts.registerFromPath(body, 'GameCN');
  if (bodyBold) GlobalFonts.registerFromPath(bodyBold, 'GameCNBold');
  if (body) GlobalFonts.registerFromPath(body, 'VideoSans');
  if (bodyBold) GlobalFonts.registerFromPath(bodyBold, 'VideoSans');
  initialized = true;
}

export type VideoFontRole = 'body' | 'bodyBold' | 'serifBold' | 'mono';

export function canvasFontFamily(role: VideoFontRole, locale = 'zh-CN'): string {
  ensureVideoFonts();
  const isJa = new Intl.Locale(locale).language === 'ja';
  const jpChain = resolvedPaths.jp ? ', "VideoJP", "Yu Gothic", "Meiryo"' : ', "Yu Gothic", "Meiryo"';
  const cjkFallback = isJa ? `${jpChain}, "VideoBody", "Microsoft YaHei", sans-serif` : `, "VideoBody"${jpChain}, "Microsoft YaHei", sans-serif`;
  if (role === 'serifBold') {
    return resolvedPaths.serifBold
      ? `"VideoSerifBold", "Source Han Serif SC", "Noto Serif SC", "VideoBodyBold"${cjkFallback}`
      : `"VideoBodyBold"${cjkFallback}`;
  }
  if (role === 'mono') {
    return resolvedPaths.mono
      ? `"VideoMono", "Cascadia Mono", "Consolas", "VideoBodyBold"${cjkFallback}`
      : `"VideoBodyBold"${cjkFallback}`;
  }
  if (role === 'bodyBold') {
    return isJa && resolvedPaths.jp
      ? `"VideoJP", "VideoBodyBold", "Microsoft YaHei", sans-serif`
      : `"VideoBodyBold"${cjkFallback}`;
  }
  return isJa && resolvedPaths.jp
    ? `"VideoJP", "VideoBody", "Microsoft YaHei", sans-serif`
    : `"VideoBody"${jpChain}, "Microsoft YaHei", sans-serif`;
}

export function assFontName(locale = 'zh-CN', layout: 'legacy' | 'war-report' = 'war-report'): string {
  ensureVideoFonts();
  // Preserve the original Windows legacy layout when that font is installed.
  if (layout === 'legacy' && existsSync('C:/Windows/Fonts/msyh.ttc')) return 'Microsoft YaHei';
  const lang = new Intl.Locale(locale).language;
  return (lang === 'ja' ? resolvedPaths.jp : resolvedPaths.body)?.family ?? resolvedPaths.body?.family ?? 'sans-serif';
}

export function fontFallbackReport(): readonly string[] {
  ensureVideoFonts();
  return [...fallbackNotes];
}

/** Hash font contents, not only path/mtime: replacing a font must invalidate cached video. */
const fontContentCache = new Map<string, { stat: string; hash: string }>();
export function fontFingerprint(locale = 'zh-CN'): string {
  ensureVideoFonts();
  const files = new Map<string, string>();
  const digest = (path: string) => {
    if (!files.has(path)) {
      const stat = statSync(path), signature = JSON.stringify([stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs]);
      const previous = fontContentCache.get(path);
      const hash = previous?.stat === signature ? previous.hash : createHash('sha256').update(readFileSync(path)).digest('hex');
      fontContentCache.set(path, { stat: signature, hash }); files.set(path, hash);
    }
    return files.get(path);
  };
  const entries = Object.entries(resolvedPaths).map(([slot, candidate]) => [slot, candidate?.family ?? null, candidate?.path ?? null, candidate ? digest(candidate.path) : null]);
  const legacy = existsSync('C:/Windows/Fonts/msyh.ttc') ? digest('C:/Windows/Fonts/msyh.ttc') : null;
  return createHash('sha256').update(JSON.stringify({ platform: process.platform, entries, legacy, ass: assFontName(locale, 'war-report'), legacyAss: assFontName(locale, 'legacy') })).digest('hex').slice(0, 16);
}

let measureCtx: CanvasRenderingContext2D | null = null;
export function measureVideoTextWidth(text: string, sizePx: number, role: VideoFontRole = 'bodyBold', locale = 'zh-CN'): number {
  ensureVideoFonts();
  if (!measureCtx) {
    measureCtx = createCanvas(16, 16).getContext('2d');
  }
  measureCtx!.font = `${sizePx}px ${canvasFontFamily(role, locale)}`;
  return measureCtx!.measureText(text).width;
}
