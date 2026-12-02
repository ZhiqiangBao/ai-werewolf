import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { authorizedSeatModelLabel, summarizeModelRoster } from '../../packages/protocol/src/model-labels';
import { dataDir, loadScript, projectDir, type Script } from './project';

import { actionVoiceCredits } from './hosting';

type PublicationScript = Pick<Script, 'roomId' | 'cast' | 'ruleCard'> &
  Partial<Pick<Script, 'perspective' | 'version' | 'publicModelLabels' | 'chapters'>>;

interface PublicationRoom {
  seats?: { seat: number; controller?: string; adapter?: string; model?: string }[];
}
const START = '<!-- werewolf-publication-details:start -->';
const END = '<!-- werewolf-publication-details:end -->';
const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');

/** Select public labels explicitly; never copy whole seat configuration objects. */
export function publicationMetadata(room: PublicationRoom, script: PublicationScript) {
  if (!script.ruleCard?.trim()) throw Error('Missing recorded rule card; export this match before creating publication details');
  let fromRoomConfigOnly = false;
  const godView = script.perspective === 'god';
  const seats = script.cast.map((c) => {
    const config = godView ? room.seats?.find((s) => s.seat === c.seat) : undefined;
    const controller = c.controller ?? config?.controller ?? 'unknown';
    const castLabel = (godView || script.publicModelLabels === true) && c.modelLabel ? authorizedSeatModelLabel({ controller, modelLabel: c.modelLabel }, true) : null;
    const configLabel = godView && !castLabel && config
      ? authorizedSeatModelLabel({ controller, adapter: config.adapter, model: config.model }, true)
      : null;
    if (configLabel) fromRoomConfigOnly = true;
    const model = controller === 'human' ? null : (castLabel ?? configLabel);
    return { seat: c.seat, name: c.name, controller, model };
  });
  const credits = actionVoiceCredits(script.chapters?.flatMap(chapter => chapter.entries) ?? []);
  return { roomId: script.roomId, ruleCard: script.ruleCard, fromRoomConfigOnly, seats,
    recordedChoices: credits.some(entry => entry.kind === 'recorded-choice'),
    automaticSummaries: credits.some(entry => entry.kind === 'automatic-summary') };
}

export function withPublicationDetails(copy: string, metadata: ReturnType<typeof publicationMetadata>) {
  const chinese = /^# 标题[ \t]*$/m.test(copy) && /^# 简介[ \t]*$/m.test(copy);
  const english = /^# Title[ \t]*$/im.test(copy) && /^# Description[ \t]*$/im.test(copy);
  if (chinese === english) throw Error('Publishing copy needs separate 标题 and 简介 headings, or Title and Description headings');
  const shared = copy.includes('<!-- werewolf-publication-models:shared -->');
  if (shared && copy.indexOf(START) !== -1 && copy.indexOf('<!-- werewolf-publication-models:shared -->') > copy.indexOf(START) && copy.indexOf('<!-- werewolf-publication-models:shared -->') < copy.indexOf(END)) throw Error('Shared model marker must be outside publication details');
  const roster = summarizeModelRoster(metadata.seats.map((s) => ({ controller: s.controller, modelLabel: s.model })));
  if (shared && (roster.kind !== 'same-model' || !roster.sharedModel)) throw Error('Shared model publication requires all seats to be AI with the same recorded model');
  const rows = metadata.seats.map((s) => english
    ? `| ${s.seat} | ${cell(s.name)} | ${s.controller === 'human' ? 'Human' : s.model ? cell(s.model) : s.controller === 'ai' ? 'AI (model unknown)' : 'Unknown'} |`
    : `| ${s.seat}号 | ${cell(s.name)} | ${s.controller === 'human' ? '真人' : s.model ? cell(s.model) : s.controller === 'ai' ? 'AI（模型未记录）' : '未记录'} |`);
  const sourceNoteEn = metadata.fromRoomConfigOnly
    ? 'Model short names reflect the saved room configuration for this match; human seats do not show unused model settings.'
    : 'Model short names reflect the authorized match roster; human seats do not show unused model settings.';
  const sourceNoteZh = metadata.fromRoomConfigOnly
    ? '模型简称依据本局存档配置列出；真人席位不展示其闲置的模型配置。'
    : '模型简称按本局已授权名单列出；真人席位不展示其闲置的模型配置。';
  const notes: string[] = [];
  if (metadata.recordedChoices) notes.push(english
    ? 'Voiced choices follow the actions recorded in this match.'
    : '片中行动台词依据本局实际选择配音。');
  if (metadata.automaticSummaries) notes.push(english
    ? 'The judge voices any automatic decisions included in this edition.'
    : '片中出现的托管选择由法官播报。');
  const ruleAndNotes = [metadata.ruleCard.replace(/\n/g, '  \n'), ...notes.map(note => '\n' + note), END];
  const details = shared
    ? [START, english ? `All ${metadata.seats.length} AI seats use ${roster.sharedModel} with independent conversations.` : `全部 ${metadata.seats.length} 个 AI 席位均使用 ${roster.sharedModel}，各自独立对话。`, '', english ? '## Match rule card' : '## 本局规则卡', '', ...ruleAndNotes].join('\n')
    : (english
    ? [START, '## Seats and models', '', sourceNoteEn, '',
      '| Seat | Name | Model / human |', '| --- | --- | --- |', ...rows, '', '## Match rule card', '', ...ruleAndNotes]
    : [START, '## 本局座位与模型', '', sourceNoteZh, '',
      '| 座位 | 昵称 | 模型／真人 |', '| --- | --- | --- |', ...rows, '', '## 本局规则卡', '', ...ruleAndNotes]).join('\n');
  const starts = copy.split(START).length - 1, ends = copy.split(END).length - 1;
  if (!starts && !ends) return copy.trimEnd() + '\n\n' + details + '\n';
  if (starts !== 1 || ends !== 1 || copy.indexOf(START) >= copy.indexOf(END)) throw Error('Publication details markers are malformed');
  return copy.slice(0, copy.indexOf(START)) + details + copy.slice(copy.indexOf(END) + END.length);
}

export async function syncPublishCopy(directory: string, room: PublicationRoom, script: PublicationScript, required = false) {
  const file = join(directory, 'output/publish-copy.md');
  if (!existsSync(file)) { if (required) throw Error('Write the final title and introduction to output/publish-copy.md first'); return false; }
  const metadata = publicationMetadata(room, script), original = await readFile(file, 'utf8');
  const updated = withPublicationDetails(original, metadata);
  if (updated !== original) { await mkdir(join(directory, 'output'), { recursive: true }); await writeFile(file, updated); }
  return true;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('/publish-copy.ts')) {
  for (const arg of process.argv.slice(2)) if (arg !== '--if-exists') throw Error(`Unknown publication option ${arg}`);
  const script = existsSync(join(projectDir, 'script.json')) ? JSON.parse(await readFile(join(projectDir, 'script.json'), 'utf8')) as Script : await loadScript();
  if (!/^[a-zA-Z0-9_-]+$/.test(script.roomId)) throw Error('Invalid publication room ID');
  const room = JSON.parse(await readFile(join(dataDir, 'rooms', `${script.roomId}.json`), 'utf8')) as PublicationRoom;
  console.log(JSON.stringify({ roomId: script.roomId, publicationUpdated: await syncPublishCopy(projectDir, room, script, !process.argv.includes('--if-exists')) }));
}
