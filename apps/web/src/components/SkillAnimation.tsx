import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { SKILL_EFFECT_DURATION_MS, skillRelicCell, skillMotionFrame, type SkillEffectKind, type SkillSpritePose } from '../../../../packages/protocol/src/skill-effects';
import { relicPosition } from '../relic-sprite';
import './skill-animation.css';

/** The queue supplies only an event authorized for this view. */
export function SkillAnimation({ kind, mobileMirror = false, onComplete }: { kind: SkillEffectKind; mobileMirror?: boolean; onComplete?: () => void }) {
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
      // A callback requested during a frame can receive that frame's earlier timestamp.
      const time = Math.max(0, now - start);
      setElapsed(time);
      if (time < SKILL_EFFECT_DURATION_MS) frame = requestAnimationFrame(tick);
      else completed.current?.();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [kind, reduced]);
  const frame = skillMotionFrame(kind, reduced ? 100 : elapsed);
  const style = (pose: SkillSpritePose, cell = skillRelicCell(kind), rows = 3): CSSProperties => ({
    width: `${pose.size * 100}%`,
    backgroundPosition: relicPosition(cell, 3, rows),
    transform: `translate(${(pose.x / pose.size - .5) * 100}%, ${(pose.y / pose.size - .5) * 100}%) rotate(${pose.rotation}deg) scale(${pose.scaleX}, ${pose.scaleY})`,
    visibility: frame.visible ? 'visible' : 'hidden',
    opacity: pose.opacity,
  });
  return <span className="skill-animation" aria-hidden="true">
    {kind === 'guard' ? <>
      <span className={'skill-guard-motion' + (mobileMirror ? ' mobile-mirrored' : '')}><span className="skill-guard-cel" style={style(frame.action, frame.guardCel ?? 0, 2)} /></span>
      <svg className="skill-guard-edge" viewBox="0 0 100 100" style={{ opacity: frame.guardEdgeOpacity }}>
        <path d="M3 67 L3 15 Q3 3 15 3 L85 3 Q97 3 97 15 L97 67" fill="none" stroke="#27daf8" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M3 67 L3 15 Q3 3 15 3 L85 3 Q97 3 97 15 L97 67" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </> : <>
      <span className="skill-action-layer" style={style(frame.action)} />
      <span className="skill-impact-layer" style={style(frame.impact)} />
    </>}
  </span>;
}
