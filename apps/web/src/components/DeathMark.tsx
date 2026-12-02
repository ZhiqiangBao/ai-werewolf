import { DEATH_GLYPHS, deathLabel, deathShortLabel, portraitDeathMarks, type DeathCause } from '@werewolf/protocol';

import { Emblem } from './Icons';

export function DeathMark({ causes = ['other'], locale, size = 22, portrait = false }: { causes?: readonly DeathCause[]; locale?: string; size?: number; portrait?: boolean }) {
  const label = deathLabel(causes, locale);
  const marks = portrait ? portraitDeathMarks(causes) : undefined;
  return <span className={portrait ? 'death-mark portrait-deaths' : 'death-mark'} role="img" aria-label={label} title={label}>
    {causes.map((cause, index) => {
      const mark = marks?.[index];
      const style = mark && { left: `${mark.x * 100}%`, top: `${mark.y * 100}%`, width: `${mark.size * 100}%` };
      return <span className="death-symbol" key={cause} style={style} aria-hidden="true">
        <Emblem layers={DEATH_GLYPHS[cause].layers} size={size} />
        {!portrait && <span>{deathShortLabel(cause, locale)}</span>}
      </span>;
    })}
  </span>;
}
