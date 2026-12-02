import { deathLabel, gameText, type SeatDeathView } from '@werewolf/protocol';
import { useI18n } from '../i18n';
import { DeathMark } from './DeathMark';
import { useLayoutEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { Catalog, GodSeatInfo, Projection, RoomBrief, SeatInfo } from '@werewolf/protocol';
import { concreteIdentity, publicActivity, publicElection, seatIdentity, seatPosition, seatRelationships, type VisibleIdentity } from '../game-ui';
import { phaseLabel, roleTone, seatStyle } from '../util';
import { Icon, PhaseIcon, RoleIcon } from './Icons';
import { Avatar } from './Avatar';
import { SkillAnimation } from './SkillAnimation';
import { useSkillEffects } from '../use-skill-effects';
import { roleRelicCell } from '../../../../packages/protocol/src/skill-effects';
import { relicPosition } from '../relic-sprite';

interface Props {
  projection: Projection;
  room: RoomBrief;
  catalog: Catalog | null;
  roles?: GodSeatInfo[];
  deaths?: SeatDeathView[];
  effectScope: string;
  caption?: ReactNode;
  captionSpeaker?: number;
  mentionedSeats?: number[];
}

const art = '/art/moon-village/';

export function SeatRing({ projection: p, room, catalog, roles, deaths = [], effectScope, caption, captionSpeaker, mentionedSeats = [] }: Props) {
  const { t, locale: uiLocale } = useI18n();
  const locale = p.locale ?? room.locale;
  const gt = (source: string, ...args: unknown[]) => gameText(locale, source, ...args);
  const [picked, setPicked] = useState<number | null>(null);
  const { active: effect, complete: completeEffect } = useSkillEffects(effectScope, p);
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [p.gameId]);
  const n = p.seats.length;
  const me = p.me?.seat;
  const election = publicElection(p.events);
  const alive = p.seats.filter((s) => s.alive).length;
  const dayLabel = p.status === 'ended' ? gt('终局') : p.day === 0 ? gt('静候入席') : phaseLabel(p.day, p.phase, locale);
  const selected = p.seats.find((s) => s.seat === picked);
  const roleFor = (seat: number) => {
    const info = p.seats.find((s) => s.seat === seat);
    return info ? seatIdentity(p, info, roles, p.locale ?? room.locale) : {};
  };
  const selectedRole = selected ? roleFor(selected.seat) : null;
  const actionLabels = { guard: ['守护', 'Protect', '護衛'], inspect: ['查验', 'Inspect', '占い'], poison: ['用毒', 'Poison', '毒'], shot: ['开枪', 'Shoot', '発砲'], wolf: ['袭击', 'Attack', '襲撃'], mimic: ['模仿', 'Mimic', '模倣'], heal: ['救人', 'Save', '救助'], gift: ['赠予', 'Gift', '贈与'], badge: ['移交警徽', 'Transfer badge', '警徽を移譲'] } as const;
  const effectType = effect && p.events.find((event) => event.seq === effect.sourceSeq)?.type;
  const labels = effectType === 'wolf_beauty.charm' ? ['殉情', 'Taken down', '道連れ']
    : effectType === 'knight.duel' ? ['决斗', 'Duel', '決闘']
      : effectType === 'dream_catcher.dream' || effectType === 'awakened.dream' ? ['梦游', 'Dream', '夢遊']
      : effectType === 'nightmare.fear' ? ['恐惧', 'Fear', '恐怖']
      : effectType === 'demon_hunter.hunt' ? ['狩猎', 'Hunt', '狩猟']
      : effectType === 'blood_moon.defer' || effectType === 'vote.result' ? ['赤月庇佑', 'Blood Moon', '赤月の加護']
      : effectType === 'cupid.lovers' ? ['情侣', 'Lover', '恋人']
      : effectType === 'cupid.lover_death' ? ['情侣殉情', 'Lovers', '恋人の道連れ']
      : effectType === 'admirer.target' ? ['暗恋', 'Admire', '片想い']
      : effectType === 'time_wolf.seal' ? ['封锁', 'Seal', '封鎖']
      : effectType === 'crow.mark' || effectType === 'crow.curse' ? ['标记', 'Mark', '印']
      : effect ? actionLabels[effect.kind] : null;
  const actionLabel = labels?.[uiLocale === 'en' ? 1 : uiLocale === 'ja' ? 2 : 0] ?? '';
  const deathFor = (seat: number) => deaths.find((d) => d.seat === seat)?.causes ?? ['other' as const];

  return (
    <section className={['council-scene', p.phase, room.paused ? 'is-paused' : ''].join(' ')} aria-label={t('对局圆桌')} data-players={n}>
      <header className="scene-caption">
        <div><span className="eyebrow">THE MOONLIT VILLAGE</span><h2>{t('月影议事桌')}</h2></div>
        <span className="scene-view"><Icon name="eye" size={15} />{roles ? t('上帝视角') : me ? gt('{0} 号座位', me) : t('公开观战')}</span>
      </header>
      <div className="council-board" style={{ '--players': n } as CSSProperties}>
        <div className="table-fallback" aria-hidden="true" />
        <img className="council-table" src={art + 'table-' + (p.phase === 'day' ? 'day' : 'night') + '-v1.webp'} alt="" draggable={false} />
        <div className="table-center">
          {effect ? <div className="table-action" role="status">{actionLabel} → {gt('{0}号', effect.target)}</div> : caption || <>
            <PhaseIcon phase={p.status === 'ended' ? 'end' : p.phase} size={30} />
            <div className="day-label">{dayLabel}</div>
            <div className="table-rule" />
            <div className="table-stage" aria-live="polite">{p.stage}</div>
            {room.paused && p.status !== 'ended' && <span className="table-paused"><Icon name="pause" size={12} />{gt('对局已暂停')}</span>}
          </>}
        </div>
        {p.seats.map((s, i) => {
          const position = seatPosition(i, n);
          const identity = concreteIdentity(roleFor(s.seat));
          const alignment = roleFor(s.seat);
          const knownAlignment = !identity && (alignment.source === 'public' || alignment.source === 'autopsy') ? alignment.name : undefined;
          const role = identity?.role, roleName = identity?.name;
          const activity = publicActivity({ ...p, locale }, s);
          const candidate = election.phase === 'running' && election.candidates.has(s.seat) && !election.withdrawn.has(s.seat);
          const withdrawn = election.phase === 'running' && election.withdrawn.has(s.seat);
          const brief = room.seats.find((seat) => seat.seat === s.seat);
          const control = brief?.modelLabel || (brief?.controller === 'human' ? t('真人') : brief?.controller === 'ai' ? brief.model === null ? t('模拟玩家') : 'AI' : t('未知'));
          const states = [captionSpeaker === s.seat ? t('字幕发言人') : '', mentionedSeats.includes(s.seat) ? t('发言中提及') : '', control,s.alive ? gt('存活') : deathLabel(deathFor(s.seat), locale), s.sheriff ? gt('警长') : '', candidate ? gt('已上警') : '', withdrawn ? gt('已退水') : '', activity === 'speech' ? gt('正在发言') : activity === 'action' ? p.stage : '', roleName ?? knownAlignment ?? '', s.seat === me ? t('我') : ''].filter(Boolean);
          const cls = ['council-seat', position.cos > .8 ? 'seat-side-right' : position.cos < -.8 ? 'seat-side-left' : '', !s.alive ? 'dead' : '', s.seat === me ? 'me' : '', activity === 'speech' ? 'speaking' : activity === 'action' ? 'acting' : '', s.sheriff ? 'is-sheriff' : '', picked === s.seat ? 'selected' : '', captionSpeaker === s.seat ? 'caption-speaker' : '', mentionedSeats.includes(s.seat) ? 'mentioned' : ''].filter(Boolean).join(' ');
          return (
            <button key={s.seat} className={cls} style={{ '--cos': position.cos, '--sin': position.sin, '--speech-side-offset': '0px', '--seat-outset-y': position.sin < -.7 ? '-10px' : '14px', '--mobile-outset-y': position.sin < -.7 ? '-6px' : '0px', '--mx': position.mobileX + '%', '--my': position.mobileY + '%', ...seatStyle(s.seat) } as CSSProperties}
              aria-label={t('{0} {1}，{2}', gt('{0}号', s.seat), s.name, states.join('，'))} aria-pressed={picked === s.seat} onClick={() => setPicked(picked === s.seat ? null : s.seat)}>
              {activity && <span className={'seat-activity ' + activity}><span className="speaker-mic"><Icon name={activity === 'speech' ? 'mic' : 'spark'} size={14} /></span><span>{gt(activity === 'speech' ? room.paused ? '发言暂停' : '正在发言' : '行动中')}</span>{activity === 'speech' && <span className="speaking-bars" aria-hidden="true"><i /><i /><i /><i /></span>}</span>}
              <span className="seat-portrait"><Avatar seat={s.seat} size={90} /><span className="seat-number">{String(s.seat).padStart(2, '0')}</span>
                {effect?.target === s.seat && <SkillAnimation key={effect.sourceSeq} kind={effect.kind} mobileMirror={position.mobileX >= 80} onComplete={() => completeEffect(effect.sourceSeq)} />}
                {s.sheriff && <span className="sheriff-badge" title={gt('警长')}><Icon name="sheriff" size={26} /></span>}
                {s.seat === me && <span className="self-badge">{t('我')}</span>}
                {identity && <span className={'role-relic role-corner ' + (identity.tone ?? roleTone(catalog, role))} title={identity.source === 'god' || identity.source === 'public' ? roleName : t('{0}（仅你可见）', identity.source === 'inspection' ? t('查验结果：{0}', roleName) : identity.source === 'teammate' ? t('狼队同伴：{0}', roleName) : roleName)} aria-hidden="true">{roleRelicCell(identity.role) > 0 && <span className="role-relic-art" style={{ backgroundPosition: relicPosition(roleRelicCell(identity.role), 4, 3) }} />}<span className="role-relic-name">{identity.name}</span></span>}
                {knownAlignment && <span className={'role-relic role-corner ' + (alignment.tone ?? '')} title={alignment.source === 'autopsy' ? t('{0}（仅你可见）', knownAlignment) : knownAlignment} aria-hidden="true"><span className="role-relic-name">{knownAlignment}</span></span>}
                {candidate ? <span className="candidate-mark seat-election" title={gt('已上警')}><Icon name="flag" size={11} />{gt('上警')}</span> : withdrawn ? <span className="withdrawn-mark seat-election" title={gt('已退水')}><Icon name="withdraw" size={11} />{gt('退水')}</span> : null}
                {!s.alive && <span className="dead-badge"><DeathMark causes={deathFor(s.seat)} locale={locale} /></span>}
              </span>
              <span className="seat-control" title={control}>{control}</span><span className="seat-name" title={s.name === s.seat + '号' || s.name === gt('{0}号', s.seat) ? t('可在开局前设置昵称') : s.name}>{s.name === s.seat + '号' || s.name === gt('{0}号', s.seat) ? t('未命名') : s.name}</span>
            </button>
          );
        })}
      </div>
      {selected && <SeatInspector selected={selected} identity={selectedRole} relationships={seatRelationships(p, selected.seat, locale)} room={room} locale={locale} deathCauses={deathFor(selected.seat)} onClose={() => setPicked(null)} />}
      <footer className="scene-footer"><span><i className="live-dot" />{gt('存活')} <b>{alive}</b><span className="dim"> / {n}</span></span><span className="scene-legend"><Icon name="mic" size={12} />{gt('普通发言')}<Icon name="flag" size={12} />{gt('上警')}<Icon name="sheriff" size={14} />{gt('警长')}</span><span className="scene-hint">{t('点按座位查看详情')}</span></footer>
    </section>
  );
}

/** The same permission-scoped identity is used for the selected-seat details. */
export function SeatInspector({ selected, identity, relationships = [], room, locale, deathCauses = ['other'], onClose }: {
  selected: SeatInfo; identity?: VisibleIdentity | null; relationships?: string[]; room: RoomBrief; locale?: string; deathCauses?: SeatDeathView['causes']; onClose: () => void;
}) {
  const { t } = useI18n();
  const gt = (source: string, ...args: unknown[]) => gameText(locale, source, ...args);
  const visible = concreteIdentity(identity);
  const brief = room.seats.find((seat) => seat.seat === selected.seat);
  return <div className="seat-inspector" aria-label={t('{0}座位详情', gt('{0}号', selected.seat))}>
    {visible && <RoleIcon role={visible.role} size={24} />}
    <div><b>{gt('{0}号', selected.seat)} · {selected.name}</b><span>{selected.alive ? gt('存活') : deathLabel(deathCauses, locale)}{selected.sheriff ? ` · ${gt('警长')}` : ''}{visible ? ` · ${visible.name}` : (identity?.source === 'public' || identity?.source === 'autopsy') && identity.name ? ` · ${identity.name}` : ''} · {brief?.modelLabel || (brief?.controller === 'human' ? t('真人操作') : t('AI 控制'))}</span>{relationships.map((relationship) => <span key={relationship}>{relationship}</span>)}</div>
    <button className="icon-button" aria-label={t('关闭座位详情')} onClick={onClose}><Icon name="close" size={17} /></button>
  </div>;
}
