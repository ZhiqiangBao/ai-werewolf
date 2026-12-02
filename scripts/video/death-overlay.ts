import { DEATH_GLYPHS, portraitDeathMarks, type DeathCause } from '../../packages/protocol/src/death-glyphs';
import { paintEmblem } from './paint-emblem';

/** Paint only the replay's visible causes on the portrait, with no duplicate text. */
export function drawDeathMarks(g: CanvasRenderingContext2D, causes: readonly DeathCause[], x: number, y: number, size: number) {
  if (!causes.length) return;
  for (const mark of portraitDeathMarks(causes)) {
    const left = x + mark.x * size, top = y + mark.y * size, diameter = mark.size * size;
    paintEmblem(g, DEATH_GLYPHS[mark.cause].layers, left, top, diameter);
  }
}
