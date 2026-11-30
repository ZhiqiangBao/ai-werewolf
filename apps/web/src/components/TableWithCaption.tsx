import { extractSeatMentions, gameText, type Catalog, type GameEvent, type GodSeatInfo, type Projection, type RoomBrief, type SeatDeathView } from '@werewolf/protocol';
import type { SpeechItem } from '../speech';
import { useI18n } from '../i18n';
import { SeatRing } from './SeatRing';
import type { SpeechPlayback } from './SpeechPlayback';

/** Never promote a private event or a playback item absent from this view into a public caption. */
export function publicCaption(events: GameEvent[], current: SpeechItem | null, enabled: boolean): SpeechItem | null {
  const publicSpeech = events.filter((e) => e.audience === 'public' && e.type === 'speech' && typeof e.payload.seat === 'number' && typeof e.payload.content === 'string');
  if (current) return publicSpeech.some((e) => e.seq === current.seq && e.payload.seat === current.seat && e.payload.content === current.text) ? current : null;
  if (enabled) return null;
  const last = publicSpeech.at(-1);
  return last ? { seq: last.seq, seat: last.payload.seat as number, text: last.payload.content as string } : null;
}

export function TableWithCaption({ projection, room, catalog, roles, deaths, effectScope, speech }: {
  projection: Projection; room: RoomBrief; catalog: Catalog | null; roles?: GodSeatInfo[]; deaths?: SeatDeathView[]; effectScope: string; speech: SpeechPlayback;
}) {
  const { t } = useI18n();
  const item = publicCaption(projection.events, speech.current, speech.enabled);
  const mentions = item ? extractSeatMentions(item.text, projection.seats.map((seat) => seat.seat)).seats : [];
  const status = speech.current ? (speech.failed ? t('等待重试') : speech.loading ? t('正在准备') : speech.paused ? t('已暂停') : speech.yielding ? t('朗读已让行') : t('正在朗读')) : t('最近已提交发言');
  return <SeatRing projection={projection} room={room} catalog={catalog} roles={roles} deaths={deaths} effectScope={effectScope} captionSpeaker={item?.seat} mentionedSeats={mentions} caption={item && <div className="table-caption" aria-live="polite"><div className="table-caption-meta"><b>{gameText(projection.locale ?? room.locale, '{0}号', item.seat)}</b><span>{status}</span></div><details><summary>{item.text}</summary></details></div>} />;
}
