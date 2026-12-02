import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { GameEvent, SeatInfo } from '@werewolf/protocol';
import { gameRecordEvents, nightRoundSummary, projectNightRound } from '@werewolf/protocol';
import { gameText } from '@werewolf/protocol';
import { useI18n } from '../i18n';
import { audienceText, phaseLabel, seatName, seatStyle } from '../util';
import { Icon, PhaseIcon } from './Icons';
import { VoteChart } from './VoteChart';
import { Avatar } from './Avatar';

export type LogMode = 'seat' | 'spectator' | 'god';

interface Props {
  events: GameEvent[];
  seats: SeatInfo[];
  mode: LogMode;
  mySeat?: number;
  onRead?: (event: GameEvent) => void;
  playingSeq?: number;
  controls?: ReactNode;
  locale: string | undefined;
  roles?: { seat: number; role: string }[];
}

const SPEECH_KIND: Record<string, string> = {
  discussion: '普通发言',
  campaign: '竞选发言',
  pk: 'PK 发言',
  sheriff_pk: '竞选 PK 发言',
  lastwords: '遗言',
};

const DEATH_TYPES = new Set(['exile', 'explode', 'hunter.shot', 'wolf_king.shot', 'white_wolf_king.take', 'idiot.flip', 'wolf_beauty.charm', 'knight.duel.wolf', 'knight.duel.good', 'cupid.lover_death']);

export function EventLog({ events, seats, mode, mySeat, onRead, playingSeq, controls, locale, roles }: Props) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [away, setAway] = useState(false);
  const [onlyPublic, setOnlyPublic] = useState(false);
  const shown = gameRecordEvents(events, locale).filter((e) => !onlyPublic || e.audience === 'public');

  const nameOf = (seat: number) => {
    const s = seats.find((x) => x.seat === seat);
    const label = gameText(locale, '{0}号', seat);
    return s && s.name !== seatName(seat) && s.name !== label ? `${label} ${s.name}` : label;
  };

  const scopeLabel = (e: GameEvent): string | null => {
    if (e.audience === 'public') return null;
    if (mode === 'god') return audienceText(e.audience, locale);
    if (e.audience.length === 1 && e.audience[0] === mySeat) return gameText(locale, '仅你可见');
    return gameText(locale, '{0}可见', e.audience.map((s) => gameText(locale, '{0}号', s)).join(gameText(locale, '、')));
  };

  useLayoutEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [shown.length, onlyPublic]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onScroll = () => {
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      setAway(!stick.current);
    };
    el.addEventListener('scroll', onScroll);
    const resize = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    resize.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      resize.disconnect();
    };
  }, []);

  let lastKey = '';
  const nightOpenings = new Map<string, string>();
  for (const event of shown) {
    const key = `${event.day}:${event.phase}`;
    if (event.type === 'phase' && event.phase === 'night' && event.audience === 'public' && !nightOpenings.has(key)) nightOpenings.set(key, event.text);
  }

  return (
    <div className="panel event-log">
      <div className="event-log-heading">
        <h3>{t('对局记录')}</h3>
        {controls}
        {mode !== 'spectator' && (
          <label className="event-log-filter muted">
            <input type="checkbox" checked={onlyPublic} onChange={(e) => setOnlyPublic(e.target.checked)} />
            {t('只看公开信息')}
          </label>
        )}
      </div>
      <div className="log-wrap">
        <div className="log" ref={box} role="region" aria-label={t('发言与对局记录')} tabIndex={0}>
          {!shown.length && <div className="muted small">{t('还没有记录。')}</div>}
          {shown.map((e) => {
            const key = `${e.day}:${e.phase}`;
            const divider =
              key !== lastKey && e.phase !== 'setup' ? (
                <div className={`log-divider ${e.phase}`}>
                  {e.phase !== 'end' && <PhaseIcon phase={e.phase} size={14} />}
                  {nightOpenings.get(key) ?? phaseLabel(e.day, e.phase, locale)}
                </div>
              ) : null;
            lastKey = key;
            return (
              <Fragment key={e.seq}>
                {divider}
                {e.type !== 'phase' && (
                  <EventItem e={e} nameOf={nameOf} scope={scopeLabel(e)} onRead={onRead} playing={e.seq === playingSeq} locale={locale} roles={roles} />
                )}
              </Fragment>
            );
          })}
        </div>
        {away && (
          <button
            className="btn sm jump"
            onClick={() => {
              const el = box.current;
              if (el) el.scrollTop = el.scrollHeight;
            }}
          >
            {t('回到最新')}
          </button>
        )}
      </div>
    </div>
  );
}

function EventItem({ e, nameOf, scope, onRead, playing, locale, roles }: { playing: boolean; e: GameEvent; nameOf: (s: number) => string; scope: string | null; onRead?: (event: GameEvent) => void; locale?: string; roles?: { seat: number; role: string }[] }) {
  const { t } = useI18n();
  const p = e.payload;
  const meta = scope ? <span className="meta">{scope}</span> : null;

  if (e.type === 'speech' || e.type === 'wolf.chat') {
    const seat = p.seat as number;
    const wolf = e.type === 'wolf.chat';
    const kind = gameText(locale, wolf ? '狼队密谈' : (SPEECH_KIND[p.kind as string] ?? '普通发言'));
    return (
      <div className={`speech ${wolf ? 'wolfchat' : (p.kind as string)}${playing && !wolf ? ' is-playing' : ''}`} style={seatStyle(seat)}>
        <span className="log-avatar"><Avatar seat={seat} size={34} /><b>{seat}</b></span>
        <div>
          <div className="who">
            <span>{nameOf(seat)}{(wolf || (p.kind && p.kind !== 'discussion')) ? ` · ${kind}` : ''}</span>{' '}
            {meta}
            {!wolf && (playing
              ? <span className="speech-playing" role="status">{t('正在朗读')}</span>
              : onRead && <button type="button" className="btn sm ghost speech-read" title={t('朗读')} aria-label={t('朗读 {0} 的{1}', seat, kind)} onClick={() => onRead(e)}><Icon name="speaker" size={15} /></button>)}
          </div>
          <div className="bubble">{p.content as string}</div>
        </div>
      </div>
    );
  }

  if (e.type === 'vote.result') return <VoteChart event={e} locale={locale} />;

  if (e.type === 'review') {
    return (
      <div className="review">
        <pre>{e.text}</pre>
      </div>
    );
  }

  const cls = ['ev', 'system'];
  if (e.type === 'game.end' || e.type === 'game.start' || e.type === 'blood_moon.defer') cls.push('major');
  if (DEATH_TYPES.has(e.type) || (e.type === 'dawn' && ((p.deaths as number[] | undefined)?.length ?? 0) > 0)) cls.push('death');
  if (e.type.startsWith('sheriff.') || e.type.startsWith('badge.')) cls.push('sheriff');
  if (e.audience !== 'public') cls.push('private');
  const actor = Array.isArray(e.audience) && e.audience.length === 1 ? e.audience[0] : undefined;
  const round = actor === undefined ? null : projectNightRound(e, roles?.find((role) => role.seat === actor)?.role);
  const roundText = e.type === 'wolf.kill.result' ? gameText(locale, '轮次：{0}', gameText(locale, '狼人')) : round ? nightRoundSummary(round, locale) : null;
  return (
    <div className={cls.join(' ')}>
      <pre style={{ display: 'inline' }}>{e.text}</pre>
      {roundText && <div className="meta">{roundText}</div>}
      {meta}
    </div>
  );
}
