import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { GlobalFonts, createCanvas } = require(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas');

interface FontCandidate {
  path: string;
  family: string;
}

const FONT_CANDIDATES = {
  body: [
    'C:/Windows/Fonts/Noto Sans SC (TrueType).otf',
    'C:/Windows/Fonts/NotoSansSC-VF.ttf',
    'C:/Windows/Fonts/msyh.ttc',
    'C:/Windows/Fonts/arial.ttf',
  ],
  bodyBold: [
    'C:/Windows/Fonts/Noto Sans SC Bold (TrueType).otf',
    'C:/Windows/Fonts/Noto Sans SC Medium (TrueType).otf',
    'C:/Windows/Fonts/NotoSansSC-VF.ttf',
    'C:/Windows/Fonts/msyhbd.ttc',
    'C:/Windows/Fonts/arialbd.ttf',
  ],
  serifBold: [
    'C:/Windows/Fonts/NotoSerifSC-VF.ttf',
    'C:/Windows/Fonts/simsun.ttc',
    'C:/Windows/Fonts/msyhbd.ttc',
  ],
  mono: [
    'C:/Windows/Fonts/CascadiaMono.ttf',
    'C:/Windows/Fonts/consolab.ttf',
    'C:/Windows/Fonts/consola.ttf',
  ],
  jp: [
    'C:/Windows/Fonts/NotoSansJP-VF.ttf',
    'C:/Windows/Fonts/YuGothB.ttc',
    'C:/Windows/Fonts/meiryob.ttc',
    'C:/Windows/Fonts/meiryo.ttc',
  ],
} as const;

let initialized = false;
const resolvedPaths: Record<string, string | null> = {};
const fallbackNotes: string[] = [];

function pickAndRegister(role: keyof typeof FONT_CANDIDATES, family: string): string | null {
  const candidates = FONT_CANDIDATES[role];
  for (let i = 0; i < candidates.length; i++) {
    const file = candidates[i];
    if (!existsSync(file)) continue;
    try {
      GlobalFonts.registerFromPath(file, family);
    } catch {
      continue;
    }
    if (i > 0) {
      fallbackNotes.push(`${role}: fallback to ${file}`);
    }
    return file;
  }
  fallbackNotes.push(`${role}: missing all candidates; using system generic fallback`);
  return null;
}

export function ensureVideoFonts(): void {
  if (initialized) return;
  initialized = true;
  const body = pickAndRegister('body', 'VideoBody');
  const bodyBold = pickAndRegister('bodyBold', 'VideoBodyBold');
  const serifBold = pickAndRegister('serifBold', 'VideoSerifBold');
  const mono = pickAndRegister('mono', 'VideoMono');
  const jp = pickAndRegister('jp', 'VideoJP');

  // Legacy family aliases so legacy scene/vertical code paths remain functional.
  if (body) GlobalFonts.registerFromPath(body, 'GameCN');
  if (bodyBold) GlobalFonts.registerFromPath(bodyBold, 'GameCNBold');
  if (body) GlobalFonts.registerFromPath(body, 'VideoSans');
  if (bodyBold) GlobalFonts.registerFromPath(bodyBold, 'VideoSans');

  resolvedPaths.body = body;
  resolvedPaths.bodyBold = bodyBold;
  resolvedPaths.serifBold = serifBold;
  resolvedPaths.mono = mono;
  resolvedPaths.jp = jp;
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
  if (layout === 'legacy') return 'Microsoft YaHei';
  const lang = new Intl.Locale(locale).language;
  if (lang === 'ja' && existsSync('C:/Windows/Fonts/NotoSansJP-VF.ttf')) return 'Noto Sans JP';
  if (existsSync('C:/Windows/Fonts/Noto Sans SC (TrueType).otf') || existsSync('C:/Windows/Fonts/NotoSansSC-VF.ttf')) {
    return 'Noto Sans SC';
  }
  return 'Microsoft YaHei';
}

export function fontFallbackReport(): readonly string[] {
  ensureVideoFonts();
  return [...fallbackNotes];
}

export function fontFingerprint(locale = 'zh-CN'): string {
  ensureVideoFonts();
  const entries = Object.entries(resolvedPaths).map(([k, p]) => {
    if (!p || !existsSync(p)) return [k, null, 0, 0];
    const st = statSync(p);
    return [k, p, st.size, Math.round(st.mtimeMs)];
  });
  return createHash('sha256')
    .update(JSON.stringify({ entries, ass: assFontName(locale, 'war-report') }))
    .digest('hex')
    .slice(0, 16);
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
