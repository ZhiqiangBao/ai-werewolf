import { allRoles } from '../../packages/engine/src/index';
import { DEATH_GLYPHS } from '../../packages/protocol/src/death-glyphs';
import { normalizeVoteResult } from '../../packages/protocol/src/vote-display';
import { seatControlLabel } from '../../packages/protocol/src/model-labels';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { canvasFontFamily, ensureVideoFonts } from './fonts';
import { landscapeLayout, landscapeSeatAnchor, voteCardLayout } from './geometry';
import { speakerIdentity } from './speaker';
import { replay, type ReplayState } from './replay';
import type { Cast, Script, TimedClip } from './project';
import { palettes, warReportPalettes } from './palette';
import { createRuleStrip, RULE_SCROLL_SPEED, RULE_VIEW } from './rule-strip';
import { resolveVideoLayout, type VideoLayout } from './production-settings';
import { videoChapter, videoUiLocale, videoRole, videoText } from './video-locale';
import { actionTargetLabel } from './video-effect';
import { bindTheme } from './avatar-theme';
import { dataDir, projectDir } from './project';

ensureVideoFonts();

const require = createRequire(import.meta.url);
const { createCanvas, loadImage, Path2D } = require(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas');

const W = 1920;
const H = 1080;
const wolfRoles = new Set(allRoles().filter((role) => role.faction === 'wolf').map((role) => role.id));
const powerRoles = new Set(allRoles().filter((role) => role.faction === 'good' && role.id !== 'villager').map((role) => role.id));
const colors: Record<string, string> = {
  miracle_merchant: '#f2c57c',
  seer: '#c3a6f6',
  witch: '#cfabf6',
  hunter: '#f2c57c',
  guard: '#8fcfe9',
  idiot: '#f2c57c',
  mirror_maiden: '#c3a6f6',
  villager: '#b1d4bd',
};
const roleIcons: Record<string, string> = {
  miracle_merchant: 'gift',
  wolf_king: 'wolfKing',
  seer: 'eye',
  guard: 'shield',
  witch: 'potion',
  hunter: 'target',
  mirror_maiden: 'eye',
};
const paths: Record<string, string> = {
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0V5Z M5 10v1a7 7 0 0 0 14 0v-1 M12 18v4 M8 22h8',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  sun: 'M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5.6 5.6 7 7 M17 17l1.4 1.4 M5.6 18.4 7 17 M17 7l1.4-1.4 M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0Z',
  moon: 'M20.4 14.2A8.6 8.6 0 0 1 9.8 3.6 8.6 8.6 0 1 0 20.4 14.2Z M17.5 3v4 M15.5 5h4',
  flag: 'M5 22V3 M5 4c5-4 9 4 15 0v10c-6 4-10-4-15 0',
  badge: 'm12 2 3 3.2 4.4.7.7 4.4L23 13l-3.2 3-.7 4.4-4.4.7L12 24l-3-2.9-4.4-.7-.7-4.4L1 13l2.9-2.7.7-4.4L9 5.2 12 2Z M12 7l1.6 3.2 3.5.5-2.6 2.5.7 3.5-3.2-1.7-3.2 1.7.7-3.5-2.6-2.5 3.5-.5L12 7Z',
  shield: 'M12 2 3 6v6c0 6 9 10 9 10s9-4 9-10V6l-9-4Z M8 12l3 3 5-6',
  potion: 'M9 2h6 M10 2v6l-6 10a3 3 0 0 0 2.6 4h10.8a3 3 0 0 0 2.6-4L14 8V2 M7 15h10',
  target: 'M21 12a9 9 0 1 1-9-9 M17 2v5h5 M21 3l-9 9 M16 12a4 4 0 1 1-4-4',
  gift: 'M4 9h16v12H4V9Z M3 6h18v3H3V6Z M12 6v15 M12 6C4-1 4 8 12 6C20-1 20 8 12 6Z',
  wolfKing: 'M4 8 7 4l5 3 5-3 3 4-1 9-7 5-7-5Z M7 11l3 2 M17 11l-3 2 M10 17l2 1 2-1 M8 3l4 2 4-2',
  person: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z M4 21v-2a8 8 0 0 1 16 0v2',
  wolf: 'm13 13 8 5h6l8-5-2 18-9 8-9-8-2-18Z M13 13l9 16-7 2 M35 13l-9 16 7 2 M22 29h4l-2 5-2-5Z M18 24l3 1 M30 24l-3 1',
  gavel: 'm4 9 8-7 6 7-8 7-6-7Z M11 13l10 11 M2 23h11 M4 20h7',
  sparkle: 'M13 2 16 10 24 13 16 16 13 24 10 16 2 13 10 10 13 2Z',
};

export const sceneVersion = 'moon-village-video-v14-war-report';

export interface SceneStoryCard {
  headline: string;
  detail?: string;
  focusSeats?: number[];
}

export interface SceneRendererOptions {
  theme?: string;
  viewLabel?: string;
  hideAudioPill?: boolean;
  layout?: VideoLayout;
  storyCard?: SceneStoryCard | null;
}

export async function createSceneRenderer(script: Script, options?: SceneRendererOptions) {
  const layout = options?.layout ?? resolveVideoLayout();
  const geom = landscapeLayout(layout);
  const locale = videoUiLocale(script.uiLocale);
  const t = (key: string, ...values: unknown[]) => videoText(locale, key, ...values);
  const art = resolve('apps/web/public/art/moon-village');
  const theme = options?.theme ?? await bindTheme(projectDir, resolve(dataDir, 'rooms', `${script.roomId}.json`), process.env.VIDEO_AVATAR_STYLE, true);
  const themes: Record<string, string> = { campus: '日式校园', storybook: '童话绘本', gufeng: '中式古风', fantasy: '剑与魔法', urban: '现代都市', future: '未来科技' };
  if (!themes[theme]) throw Error('Unsupported avatar theme');
  const [day, night, tableDay, tableNight, atlas] = await Promise.all(
    ['village-day-v1.webp', 'village-night-v1.webp', 'table-day-v1.webp', 'table-night-v1.webp', `avatars-${theme}-v1.webp`].map((f) => loadImage(`${art}/${f}`)),
  );
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  const [dayRules, nightRules] = layout === 'legacy'
    ? await Promise.all([createRuleStrip(script, 'day'), createRuleStrip(script, 'night')])
    : [null, null];

  let legacyUi = palettes.day;
  let warUi = warReportPalettes.day;

  function round(x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string, thickness = 1) {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fillStyle = fill;
    g.fill();
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = thickness;
      g.stroke();
    }
  }

  function fontSpec(size: number, role: 'body' | 'bodyBold' | 'serifBold' | 'mono') {
    if (layout === 'legacy') {
      return `${size}px ${role === 'bodyBold' || role === 'serifBold' ? 'GameCNBold' : 'GameCN'}`;
    }
    return `${size}px ${canvasFontFamily(role, locale)}`;
  }

  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    color = '#f9eed7',
    weight: boolean | 'serif' | 'mono' = false,
    align = 'left',
    maxWidth?: number,
  ) {
    const role = weight === 'serif' ? 'serifBold' : weight === 'mono' ? 'mono' : weight ? 'bodyBold' : 'body';
    g.font = fontSpec(size, role);
    if (maxWidth && g.measureText(value).width > maxWidth) {
      g.font = fontSpec(Math.max(10, size * maxWidth / g.measureText(value).width), role);
    }
    g.fillStyle = color;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillText(value, x, y);
  }

  function wrapLines(value: string, width: number, size: number, role: 'body' | 'bodyBold' = 'body', maxLines = 4): string[] {
    g.font = fontSpec(size, role);
    const lines: string[] = [];
    let current = '';
    const closing = /^[，。！？；、,.!?;:：）」「』》”’)\]】]/;
    for (const char of value) {
      if (char === '\n') {
        if (current) lines.push(current);
        current = '';
        continue;
      }
      if (current && g.measureText(current + char).width > width && !closing.test(char)) {
        lines.push(current);
        current = char;
      } else {
        current += char;
      }
    }
    if (current) lines.push(current);
    if (lines.length > maxLines) {
      const clipped = lines.slice(0, maxLines);
      clipped[maxLines - 1] = clipped[maxLines - 1].slice(0, Math.max(1, clipped[maxLines - 1].length - 1)) + '…';
      return clipped;
    }
    return lines;
  }

  function icon(name: string, x: number, y: number, size: number, color: string, fill?: string) {
    const path = new Path2D(paths[name] ?? paths.eye);
    const units = name === 'wolf' ? 48 : 26;
    g.save();
    g.translate(x, y);
    g.scale(size / units, size / units);
    g.lineWidth = name === 'wolf' ? 1.7 : 1.5;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (fill) {
      g.fillStyle = fill;
      g.fill(path);
    }
    g.strokeStyle = color;
    g.stroke(path);
    g.restore();
  }

  function portrait(seat: number, x: number, y: number, size: number, radius: number, dim = false) {
    const cellW = atlas.width / 4;
    const cellH = atlas.height / 3;
    const i = seat - 1;
    g.save();
    g.beginPath();
    g.roundRect(x, y, size, size, radius);
    g.clip();
    g.drawImage(atlas, (i % 4) * cellW, Math.floor(i / 4) * cellH, cellW, cellH, x, y, size, size);
    if (dim) {
      g.fillStyle = 'rgba(6,15,26,.68)';
      g.fillRect(x, y, size, size);
    }
    g.restore();
  }

  // =========================================================================
  // LEGACY RENDERER (layout === 'legacy') - kept intact for old manifests
  // =========================================================================
  function drawLegacySpeakerPanel(clip: TimedClip, state: ReplayState) {
    const identity = speakerIdentity(script, clip, locale);
    const { panel, avatar, identity: label, divider } = geom.subtitle;
    const tint = identity.kind === 'commentator' ? (clip.phase === 'night' ? '#d3bfff' : '#79549a') : legacyUi.accent;
    round(panel.x, panel.y, panel.width, panel.height, 25, legacyUi.subtitle, legacyUi.borderSoft);
    round(avatar.x - 2, avatar.y - 2, avatar.size + 4, avatar.size + 4, 20, legacyUi.chip, tint, 1.5);
    if (identity.kind === 'player') portrait(identity.seat, avatar.x, avatar.y, avatar.size, 18, !state.alive.has(identity.seat));
    else {
      icon(identity.kind === 'judge' ? 'gavel' : 'eye', avatar.x + 17, avatar.y + 17, 50, tint);
      if (identity.kind === 'commentator') {
        icon('sparkle', avatar.x + 56, avatar.y + 6, 18, tint, tint);
        icon('sparkle', avatar.x + 10, avatar.y + 61, 13, tint, tint);
      }
    }
    text(identity.title, label.x, label.titleY, 25, tint, true, 'left', identity.marker ? 156 : label.width);
    if (identity.marker) {
      round(label.x + 166, label.titleY - 13, 86, 26, 8, legacyUi.chip, legacyUi.borderSoft);
      text(identity.marker, label.x + 209, label.titleY, 15, legacyUi.text, true, 'center', 78);
    }
    text(identity.name, label.x, label.nameY, 21, legacyUi.text, false, 'left', label.width);
    round(divider.x, divider.y, 1.5, divider.height, 1, legacyUi.borderSoft);
  }

  function drawLegacySeat(c: Cast, i: number, state: ReplayState, clip: TimedClip) {
    const { x, y, left, top, cos, sin } = landscapeSeatAnchor(i, script.cast.length, 'legacy');
    const revealed = state.revealed.get(c.seat);
    if (c.role === 'unknown' && revealed) c = { ...c, role: revealed };
    const active = clip.seat === c.seat;
    const alive = state.alive.has(c.seat);
    const wolf = wolfRoles.has(c.role);
    const tint = wolf ? '#ff8d94' : colors[c.role] ?? '#c4d4cb';
    if (active) {
      g.save();
      g.shadowBlur = 25;
      g.shadowColor = '#8df5cd';
      round(left - 7, top - 7, 130, 130, 27, 'rgba(112,241,195,.12)', '#91efd1', 3);
      g.restore();
    }
    round(left - 2, top - 2, 120, 120, 23, '#142932', active ? '#a8ffe1' : '#e4c896', active ? 4 : 2);
    portrait(c.seat, left, top, 116, 21, !alive);
    round(left - 4, top + 88, 35, 31, 11, '#122a37', '#d7ba80', 1.4);
    text(String(c.seat), left + 13, top + 103, 21, '#fff1c9', true, 'center');
    round(left + 40, top + 90, 81, 29, 10, '#132d37', tint, 1);
    icon(roleIcons[c.role] ?? (wolf ? 'wolf' : 'person'), left + 44, top + 94, 20, tint);
    text(c.role === 'unknown' ? t('身份未知') : videoRole(locale, c.role, c.roleName), left + 86, top + 105, 16, tint, true, 'center', 50);
    round(left - 10, top + 125, 136, 33, 12, 'rgba(12,31,41,.93)', 'rgba(225,198,150,.38)');
    text(c.name, x, top + 141, 21, alive ? '#fff2d9' : '#a6adb3', true, 'center', 122);
    if (!alive) {
      const causes = state.deaths.get(c.seat) ?? ['other' as const];
      const width = causes.length * 48 + 12;
      const start = x - width / 2;
      round(start, top + 22, width, 56, 11, '#352733ed', '#ce9b91');
      causes.forEach((cause, idx) => {
        const glyph = DEATH_GLYPHS[cause];
        g.save();
        g.translate(start + 16 + idx * 48, top + 27);
        g.scale(28 / 24, 28 / 24);
        g.lineCap = 'round';
        g.lineJoin = 'round';
        for (const layer of glyph.layers) {
          const shape = new Path2D(layer.path);
          if (layer.fill) { g.fillStyle = layer.fill; g.fill(shape); }
          g.strokeStyle = layer.stroke ?? '#ffe0d4';
          g.lineWidth = layer.width ?? 1.4;
          g.stroke(shape);
        }
        g.restore();
        text(t(glyph.shortLabel), start + 30 + idx * 48, top + 66, 12, '#ffe8d5', false, 'center', 46);
      });
    }
    if (state.sheriff === c.seat) {
      round(left - 25, top - 29, 58, 58, 18, '#f6d693', '#fff3c7', 2.5);
      icon('badge', left - 16, top - 21, 41, '#70511e');
    }
    if (state.election && state.candidates.has(c.seat)) {
      const withdrawn = state.withdrawn.has(c.seat);
      round(left + 48, top - 34, 94, 38, 12, withdrawn ? '#54616c' : '#284d78', withdrawn ? '#b6c2cb' : '#a2cfff', 1.5);
      icon('flag', left + 56, top - 28, 26, '#d2e9ff');
      text(t(withdrawn ? '退水' : '上警'), left + 111, top - 15, 21, '#e7f3ff', true, 'center', 61);
    }
    if (active) {
      const pillX = cos > .8 ? left - 128 : cos < -.8 ? left + 128 : left - 2;
      const pillY = Math.abs(cos) > .8 ? top + 36 : sin < 0 ? top + 166 : top - (state.election && state.candidates.has(c.seat) ? 83 : 53);
      round(pillX, pillY, 122, 40, 16, '#225c50', '#a0f5d1', 2);
      icon('mic', pillX + 8, pillY + 7, 27, '#b9ffe4');
      text(t('发言中'), pillX + 78, pillY + 21, 21, '#dcffed', true, 'center', 80);
    }
    const target = typeof clip.data.target === 'number' ? clip.data.target : clip.type === 'wolf.kill.result' ? clip.data.knife : undefined;
    const actionType = script.events.find((event) => event.sourceSeq === clip.sourceSeq)?.type ?? clip.type;
    const targetLabel = actionTargetLabel(actionType);
    if (target === c.seat && targetLabel) {
      round(left + 10, top + 47, 95, 28, 12, '#102d3aee', '#f6d48f', 1.5);
      text(t(targetLabel), x, top + 61, 16, '#ffe2a0', true, 'center', 88);
    }
  }

  function drawLegacyCentral(clip: TimedClip, state: ReplayState) {
    const voting = clip.type === 'vote.result';
    const ending = clip.phase === 'end';
    const event = state.lastVote?.sourceSeq === clip.sourceSeq ? state.lastVote : undefined;
    const vl = voteCardLayout(event?.data.rows?.length ?? 0, 'legacy');
    const h = voting ? vl.height : 142;
    const top = voting ? vl.y : 431;
    const left = voting ? vl.x : 518;
    const width = voting ? vl.width : 392;
    const cx = geom.tableCenter.cx;
    round(left, top, width, h, 24, legacyUi.panel, legacyUi.border, 1.5);
    if (voting && event) {
      icon('badge', left + 20, top + 16, 26, legacyUi.accent);
      text(t(event.data.kind === 'sheriff' ? '警长投票' : '放逐投票'), left + 59, top + 30, 24, legacyUi.accent, true);
      (event.data.rows ?? []).slice(0, 4).forEach((r: any, idx: number) => {
        const y = top + 67 + idx * 52;
        text(t('{0}号', r.target), left + 20, y, 24, legacyUi.text, true);
        text(t('{0} 票', r.weight), left + width - 20, y, 24, legacyUi.accent, true, 'right');
        text((r.voters ?? []).map((n: number) => `${n}`).join(' · '), left + 20, y + 27, 23, legacyUi.text, true, 'left', width - 40);
      });
      text(event.data.conclusion ?? '', cx, top + h - 20, 20, legacyUi.text, false, 'center', width - 36);
    } else {
      icon(ending ? 'badge' : clip.phase === 'night' ? 'moon' : 'sun', left + 25, top + 17, 27, legacyUi.accent);
      text(ending ? t('终局 · {0}获胜', state.result?.winnerName ?? t('胜利阵营')) : videoChapter(locale, clip.day, clip.phase, clip.chapter), left + 64, top + 32, 23, legacyUi.accent, true, 'left', 300);
      text(clip.seat ? t('{0}号 · {1}', clip.seat, script.cast.find((c) => c.seat === clip.seat)?.name) : t(clip.voiceKey === 'commentator' ? (script.perspective === 'player' ? '解说' : '上帝解说') : '法官播报'), cx, top + 77, 26, legacyUi.text, true, 'center', 340);
      text(t(ending ? '对局已结束' : clip.data.systemFallback ? '系统托管 · 非模型自主发言' : clip.type === 'hosting.choice' ? '行动转述 · 依据对局记录' : clip.type === 'wolf.chat' ? (script.perspective === 'player' ? '狼队密谈' : '狼队密谈 · 上帝观众可见') : clip.seat ? '正在发言' : clip.data.presentationKey === 'vote-open' ? '请投票 · 结果尚未公布' : '对局进行中'), cx, top + 112, 17, legacyUi.muted, false, 'center', 360);
    }
    if (!options?.hideAudioPill) round(594, voting ? vl.waveY : 588, 240, 40, 14, legacyUi.panel, legacyUi.borderSoft);
  }

  function drawLegacyScene(clip: TimedClip, state: ReplayState, isNight: boolean) {
    legacyUi = isNight ? palettes.night : palettes.day;
    g.clearRect(0, 0, W, H);
    const bg = isNight ? night : day;
    const scale = Math.max(W / bg.width, H / bg.height);
    g.drawImage(bg, (W - bg.width * scale) / 2, (H - bg.height * scale) / 2, bg.width * scale, bg.height * scale);
    const shade = g.createLinearGradient(0, 0, W, H);
    shade.addColorStop(0, isNight ? '#07132440' : '#173b3d25');
    shade.addColorStop(1, '#081425ce');
    g.fillStyle = shade;
    g.fillRect(0, 0, W, H);

    round(28, 25, 1864, 80, 26, legacyUi.panel, legacyUi.borderSoft);
    icon('wolf', 50, 40, 51, legacyUi.accent);
    text(t('月影议事厅'), 116, 63, 29, legacyUi.text, true, 'left', 208);
    text(script.presetName, 333, 64, 21, legacyUi.muted, false, 'left', 390);
    round(760, 42, 210, 44, 20, legacyUi.chip, legacyUi.borderSoft);
    icon(isNight ? 'moon' : 'sun', 778, 51, 25, legacyUi.accent);
    text(videoChapter(locale, clip.day, clip.phase, clip.chapter), 869, 64, 22, legacyUi.text, true, 'center', 145);
    icon('eye', 1457, 51, 28, legacyUi.accent);
    text(options?.viewLabel ?? (script.perspective === 'player' ? t('{0}号玩家视角', script.playerSeat) : t(script.sample ? '上帝视角 · 非连续节选样品' : '上帝视角 · 完整对局')), 1500, 64, 22, legacyUi.text, false, 'left', 370);

    round(28, 126, 1375, 799, 30, legacyUi.panelSoft, legacyUi.borderSoft);
    const tw = 1042;
    const th = tw * tableDay.height / tableDay.width;
    g.save();
    g.shadowBlur = 32;
    g.shadowColor = '#07131a99';
    g.shadowOffsetY = 20;
    g.drawImage(isNight ? tableNight : tableDay, geom.tableCenter.cx - tw / 2, geom.tableCenter.cy - th / 2 + 10, tw, th);
    g.restore();

    drawLegacyCentral(clip, state);
    script.cast.forEach((c, i) => drawLegacySeat(c, i, state, clip));

    round(1430, 126, 462, 799, 29, legacyUi.panel, legacyUi.borderSoft);
    icon('badge', 1459, 145, 28, legacyUi.accent);
    text(t('本局技能卡'), 1502, 159, 27, legacyUi.text, true, 'left', 350);
    text(t('全部身份 · 自动循环滚动'), 1459, 190, 15, legacyUi.muted);
    const rules = isNight ? nightRules! : dayRules!;
    const offset = Math.floor((clip.startFrame / 30 * RULE_SCROLL_SPEED) % rules.cycleHeight);
    g.drawImage(rules.image, 0, offset, RULE_VIEW.width, RULE_VIEW.height, RULE_VIEW.x, RULE_VIEW.y, RULE_VIEW.width, RULE_VIEW.height);
    text(locale === (script.locale ?? 'zh-CN') ? t('来自本局规则 · 连续滚动不随发言重置') : t('规则正文原语言：{0}', script.locale ?? 'zh-CN'), 1458, 842, 15, legacyUi.muted, false, 'left', 405);
    const aliveWolves = script.cast.filter((c) => wolfRoles.has(c.role) && state.alive.has(c.seat)).length;
    round(1456, 866, 408, 35, 12, legacyUi.chip);
    text(script.perspective === 'player' ? t('存活 {0} 人', state.alive.size) : t('存活 {0} 人     狼人 {1}     好人 {2}', state.alive.size, aliveWolves, state.alive.size - aliveWolves), 1660, 883, 17, legacyUi.muted, false, 'center', 396);
    drawLegacySpeakerPanel(clip, state);
    text(t(script.sample ? 'AI 配音 · 画面修改样品' : 'AI 配音 · 对局实录'), 1888, 1071, 12, '#c7d7d6', false, 'right');
  }

  // =========================================================================
  // WAR-REPORT RENDERER (layout === 'war-report')
  // =========================================================================
  function drawWarSpeakerPanel(clip: TimedClip, state: ReplayState) {
    const identity = speakerIdentity(script, clip, locale);
    const { panel, avatar, identity: label, divider } = geom.subtitle;
    const grad = g.createLinearGradient(0, panel.y, 0, panel.y + panel.height);
    grad.addColorStop(0, warUi.subtitleTop);
    grad.addColorStop(1, warUi.subtitleBottom);
    round(panel.x, panel.y, panel.width, panel.height, 24, grad as unknown as string, warUi.borderSoft, 1.5);

    const tint = identity.kind === 'commentator' ? '#d8bfff' : warUi.accent;
    round(avatar.x - 2, avatar.y - 2, avatar.size + 4, avatar.size + 4, 20, warUi.chip, tint, 1.8);
    if (identity.kind === 'player') {
      portrait(identity.seat, avatar.x, avatar.y, avatar.size, 18, !state.alive.has(identity.seat));
    } else {
      icon(identity.kind === 'judge' ? 'gavel' : 'eye', avatar.x + 20, avatar.y + 20, 52, tint);
      if (identity.kind === 'commentator') {
        icon('sparkle', avatar.x + 62, avatar.y + 8, 18, tint, tint);
      }
    }

    const castItem = identity.kind === 'player' ? script.cast.find((c) => c.seat === identity.seat) : undefined;
    // 左栏给足全称昵称、席号与可见身份，并附授权模型简称或来源标记
    const seatPrefix = identity.kind === 'player' ? `${String(identity.seat).padStart(2, '0')} · ` : '';
    text(`${seatPrefix}${identity.name}`, label.x, label.titleY, 22, warUi.text, true, 'left', label.width);

    const roleDisplay = identity.kind === 'player'
      ? (castItem?.role === 'unknown'
        ? (state.revealed.has(identity.seat) ? videoRole(locale, state.revealed.get(identity.seat)!, state.revealed.get(identity.seat)!) : t('身份未知'))
        : videoRole(locale, castItem?.role ?? 'unknown', castItem?.roleName ?? ''))
      : identity.title;
    text(roleDisplay, label.x, label.nameY, 18, tint, true, 'left', identity.marker ? 130 : label.width);
    if (identity.marker) {
      round(label.x + 136, label.nameY - 12, 110, 24, 8, warUi.chipAlt, warUi.borderSoft);
      text(identity.marker, label.x + 191, label.nameY, 13, warUi.text, true, 'center', 100);
    }

    const metaY = label.metaY ?? 1018;
    const modelText = castItem
      ? (castItem.modelLabel
        ? castItem.modelLabel
        : castItem.controller === 'human'
          ? seatControlLabel('human', undefined, locale)
          : castItem.controller === 'ai'
            ? seatControlLabel('ai', undefined, locale)
            : '')
      : (script.perspective === 'player' ? t('{0}号玩家视角', script.playerSeat) : t('全知视角'));
    if (modelText) {
      text(modelText, label.x, metaY, 15, warUi.muted, 'mono', 'left', label.width);
    }

    round(divider.x, divider.y, 1.5, divider.height, 1, warUi.borderSoft);
  }

  function drawWarSeat(c: Cast, i: number, state: ReplayState, clip: TimedClip) {
    const { x, y, left, top } = landscapeSeatAnchor(i, script.cast.length, 'war-report');
    const revealed = state.revealed.get(c.seat);
    if (c.role === 'unknown' && revealed) c = { ...c, role: revealed };
    const active = clip.seat === c.seat;
    const alive = state.alive.has(c.seat);
    const wolf = wolfRoles.has(c.role);
    const tint = wolf ? '#ff99a0' : colors[c.role] ?? '#b7d4c4';

    if (active) {
      g.save();
      g.shadowBlur = 22;
      g.shadowColor = '#93f5d0';
      round(left - 6, top - 6, 128, 128, 25, 'rgba(125, 226, 188, 0.14)', '#93f5d0', 3.5);
      g.restore();
    }
    round(left - 2, top - 2, 120, 120, 22, '#142923', active ? '#a8ffe1' : warUi.borderSoft, active ? 3.5 : 1.5);
    portrait(c.seat, left, top, 116, 20, !alive);

    // 死亡边徽放在头像顶部边缘，确保中心 50% 人脸保留区与下方铭牌零遮挡
    if (!alive) {
      const causes = state.deaths.get(c.seat) ?? ['other' as const];
      const width = Math.min(116, causes.length * 44 + 12);
      const start = x - width / 2;
      round(start, top - 16, width, 34, 10, '#35222aed', '#e5a49b', 1.4);
      causes.forEach((cause, idx) => {
        const glyph = DEATH_GLYPHS[cause];
        const gx = start + 6 + idx * 44;
        g.save();
        g.translate(gx, top - 9);
        g.scale(20 / 24, 20 / 24);
        g.lineCap = 'round';
        g.lineJoin = 'round';
        for (const layer of glyph.layers) {
          const shape = new Path2D(layer.path);
          if (layer.fill) { g.fillStyle = layer.fill; g.fill(shape); }
          g.strokeStyle = layer.stroke ?? '#ffe0d4';
          g.lineWidth = layer.width ?? 1.4;
          g.stroke(shape);
        }
        g.restore();
        text(t(glyph.shortLabel), gx + 28, top + 1, 11, '#ffe8d5', true, 'left', 24);
      });
    }

    if (state.sheriff === c.seat) {
      round(left - 20, top - 20, 44, 44, 14, '#E9C578', '#fff5d6', 2);
      icon('badge', left - 12, top - 12, 28, '#5c3f14');
    }
    if (state.election && state.candidates.has(c.seat)) {
      const withdrawn = state.withdrawn.has(c.seat);
      round(left + 64, top - 22, 74, 28, 10, withdrawn ? '#49545e' : '#21486b', withdrawn ? '#b6c2cb' : '#96cbfd', 1.4);
      icon('flag', left + 70, top - 16, 17, '#e2f1ff');
      text(t(withdrawn ? '退水' : '上警'), left + 109, top - 8, 14, '#eef7ff', true, 'center', 44);
    }

    // 双行清晰铭牌：第1行等宽席号+昵称；第2行完整不压扁可见身份+获准模型简称
    const npX = left - 18;
    const npY = top + 122;
    const npW = 152;
    const npH = 54;
    round(npX, npY, npW, npH, 12, alive ? '#192B25f2' : '#24292ced', active ? '#93f5d0' : warUi.borderSoft, active ? 1.8 : 1);
    const numStr = String(c.seat).padStart(2, '0');
    round(npX + 5, npY + 5, 28, 21, 6, '#263F36', warUi.borderSoft);
    text(numStr, npX + 19, npY + 15.5, 14, '#E9C578', 'mono', 'center');
    text(c.name, npX + 39, npY + 15.5, 16, alive ? '#F6F1E5' : '#9da7ad', true, 'left', npW - 45);

    const roleLabel = c.role === 'unknown' ? t('身份未知') : videoRole(locale, c.role, c.roleName);
    const hasModel = Boolean(c.modelLabel);
    const roleMaxW = hasModel ? 66 : npW - 30;
    icon(roleIcons[c.role] ?? (wolf ? 'wolf' : 'person'), npX + 6, npY + 31, 16, tint);
    text(roleLabel, npX + 25, npY + 39, 14, tint, true, 'left', roleMaxW);
    if (hasModel) {
      text(c.modelLabel!, npX + npW - 6, npY + 39, 11, '#D2CCB8', 'mono', 'right', 60);
    }
  }

  function drawWarCentral(clip: TimedClip, state: ReplayState) {
    const cx = geom.tableCenter.cx;
    const cy = geom.tableCenter.cy;
    const voting = clip.type === 'vote.result';
    const ending = clip.phase === 'end';
    const event = state.lastVote?.sourceSeq === clip.sourceSeq ? state.lastVote : undefined;

    if (voting && event) {
      const normalized = normalizeVoteResult(event.data, event.text);
      const vl = voteCardLayout(normalized.rows.length, 'war-report');
      round(vl.x, vl.y, vl.width, vl.height, 22, warUi.panel, warUi.border, 1.8);
      icon('badge', vl.x + 20, vl.y + 16, 24, warUi.accent);
      const titleKey = normalized.kind === 'sheriff'
        ? (normalized.isRunoff ? '警长补充投票' : '警长投票')
        : '放逐投票';
      text(t(titleKey), vl.x + 54, vl.y + 28, 22, warUi.accent, true);
      if (normalized.sheriff !== null) {
        text(t('警长 {0}号', normalized.sheriff), vl.x + vl.width - 20, vl.y + 28, 15, warUi.muted, 'mono', 'right', 140);
      }

      if (!normalized.hasDetails || normalized.allAbstained || !normalized.rows.length) {
        const msg = normalized.allAbstained ? t('无人投票或全员弃票') : (normalized.conclusion || event.text);
        const lines = wrapLines(msg, vl.width - 48, 20, 'bodyBold', 3);
        lines.forEach((line, idx) => text(line, cx, vl.y + 76 + idx * 28, 20, warUi.text, true, 'center', vl.width - 40));
      } else {
        const maxW = Math.max(0.5, normalized.topWeight);
        const cols = vl.compact ? 2 : 1;
        const shown = normalized.rows.slice(0, vl.compact ? 10 : 4);
        const colW = vl.compact ? (vl.width - 48) / 2 : vl.width - 40;

        shown.forEach((row, idx) => {
          const col = vl.compact ? idx % 2 : 0;
          const rIdx = vl.compact ? Math.floor(idx / 2) : idx;
          const rx = vl.x + 20 + col * (colW + 12);
          const ry = vl.y + 58 + rIdx * (vl.compact ? 58 : 54);
          const barW = colW - 10;

          text(t('{0}号', row.target), rx, ry + 10, vl.compact ? 18 : 21, warUi.text, 'mono', 'left');
          text(t('{0} 票', row.weight), rx + barW, ry + 10, vl.compact ? 18 : 21, row.isTop ? warUi.accent : warUi.text, 'mono', 'right');
          round(rx, ry + 24, barW, 8, 4, '#0f1c18');
          const fillW = Math.max(8, Math.round(barW * (row.weight / maxW)));
          round(rx, ry + 24, fillW, 8, 4, row.isTop ? warUi.accent : '#6ea895');
          const voterStr = row.voters
            .map((v) => `${v.seat}${v.isSheriff || v.nonDefaultWeight ? `(${v.weight})` : ''}`)
            .join(' · ');
          text(voterStr, rx, ry + 42, vl.compact ? 13 : 15, warUi.muted, 'mono', 'left', barW);
        });
      }

      const footerParts: string[] = [];
      if (normalized.abstain.length) footerParts.push(t('弃票：{0}', normalized.abstain.map((n) => t('{0}号', n)).join('、')));
      if (normalized.conclusion) footerParts.push(normalized.conclusion);
      text(footerParts.join('  ·  '), cx, vl.y + vl.height - 20, 16, warUi.text, true, 'center', vl.width - 36);

      if (!options?.hideAudioPill) {
        round(cx - 120, vl.waveY, 240, 36, 14, warUi.panel, warUi.borderSoft);
      }
      return;
    }

    if (ending) {
      round(cx - 210, cy - 72, 420, 144, 22, warUi.panel, warUi.border, 1.8);
      icon('badge', cx - 186, cy - 48, 28, warUi.accent);
      text(t('终局 · {0}获胜', state.result?.winnerName ?? t('胜利阵营')), cx + 12, cy - 34, 24, warUi.accent, 'serif', 'center', 330);
      text(state.result?.reason ?? t('对局已结束'), cx, cy + 16, 18, warUi.text, false, 'center', 380);
      if (!options?.hideAudioPill) round(cx - 120, cy + 84, 240, 36, 14, warUi.panel, warUi.borderSoft);
      return;
    }

    // 行动转述 / 技能目标 / 投票开启
    const actionType = script.events.find((event) => event.sourceSeq === clip.sourceSeq)?.type ?? clip.type;
    const targetLabel = actionTargetLabel(actionType);
    const targetSeat = typeof clip.data.target === 'number' ? clip.data.target : clip.type === 'wolf.kill.result' ? clip.data.knife : undefined;

    if (targetLabel && typeof targetSeat === 'number') {
      round(cx - 195, cy - 64, 390, 128, 22, warUi.panel, warUi.border, 1.6);
      icon(clip.phase === 'night' ? 'moon' : 'sun', cx - 170, cy - 42, 24, warUi.accent);
      text(t(targetLabel), cx + 10, cy - 30, 21, warUi.accent, true, 'center', 290);
      const targetCast = script.cast.find((s) => s.seat === targetSeat);
      text(`${targetSeat}号 · ${targetCast?.name ?? ''}`, cx, cy + 14, 24, warUi.text, true, 'center', 350);
      if (!options?.hideAudioPill) round(cx - 120, cy + 78, 240, 36, 14, warUi.panel, warUi.borderSoft);
      return;
    }

    if (clip.data.presentationKey === 'vote-open' || clip.type === 'hosting.judge' || clip.voiceKey === 'commentator') {
      round(cx - 195, cy - 58, 390, 116, 22, warUi.panel, warUi.borderSoft, 1.4);
      icon(clip.voiceKey === 'commentator' ? 'eye' : 'gavel', cx - 170, cy - 36, 24, warUi.accent);
      text(
        clip.voiceKey === 'commentator'
          ? t(script.perspective === 'player' ? '解说' : '上帝解说')
          : t('法官播报'),
        cx + 10, cy - 24, 22, warUi.accent, true, 'center', 290,
      );
      text(
        clip.data.presentationKey === 'vote-open' ? t('请投票 · 结果尚未公布') : videoChapter(locale, clip.day, clip.phase, clip.chapter),
        cx, cy + 20, 18, warUi.muted, false, 'center', 350,
      );
      if (!options?.hideAudioPill) round(cx - 120, cy + 72, 240, 36, 14, warUi.panel, warUi.borderSoft);
      return;
    }

    // 常规玩家发言：若有经识别的身份/查杀主张，仅显示署名引语卡；否则保持桌心留白，只保留安静的声波胶囊
    const quote = state.quotes.find((q) => q.sourceSeq === clip.sourceSeq);
    if (quote && clip.seat) {
      const speakerCast = script.cast.find((s) => s.seat === quote.speakerSeat);
      round(cx - 210, cy - 72, 420, 134, 20, warUi.panelAlt, warUi.borderSoft, 1.4);
      text(`${t('本轮声称')} · ${quote.speakerSeat}号 ${speakerCast?.name ?? ''}`, cx, cy - 46, 16, warUi.accent, true, 'center', 380);
      const snippet = quote.text.replace(/\s+/g, ' ').slice(0, 44) + (quote.text.length > 44 ? '…' : '');
      const lines = wrapLines(`「${snippet}」`, 380, 19, 'body', 2);
      lines.forEach((l, idx) => text(l, cx, cy - 6 + idx * 28, 19, warUi.text, false, 'center', 380));
      if (!options?.hideAudioPill) round(cx - 120, cy + 76, 240, 36, 14, warUi.panel, warUi.borderSoft);
      return;
    }

    if (!options?.hideAudioPill) {
      round(cx - 120, cy - 18, 240, 36, 14, warUi.panel, warUi.borderSoft);
    }
  }

  function drawWarRightPanel(clip: TimedClip, state: ReplayState) {
    const rp = geom.rightPanel;
    round(rp.x, rp.y, rp.width, rp.height, 26, warUi.panel, warUi.borderSoft, 1.5);

    let cursorY = rp.y + 18;
    const innerX = rp.x + 20;
    const innerW = rp.width - 40;

    // 剪辑版故事卡槽：仅占右栏顶部，下方保留战报与存活摘要
    if (options?.storyCard) {
      const cardH = 186;
      round(innerX, cursorY, innerW, cardH, 16, warUi.panelAlt, warUi.border, 1.5);
      const hLines = wrapLines(options.storyCard.headline, innerW - 28, 24, 'bodyBold', 2);
      hLines.forEach((line, idx) => text(line, innerX + 14, cursorY + 26 + idx * 30, 24, warUi.accent, true, 'left', innerW - 28));
      if (options.storyCard.detail) {
        const dLines = wrapLines(options.storyCard.detail, innerW - 28, 17, 'body', 3);
        const startY = cursorY + 34 + hLines.length * 30;
        dLines.forEach((line, idx) => text(line, innerX + 14, startY + idx * 23, 17, warUi.text, false, 'left', innerW - 28));
      }
      cursorY += cardH + 14;
    }

    // 上部：存活与阵营条 + 警徽 + 本视角授权资源
    const wolves = script.cast.filter((c) => wolfRoles.has(c.role) && state.alive.has(c.seat)).length;
    const power = script.cast.filter((c) => powerRoles.has(c.role) && state.alive.has(c.seat)).length;
    const villagers = Math.max(0, state.alive.size - wolves - power);

    round(innerX, cursorY, innerW, script.perspective === 'god' ? 88 : 54, 14, warUi.card, warUi.borderSoft);
    if (script.perspective === 'god') {
      text(t('存活 {0} 人 · 狼人 {1} · 神职 {2} · 平民 {3}', state.alive.size, wolves, power, villagers), innerX + 14, cursorY + 22, 16, warUi.text, 'mono', 'left', innerW - 28);
      const totalAlive = Math.max(1, state.alive.size);
      const barW = innerW - 28;
      const wW = Math.round(barW * (wolves / totalAlive));
      const pW = Math.round(barW * (power / totalAlive));
      const vW = Math.max(0, barW - wW - pW);
      let bx = innerX + 14;
      if (wW > 0) { round(bx, cursorY + 42, wW, 10, 4, '#ef8790'); bx += wW + 2; }
      if (pW > 0) { round(bx, cursorY + 42, Math.max(4, pW - 2), 10, 4, '#E9C578'); bx += pW; }
      if (vW > 0) { round(bx, cursorY + 42, Math.max(4, vW - 2), 10, 4, '#8bd6b3'); }
      text(`■ 狼人 ${wolves}   ■ 神职 ${power}   ■ 平民 ${villagers}`, innerX + 14, cursorY + 69, 13, warUi.muted, 'mono', 'left', innerW - 28);
      cursorY += 98;
    } else {
      text(t('存活 {0} 人', state.alive.size), innerX + 14, cursorY + 27, 18, warUi.text, 'mono', 'left', innerW - 28);
      cursorY += 64;
    }

    // 警徽与授权资源条
    const badges: { label: string; tone: string }[] = [];
    badges.push({
      label: state.sheriff ? t('警长 {0}号', state.sheriff) : t('暂无警长'),
      tone: state.sheriff ? warUi.accent : warUi.muted,
    });
    if (state.resources.witch.known) {
      badges.push({
        label: state.resources.witch.hasAntidote ? t('解药仍有') : t('解药已用'),
        tone: state.resources.witch.hasAntidote ? '#8ce3b9' : warUi.muted,
      });
      badges.push({
        label: state.resources.witch.hasPoison ? t('毒药仍有') : t('毒药已用'),
        tone: state.resources.witch.hasPoison ? '#c9b4ff' : warUi.muted,
      });
    }
    if (state.resources.guard.known && state.resources.guard.lastProtected) {
      badges.push({ label: `守卫→${state.resources.guard.lastProtected}号`, tone: '#8fcfe9' });
    }
    if (state.resources.inspections.length > 0) {
      const last = state.resources.inspections[state.resources.inspections.length - 1];
      const resLabel = last.result === 'good' ? '好人' : last.result === 'wolf' ? '狼人' : last.result;
      badges.push({ label: `验${last.target}号:${resLabel}`, tone: '#c3a6f6' });
    }

    let rx = innerX;
    let ry = cursorY;
    for (const b of badges.slice(0, 4)) {
      g.font = fontSpec(13, 'bodyBold');
      const bw = Math.min(innerW, Math.ceil(g.measureText(b.label).width) + 20);
      if (rx + bw > innerX + innerW) {
        rx = innerX;
        ry += 32;
      }
      round(rx, ry, bw, 26, 8, warUi.chip, warUi.borderSoft);
      text(b.label, rx + bw / 2, ry + 13, 13, b.tone, true, 'center', bw - 10);
      rx += bw + 8;
    }
    cursorY = ry + 38;

    // 最近战报标题
    icon('badge', innerX, cursorY - 10, 22, warUi.accent);
    text(t('最近战报'), innerX + 28, cursorY + 1, 22, warUi.accent, 'serif', 'left', innerW - 32);
    cursorY += 24;

    const maxBottom = rp.y + rp.height - 16;
    const availH = maxBottom - cursorY;
    const items = state.warReport.slice(options?.storyCard ? -4 : -6);

    if (!items.length) {
      round(innerX, cursorY, innerW, Math.min(220, availH), 14, warUi.card, warUi.borderSoft);
      text(t('首夜尚无已公布事件'), innerX + 16, cursorY + 30, 17, warUi.text, true, 'left', innerW - 32);
      const rolesText = (script.publicRoles ?? script.cast.map((c) => c.role))
        .filter((r) => r !== 'unknown')
        .reduce((acc, r) => { acc.set(r, (acc.get(r) ?? 0) + 1); return acc; }, new Map<string, number>());
      const summary = [...rolesText.entries()]
        .map(([role, n]) => `${videoRole(locale, role, role)}×${n}`)
        .join(' · ');
      const lines = wrapLines(`${t('本局身份配置')}：${summary}`, innerW - 32, 15, 'body', 5);
      lines.forEach((line, idx) => text(line, innerX + 16, cursorY + 62 + idx * 24, 15, warUi.muted, false, 'left', innerW - 32));
      return;
    }

    // 保留最近 5–6 条，每条最多 2 行
    const maxItems = Math.min(items.length, Math.max(3, Math.floor(availH / 78)));
    const shown = items.slice(-maxItems);
    const slotH = Math.min(86, Math.floor((availH - (shown.length - 1) * 8) / shown.length));
    shown.forEach((item, idx) => {
      const iy = cursorY + idx * (slotH + 8);
      round(innerX, iy, innerW, slotH, 12, warUi.card, warUi.borderSoft);
      const dayLabel = item.day > 0 ? (item.phase === 'night' ? `D${item.day}夜` : `D${item.day}昼`) : '开局';
      const provColor = item.provenance === 'private' ? '#c9b4ff' : item.provenance === 'system' ? '#f2c57c' : warUi.accent;
      round(innerX + 10, iy + 8, 52, 20, 6, warUi.chip);
      text(dayLabel, innerX + 36, iy + 18, 12, provColor, 'mono', 'center');
      const lines = wrapLines(item.summary, innerW - 76, 15, 'body', 2);
      lines.forEach((line, lIdx) => text(line, innerX + 70, iy + 20 + lIdx * 23, 15, warUi.text, false, 'left', innerW - 80));
    });
  }

  function drawWarReportScene(clip: TimedClip, state: ReplayState, isNight: boolean) {
    warUi = isNight ? warReportPalettes.night : warReportPalettes.day;
    g.clearRect(0, 0, W, H);
    const bg = isNight ? night : day;
    const scale = Math.max(W / bg.width, H / bg.height);
    g.drawImage(bg, (W - bg.width * scale) / 2, (H - bg.height * scale) / 2, bg.width * scale, bg.height * scale);
    const shade = g.createLinearGradient(0, 0, W, H);
    shade.addColorStop(0, isNight ? '#07132448' : '#173b3d20');
    shade.addColorStop(1, '#081425d4');
    g.fillStyle = shade;
    g.fillRect(0, 0, W, H);

    // 顶栏
    const tb = geom.topBar;
    round(tb.x, tb.y, tb.width, tb.height, 22, warUi.panel, warUi.borderSoft, 1.5);
    icon('wolf', 48, tb.y + 14, 44, warUi.accent);
    text(t('月影议事厅'), 108, tb.y + 37, 26, warUi.text, 'serif', 'left', 200);
    text(script.presetName, 316, tb.y + 37, 19, warUi.muted, false, 'left', 390);
    round(750, tb.y + 15, 224, 44, 18, warUi.chip, warUi.borderSoft);
    icon(isNight ? 'moon' : 'sun', 768, tb.y + 24, 24, warUi.accent);
    text(videoChapter(locale, clip.day, clip.phase, clip.chapter), 872, tb.y + 37, 21, warUi.text, 'serif', 'center', 150);
    icon('eye', 1456, tb.y + 24, 26, warUi.accent);
    text(
      options?.viewLabel ?? (script.perspective === 'player'
        ? t('{0}号玩家视角', script.playerSeat)
        : t(script.sample ? '上帝视角 · 非连续节选样品' : '上帝视角 · 完整对局')),
      1496, tb.y + 37, 20, warUi.text, false, 'left', 376,
    );

    // 圆桌区
    const tp = geom.tablePanel;
    round(tp.x, tp.y, tp.width, tp.height, 26, warUi.panelSoft, warUi.borderSoft);
    const tw = geom.tableCenter.tableWidth;
    const th = tw * tableDay.height / tableDay.width;
    g.save();
    g.shadowBlur = 28;
    g.shadowColor = '#07131a99';
    g.shadowOffsetY = 16;
    g.drawImage(isNight ? tableNight : tableDay, geom.tableCenter.cx - tw / 2, geom.tableCenter.cy - th / 2 + 8, tw, th);
    g.restore();

    drawWarCentral(clip, state);
    script.cast.forEach((c, i) => drawWarSeat(c, i, state, clip));
    drawWarRightPanel(clip, state);
    drawWarSpeakerPanel(clip, state);
    text(t(script.sample ? 'AI 配音 · 画面修改样品' : 'AI 配音 · 对局实录'), 1888, geom.footerY, 11, '#c7d7d6', false, 'right');
  }

  return async function draw(clip: TimedClip) {
    const state = replay(script, clip.data.replayThrough ?? clip.sourceSeq);
    const isNight = clip.phase === 'night';
    if (layout === 'war-report') {
      drawWarReportScene(clip, state, isNight);
    } else {
      drawLegacyScene(clip, state, isNight);
    }
    return canvas.encode('png');
  };
}
