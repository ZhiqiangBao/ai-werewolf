import type { GameEvent } from '@werewolf/protocol';
import { gameText, normalizeVoteResult } from '@werewolf/protocol';
import { seatStyle } from '../util';

/** 票型图：谁投给了谁，警长的票标出 1.5。 */
export function VoteChart({ event, locale }: { event: GameEvent; locale?: string }) {
  const p = normalizeVoteResult(event.payload, event.text);
  const title = gameText(locale, p.kind === 'sheriff' ? (p.round > 1 ? '警长 PK 投票' : '警长投票') : (p.round > 1 ? '放逐 PK 投票' : '放逐投票'));
  const max = Math.max(1, ...p.rows.map((r) => r.weight));
  return (
    <div className="votes">
      <div className="title">{title}</div>
      {p.rows.map((r) => (
        <div key={r.target} className="vote-row">
          <div className="target" style={seatStyle(r.target)}>
            {gameText(locale, '{0}号', r.target)}
          </div>
          <div className={`vote-bar ${r.isTop ? 'top' : ''}`}>
            <div className="fill" style={{ width: `${(r.weight / max) * 100}%` }} />
            {r.voters.map((v) => {
              const w = v.weight;
              return (
                <span key={v.seat} className={`voter ${v.isSheriff ? 'sheriff' : ''}`} style={seatStyle(v.seat)} title={v.isSheriff ? gameText(locale, '警长 {0} 票', w) : undefined}>
                  {gameText(locale, '{0}号', v.seat)}
                  {w !== 1 ? ` ×${w}` : ''}
                </span>
              );
            })}
            {r.bonusVotes?.map((bonus, index) => <span key={`crow-${index}`} className="voter">{gameText(locale, '乌鸦额外票 {0}', bonus.weight)}</span>)}
            <span className="weight">{r.weight === 1 ? gameText(locale, '1 票') : gameText(locale, '{0} 票', r.weight)}</span>
          </div>
        </div>
      ))}
      {p.hasDetails && !p.rows.length && <div className="muted small">{gameText(locale, '无人投票')}</div>}
      {p.abstain.length > 0 && <div className="muted small">{gameText(locale, '弃票：{0}', p.abstain.map((s) => gameText(locale, '{0}号', s)).join('、'))}</div>}
      {p.conclusion && <div className="conclusion">{p.conclusion}</div>}
    </div>
  );
}
