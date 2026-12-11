import { createRequire } from 'node:module';
import type { Image } from '@napi-rs/canvas';
import type { Script } from './project';
import { canvasFontFamily } from './fonts';
import type { Board, Sequence, Shot } from './storyboard';

const { createCanvas, loadImage } = createRequire(import.meta.url)(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas') as typeof import('@napi-rs/canvas');
const W = 1920, H = 1080, ivory = '#fff8ec', gold = '#ffd692', mint = '#a3eee5', rose = '#ff9683';
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => 1 - (1 - clamp(v)) ** 3;

export async function createPainter(board: Board, script: Script) {
  const images: Record<string, Image> = Object.create(null);
  for (const [id, path] of Object.entries(board.images)) images[id] = await loadImage(path);
  const fonts = { title: canvasFontFamily('serifBold'), body: canvasFontFamily('bodyBold'), plain: canvasFontFamily('body') };
  const canvas = createCanvas(W, H), g = canvas.getContext('2d');
  const people = new Map(script.cast.map(p => [p.seat, p]));
  const person = (n: number) => people.get(n)!;
  const tint = (n: number) => person(n).role === 'werewolf' ? rose : mint;
  const name = (n: number) => n + '号  ' + person(n).name;
  const line = (x: number, y: number, end: number, bottom: number, color: string, width = 2) => {
    g.beginPath(); g.moveTo(x, y); g.lineTo(end, bottom); g.strokeStyle = color; g.lineWidth = width; g.stroke();
  };
  const circle = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); };
  function text(label: string, x: number, y: number, size: number, color = ivory, font: keyof typeof fonts = 'body',
    max = 1720, align: 'left' | 'right' | 'center' = 'center') {
    g.save();
    g.font = size + 'px ' + fonts[font];
    if (g.measureText(label).width > max) g.font = Math.floor(size * max / g.measureText(label).width) + 'px ' + fonts[font];
    g.textAlign = align; g.textBaseline = 'middle';
    g.shadowBlur = 3; g.shadowColor = '#070610'; g.shadowOffsetY = 3; g.fillStyle = color;
    if (font === 'title') { g.strokeStyle = color; g.lineWidth = Math.max(.7, size * .023); g.strokeText(label, x, y); }
    g.fillText(label, x, y);
    g.restore();
  }
  function shade(x: number, y: number, end: number, bottom: number, from: string, to: string) {
    const l = g.createLinearGradient(x, y, end, bottom);
    l.addColorStop(0, from); l.addColorStop(1, to);
    g.fillStyle = l;
    if (x < end) g.fillRect(x, 0, end - x, H);
    else g.fillRect(0, y, W, bottom - y);
    if ((x || y) && !from.endsWith('00')) {
      g.fillStyle = from; g.fillRect(0, 0, x || W, y || H);
    }
    if (!to.endsWith('00')) {
      g.fillStyle = to;
      if (x < end) g.fillRect(end, 0, W - end, H);
      else g.fillRect(0, bottom, W, H - bottom);
    }
  }
  function wide(id: string, zoom = 1, x = .5, y = .4) {
    const image = images[id], k = Math.max(W / image.width, H / image.height) * zoom;
    const w = image.width * k, h = image.height * k;
    const left = (W - w) * x, top = (H - h) * y;
    g.drawImage(image, left, top, w, h);
    return { left, top, w, h };
  }
  // Keep the eyes above the lower third even in close-ups of narrow portrait strips.
  function portrait(n: number, x: number, y: number, w: number, h: number, zoom: number) {
    const tile = board.portraits[n], image = images[tile.image], width = image.width / tile.columns;
    const sw = Math.min(width * .974, image.height * w / h) / zoom, sh = sw * h / w;
    const top = clamp(.32 - sh * .37 / image.height) * image.height;
    g.drawImage(image, width * (tile.column + .5) - sw / 2, Math.min(top, image.height - sh), sw, sh, x, y, w, h);
  }
  function coin(n: number, x: number, y: number, radius: number) {
    g.save();
    circle(x, y, radius + 6); g.fillStyle = '#1b1415'; g.fill();
    circle(x, y, radius); g.clip();
    portrait(n, x - radius, y - radius, radius * 2, radius * 2, 1.1);
    g.restore();
    circle(x, y, radius + 2); g.strokeStyle = gold; g.lineWidth = 3; g.stroke();
  }
  function glint(x: number, y: number, radius: number, alpha: number) {
    g.save(); g.globalAlpha *= clamp(alpha); g.globalCompositeOperation = 'screen';
    const l = g.createRadialGradient(x, y, 0, x, y, radius);
    l.addColorStop(0, '#fff6ca'); l.addColorStop(.15, '#ffb557a0'); l.addColorStop(1, '#ff831100');
    g.fillStyle = l; g.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    g.restore();
  }
  function header(clip: Sequence['clip']) {
    shade(0, 0, 0, 170, '#06080edc', '#06080e00');
    g.fillStyle = gold; g.beginPath(); g.arc(93, 71, 23, -.94, 4.18);
    g.arc(103, 62, 20, 3.69, .43, true); g.fill();
    text('月影议事厅', 137, 69, 38, ivory, 'title', 300, 'left');
    line(366, 55, 366, 85, '#fff2cb9c');
    text('AI 狼人杀  ·  上帝视角', 396, 70, 29, gold, 'plain', 406, 'left');
    const tag = clip.type === 'wolf.chat' ? '狼队密谈' : clip.data.kind === 'lastwords' ? '出局遗言'
      : clip.type === 'vote.result' ? '放逐投票' : clip.type === 'badge.transfer' ? '移交警徽'
      : clip.type === 'speech' ? '白天发言' : clip.type === 'dawn' ? '天亮了' : '';
    text([clip.chapter, tag].filter(Boolean).join('   /   '), 1842, 70, 34, ivory, 'body', 560, 'right');
  }
  function cast(seats: number[], t: number) {
    const width = W / seats.length;
    seats.forEach((n, i) => {
      const x = i * width;
      portrait(n, x, 0, width, H, 1 + .038 * ease(t - .085 * i));
      if (i) line(x, 0, x, H, '#ebc98e99', 3);
    });
    shade(0, 433, 0, 783, '#07081100', '#070811ee');
    seats.forEach((n, i) => {
      const x = (i + .5) * width;
      text(name(n), x, 616, 50, ivory, 'title', width - 48);
      text(person(n).roleName, x, 686, 37, tint(n), 'body', width - 50);
    });
  }
  function badge(unit: Sequence, t: number) {
    const history = script.events.filter(e => e.type === 'badge.transfer' && e.sourceSeq <= unit.clip.sourceSeq && e.data.to);
    const transfers = history.slice(-4);
    const chain: number[] = [transfers[0].data.from, ...transfers.map(e => e.data.to)];
    const step = Math.min(564, 1460 / (chain.length - 1)), first = W / 2 - (chain.length - 1) * step / 2;
    const r = Math.min(152, step * .32), y = 428;
    const winner = unit.clip.type === 'game.end' && unit.clip.data.result.winnerName;
    text(winner ? winner + '获胜' : '警徽去向', W / 2, 193, 76, gold, 'title');
    chain.forEach((n, i) => {
      const x = first + step * i;
      if (i > 0) {
        const a = x - step + r + 20, b = x - r - 20;
        const end = a + (b - a) * ease((t - .2 * i) * 1.9);
        if (end > a) {
          line(a, y, end, y, gold, 4);
          line(end - 19, y - 13, end, y, gold, 4); line(end - 19, y + 13, end, y, gold, 4);
          glint(end, y, 68, .9);
        }
      }
      g.save(); g.globalAlpha = .2 + .8 * ease((t - .23 * i) * 2);
      coin(n, x, y, r);
      text(name(n), x, 647, 51, ivory, 'title', step - 24);
      text(person(n).roleName, x, 717, 42, tint(n));
      g.restore();
    });
    const progress = clamp((t - .25) / 1.45) * (chain.length - 1);
    const x = first + step * progress, lift = Math.sin((progress % 1) * Math.PI);
    const cy = y + 79 - lift * 100;
    g.save(); g.translate(x + r * .73, cy); g.rotate(-lift * .18);
    circle(0, 0, 48); g.fillStyle = '#ae661c'; g.shadowBlur = 25; g.shadowColor = '#ffc357'; g.fill();
    circle(0, 0, 43); g.strokeStyle = '#ffedab'; g.lineWidth = 3; g.stroke();
    text('徽', 0, -1, 46, '#fff1c9', 'title'); g.restore();
  }
  function vote(unit: Sequence, t: number) {
    const { rows, sheriff, abstain, seat } = unit.clip.data;
    const end = unit.captions.at(-1)!.end, reveal = t >= end - 1.04;
    text(reveal ? seat + '号被放逐' : '放逐投票', W / 2, 200, 78, reveal ? rose : gold, 'title');
    const total = Math.max(...rows.map((row: { weight: number }) => row.weight));
    rows.forEach((row: { target: number; weight: number; voters: number[] }, i: number) => {
      const y = 397 + i * 244, n = row.target, fill = ease((t - .65 - i * 1.17) * 1.42);
      coin(n, 336, y, 103);
      text(name(n), 497, y - 30, 54, ivory, 'title', 335, 'left');
      line(495, y + 54, 1377, y + 54, '#fbdfbe3b', 13);
      if (!fill) return;
      const x = 495 + 882 * fill * row.weight / total;
      line(495, y + 54, x, y + 54, i ? mint : gold, 13); glint(x, y + 54, 70, 1 - fill);
      text(row.weight + ' 票', 1563, y, 83, i ? mint : gold, 'title', 280);
      const voters = row.voters.map(v => v + '号' + (v === sheriff ? '（警长）' : '')).join('、');
      text('得票来自  ' + voters, 1376, y - 18, 36, ivory, 'body', 528, 'right');
    });
    text((abstain?.length && t >= end - 2.1 ? abstain.join('、') + '号弃票     /     ' : '') + sheriff + '号是警长，一票计 1.5 票', 960, 790, 39, gold);
  }
  function subtitles(unit: Sequence, frame: number, shot: Shot) {
    const { clip, captions } = unit;
    const time = frame / 30, cue = captions.find(c => time >= c.start && time < c.end);
    shade(0, 734, 0, 1065, '#06071000', '#04060cf5');
    if (clip.seat && shot.mode !== 'solo' && time < captions.at(-1)!.end + .14) {
      const n = clip.seat;
      const onScreen = shot.seats?.includes(n);
      const label = onScreen ? n + '号发言' : name(n) + '    /    ' + person(n).roleName;
      text(label, 960, 851, 44, onScreen ? gold : tint(n), 'body', 652);
      const d = onScreen ? 128 : 256;
      line(899 - d, 852, 960 - d, 852, '#e2bc7cbb'); line(960 + d, 852, 1021 + d, 852, '#e2bc7cbb');
    }
    if (cue) {
      g.save();
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '68px ' + fonts.body;
      const w = g.measureText(cue.text).width;
      if (w > 1710) g.font = Math.floor(68 * 1710 / w) + 'px ' + fonts.body;
      g.strokeStyle = '#0a0a10ef'; g.lineJoin = 'round'; g.lineWidth = 7;
      g.strokeText(cue.text, 960, 954);
      g.fillStyle = '#fffcf3'; g.fillText(cue.text, 960, 954);
      g.restore();
    }
  }
  return (unit: Sequence, shots: Shot[], frame: number) => {
    const index = shots.findLastIndex(s => frame >= s.at), shot = shots[index];
    const t = (frame - shot.at) / 30, duration = ((shots[index + 1]?.at ?? unit.frames) - shot.at) / 30;
    const progress = t / duration, incoming = ease(t / .44);
    const drift = .039 * (index % 2 ? 1 - progress : progress);
    const seats = shot.seats ?? [], story = unit.item.storyCard, mode = shot.mode;
    const zoom = (shot.zoom ?? 1) + drift;
    g.reset();
    g.fillStyle = '#0d0c13'; g.fillRect(0, 0, W, H);
    if (mode === 'art') {
      const bounds = wide(shot.image!, zoom, shot.x, shot.y);
      if (shot.glint) {
        const x = bounds.left + shot.glint.x * bounds.w, y = bounds.top + shot.glint.y * bounds.h;
        const strength = Math.exp(-(((frame - shot.at - shot.glint.at) / 6) ** 2));
        if (strength > .01) {
          glint(x, y, 188, strength * .81);
          g.save(); g.translate(x, y); g.rotate(-.13); g.scale(1, .042);
          glint(0, 0, 346, strength); g.restore();
        }
      }
    }
    if (mode === 'solo') {
      const n = seats[0];
      wide('hall', 1.09 + drift, .7, .45);
      shade(0, 0, W, 0, '#070910e9', '#090b1400');
      portrait(n, 816, 0, 1110, H, zoom);
      shade(816, 0, 1132, 0, '#090c14', '#090c1400');
      glint(353, 506, 610, .08);
      const x = 478 - (1 - incoming) * 28;
      text(name(n), x, 315, 69, ivory, 'title', 760);
      line(x - 194, 400, x - 97, 400, '#caaf7d'); line(x + 97, 400, x + 194, 400, '#caaf7d');
      text(person(n).roleName, x, 400, 44, tint(n));
      if (story) {
        text(story.headline, x, 539, 85, gold, 'title', 802);
        if (story.detail) text(story.detail, x, 652, 42, ivory, 'plain', 799);
      }
    }
    if (mode === 'split') {
      portrait(seats[0], 0, 0, 1058, H, zoom);
      g.save(); g.beginPath(); g.moveTo(1055, 0); g.lineTo(W, 0); g.lineTo(W, H); g.lineTo(865, H); g.closePath(); g.clip();
      portrait(seats[1], 863, 0, 1057, H, zoom); g.restore();
      line(1055, 0, 865, H, gold, 4); glint(1055 - 190 * progress, H * progress, 92, .89);
      shade(0, 525, 0, 791, '#06070d00', '#06070def');
      seats.forEach((n, i) => {
        const x = i === 0 ? 437 : 1453;
        text(name(n), x, 662, 59, ivory, 'title', 718);
        text(person(n).roleName, x, 744, 42, tint(n));
      });
    }
    if (mode === 'vote' || mode === 'badge' || mode === 'title') {
      wide(shot.image ?? 'hall', 1 + drift);
      g.fillStyle = mode === 'title' ? '#07081590' : '#040916d0'; g.fillRect(0, 0, W, H);
      if (mode === 'vote') vote(unit, t);
      if (mode === 'badge') badge(unit, t);
      if (mode === 'title') {
        text(story!.headline, 960, 429 + 30 * (1 - incoming), 156, gold, 'title', 1500);
        if (story!.detail) text(story!.detail, 960, 625, 53, ivory, 'body', 1560);
      }
    }
    if (mode === 'cast') cast(seats, t);
    if (shot.caption && story) {
      const y = mode === 'cast' ? 778 : 672;
      if (mode === 'art') shade(0, y - 200, 0, y + 118, '#08071000', '#080710cb');
      if (shot.caption !== 'detail') text(story.headline, 960, y + 16 * (1 - incoming), 71, gold, 'title', 1590);
      if (shot.caption !== 'headline' && story.detail) text(story.detail, 960, y + (shot.caption === 'both' ? 91 : 30), 48, ivory);
    }
    // Small cinders follow an independent updraft. Keep the caption area clear.
    for (let i = 0; i < 31; i++) {
      const age = ((frame / 30 + i * 3.75) / (5 + i % 6)) % 1;
      const x = (i * 437 + 23 * Math.sin(age * 5 + i)) % W, y = 887 - 884 * age;
      g.globalAlpha = Math.sin(Math.PI * age) * .64;
      if (i % 5 === 0) glint(x, y, 18, .67);
      g.fillStyle = '#ffcf7a'; circle(x, y, 1 + i % 3); g.fill();
    }
    g.globalAlpha = 1;
    header(unit.clip);
    subtitles(unit, frame, shot);
    if (unit.clip.type === 'game.end' && unit.frames - frame < 26 && frame / 30 > unit.captions.at(-1)!.end) {
      g.fillStyle = 'rgba(3,4,10,' + (1 - (unit.frames - frame) / 26) + ')'; g.fillRect(0, 0, W, H);
    }
    return canvas;
  };
}
