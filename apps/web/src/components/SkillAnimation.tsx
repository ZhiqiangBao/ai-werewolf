import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { SKILL_EFFECT_DURATION_MS, skillRelicCell, skillRelicPose, type SkillEffectKind } from '../../../../packages/protocol/src/skill-effects';
import { relicPosition } from '../relic-sprite';
import './skill-animation.css';

/** The queue supplies only an event authorized for this view. */
export function SkillAnimation({ kind, onComplete }: { kind: SkillEffectKind; onComplete?: () => void }) {
  const [elapsed, setElapsed] = useState(0);
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => { const media = window.matchMedia('(prefers-reduced-motion: reduce)'); const change = () => setReduced(media.matches); media.addEventListener('change', change); return () => media.removeEventListener('change', change); }, []);
  const completed = useRef(onComplete);
  completed.current = onComplete;
  useEffect(() => {
    if (reduced) { const timer = setTimeout(() => completed.current?.(), SKILL_EFFECT_DURATION_MS); return () => clearTimeout(timer); }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const time = now - start;
      setElapsed(time);
      if (time < SKILL_EFFECT_DURATION_MS) frame = requestAnimationFrame(tick);
      else completed.current?.();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [kind, reduced]);
  const pose = skillRelicPose(kind, reduced ? SKILL_EFFECT_DURATION_MS / 2 : elapsed);
  const style: CSSProperties = {
    backgroundPosition: relicPosition(skillRelicCell(kind), 3, 3),
    transform: reduced ? 'translate(-50%, 0)' : `translate(calc(-50% + ${pose.dx * 100}%), ${pose.dy * 100}%) rotate(${pose.rotation}deg) scale(${pose.scale})`,
    visibility: reduced || pose.visible ? 'visible' : 'hidden',
  };
  return <span className="skill-animation" style={style} aria-hidden="true" />;
}
