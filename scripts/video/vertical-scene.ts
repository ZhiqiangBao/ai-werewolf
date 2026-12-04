import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SKRSContext2D } from '@napi-rs/canvas';
import { modelName } from '../../packages/protocol/src/model-labels';
import type { Cast, Clip, Script, TimedClip } from './project';
import { replay } from './replay';
import { actionCardForClip, actionCardLabel, drawActionCard } from './action-card';
import { drawDeathMarks } from './death-overlay';
import { videoPerspectiveLabel } from './video-perspective';
import { videoChapter, videoRole, videoText, videoUiLocale } from './video-locale';
import { drawRoleRelic, loadTableRelics, type SkillEffectKind } from './skill-effects';
import { effectFrameBounds, writeSkillFrames } from './video-effect';
import type { VideoLayout } from './production-settings';
const require = createRequire(import.meta.url);
const { createCanvas, loadImage, Path2D, GlobalFonts } = require(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas');
const fontSet = (files: string[]) => files.map((file) => `C:/Windows/Fonts/${file}`).filter((file) => existsSync(file));
const cjk = fontSet(['msyh.ttc', 'msyhbd.ttc']);
for (const file of (cjk.length ? cjk : fontSet(['arial.ttf', 'arialbd.ttf']))) GlobalFonts.registerFromPath(file, 'VideoSans');
export interface StoryCard { headline: string; detail?: string; focusSeats?: number[] }

/** Resolve only a role visible to this view at this point in the replay. */
export function portraitVisibleRole(player: Pick<Cast, 'seat' | 'role'>, revealed: ReadonlyMap<number, string>): string | undefined {
  const castRole = typeof player.role === 'string' && player.role.trim() && player.role !== 'unknown' ? player.role : undefined;
  const role = castRole ?? revealed.get(player.seat);
  return typeof role === 'string' && role.trim() && role !== 'unknown' ? role : undefined;
}


/** Aggregate totals and individual ballot weights are never inferred from a voter count. */
export function verticalVoteRows(vote: Record<string, any>, locale: string): string[] {
  const rows = Array.isArray(vote.rows) ? vote.rows : [];
  const weights = new Map<number, number>();
  for (const ballot of Array.isArray(vote.ballots) ? vote.ballots : [])
    if (Number.isInteger(ballot?.voter) && ballot.voter > 0 && typeof ballot.weight === 'number' && Number.isFinite(ballot.weight) && ballot.weight >= 0) weights.set(ballot.voter, ballot.weight);
  return rows.filter((row: any) => Number.isInteger(row?.target) && row.target > 0).map((row: any) => {
    const total = typeof row.weight === 'number' && Number.isFinite(row.weight) && row.weight >= 0 ? row.weight : '—';
    const voters = (Array.isArray(row.voters) ? row.voters : []).filter((n: unknown) => Number.isInteger(n) && (n as number) > 0).map((seat: number) => {
      const weight = weights.get(seat), suffix = weight !== undefined && weight !== 1 ? `(${weight})` : '';
      return `${seat}${seat === vote.sheriff ? '★' : ''}${suffix}`;
    });
    for (const bonus of Array.isArray(vote.bonusVotes) ? vote.bonusVotes : []) {
      if (bonus?.source === 'crow' && bonus.target === row.target && typeof bonus.weight === 'number' && Number.isFinite(bonus.weight) && bonus.weight > 0) voters.push(videoText(locale, '乌鸦额外票 {0}', bonus.weight));
    }
    return `${row.target} · ${videoText(locale, '{0} 票', total)}   ${videoText(locale, '投票者')}：${voters.join(', ') || '—'}`;
  });
}

export function isPlayerSpeech(clip: Clip) {
  return clip.seat !== undefined && !clip.data.presentationOnly && clip.voiceKey !== 'judge' && clip.voiceKey !== 'commentator' && clip.type !== 'vote.result';
}

function visibleFact(script: Script, clip: Clip, type: string) {
  const fact = script.events.find(event => event.sourceSeq === clip.sourceSeq && event.type === type);
  if (!fact || fact.sourceSeq > (clip.data.replayThrough ?? clip.sourceSeq) ||
      (script.perspective !== 'god' && fact.audience !== 'public' &&
        !(script.perspective === 'player' && script.playerSeat && Array.isArray(fact.audience) && fact.audience.includes(script.playerSeat)))) return undefined;
  return fact;
}

/** Use the current view's recorded order only, and never a later presentation cue. */
export function visibleSpeakingOrder(script: Script, clip: Clip): number[] {
  if (!['speech.order', 'sheriff.order'].includes(clip.type)) return [];
  const fact = visibleFact(script, clip, clip.type);
  if (!fact) return [];
  const validSeats = new Set(script.cast.map(player => player.seat));
  return Array.isArray(fact.data.order) ? [...new Set<number>(fact.data.order.filter((seat: unknown): seat is number =>
    typeof seat === 'number' && Number.isInteger(seat) && validSeats.has(seat)))] : [];
}

export const avatarWaveSize = 820;
const transparentWave = Buffer.alloc(avatarWaveSize ** 2 * 4);
const bandCoefficients = [170, 480, 1300].map(hz => 2 * Math.cos(2 * Math.PI * hz / 24000));

/** Draw a transparent overlay from the same three-frame PCM window, including its tail. */
function drawAvatarWave(g: SKRSContext2D, samples: Int16Array, frame: number, layout: VideoLayout = 'legacy'): boolean {
  const end = Math.min(samples.length, (frame + 1) * 800), start = Math.max(0, frame * 800 - 1600);
  const count = Math.max(1, end - start);
  let energy = 0, weight = 0;
  for (let i = start; i < end; i++) { const w = .3 + .7 * (i - start) / count; energy += (samples[i] / 32768) ** 2 * w; weight += w; }
  const rms = Math.sqrt(energy / Math.max(240, weight)), intensity = Math.sqrt(Math.min(1, rms / .06));
  if (intensity <= .01) return false;
  if (layout === 'war-report') {
    g.clearRect(0, 0, avatarWaveSize, avatarWaveSize); g.save();
    g.beginPath(); g.roundRect(60, 60, 700, 700, 72);
    g.lineWidth = 2; g.strokeStyle = `rgba(187,239,255,${intensity * .35})`; g.stroke();
    g.clearRect(120, 610, 110, 100); g.clearRect(415, 610, 275, 100); g.restore();
    return true;
  }

  // Three actual spectral measurements change the local lobes independently.
  const bands = bandCoefficients.map(coefficient => {
    let a = 0, b = 0;
    for (let i = start; i < end; i++) { const next = samples[i] / 32768 + coefficient * a - b; b = a; a = next; }
    return Math.min(1, Math.sqrt(Math.max(0, a * a + b * b - coefficient * a * b)) / (count * Math.max(.001, rms)) * 8);
  });
  const contour = new Path2D(), t = frame / 30;
  for (let i = 0; i <= 180; i++) {
    const angle = i / 180 * Math.PI * 2;
    const wave = 31 + (9 + bands[0] * 6) * Math.sin(3 * angle + t * 2.2) + (6 + bands[1] * 4) * Math.sin(5 * angle - t * 2.8) + (3 + bands[2] * 2) * Math.sin(8 * angle + t * 1.7);
    const radius = 354 + intensity * .8 * wave, x = 410 + Math.cos(angle) * radius, y = 410 + Math.sin(angle) * radius;
    if (i) contour.lineTo(x, y); else contour.moveTo(x, y);
  }
  contour.closePath();
  const halo = new Path2D(contour); halo.arc(410, 410, 352, 0, Math.PI * 2, true);
  g.clearRect(0, 0, avatarWaveSize, avatarWaveSize);
  g.save();
  g.fillStyle = `rgba(170,235,255,${intensity * .16})`; g.fill(halo, 'evenodd');
  g.shadowColor = '#b5eeff'; g.shadowBlur = 18 * intensity; g.strokeStyle = `rgba(187,239,255,${intensity * .8})`; g.lineWidth = 3.5; g.stroke(contour);
  // Leave the two avatar badges unobscured while preserving the moving rings elsewhere.
  g.clearRect(136, 634, 80, 76); g.clearRect(450, 634, 238, 76);
  g.restore();
  return true;
}

export function avatarWaveFrame(samples: Int16Array, frame: number, layout: VideoLayout = 'legacy'): Buffer {
  const canvas = createCanvas(avatarWaveSize, avatarWaveSize);
  drawAvatarWave(canvas.getContext('2d'), samples, frame, layout);
  return canvas.toBuffer('image/png') as Buffer;
}

export function createAvatarWaveRgba(samples: Int16Array, layout: VideoLayout = 'legacy') {
  const canvas = createCanvas(avatarWaveSize, avatarWaveSize);
  const g: SKRSContext2D = canvas.getContext('2d');
  return (frame: number): Buffer => {
    if (!drawAvatarWave(g, samples, frame, layout)) return transparentWave;
    // The PNG decoder supplies straight alpha. Canvas.data() borrows premultiplied pixels.
    const { data } = g.getImageData(0, 0, avatarWaveSize, avatarWaveSize);
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  };
}

/** One large focal element; subtitles are burned separately without a box. */
export async function verticalScene(clip: Clip, theme: string, script: Script, story?: StoryCard, layout: VideoLayout = 'legacy', skillTarget?: number) {
  if (layout === 'war-report') return verticalWarScene(clip, theme, script, story, skillTarget);
  // UI follows the system/video locale; recorded facts and dialogue stay in script.locale.
  const locale = videoUiLocale(script.uiLocale), t = (key: string, ...values: unknown[]) => videoText(locale, key, ...values);
  const art = resolve('apps/web/public/art/moon-village');
  const [background, atlas, table] = await Promise.all([
    loadImage(resolve(art, `village-${clip.phase === 'night' ? 'night' : 'day'}-v1.webp`)),
    loadImage(resolve(art, `avatars-${theme}-v1.webp`)),
    loadImage(resolve(art, `table-${clip.phase === 'night' ? 'night' : 'day'}-v1.webp`)),
  ]);
  const canvas = createCanvas(1080, 1920), g = canvas.getContext('2d');
  const scale = Math.max(1080 / background.width, 1920 / background.height);
  g.drawImage(background, (1080 - background.width * scale) / 2, (1920 - background.height * scale) / 2, background.width * scale, background.height * scale);
  g.fillStyle = 'rgba(9,15,28,.55)'; g.fillRect(0, 0, 1080, 1920);
  g.textAlign = 'center'; g.fillStyle = '#fff'; g.strokeStyle = '#111927'; g.lineWidth = 10; g.lineJoin = 'round';
  // Match the game's warm gold seat badge; size to its contents, never a name bar.
  const badge = (text: string, x: number, y: number, width: number, size: number, number = false) => {
    g.save(); g.beginPath(); g.roundRect(x, y + 5, width, 64, 16); g.fillStyle = '#876d4b'; g.fill();
    g.beginPath(); g.roundRect(x, y, width, 64, 16);
    const fill = g.createLinearGradient(x, y, x, y + 64); fill.addColorStop(0, '#ffe5aa'); fill.addColorStop(1, '#ecc981');
    g.fillStyle = fill; g.fill(); g.lineWidth = 3; g.strokeStyle = '#ffe2a2'; g.stroke();
    g.font = `bold ${size}px ${number ? 'Georgia, serif' : 'VideoSans'}`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#4c3826'; g.fillText(text, x + width / 2, y + 33, width - 20); g.restore();
  };
  const phase = clip.phase === 'day' || clip.phase === 'night'
    ? videoChapter(locale, clip.day, clip.phase, clip.phase)
    : t(clip.phase === 'setup' ? '准备' : clip.phase === 'end' ? '终局' : '其他');
  const brandTitle = t('月影议事厅');
  g.font = 'bold 48px VideoSans'; const brandLeft = (1080 - g.measureText(brandTitle).width - 96) / 2;
  g.save(); g.translate(brandLeft, 146); g.scale(1.6, 1.6); g.strokeStyle = '#f0d398'; g.lineWidth = 1.5;
  g.stroke(new Path2D('m24 2 19 11v22L24 46 5 35V13L24 2Z m-11 11 8 5h6l8-5-2 18-9 8-9-8-2-18Z m0 0 9 16-7 2 M35 13l-9 16 7 2 M22 29h4l-2 5-2-5Z M18 24l3 1 M30 24l-3 1 M24 7v4 M22 9h4')); g.restore();
  g.textAlign = 'left'; g.fillStyle = '#f4d795'; g.font = 'bold 48px VideoSans'; g.fillText(brandTitle, brandLeft + 96, 190);
  g.fillStyle = '#d5cdb6'; g.font = '21px VideoSans'; g.fillText(t('AI 狼人杀'), brandLeft + 99, 230);
  const recordedVote = clip.type === 'vote.result' || clip.voiceKey === 'commentator' ? visibleFact(script, clip, 'vote.result')?.data : undefined;
  const stage = recordedVote ? recordedVote.kind === 'sheriff' ? (recordedVote.round > 1 ? t('警长补充投票') : t('警长投票')) : t('放逐投票') : clip.type === 'wolf.chat' ? t('狼队密谈') : isPlayerSpeech(clip) ? t('发言') : script.perspective === 'player' ? t('{0}号玩家视角', script.playerSeat) : t('全知视角');
  g.font = '27px VideoSans'; g.fillStyle = '#d7dfd1'; g.textAlign = 'center';
  const stageText = `${phase}  ·  ${stage}`;
  g.save(); g.translate(540 - g.measureText(stageText).width / 2 - 40, 286); g.scale(1.2, 1.2); g.strokeStyle = '#e8cf96'; g.lineWidth = 1.5;
  g.stroke(new Path2D(clip.phase === 'night' ? 'M20.4 14.2A8.6 8.6 0 0 1 9.8 3.6 8.6 8.6 0 1 0 20.4 14.2Z M17.5 3v4 M15.5 5h4' : 'M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5.6 5.6 7 7 M17 17l1.4 1.4 M5.6 18.4 7 17 M17 7l1.4-1.4 M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0Z')); g.restore();
  g.fillText(stageText, 540, 310);
  g.font = '24px VideoSans'; g.fillStyle = '#f4d795'; g.textAlign = 'center';
  g.fillText(videoPerspectiveLabel(script, locale), 540, 377, 900);
  g.beginPath(); g.moveTo(365, 337); g.lineTo(715, 337); g.strokeStyle = 'rgba(240,211,152,.35)'; g.lineWidth = 1; g.stroke();
  if (isPlayerSpeech(clip)) {
    const w = atlas.width / 4, h = atlas.height / 3, index = clip.seat! - 1;
    if (!Number.isInteger(index) || index < 0 || index >= 12) throw Error('Invalid avatar seat');
    g.save(); g.beginPath(); g.arc(540, 780, 350, 0, 2 * Math.PI); g.clip();
    g.drawImage(atlas, (index % 4) * w, Math.floor(index / 4) * h, w, h, 190, 430, 700, 700); g.restore();
    const player = script.cast.find(c => c.seat === clip.seat);
    if (!player) throw Error(`Missing speaker seat ${clip.seat}`);
    const state = replay(script, clip.data.replayThrough ?? clip.sourceSeq);
    if (!state.alive.has(player.seat)) drawDeathMarks(g as unknown as CanvasRenderingContext2D, state.deaths.get(player.seat) ?? ['other'], 190, 430, 700);
    badge(String(clip.seat), 270, 1008, 72, 46, true);
    g.font = 'bold 36px VideoSans';
    const visibleRole = portraitVisibleRole(player, state.revealed);
    if (visibleRole) {
      const roleName = videoRole(locale, visibleRole, player.roleName);
      const roleWidth = Math.max(112, Math.min(230, Math.ceil(g.measureText(roleName).width) + 32));
      badge(roleName, 810 - roleWidth, 1008, roleWidth, 36);
    } else if (state.alignments.has(player.seat)) {
      const alignment = t(state.alignments.get(player.seat) === 'wolf' ? '狼人' : '好人');
      const width = Math.max(112, Math.min(230, Math.ceil(g.measureText(alignment).width) + 32));
      badge(alignment, 810 - width, 1008, width, 36);
    }
    g.font = '30px VideoSans'; g.lineWidth = 5; g.strokeStyle = '#111927'; g.fillStyle = '#e7ebe5';
    const model = modelName(player.modelLabel);
    if (model) warText(g, model, 540, 1186, 27, 680);
    g.strokeText(player.name, 540, 1225, 600); g.fillText(player.name, 540, 1225, 600);
    if (state.sheriff === player.seat) {
      g.save(); g.translate(800, 525); g.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 22 : 42; if (i) g.lineTo(Math.cos(a) * r, Math.sin(a) * r); else g.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
      g.closePath(); g.fillStyle = '#e8b954'; g.fill(); g.strokeStyle = '#725028'; g.lineWidth = 3; g.stroke(); g.restore();
    }
  } else {
    // Reconstruct only facts known through this scene, never final game state.
    const state = replay(script, clip.data.replayThrough ?? clip.sourceSeq);
    g.save(); g.shadowColor = '#081a19aa'; g.shadowBlur = 35; g.shadowOffsetY = 20; g.drawImage(table, 140, 570, 800, 520); g.restore();
    const at = (text: string, x: number, y: number, size: number, width: number) => {
      g.font = `bold ${size}px VideoSans`; g.lineWidth = 6; g.strokeStyle = '#111927'; g.fillStyle = '#fff';
      g.strokeText(text, x, y, width); g.fillText(text, x, y, width);
    };
    const count = script.cast.length, w = atlas.width / 4, h = atlas.height / 3;
    const leaders = Array.isArray(recordedVote?.rows) ? recordedVote.rows.filter((row: any) => row.weight === Math.max(...recordedVote.rows.map((r: any) => r.weight))).map((row: any) => row.target) : [];
    script.cast.forEach((player, i) => {
      const angle = -Math.PI / 2 + 2 * Math.PI * i / count;
      const x = 540 + Math.cos(angle) * 412, y = 820 + Math.sin(angle) * 280, index = player.seat - 1;
      if (!Number.isInteger(index) || index < 0 || index >= 12) throw Error('Invalid avatar seat');
      if (leaders.includes(player.seat) || story?.focusSeats?.includes(player.seat)) { g.save(); g.beginPath(); g.arc(x, y, 72, 0, Math.PI * 2); g.strokeStyle = '#f4d795'; g.lineWidth = 5; g.shadowBlur = 25; g.shadowColor = '#ffce74'; g.stroke(); g.restore(); }
      g.save(); g.beginPath(); g.arc(x, y, 66, 0, Math.PI * 2); g.clip();
      g.drawImage(atlas, (index % 4) * w, Math.floor(index / 4) * h, w, h, x - 66, y - 66, 132, 132);
      if (!state.alive.has(player.seat)) { g.fillStyle = 'rgba(15,18,25,.72)'; g.fillRect(x - 66, y - 66, 132, 132); }
      g.restore();
      g.beginPath(); g.arc(x, y, 66, 0, Math.PI * 2); g.lineWidth = 5; g.strokeStyle = state.alive.has(player.seat) ? '#e3d2a3' : '#9c9c9c'; g.stroke();
      if (!state.alive.has(player.seat)) drawDeathMarks(g as unknown as CanvasRenderingContext2D, state.deaths.get(player.seat) ?? ['other'], x - 66, y - 66, 132);
      const role = portraitVisibleRole(player, state.revealed);
      const alignment = state.alignments.get(player.seat);
      if ((role && (story?.focusSeats?.includes(player.seat) || state.revealed.has(player.seat))) || alignment) {
        g.save(); const roleName = role ? videoRole(locale, role, player.roleName) : t(alignment === 'wolf' ? '狼人' : '好人'); g.font = 'bold 42px VideoSans'; const width = Math.max(110, g.measureText(roleName).width + 26);
        g.translate(x - width / 4, y - 102); g.scale(.5, .5); badge(roleName, 0, 0, width, 42); g.restore();
      }
      if (state.sheriff === player.seat) {
        g.beginPath(); g.arc(x + 48, y - 48, 23, 0, Math.PI * 2); g.fillStyle = '#f3cf6b'; g.fill();
        g.fillStyle = '#30200a'; g.font = 'bold 24px VideoSans'; g.fillText('S', x + 48, y - 39);
      }
    });
    // Draw labels after every avatar, inside its lower edge, so neighboring
    // portraits cannot cover names on the closely spaced sides of the table.
    script.cast.forEach((player, i) => {
      const angle = -Math.PI / 2 + 2 * Math.PI * i / count;
      const x = 540 + Math.cos(angle) * 412, y = 820 + Math.sin(angle) * 280;
      const label = `${player.seat} · ${player.name}`;
      g.save(); g.font = 'bold 27px VideoSans';
      const width = Math.min(180, g.measureText(label).width + 16);
      g.fillStyle = 'rgba(9,15,28,.88)'; g.beginPath(); g.roundRect(x - width / 2, y + 31, width, 36, 8); g.fill();
      at(label, x, y + 58, 27, width - 12);
      const model = modelName(player.modelLabel);
      if (model) at(model, x, y + 80, 18, 166);
      g.restore();
    });
    if (Array.isArray(recordedVote?.rows)) {
      const title = recordedVote.kind === 'sheriff' ? (recordedVote.round > 1 ? t('警长补充投票') : t('警长投票')) : recordedVote.kind === 'exile' ? t('放逐投票') : t('投票');
      at(title, 540, 715, 36, 480);
      const rows = recordedVote.rows.slice(0, 9), spacing = Math.min(65, 290 / Math.max(rows.length, 1));
      rows.forEach((row: any, i: number) => {
        const player = script.cast.find(c => c.seat === row.target), y = 765 + i * spacing;
        at(`${row.target}${player?.name ? ` · ${player.name}` : ''}   ${t('{0} 票', row.weight)}`, 540, y, Math.min(31, spacing * .55), 460);
        const voters = (row.voters ?? []).filter((seat: unknown) => Number.isInteger(seat) && (seat as number) > 0).map(String);
        for (const bonus of recordedVote?.bonusVotes ?? []) if (bonus?.source === 'crow' && bonus.target === row.target && typeof bonus.weight === 'number' && Number.isFinite(bonus.weight) && bonus.weight > 0) voters.push(t('乌鸦额外票 {0}', bonus.weight));
        at(`${t('投票者')}：${voters.join(', ') || '—'}`, 540, y + spacing * .38, Math.min(22, spacing * .36), 450);
      });
    } else {
      // Compact center emblem identifies the host while leaving the table visible.
      g.save(); g.translate(540, 805); g.lineWidth = 8; g.strokeStyle = '#fff'; g.fillStyle = '#fff';
      if (clip.voiceKey === 'judge') {
        g.rotate(-.75); g.fillRect(-44, -42, 88, 40); g.fillRect(-10, 0, 20, 72); g.fillRect(-60, 70, 120, 10);
      } else {
        g.beginPath(); g.ellipse(0, 0, 76, 42, 0, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(0, 0, 20, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      at(clip.data.presentationOnly && clip.seat !== undefined
        ? `${t('玩家')} ${clip.seat} · ${t('行动')}`
        : clip.voiceKey === 'judge' ? t('法官') : t('解说'), 540, 930, 37, 440);
    }
  }
  if (story) {
    g.save(); g.textAlign = 'center'; g.lineWidth = 5; g.strokeStyle = '#17242b'; g.fillStyle = '#f4d795';
    g.font = 'bold 39px VideoSans';
    const words = story.headline.split(/\s+/), lines: string[] = []; let line = '';
    for (const word of words) { const next = line ? `${line} ${word}` : word; if (line && g.measureText(next).width > 900) { lines.push(line); line = word; } else line = next; }
    if (line) lines.push(line);
    for (const [i, text] of lines.entries()) { const y = 1285 + i * 47; g.strokeText(text, 540, y, 930); g.fillText(text, 540, y, 930); }
    if (story.detail) { g.font = '28px VideoSans'; g.fillStyle = '#d9e3d9'; const y = 1305 + lines.length * 47; g.strokeText(story.detail, 540, y, 920); g.fillText(story.detail, 540, y, 920); }
    g.restore();
  }
  const marker = clip.type === 'wolf.chat' ? t('狼队密谈') : '';
  if (marker) { g.font = '23px VideoSans'; g.textAlign = 'left'; g.fillStyle = '#b7d6ca'; g.fillText(marker, 65, story ? 370 : 1375); }
  return canvas.toBuffer('image/png') as Buffer;
}


/** Fixed positions keep the full roster inside the platform's right-side controls. */
function statusPosition(index: number, count: number) {
  const columns = count <= 4 ? count : Math.ceil(count / 2), rows = Math.ceil(count / columns);
  const row = Math.floor(index / columns), inRow = Math.min(columns, count - row * columns);
  const col = index % columns, cell = 840 / columns, diameter = Math.min(152, Math.floor(cell - 16));
  const x = 55 + (840 - inRow * cell) / 2 + col * cell, y = 1285 + row * (diameter + 42);
  return { x, y, width: cell, height: diameter + 40, rows, diameter, portraitX: x + (cell - diameter) / 2 };
}

function warText(g: SKRSContext2D, text: string, x: number, y: number, size: number, width: number, color = '#f3eee1') {
  g.font = `bold ${size}px VideoSans`; g.textAlign = 'center'; g.textBaseline = 'middle';
  while (g.measureText(text).width > width && size > 11) { size--; g.font = `bold ${size}px VideoSans`; }
  if (color !== '#33291c') { g.lineWidth = 3; g.lineJoin = 'round'; g.strokeStyle = 'rgba(9,20,27,.85)'; g.strokeText(text, x, y, width); }
  g.fillStyle = color; g.fillText(text, x, y, width);
}
function titleLines(g: SKRSContext2D, text: string, max: number): string[] {
  const parts = text.match(/(?:\d+(?:\.\d+)?(?:★)?(?:\(\d+(?:\.\d+)?\))?号?|[\s\S])/gu) ?? [];
  const lines: string[] = []; let line = '';
  for (const part of parts) { const next = line + part; if (line.trim() && g.measureText(next).width > max) { lines.push(line.trim()); line = part.trimStart(); } else line = next; }
  if (line.trim()) lines.push(line.trim());
  return lines;
}
function warBackdrop(g: SKRSContext2D, x: number, y: number, w: number, h: number, color = 'rgba(10,20,26,.88)') {
  g.beginPath(); g.roundRect(x, y, w, h, 16); g.fillStyle = color; g.fill();
}

async function verticalWarScene(clip: Clip, theme: string, script: Script, story?: StoryCard, skillTarget?: number, splitTarget?: number) {
  const locale = videoUiLocale(script.uiLocale), t = (key: string, ...values: unknown[]) => videoText(locale, key, ...values);
  const art = resolve('apps/web/public/art/moon-village');
  const [background, atlas, table, relics] = await Promise.all([
    loadImage(resolve(art, `village-${clip.phase === 'night' ? 'night' : 'day'}-v1.webp`)),
    loadImage(resolve(art, `avatars-${theme}-v1.webp`)),
    loadImage(resolve(art, `table-${clip.phase === 'night' ? 'night' : 'day'}-v1.webp`)),
    loadTableRelics(),
  ]);
  const canvas = createCanvas(1080, 1920), g: SKRSContext2D = canvas.getContext('2d');
  const scale = Math.max(1080 / background.width, 1920 / background.height);
  g.drawImage(background, (1080 - background.width * scale) / 2, (1920 - background.height * scale) / 2, background.width * scale, background.height * scale);
  const state = replay(script, clip.data.replayThrough ?? clip.sourceSeq);
  const phase = clip.phase === 'day' || clip.phase === 'night' ? videoChapter(locale, clip.day, clip.phase, clip.phase) : t(clip.phase === 'setup' ? '准备' : clip.phase === 'end' ? '终局' : '其他');
  const headline = story?.headline || `${phase} · ${script.presetName}`;
  let titleSize = 40; g.font = `bold ${titleSize}px VideoSans`; let lines = titleLines(g, headline, 880);
  while (lines.length > 2 && titleSize > 16) { titleSize -= 2; g.font = `bold ${titleSize}px VideoSans`; lines = titleLines(g, headline, 880); }
  if (lines.length > 1 && titleSize > 28) { titleSize = 28; g.font = `bold ${titleSize}px VideoSans`; lines = titleLines(g, headline, 880); }
  lines.forEach((line, i) => warText(g, line, 540, 48 + titleSize / 2 + i * (titleSize + 3), titleSize, 880, '#f4d795'));
  warText(g, `${story?.headline ? `${phase} · ${script.presetName}  ·  ` : ''}${videoPerspectiveLabel(script, locale)}`, 540, 126, 30, 880, '#e7eee5');
  const portrait = (seat: number, x: number, y: number, size: number, rounded = false) => {
    const index = seat - 1, w = atlas.width / 4, h = atlas.height / 3;
    if (!Number.isInteger(index) || index < 0 || index >= 12) throw Error('Invalid avatar seat');
    g.save(); g.beginPath(); if (rounded) g.roundRect(x, y, size, size, size * .11); else g.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2); g.clip();
    g.drawImage(atlas, index % 4 * w, Math.floor(index / 4) * h, w, h, x, y, size, size); g.restore();
  };
  const actorChoice = skillTarget === undefined && !isPlayerSpeech(clip) && clip.type === 'hosting.choice' && clip.data.presentationOnly === true && clip.seat !== undefined;
  const focalSeat = isPlayerSpeech(clip) ? clip.seat : skillTarget ?? (actorChoice ? clip.seat : undefined);
  const vote = clip.type === 'vote.result' || clip.voiceKey === 'commentator' ? visibleFact(script, clip, 'vote.result')?.data : undefined;
  const tableView = focalSeat === undefined && !vote;
  const card = actionCardForClip(script, clip as TimedClip);
  if (!tableView) script.cast.forEach((player, i) => {
    const { y: py, portraitX: px, diameter } = statusPosition(i, script.cast.length), alive = state.alive.has(player.seat);
    portrait(player.seat, px, py, diameter);
    if (!alive) { g.save(); g.beginPath(); g.arc(px + diameter / 2, py + diameter / 2, diameter / 2, 0, Math.PI * 2); g.clip(); g.fillStyle = 'rgba(16,20,25,.68)'; g.fillRect(px, py, diameter, diameter); g.restore(); }
    g.beginPath(); g.arc(px + diameter / 2, py + diameter / 2, diameter / 2, 0, Math.PI * 2); g.lineWidth = player.seat === clip.seat && isPlayerSpeech(clip) ? 4 : 2; g.strokeStyle = player.seat === clip.seat && isPlayerSpeech(clip) ? '#f4d795' : alive ? '#d5e9db' : '#b0aaa6'; g.stroke();
    if (!alive) drawDeathMarks(g as unknown as CanvasRenderingContext2D, state.deaths.get(player.seat) ?? ['other'], px, py, diameter);
    const model = modelName(player.modelLabel);
    warBackdrop(g, px - 2, py + diameter - 3, diameter + 4, 38, 'rgba(11,27,31,.94)');
    if (model) warText(g, model, px + diameter / 2, py + diameter + 26, 16, diameter - 4);
    warText(g, `${player.seat}${state.sheriff === player.seat ? '★' : ''} · ${player.name}`, px + diameter / 2, py + diameter + (model ? 8 : 16), model ? 20 : 27, diameter - 10, alive ? '#f0e9d3' : '#b2b2ae');
  });
  // A relayed action is voiced by its seat, so that seat's portrait carries the first-person line.
  if (focalSeat !== undefined) {
    const drawFocal = (seat: number, x: number, y: number, size: number, label?: string) => {
      const player = script.cast.find(p => p.seat === seat); if (!player) throw Error('Missing focal seat');
      portrait(seat, x, y, size, true);
      if (!state.alive.has(seat)) {
        g.save(); g.beginPath(); g.roundRect(x, y, size, size, size * .11); g.clip(); g.fillStyle = 'rgba(12,18,23,.5)'; g.fillRect(x, y, size, size); g.restore();
        drawDeathMarks(g as unknown as CanvasRenderingContext2D, state.deaths.get(seat) ?? ['other'], x, y, size);
      }
      const role = portraitVisibleRole(player, state.revealed);
      const badgeY = y + size * .8, badgeH = Math.max(50, size * .12), numberW = Math.max(58, size * .14), roleW = Math.max(150, size * .38);
      warBackdrop(g, x + size * .1, badgeY, numberW, badgeH, '#dfc080'); warText(g, String(seat), x + size * .1 + numberW / 2, badgeY + badgeH / 2, 28, numberW - 8, '#33291c');
      if (role) {
        const roleX = x + size * .9 - roleW; warBackdrop(g, roleX, badgeY, roleW, badgeH, '#dfc080');
        drawRoleRelic(g as unknown as CanvasRenderingContext2D, relics.roles, role, roleX + 3, badgeY + 3, badgeH - 6);
        warText(g, videoRole(locale, role, player.roleName), roleX + (roleW + badgeH) / 2, badgeY + badgeH / 2, 24, roleW - badgeH - 8, '#33291c');
      } else if (state.alignments.has(seat)) {
        const roleX = x + size * .9 - roleW; warBackdrop(g, roleX, badgeY, roleW, badgeH, '#dfc080');
        warText(g, t(state.alignments.get(seat) === 'wolf' ? '狼人' : '好人'), roleX + roleW / 2, badgeY + badgeH / 2, 24, roleW - 8, '#33291c');
      }
      const model = modelName(player.modelLabel);
      if (card?.result && splitTarget === undefined) {
        // Keep the inspected player's name on their portrait. The subtitle below names the seer.
        const width = size * .58, height = size * .13;
        warBackdrop(g, x + size * .06, y + size * .035, width, height);
        warText(g, player.name, x + size * .06 + width / 2, y + size * .035 + height / 2, 36, width - 20);
      } else warText(g, player.name, x + size / 2, y + size + 35, label ? 36 : 52, size * .86);
      if (model) warText(g, model, x + size / 2, y + size + (card?.result ? 27 : 70), 23, size * .8, '#d8eee4');
      if (label) { const dual = size < 400; warText(g, label, x + size / 2, y + size + (model ? 96 : dual ? 74 : 72), dual ? 28 : 26, size * .8, '#f4d795'); }
    };
    if (splitTarget !== undefined) { drawFocal(focalSeat, 160, 570, 320, t('发言')); drawFocal(splitTarget, 600, 570, 320, t('被提及')); }
    else {
      drawFocal(focalSeat, 315, 490, 450);
    }
  } else {
    if (vote) {
      const rows = verticalVoteRows(vote, locale), columns = rows.length > 6 ? 2 : 1;
      const perColumn = Math.ceil(rows.length / columns), columnWidth = columns === 1 ? 720 : 370;
      let rowSize = columns === 1 ? 30 : 23; g.font = `bold ${rowSize}px VideoSans`;
      let wrappedRows = rows.map(row => titleLines(g, row, columnWidth));
      while (wrappedRows.some(lines => lines.length > 2) && rowSize > 18) { rowSize--; g.font = `bold ${rowSize}px VideoSans`; wrappedRows = rows.map(row => titleLines(g, row, columnWidth)); }
      const rowHeight = (Math.max(1, ...wrappedRows.map(lines => lines.length)) * (rowSize + 3)) + 8;
      const conclusion = typeof vote.conclusion === 'string' ? vote.conclusion : clip.text;
      let size = 30; g.font = `bold ${size}px VideoSans`; let resultLines = titleLines(g, conclusion ?? '', 720);
      while (resultLines.length > 3 && size > 15) { size--; g.font = `bold ${size}px VideoSans`; resultLines = titleLines(g, conclusion, 720); }
      const abstainY = 440 + perColumn * rowHeight, resultY = abstainY + 40;
      const panelHeight = Math.max(145, resultY + resultLines.length * (size + 2) + 15 - 365);
      warBackdrop(g, 85, 365, 790, panelHeight, 'rgba(8,22,28,.86)');
      warText(g, vote.kind === 'sheriff' ? t('警长投票') : t('放逐投票'), 480, 400, 32, 720, '#f4d795');
      wrappedRows.forEach((lines, i) => lines.forEach((line, j) => warText(g, line, columns === 1 ? 480 : i < perColumn ? 285 : 675, 440 + (i % perColumn) * rowHeight + j * (rowSize + 3), rowSize, columnWidth)));
      const abstain = Array.isArray(vote.abstain) ? vote.abstain : [];
      warText(g, t('弃票：{0}', abstain.join(', ') || '—'), 480, abstainY, 28, 720);
      resultLines.forEach((line, i) => warText(g, line, 480, resultY + i * (size + 2), size, 720, '#f4d795'));
    } else {
      // The host's transition stays at the actual table, not an empty landscape.
      g.save(); g.shadowColor = '#07131aaa'; g.shadowBlur = 24; g.shadowOffsetY = 12;
      g.drawImage(table, 95, 413, 770, 454); g.restore();
      const count = script.cast.length, size = count <= 8 ? 126 : 106;
      script.cast.forEach((player, i) => {
        const angle = -Math.PI / 2 + 2 * Math.PI * i / Math.max(1, count);
        const x = 480 + Math.cos(angle) * 350, y = 640 + Math.sin(angle) * 255;
        const px = x - size / 2, py = y - size / 2, alive = state.alive.has(player.seat);
        portrait(player.seat, px, py, size, true);
        if (!alive) { g.save(); g.beginPath(); g.roundRect(px, py, size, size, size * .11); g.clip(); g.fillStyle = 'rgba(12,18,23,.62)'; g.fillRect(px, py, size, size); g.restore(); }
        g.beginPath(); g.roundRect(px, py, size, size, size * .11); g.lineWidth = 2; g.strokeStyle = alive ? '#e8d29b' : '#929b9a'; g.stroke();
        warBackdrop(g, px, py + size - 34, size, 34, 'rgba(10,25,28,.94)');
        const model = modelName(player.modelLabel);
        if (model) warText(g, model, x, py + size + 12, 17, size);
        warText(g, `${player.seat}${state.sheriff === player.seat ? '★' : ''} · ${player.name}`, x, py + size - 17, 24, size - 10, alive ? '#fff2d0' : '#b9c1bf');
        const role = portraitVisibleRole(player, state.revealed), alignment = state.alignments.get(player.seat);
        if (role || alignment) {
          const label = role ? videoRole(locale, role, player.roleName) : t(alignment === 'wolf' ? '狼人' : '好人');
          warBackdrop(g, px + 3, py + 3, size - 6, 28, 'rgba(16,37,40,.93)');
          warText(g, label, x, py + 17, 19, size - 14, '#f4d795');
        }
        if (!alive) drawDeathMarks(g as unknown as CanvasRenderingContext2D, state.deaths.get(player.seat) ?? ['other'], px, py, size);
      });
      const order = visibleSpeakingOrder(script, clip);
      if (order.length) {
        warBackdrop(g, 238, 565, 484, 120, 'rgba(8,27,30,.94)');
        warText(g, t('发言顺序'), 480, 592, 24, 440, '#e5cd96');
        const rows = order.length > 7 ? [order.slice(0, Math.ceil(order.length / 2)), order.slice(Math.ceil(order.length / 2))] : [order];
        rows.forEach((row, i) => warText(g, row.join(' → '), 480, rows.length === 1 ? 642 : 623 + i * 30, 31, 440));
      } else if (!actionCardForClip(script, clip as TimedClip)) {
        warBackdrop(g, 384, 600, 192, 64, 'rgba(8,27,30,.85)');
        warText(g, clip.voiceKey === 'judge' ? t('法官') : t('解说'), 480, 632, 32, 172, '#f4d795');
      }
    }
  }
  // The same authorized card as the landscape table, in the open band above the focal portrait.
  // It sits left of the portrait's axis so the shield's contact sparks (upper right) never cover it.
  if (card) drawActionCard(g as unknown as CanvasRenderingContext2D, relics.skills.actions, card.event, card.viewer, card.throughSeq,
    actionCardLabel(card.kind, locale, card.event.type), (seat) => `${t('{0}号', seat)}${card.result ? ` · ${t(card.result === 'wolf' ? '狼人' : '好人')}` : ''}`,
    tableView ? 480 : 440, tableView ? 640 : 330, locale);
  return canvas.toBuffer('image/png') as Buffer;
}

/** A transparent layer is enabled only for the corresponding audible words. */
export async function verticalMentionLayer(clip: Clip, theme: string, script: Script, seats: readonly number[], story?: StoryCard) {
  const canvas = createCanvas(1080, 1920), g: SKRSContext2D = canvas.getContext('2d');
  script.cast.forEach((player, i) => {
    if (!seats.includes(player.seat)) return;
    const { portraitX, y, diameter } = statusPosition(i, script.cast.length);
    g.beginPath(); g.arc(portraitX + diameter / 2, y + diameter / 2, diameter / 2 + 4, 0, Math.PI * 2); g.lineWidth = 4; g.strokeStyle = '#7be7ff'; g.stroke();
  });
  const focus = story?.focusSeats;
  const target = focus?.length === 2 && clip.seat !== undefined && focus.includes(clip.seat) ? focus.find(s => s !== clip.seat && seats.includes(s)) : undefined;
  if (target !== undefined && isPlayerSpeech(clip)) {
    const split = await loadImage(await verticalWarScene(clip, theme, script, story, undefined, target));
    g.drawImage(split, 70, 350, 940, 900, 70, 350, 940, 900);
  }
  return canvas.toBuffer('image/png') as Buffer;
}

export async function writeVerticalMentionLayers(clip: Clip, theme: string, script: Script, story: StoryCard | undefined, mentions: readonly { seat: number; start: number; end: number }[], output: string, prefix: string) {
  if (!isPlayerSpeech(clip)) return [];
  const bySeat = new Map<number, { start: number; end: number }[]>();
  for (const mention of mentions) {
    if (mention.seat === clip.seat || mention.end <= mention.start) continue;
    const ranges = bySeat.get(mention.seat) ?? []; ranges.push({ start: mention.start, end: mention.end }); bySeat.set(mention.seat, ranges);
  }
  const layers: { path: string; x: number; y: number; start: number; end: number; ranges: { start: number; end: number }[] }[] = [];
  for (const [seat, ranges] of bySeat) {
    const full = await loadImage(await verticalMentionLayer(clip, theme, script, [seat], story));
    const index = script.cast.findIndex(player => player.seat === seat);
    if (index < 0) continue;
    const pos = statusPosition(index, script.cast.length);
    const saveCrop = async (suffix: string, x: number, y: number, width: number, height: number) => {
      const path = `${prefix}-${suffix}.png`, crop = createCanvas(width, height), context = crop.getContext('2d');
      context.drawImage(full, x, y, width, height, 0, 0, width, height);
      await writeFile(join(output, path), crop.toBuffer('image/png'));
      layers.push({ path, x, y, start: ranges[0].start, end: ranges.at(-1)!.end, ranges });
    };
    await saveCrop(`mention-${seat}`, Math.floor(pos.x - 8), pos.y - 8, pos.width + 16, pos.height + 16);
    if (story?.focusSeats?.length === 2 && clip.seat !== undefined && story.focusSeats.includes(clip.seat) && story.focusSeats.includes(seat))
      await saveCrop(`split-${seat}`, 70, 350, 940, 900);
  }
  return layers;
}

// The focal portrait is drawn at (315, 490) with side 450; the effect canvas is rendered for a
// 350 px portrait and scaled by 900/700 so the same seat lands on it.
export const portraitEffectRevision = 'portrait-layout-v8-full-model-names';
const PORTRAIT_EFFECT_SIZE = 350, PORTRAIT_EFFECT_SCALE = 900 / 700, PORTRAIT_FOCAL = { x: 315, y: 490 };

/** Position and scaled size of the painted effect canvas in the 1080×1920 frame. */
export function portraitSkillLayer() {
  const bounds = effectFrameBounds(PORTRAIT_EFFECT_SIZE, true), scale = PORTRAIT_EFFECT_SCALE;
  return { x: Math.round(PORTRAIT_FOCAL.x - bounds.left * scale), y: Math.round(PORTRAIT_FOCAL.y - bounds.top * scale),
    width: Math.round(bounds.width * scale), height: Math.round(bounds.height * scale) };
}

/** Position the guard cel outside the action card and face; keep its pulse anchored to the portrait. */
export async function writePortraitSkillFrames(directory: string, kind: SkillEffectKind, clipFrames: number) {
  const { skills } = await loadTableRelics();
  await writeSkillFrames(directory, { kind, size: PORTRAIT_EFFECT_SIZE, closedEdge: true, guardPlacement: { offsetX: .27, offsetY: .44, scale: .60 } }, clipFrames, skills);
}
