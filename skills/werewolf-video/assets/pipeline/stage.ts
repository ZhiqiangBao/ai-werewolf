import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { readPcm } from './audio';
import { fields } from './compile-edit';
import { canvasFontFamily } from './fonts';
import { fileDigest } from './integrity';
import type { Script } from './project';
import type { Sequence } from './storyboard';

const renderer = new URL('./stage.py', import.meta.url);
type Unit = Sequence & { pcm: Int16Array; words?: Timing[] };
type Shot = { at: number; eye: number[]; aim: number[]; endEye?: number[]; endAim?: number[]; fov: number; roll?: number };
type Direction = { id: string; seats: number[]; shots: Shot[] };
const framing = ['wide','pair','face','reaction','eyes','hands','over','profile','fade'] as const;
export type CelShot = { at: number; view: typeof framing[number]; focus?: number; push?: number };
export type CelCut = { id: string; seats: number[]; shots: CelShot[] };
export type Cel = { album: string; cuts?: CelCut[] };
type Stage = { music?: string; direction?: Direction[]; cel?: Cel };
type Timing = { text: string; begin_time: number; end_time: number };

// Preserve silences at word boundaries. A rounded vowel narrows the mouth independently of its opening.
export function articulation(words: Timing[], levels: number[]) {
  let j=0;
  return levels.map((level,i) => {
    const ms = (i+.5)*1000/30;
    while (j<words.length && words[j].end_time<=ms) j++;
    const w=words[j];
    if (!w || w.begin_time>ms) return { open: 0, round: 0 };
    const phase = (ms-w.begin_time)/Math.max(1, w.end_time-w.begin_time);
    const accent = Math.sin(Math.PI*phase);
    const closure = /[八不别白把被闭怕平没必某们]/.test(w.text) && phase<.19;
    const rounded = /[我五用毒如说出就救轮输果做徽末过主昨]/.test(w.text);
    return { open: closure ? 0 : Math.min(1,level*(.65+.59*accent)), round: rounded ? .38+.58*accent : 0 };
  });
}

export async function readStage(path: string) {
  const raw = await readFile(path), digest = createHash('sha256').update(raw);
  const stage: Stage = JSON.parse(raw.toString());
  fields(stage, ['direction','music','cel'], 'stage');
  if (stage.cel !== undefined) {
    assert(!stage.direction, 'Select only one stage style');
    fields(stage.cel,['album','cuts'],'cel');
    if (stage.cel.cuts !== undefined) assert(Array.isArray(stage.cel.cuts) && stage.cel.cuts.length, 'Expected directed cuts');
    assert(typeof stage.cel.album === 'string' && stage.cel.album.trim(), 'Missing 2D artwork album');
    stage.cel.album = resolve(dirname(path),stage.cel.album);
    const { readAlbum } = await import('./cel-actor');
    const album = await readAlbum(stage.cel.album);
    for (const file of [stage.cel.album, ...Object.values(album.images)]) digest.update(await fileDigest(file));
  }
  if (stage.direction !== undefined) assert(Array.isArray(stage.direction) && stage.direction.length, 'Expected directed scenes');
  if (stage.music !== undefined) {
    assert(typeof stage.music === 'string' && stage.music.trim());
    stage.music = resolve(dirname(path), stage.music);
    digest.update(await fileDigest(stage.music));
  }
  const files = stage.cel ? ['stage.ts','cel-draw.ts','cel-actor.ts','cel-scene.ts'] :
    ['stage.ts','stage.py','stage_engine.py','stage_people.py','stage_sculpt.py','stage_world.py'];
  for (const file of files) {
    digest.update(await readFile(new URL(file, import.meta.url)));
  }
  return { stage, digest: digest.digest('hex') };
}

export function actionHold(clip: Sequence['clip']) {
  if (clip.type === 'hosting.choice') return clip.data.presentationKey === 'witch-choice' ? 60 : 19;
  if (clip.type === 'speech' && clip.data.kind === 'lastwords') return 26;
  const holds = new Map([['phase',20],['seer.result',35],['dawn',40],['badge.transfer',74],['vote.result',45]]);
  return holds.get(clip.type) ?? 10;
}

// One envelope value per video frame. The fixed voice gain follows the source RMS,
// so two seats with different microphone levels have similar articulation.
export function syllables(pcm: Int16Array, frames: number) {
  const levels = Array.from({length: frames}, (_, i) => {
    let power = 0;
    for (let j = 800*i; j < Math.min(800*(i+1),pcm.length); j++) power += pcm[j] ** 2;
    return Math.sqrt(power / 800);
  });
  const scale = levels.reduce((a, b) => Math.max(a, b), 240);
  return levels.map((v, i) => {
    const envelope = (.59*v + .25*(levels[i+1] ?? 0) + .16*(levels[i-1] ?? 0)) / scale;
    return Math.round(Math.min(1, Math.max(0, envelope-.012) ** .62 * 1.36)*100)/100;
  });
}

export function stagePlan(stage: Stage, format: string, script: Script, units: Unit[]) {
  assert(format === 'horizontal' && script.perspective === 'god' && script.status === 'ended'
    && (script.locale ?? 'zh-CN') === 'zh-CN' && (script.uiLocale ?? 'zh-CN') === 'zh-CN', 'Stage requires a completed Chinese god-view landscape edit');
  const seats = script.cast.map(p => p.seat);
  assert(seats.length >= 4 && seats.length <= 12 && new Set(seats).size === seats.length && units.length, 'Stage requires 4-12 players and a nonempty edit');
  const cuts = stage.cel?.cuts ?? stage.direction;
  if (cuts) assert.deepEqual(cuts.map(d => d.id),units.map(u => u.item.id),'Directions must match the reviewed edit');
  let start = 0, previous = -1;
  return units.map((u, index) => {
    const clip = u.clip, direction = cuts?.[index];
    const frames = u.frames + actionHold(clip);
    assert(Number.isSafeInteger(frames) && u.frames > 0 && start + frames <= 720*30,'Stage duration must be within 720 seconds');
    if (direction) {
      fields(direction, ['id','seats','shots'], 'directed scene');
      assert(direction.seats.length > 0 && direction.seats.length <= 2 && new Set(direction.seats).size === direction.seats.length
        && direction.seats.every(n => seats.includes(n)), 'Invalid blocking');
      assert(!clip.seat || direction.seats.includes(clip.seat), 'Keep the current speaker on stage');
      assert(direction.shots[0]?.at === 0, 'Camera must start on the first frame');
      let last = -1;
      for (const s of direction.shots) {
        if (stage.cel) {
          fields(s,['at','view','focus','push'],'2D shot');
          assert('view' in s && framing.includes(s.view), 'Unknown 2D framing');
          assert(s.focus === undefined || direction.seats.includes(s.focus), 'Camera focus is offstage');
          assert(Number.isInteger(s.at) && s.at>last && s.at<frames, 'Invalid 2D shot timing');
          assert(s.push === undefined || (Number.isFinite(s.push) && Math.abs(s.push) <= .4), 'Invalid camera movement');
          last=s.at;
          continue;
        }
        assert('eye' in s, 'Expected camera position');
        fields(s, ['at','eye','aim','endEye','endAim','fov','roll'], 'camera');
        assert(Number.isInteger(s.at) && s.at > last && s.at < frames && s.fov >= 16 && s.fov <= 75 && Number.isFinite(s.roll ?? 0), 'Invalid camera timing or field of view');
        for (const xyz of [s.eye,s.aim,s.endEye ?? s.eye,s.endAim ?? s.aim]) {
          assert(Array.isArray(xyz) && xyz.length === 3 && xyz.every(Number.isFinite), 'Camera needs three finite coordinates');
        }
        last = s.at;
      }
    }
    const seen = script.events.filter(e => e.sourceSeq <= clip.sourceSeq);
    const transfer = seen.findLast(e => e.type === 'badge.transfer' && e.sourceSeq > previous &&
      (e.sourceSeq === clip.sourceSeq || (clip.data.kind === 'lastwords' && e.data.from === clip.seat)));
    const facts = seen.find(e => e.sourceSeq === clip.sourceSeq);
    const events = seen.filter(e => e.sourceSeq < clip.sourceSeq);
    const dead = events.flatMap(e => e.type === 'dawn' ? e.data.deaths ?? [] :
      e.type === 'vote.result' && e.data.outcome === 'exile' ? [e.data.seat] : []);
    const findAt = (n: number) => {
      const names = ['','一','二','三','四','五','六','七','八','九','十','十一','十二'];
      return u.captions.find(c => c.text.includes(names[n]+'号') || c.text.includes(n+'号'))?.start;
    };
    const target = facts?.data.target ?? clip.data.target;
    const kind = clip.type === 'hosting.choice' ? clip.data.presentationKey : clip.type;
    const caster = units.slice(0,index+1).findLast(a => a.clip.day === clip.day &&
      a.clip.data.presentationKey === 'seer-choice')?.clip.seat;
    if (transfer?.data.to) {
      const { from, to } = transfer.data;
      assert(seats.includes(from) && seats.includes(to) && from !== to, 'Invalid badge transfer');
      if (direction) assert.deepEqual(direction.seats, [from,to], 'Stage the outgoing and incoming sheriff in order');
    }
    if (direction && ['seer-choice','seer.result','witch-choice'].includes(kind) && target) {
      const actor = kind === 'seer.result' ? caster : clip.seat;
      assert(direction.seats.includes(target) && (!actor || direction.seats[0] === actor), 'Stage the acting seat first and include the target');
    }
    const levels = syllables(u.pcm,frames);
    const lips = stage.cel && u.words?.length ? articulation(u.words,levels) : undefined;
    const event = { id: u.item.id, start, frames, kind, day: clip.day, night: clip.phase === 'night',
      seat: clip.seat, target, caster,
      result: kind !== 'seer.result' ? undefined : facts?.data.result === 'good' ? '好人' : facts?.data.result === 'wolf' ? '狼人' : undefined,
      dead: dead.filter(n => seats.includes(n)), deaths: facts?.data.deaths ?? [],
      transfer: transfer?.data.to ? { from:transfer.data.from, to:transfer.data.to, at:findAt(transfer.data.to) ?? 0 } : undefined,
      direction:stage.direction?.[index], cel:stage.cel?.cuts?.[index], captions:u.captions,
      voice:lips?.map(v=>v.open) ?? levels, round:lips?.map(v=>v.round) };
    start += frames;
    previous = clip.sourceSeq;
    return event;
  });
}

export type Scene = ReturnType<typeof stagePlan>[number];
export async function stageAtlas(dir: string, script: Script, scenes: Scene[], film: boolean) {
  const { createCanvas } = createRequire(import.meta.url)(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas') as typeof import('@napi-rs/canvas');
  const width = 2048, height = 2048;
  let page = 0, x = 0, y = 0, row = 0;
  const canvas = createCanvas(width,height), g = canvas.getContext('2d');
  const paths: string[] = [], rects: Record<string, number[]> = Object.create(null);
  const save = async () => {
    const file = join(dir,'stage-type-' + page++ + '.rgba');
    paths.push(file); await writeFile(file,canvas.data());
    g.clearRect(0,0,width,height); x = y = row = 0;
  };
  const body = canvasFontFamily('bodyBold'), title = canvasFontFamily('serifBold');
  async function label(id: string, text: string, size: number, color: string, pill = false, face = body) {
    if (rects[id]) return;
    g.font = size+'px '+face;
    const scale = Math.min(1, 1650/Math.max(1,g.measureText(text).width));
    g.font = Math.floor(size*scale)+'px '+face;
    const w = Math.ceil(g.measureText(text).width)+56, h = size+33;
    if (x+w>width) { x=0; y+=row; row=0; }
    if (y+h>height) await save();
    g.save(); g.translate(x,y);
    g.textAlign='center'; g.textBaseline='middle';
    if (pill) {
      g.fillStyle='#06182cda'; g.beginPath(); g.roundRect(4,4,w-8,h-8,(h-8)/2); g.fill();
      g.lineWidth=1.4; g.strokeStyle='#ffdb9959'; g.stroke();
    } else {
      g.lineWidth=5; g.lineJoin='round'; g.shadowBlur=7; g.shadowColor='#010410'; g.shadowOffsetY=3;
      g.strokeStyle='#080711c9'; g.strokeText(text,w/2,h/2);
    }
    g.fillStyle=color; g.fillText(text,w/2,h/2);
    g.restore();
    rects[id]=[x,y,w,h,page];
    x+=w; row=Math.max(row,h);
  }
  await label('brand','月影议事厅',43,'#ffdfaa',false,title);
  await label('view','AI 狼人杀   /   上帝视角',29,'#fff9ed');
  for (const p of script.cast) {
    const tint = p.role==='werewolf' ? '#ffa597' : '#a6f8f2';
    await label('seat'+p.seat,p.seat+'号  '+p.name,33,'#fffaf0',true);
    await label('mic'+p.seat,p.seat+'号   '+p.name+'   ·   '+p.roleName,39,tint,!film);
  }
  const phases:Record<string,string> = { 'wolf.chat':'狼队密谈', 'seer-choice':'预言家查验', 'seer.result':'查验结果',
    'witch-choice':'女巫行动', dawn:'天亮了', 'badge.transfer':'移交警徽', 'vote.result':'放逐投票' };
  for (const [i,s] of scenes.entries()) {
    const heading = '第'+s.day+(s.night ? '夜' : '天') + (phases[s.kind] ? '   ·   '+phases[s.kind] : '');
    await label('day'+i,heading,37,'#ffe5b1',true);
    for (const [j,q] of s.captions.entries()) await label('sub'+i+'_'+j,q.text,film?58:62,'#fffdf5');
    const summary = s.result && s.target ? s.target+'号  ·  '+s.result : s.transfer ? s.transfer.from+'号  →  '+s.transfer.to+'号   移交警徽'
      : s.deaths.length ? s.deaths.join('号、')+'号出局' : '';
    if (summary) await label('info'+i,summary,39,'#ffe3a1',true);
  }
  await save();
  return { paths, height, rects };
}

async function record(file: string, job: string, codec: string[]) {
  const child = spawn(process.env.VIDEO_PYTHON || 'python',['-B',fileURLToPath(renderer),job],{windowsHide:true,stdio:['ignore','pipe','inherit']});
  const encoder = spawn(process.env.FFMPEG_PATH || 'ffmpeg',['-hide_banner','-loglevel','error','-y','-f','rawvideo',
    '-pixel_format','rgb24','-video_size','1920x1080','-framerate','30','-i','pipe:0','-an','-vf','vflip',...codec,file],
    {windowsHide:true,stdio:['pipe','ignore','inherit']});
  const closed = (proc: typeof child | typeof encoder, name: string) => new Promise<void>((ok,fail) => {
    proc.once('error',fail);
    proc.once('close',code=>code===0 ? ok() : fail(Error(name+' exited '+code)));
  });
  try { await Promise.all([closed(child,'OpenGL renderer'),closed(encoder,'FFmpeg'),pipeline(child.stdout,encoder.stdin)]); }
  catch (err) { child.kill(); encoder.kill(); throw err; }
}

export async function prepareStage(file: string, format: string, script: Script, units: Unit[]) {
  const { stage,digest } = await readStage(file);
  const scenes = stagePlan(stage,format,script,units);
  const totalFrames = scenes.reduce((s,c)=>s+c.frames,0), film=!!stage.direction;
  const music = stage.music ? await readPcm(stage.music) : undefined;
  if (music) assert(music.sampleRate===24000 && music.samples.length===totalFrames*800,'Score must be a frame-aligned mono 24 kHz WAV');
  units.forEach((u,i)=>{ u.frames = scenes[i].frames; });
  return {
    totalFrames, digest, summary:{ stage: stage.cel ? (stage.cel.cuts?'cel-film':'cel-auto') : (film?'film':'auto'), digest, music:!!music },
    mix(pcm: Buffer) {
      if (!music) return;
      for (let i=0;i<music.samples.length;i++) {
        const v=pcm.readInt16LE(i*2);
        pcm.writeInt16LE(v+Math.round(music.samples[i]*Math.max(0,1-Math.abs(v)/32767)),i*2);
      }
    },
    async renderAll(folder: string, codec: string[], identity: string) {
      const output=join(folder,'stage.mp4'), marker=output+'.json';
      try {
        const saved=JSON.parse(await readFile(marker,'utf8'));
        if (saved.identity===identity && saved.sha256===await fileDigest(output)) return new Set(scenes.keys());
      } catch { /* Render missing or changed inputs. */ }
      if (stage.cel) {
        const { createCelPainter } = await import('./cel-scene');
        const { encode } = await import('./storyboard');
        const draw = await createCelPainter(stage.cel,script.cast,scenes);
        await encode(output,codec,totalFrames,frame=>draw(frame).data());
      } else {
        const job=join(folder,'stage.json');
        const seats=script.cast.map(p=>p.seat);
        await writeFile(job,JSON.stringify({ scenes,seats,film,wolves:script.cast.filter(p=>p.role==='werewolf').map(p=>p.seat),atlas:await stageAtlas(folder,script,scenes,film) }));
        await record(output+'.partial.mp4',job,codec);
        await rename(output+'.partial.mp4',output);
      }
      await writeFile(marker,JSON.stringify({identity,sha256:await fileDigest(output)}));
      return new Set<number>();
    }
  };
}
