import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { drawingAt, position } from '../../../scripts/video/cel-actor';
import { camera } from '../../../scripts/video/cel-scene';
import type { Script } from '../../../scripts/video/project';
import { articulation, type CelCut, readStage, stagePlan, syllables } from '../../../scripts/video/stage';

const script: Script = {
  roomId: 'sample', presetName: 'sample', perspective: 'god', status: 'ended', chapters: [], result: {},
  cast: [1,2,3,4].map(seat => ({ seat, name: String(seat), role: 'villager', roleName: '平民', factionName: '好人', voiceKey: 'v' })),
  events: [
    { type: 'badge.transfer', sourceSeq: 4, day: 1, phase: 'day', audience: 'public', text: '', spoken: true, data: { from: 1, to: 2 } },
    { type: 'seer.result', sourceSeq: 6, day: 2, phase: 'night', audience: [3], text: '', spoken: true, data: { target: 2, result: 'good' } }
  ]
};
const unit = (sourceSeq: number, type = 'speech', seat?: number) => ({
  item: { id: type }, frames: 40, captions: [{ text: '二号', start: .4, end: .9 }], pcm: new Int16Array(800),
  clip: { id: type, type, sourceSeq, seat, day: 2, phase: 'night', speaker: '', voiceKey: 'v', text: '', visibility: 'public',
    chapter: '', part: 1, parts: 1, spokenText: '', audioFile: '',
    data: type === 'speech' ? { kind: 'lastwords' } : type === 'hosting.choice' ? { presentationKey: 'seer-choice' } : { result: 'good' } }
});
const lastWords = unit(5,'speech',1);
const shot = { at: 0, eye: [0,1,3], aim: [0,1,0], fov: 36 };
const scene = { id: 'speech', seats: [1,2], shots: [shot] };

it('limits 3D actors to finished Chinese god-view edits and checks blocking before rendering', () => {
  const plan = (d = scene, s = script) => stagePlan({ direction: [d] },'horizontal',s,[lastWords]);
  for (const changed of [{ perspective: 'player' },{ status: 'running' },{ locale: 'en-US' }]) {
    expect(() => plan(scene,{ ...script, ...changed })).toThrow(/god-view/);
  }
  expect(() => plan({ ...scene, id: 'late' })).toThrow(/reviewed/);
  expect(() => plan({ ...scene, seats: [2,1] })).toThrow(/sheriff/);
  expect(() => plan({ ...scene, shots: [shot,{ ...shot, at: 66 }] })).toThrow(/timing/);
  expect(plan()[0].transfer).toEqual({ from: 1, to: 2, at: .4 });
  expect(lastWords.frames).toBe(40);
});

it('aligns camera and mouth motion without showing the future transfer or a result with the decision', () => {
  const [early,choice,result] = stagePlan({},'horizontal',script,[unit(3,'speech',1),unit(6,'hosting.choice',3),unit(6,'seer.result')]);
  expect(early.transfer).toBeUndefined();
  expect(choice.result).toBeUndefined();
  expect(result).toMatchObject({ start: early.frames+choice.frames, result: '好人', caster: 3, target: 2 });
  expect(syllables(new Int16Array(800).fill(5000),4)).toEqual([expect.any(Number),expect.any(Number),0,0]);
  expect(syllables(new Int16Array(800).fill(5000),1)[0]).toBeGreaterThan(.5);
  expect(syllables(new Int16Array(1600),2)).toEqual([0,0]);
});

it('synchronizes layered portraits with speech while the action clock continues through a cut', () => {
  const words = [{ text:'八', begin_time:15, end_time:110 }, { text:'我', begin_time:175, end_time:253 }];
  const lips = articulation(words, Array(9).fill(.8));
  expect([lips[0].open,lips[4].open,lips[8].open]).toEqual([0,0,0]);
  expect(lips[1].open).toBeGreaterThan(0);
  expect(lips[6].round).toBeGreaterThan(.65);
  const shots = [{ at:0, view:'face' }, { at:22, view:'hands' }] as const;
  const cut: CelCut = { id:'speech', seats:[1,2], shots:[...shots] };
  const plan = () => stagePlan({cel:{album:'cast.json',cuts:[cut]}},'horizontal',script,[{...lastWords,words}])[0];
  const s = plan();
  expect(camera(s,cut.seats,21).view).toBe('face');
  expect(camera(s,cut.seats,22)).toMatchObject({view:'hands',travel:0});
  expect(s.frames).toBe(66);
  expect(position([[0,0,0,0],[1,8,12,60]],.5)).toEqual([4,6,30]);
  cut.shots[1] = { at:0, view:'hands' };
  expect(plan).toThrow(/timing/);
  cut.shots[1] = { at:3, view:'eyes', focus:4 };
  expect(plan).toThrow(/offstage/);
});

it('invalidates the stage cache when nested artwork changes and rejects an out-of-order joint', async () => {
  const root = await mkdtemp(join(tmpdir(),'werewolf-cel-'));
  try {
    const file=join(root,'stage.json'), image=join(root,'arm.png'), album=join(root,'cast.json');
    await writeFile(file,JSON.stringify({cel:{album:'cast.json'}}));
    const child={art:'arm',motion:[[0,0,0,0],[1,25,0,0]]};
    const strip={columns:2,rows:1,keys:[{at:0,art:'arm',cell:1}]};
  const board={backdrop:'arm',focus:{1:[10,10]},layers:[{art:'arm',children:[child],strip}]};
    const data={images:{arm:'arm.png'},portraits:{1:board},actions:{}};
    await writeFile(album,JSON.stringify(data));
    await writeFile(image,'one');
    const {digest}=await readStage(file);
    await writeFile(image,'two');
    expect((await readStage(file)).digest).not.toBe(digest);
    strip.keys[0].cell=2;
    await writeFile(album,JSON.stringify(data));
    await expect(readStage(file)).rejects.toThrow(/animation cell/);
    strip.keys[0].cell=1;
    child.motion.reverse();
    await writeFile(album,JSON.stringify(data));
    await expect(readStage(file)).rejects.toThrow(/ordered/);
  } finally {
    await rm(root,{recursive:true,force:true});
  }
});

it('holds a single complete drawing until the next exposure, including the final pose', () => {
  const strip = {columns:4, rows:2, keys:[{at:0,art:'sit',cell:6},{at:5,art:'reach',cell:0}]};
  expect(drawingAt(strip,4)).toBe(strip.keys[0]);
  expect(drawingAt(strip,5)).toBe(strip.keys[1]);
  expect(drawingAt(strip,48)).toBe(strip.keys[1]);
});
